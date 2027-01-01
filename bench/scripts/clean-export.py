#!/usr/bin/env python3
"""bench/scripts/clean-export.py — the build context of every image that leaves the laptop (plan 4.2, D4).

A working-tree build takes git-ignored local files (the audit's `.scratch/` and `project_system/Audits/`, the
embargoed ones included; `*.jks`; `workspace/.env`; skeleton's `.env`, `var/` and `vendor/`) and untracked files,
so its digest would not match the recorded commit set. The clean export is the recorded commit set and nothing
else: `git archive` of the umbrella and of every gitlink (nested ones included) at the SHAs the umbrella commit
records, unpacked at their paths in a new folder outside the umbrella, plus the few untracked files a build needs,
each named on the command line and recorded with its hash.

    clean-export.py export --out DIR [--commit REV] [--umbrella ROOT] [--only PATH]... [--extra PATH]...
                           [--gateway REPO --gateway-commit REV --gateway-out DIR]
    clean-export.py check-tree DIR
    clean-export.py check-image IMAGE [--root PATH]... [--allow GLOB]... [--record FILE]

export      Writes DIR (refused if it exists) and DIR/EXPORT-MANIFEST.json: the umbrella SHA, every gitlink's SHA,
            the gateway's when given, the extra files with their sha256, the files dropped and the check's result.
            `--only` limits the gitlinks to some paths (academy is private and no image needs it). Every `.env*`
            file is dropped, templates included: a production image takes its configuration from its environment.
            The gateway (D1 a) goes to its own folder, never inside the umbrella export, so no umbrella image can
            take it in; its folder gets a copy of the manifest.
check-tree  The forbidden-path check alone, on any folder (a working-tree context, an export).
check-image Lists the image's files (`docker create` + `docker export`: nothing runs) and checks them. With
            --record, writes the check with the image's id and digests: the record kept with the digest before
            any `docker save`. The `vendor/` directly under an app root (--root, default /app) is Composer's and
            allowed; a `vendor/` anywhere else under a root, or a `tmp/` directly under one, is not.

Forbidden (plan-v2, Wave 4 notes): `.scratch/`, `project_system/Audits/`, `*.jks`, `**/.env*`, `contributions/`,
`tmp/`, `**/vendor/`, `**/.git`. Exit codes: 0 clean, 1 forbidden paths found, 2 usage or git/docker error,
3 the output already exists.

stdlib only, no network. Tests: bench/tests/test_clean_export.py.
"""
from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

MANIFEST = 'EXPORT-MANIFEST.json'
SCHEMA = 1
FORBIDDEN = ('.scratch/', 'project_system/Audits/', '*.jks', '**/.env*', 'contributions/', 'tmp/', '**/vendor/',
             '**/.git')


class ExportError(Exception):
    """A git, docker or file-system step failed: exit 2 with the message."""


def git(repo: Path, *args: str) -> bytes:
    done = subprocess.run(['git', '-C', str(repo), *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if done.returncode != 0:
        raise ExportError(f'git -C {repo} {" ".join(args)}: {done.stderr.decode(errors="replace").strip()}')
    return done.stdout


def resolve(repo: Path, rev: str) -> str:
    return git(repo, 'rev-parse', '--verify', '--quiet', f'{rev}^{{commit}}').decode().strip()


def gitlinks(repo: Path, sha: str) -> list[tuple[str, str]]:
    """(path, sha) of every gitlink in the tree of `sha`, in tree order."""
    links = []
    for entry in git(repo, 'ls-tree', '-r', '-z', '--full-tree', sha).split(b'\0'):
        if not entry:
            continue
        meta, _, path = entry.partition(b'\t')
        mode, kind, obj = meta.decode().split()
        if kind == 'commit' and mode == '160000':
            links.append((path.decode(), obj))
    return links


def unpack(repo: Path, sha: str, dest: Path) -> None:
    """`git archive <sha>` of repo, unpacked into dest (export-ignore applies; links must stay inside dest)."""
    dest.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(['git', '-C', str(repo), 'archive', '--format=tar', sha], stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE)
    assert proc.stdout is not None and proc.stderr is not None
    failure = None
    try:
        with tarfile.open(fileobj=proc.stdout, mode='r|') as archive:
            archive.extractall(dest, filter='data')
        # tarfile stops at the end marker, and git may still be writing its padding: closing the pipe
        # before it is done kills git, a failure with no message.
        while proc.stdout.read(1 << 16):
            pass
    except (tarfile.TarError, OSError) as error:
        proc.kill()
        failure = error
    finally:
        proc.stdout.close()
        err = proc.stderr.read().decode(errors='replace').strip()
        proc.stderr.close()
        code = proc.wait()
    if failure is not None:
        raise ExportError(f'unpacking {repo} at {sha}: {failure}')
    if code != 0:
        raise ExportError(f'git -C {repo} archive {sha}: {err}')


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            digest.update(chunk)
    return digest.hexdigest()


def forbidden_dir(rel: str, name: str) -> str | None:
    """Why a directory (path relative to the context root) may not be in a build context, or None."""
    if name == '.scratch':
        return '.scratch/'
    if rel in ('contributions', 'tmp', 'project_system/Audits'):
        return f'{rel}/'
    if name == 'vendor':
        return '**/vendor/'
    if name == '.git':
        return '**/.git'
    if name.startswith('.env'):
        return '**/.env*'
    return None


def forbidden_file(name: str) -> str | None:
    """Why a file may not be in a build context, or None."""
    if name.endswith('.jks'):
        return '*.jks'
    if name.startswith('.env'):
        return '**/.env*'
    if name == '.git':  # a submodule's gitdir pointer
        return '**/.git'
    return None


def tree_findings(root: Path) -> list[str]:
    """Paths under root (relative, POSIX) that the forbidden list names; a listed directory is reported once."""
    found: list[str] = []
    for current, dirs, files in os.walk(root):
        rel_dir = Path(current).relative_to(root).as_posix()
        kept = []
        for name in sorted(dirs):
            rel = name if rel_dir == '.' else f'{rel_dir}/{name}'
            reason = forbidden_dir(rel, name)
            if reason:
                found.append(f'{rel}/ ({reason})')
            else:
                kept.append(name)
        dirs[:] = kept
        for name in sorted(files):
            reason = forbidden_file(name)
            if reason:
                found.append(f'{name if rel_dir == "." else rel_dir + "/" + name} ({reason})')
    return found


def image_findings(paths: list[str], roots: list[str], allow: list[str]) -> list[str]:
    """The forbidden list applied to an image's file list.

    Anywhere in the image: `.scratch`, `project_system/Audits`, `contributions`, `*.jks`, `.env*`, `.git`.
    Under each app root: a `tmp/` directly under it, and any `vendor/` other than the root's own (Composer's).
    """
    root_parts = [[p for p in r.split('/') if p] for r in roots]
    found = set()
    for raw in paths:
        parts = [p for p in raw.split('/') if p and p != '.']
        path = '/' + '/'.join(parts)
        if any(fnmatch.fnmatchcase(path, pattern) for pattern in allow):
            continue
        reason = None
        if '.scratch' in parts:
            reason = '.scratch/'
        elif any(parts[i:i + 2] == ['project_system', 'Audits'] for i in range(len(parts))):
            reason = 'project_system/Audits/'
        elif 'contributions' in parts:
            reason = 'contributions/'
        elif parts and parts[-1].endswith('.jks'):
            reason = '*.jks'
        elif any(p.startswith('.env') for p in parts):
            reason = '**/.env*'
        elif '.git' in parts:
            reason = '**/.git'
        else:
            for prefix in root_parts:
                if parts[:len(prefix)] != prefix:
                    continue
                inner = parts[len(prefix):]
                if inner[:1] == ['tmp']:
                    reason = 'tmp/ under an app root'
                elif inner[:1] != ['vendor'] and 'vendor' in inner:
                    reason = "**/vendor/ (not the app root's own)"
                if reason:
                    break
        if reason:
            found.add(f'{path} ({reason})')
    return sorted(found)


def now() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def tool() -> dict[str, str]:
    return {'script': 'bench/scripts/clean-export.py', 'sha256': sha256(Path(__file__).resolve())}


def drop_env_files(root: Path) -> list[str]:
    """Remove every `.env*` file or folder under root; their paths, relative to it."""
    dropped = []
    for current, dirs, files in os.walk(root):
        for name in list(dirs):
            if name.startswith('.env'):
                shutil.rmtree(Path(current) / name)
                dirs.remove(name)
                dropped.append((Path(current) / name).relative_to(root).as_posix() + '/')
        for name in files:
            if name.startswith('.env'):
                (Path(current) / name).unlink()
                dropped.append((Path(current) / name).relative_to(root).as_posix())
    return sorted(dropped)


def write_once(path: Path, data: dict[str, object]) -> None:
    with open(path, 'x') as fh:
        json.dump(data, fh, indent=2, sort_keys=True)
        fh.write('\n')


def wanted(full: str, only: list[str] | None) -> bool:
    """A gitlink is exported when no --only is given, when --only names it or a folder above it, or when it holds
    a gitlink --only names (its own files come with it)."""
    if only is None:
        return True
    return any(full == o or full.startswith(o + '/') or o.startswith(full + '/') for o in only)


def export_tree(repo: Path, sha: str, dest: Path, prefix: str, only: list[str] | None,
                recorded: dict[str, str]) -> None:
    """Unpack repo@sha into dest, then every gitlink it records, recursively, filling `recorded`."""
    unpack(repo, sha, dest)
    for path, link_sha in gitlinks(repo, sha):
        full = f'{prefix}{path}'
        if not wanted(full, only):
            continue
        sub = repo / path
        if not (sub / '.git').exists():
            raise ExportError(f'{full}: the gitlink is not checked out here (git submodule update --init {full}), '
                              'or leave it out with --only')
        try:
            git(sub, 'cat-file', '-e', f'{link_sha}^{{commit}}')
        except ExportError as error:
            raise ExportError(f'{full}: commit {link_sha} is not in its repository (fetch it first)') from error
        recorded[full] = link_sha
        export_tree(sub, link_sha, dest / path, f'{full}/', only, recorded)


def copy_extras(umbrella: Path, extras: list[str], dest: Path) -> dict[str, dict[str, object]]:
    copied: dict[str, dict[str, object]] = {}
    for rel in extras:
        rel_path = PurePosixPath(rel)
        if rel_path.is_absolute() or '..' in rel_path.parts or not rel_path.parts:
            raise ExportError(f'--extra {rel}: give a path inside the umbrella, relative to it')
        source = umbrella / rel
        if source.is_symlink() or not source.is_file():
            raise ExportError(f'--extra {rel}: not a regular file in the working tree')
        if forbidden_file(rel_path.name) or any(forbidden_dir('/'.join(rel_path.parts[:i + 1]), part)
                                                for i, part in enumerate(rel_path.parts[:-1])):
            raise ExportError(f'--extra {rel}: a forbidden path')
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        copied[rel] = {'sha256': sha256(target), 'bytes': target.stat().st_size, 'source': 'working tree'}
    return copied


def refuse_findings(label: str, root: Path) -> bool:
    findings = tree_findings(root)
    if findings:
        print(f'error: the {label} export holds forbidden paths (tracked in git?):', file=sys.stderr)
        for item in findings:
            print(f'  {item}', file=sys.stderr)
    return bool(findings)


def cmd_export(args: argparse.Namespace) -> int:
    umbrella = Path(args.umbrella).resolve()
    out = Path(args.out).absolute()
    targets = [out]
    gateway = None
    if args.gateway or args.gateway_commit or args.gateway_out:
        if not (args.gateway and args.gateway_commit and args.gateway_out):
            print('error: --gateway, --gateway-commit and --gateway-out go together', file=sys.stderr)
            return 2
        gateway = (Path(args.gateway).resolve(), args.gateway_commit, Path(args.gateway_out).absolute())
        targets.append(gateway[2])
    for target in targets:
        if target.exists():
            print(f'error: {target} exists: an export is never overwritten', file=sys.stderr)
            return 3
        # Compared resolved, as the umbrella is: through a symlink (macOS's /var is /private/var) an output
        # inside the umbrella would otherwise pass for one outside it.
        real = target.resolve()
        if real == umbrella or umbrella in real.parents:
            print(f'error: {target} is inside the umbrella: an export goes to a folder outside it', file=sys.stderr)
            return 2
    if gateway:
        real_out, real_gateway = out.resolve(), gateway[2].resolve()
        if real_gateway == real_out or real_out in real_gateway.parents or real_gateway in real_out.parents:
            print('error: the gateway export goes to its own folder, beside the umbrella export', file=sys.stderr)
            return 2
    only = [o.strip('/') for o in args.only] if args.only else None
    partial = out.with_name(f'.{out.name}.partial-{os.getpid()}')
    g_partial = gateway[2].with_name(f'.{gateway[2].name}.partial-{os.getpid()}') if gateway else None
    try:
        sha = resolve(umbrella, args.commit)
        recorded: dict[str, str] = {}
        export_tree(umbrella, sha, partial, '', only, recorded)
        extras = copy_extras(umbrella, args.extra, partial)
        dropped = drop_env_files(partial)
        if refuse_findings('umbrella', partial):
            return 1
        manifest: dict[str, object] = {
            'schema': SCHEMA,
            'created_at': now(),
            'umbrella': {'sha': sha, 'requested': args.commit},
            'gitlinks': recorded,
            'only': only,
            'gateway': None,
            'extra_files': extras,
            'dropped': dropped,
            'check': {'forbidden': list(FORBIDDEN), 'result': 'clean'},
            'tool': tool(),
        }
        if gateway and g_partial:
            g_repo, g_rev, g_out = gateway
            g_sha = resolve(g_repo, g_rev)
            g_links: dict[str, str] = {}
            export_tree(g_repo, g_sha, g_partial, '', None, g_links)
            g_dropped = drop_env_files(g_partial)
            if refuse_findings('gateway', g_partial):
                return 1
            manifest['gateway'] = {'sha': g_sha, 'requested': g_rev, 'export': g_out.name, 'gitlinks': g_links,
                                   'dropped': g_dropped}
            write_once(g_partial / MANIFEST, {**manifest, 'role': 'gateway'})
        write_once(partial / MANIFEST, {**manifest, 'role': 'umbrella'})
        if gateway and g_partial:
            g_partial.rename(gateway[2])
        partial.rename(out)
    except ExportError as error:
        print(f'error: {error}', file=sys.stderr)
        return 2
    finally:
        for leftover in (partial, g_partial):
            if leftover is not None and leftover.exists():
                shutil.rmtree(leftover, ignore_errors=True)
    line = f'export: {out} (umbrella {sha[:12]}, {len(recorded)} gitlinks, {len(dropped)} .env* dropped)'
    if gateway:
        line += f'; gateway {manifest["gateway"]["sha"][:12]} in {gateway[2]}'  # type: ignore[index]
    print(line)
    return 0


def cmd_check_tree(args: argparse.Namespace) -> int:
    root = Path(args.dir)
    if not root.is_dir():
        print(f'error: {root} is not a folder', file=sys.stderr)
        return 2
    findings = tree_findings(root)
    for item in findings:
        print(item)
    print(f'check-tree: {len(findings)} forbidden path(s) in {root}', file=sys.stderr)
    return 1 if findings else 0


def image_paths(image: str) -> tuple[list[str], int]:
    """Every path in the image's file system and their total size, without running the image."""
    created = subprocess.run(['docker', 'create', image], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if created.returncode != 0 or not created.stdout.strip():
        raise ExportError(f'docker create {image}: {created.stderr.strip()}')
    cid = created.stdout.strip().splitlines()[-1]
    paths: list[str] = []
    size = 0
    try:
        proc = subprocess.Popen(['docker', 'export', cid], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdout is not None and proc.stderr is not None
        failure = None
        try:
            with tarfile.open(fileobj=proc.stdout, mode='r|') as archive:
                for member in archive:
                    paths.append(member.name)
                    size += member.size
        except tarfile.TarError as error:
            proc.kill()
            failure = error
        finally:
            proc.stdout.close()
            err = proc.stderr.read().decode(errors='replace').strip()
            proc.stderr.close()
            code = proc.wait()
        if failure is not None or code != 0:
            raise ExportError(f'docker export {cid}: {failure or err}')
    finally:
        subprocess.run(['docker', 'rm', '-f', cid], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return paths, size


def cmd_check_image(args: argparse.Namespace) -> int:
    record_path = Path(args.record) if args.record else None
    if record_path and record_path.exists():
        print(f'error: {record_path} exists: a record is never overwritten', file=sys.stderr)
        return 3
    try:
        done = subprocess.run(['docker', 'image', 'inspect', args.image], stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True)
        if done.returncode != 0:
            raise ExportError(f'docker image inspect {args.image}: {done.stderr.strip()}')
        inspected = json.loads(done.stdout)
        info = inspected[0] if isinstance(inspected, list) and inspected and isinstance(inspected[0], dict) else {}
        paths, size = image_paths(args.image)
    except (ExportError, json.JSONDecodeError) as error:
        print(f'error: {error}', file=sys.stderr)
        return 2
    roots = args.root or ['/app']
    findings = image_findings(paths, roots, args.allow)
    record = {
        'image': args.image,
        'id': info.get('Id'),
        'repo_digests': info.get('RepoDigests') or [],
        'repo_tags': info.get('RepoTags') or [],
        'architecture': info.get('Architecture'),
        'created': info.get('Created'),
        'checked_at': now(),
        'roots': roots,
        'allow': args.allow,
        'forbidden': list(FORBIDDEN),
        'entries': len(paths),
        'bytes': size,
        'findings': findings,
        'result': 'clean' if not findings else 'forbidden paths found',
        'tool': tool(),
    }
    if record_path:
        write_once(record_path, record)
    for item in findings:
        print(item)
    print(f'check-image: {args.image} {info.get("Id")}: {len(findings)} forbidden path(s) in {len(paths)} entries',
          file=sys.stderr)
    return 1 if findings else 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or '').splitlines()[0])
    sub = parser.add_subparsers(dest='command', required=True)
    exp = sub.add_parser('export', help='write the clean export of a recorded commit set')
    exp.add_argument('--out', required=True)
    exp.add_argument('--commit', default='HEAD', help='the umbrella commit (default HEAD)')
    exp.add_argument('--umbrella', default=str(Path(__file__).resolve().parents[2]))
    exp.add_argument('--only', action='append', default=[], help='export only these gitlinks (repeatable)')
    exp.add_argument('--extra', action='append', default=[],
                     help='an untracked file the build needs, relative to the umbrella (repeatable)')
    exp.add_argument('--gateway', help="the gateway repository (D1 a)")
    exp.add_argument('--gateway-commit')
    exp.add_argument('--gateway-out')
    tree = sub.add_parser('check-tree', help='the forbidden-path check on a folder')
    tree.add_argument('dir')
    image = sub.add_parser('check-image', help='the forbidden-path check on an image, without running it')
    image.add_argument('image')
    image.add_argument('--root', action='append', default=[], help='an app root in the image (default /app)')
    image.add_argument('--allow', action='append', default=[], help='a glob of image paths to accept')
    image.add_argument('--record', help='write the check, with the image id and digests, to this new file')
    args = parser.parse_args(argv)
    if args.command == 'export':
        return cmd_export(args)
    if args.command == 'check-tree':
        return cmd_check_tree(args)
    return cmd_check_image(args)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
