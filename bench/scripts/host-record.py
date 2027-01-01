#!/usr/bin/env python3
"""bench/scripts/host-record.py — the environment record of one measured run (CARRY-02, AGENTS.md §7).

Every run of the umbrella rig, the soak harness and the SPK-01 gate writes exactly one record, before its
measured window starts, so that an aborted run keeps its record too:

    host-record.py --out <file>|- --run-id <id> [--container <id>]... [--knob NAME=VALUE]...
                   [--env-keep NAME]... [--umbrella <root>] [--extra <json file>]

What it records: the host (OS, CPU model, cores, RAM, kernel), Docker (`docker info`), each container
(`docker inspect`: image, image id, the commits its image was built from, CPU and memory limits, cpuset, and only
the environment names given with --env-keep, since an environment also holds fixture secrets), the umbrella's
provenance and the knobs. `--out -` prints the record: the soak harness runs this script on a client VM over SSH
and keeps the record on the generator (bench/soak/soak.py).

Provenance comes from git when the umbrella is a checkout, else from the clean export's EXPORT-MANIFEST.json
(bench/scripts/clean-export.py): a run on a measurement VM builds from an export with no .git, and its record
must still name the commit set it measured.

The record is never overwritten: it is written to a temporary file, then linked into place, which fails when
the name exists (exit 3). A Docker or git command that fails leaves its field empty with the error kept next
to it; it never aborts the record.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

MANIFEST = 'EXPORT-MANIFEST.json'
# Set by bench/scripts/workspace-image.sh and the gateway's bin/export-image.sh: the commits behind an image.
COMMIT_LABELS = ('io.waffle-commons.umbrella', 'org.opencontainers.image.revision')


def run(cmd: list[str]) -> tuple[int, str, str]:
    """Run a command; never raise (a missing binary is exit 127)."""
    try:
        done = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired) as error:
        return 127, '', str(error)
    return done.returncode, done.stdout, done.stderr


def first_json(text: str) -> object | None:
    """The first JSON document in text, or None: `docker inspect` of a gone container prints `[]` then fails."""
    text = text.strip()
    if not text:
        return None
    try:
        value, _ = json.JSONDecoder().raw_decode(text)
    except json.JSONDecodeError:
        return None
    return value


def host_facts() -> dict[str, object]:
    facts: dict[str, object] = {'os': ' '.join(platform.uname()[i] for i in (0, 2, 4)), 'cpu': 'unknown',
                                'cores': os.cpu_count() or 0, 'memory_bytes': 0}
    if sys.platform == 'darwin':
        code, out, _ = run(['sysctl', '-n', 'machdep.cpu.brand_string'])
        facts['cpu'] = out.strip() if code == 0 and out.strip() else 'unknown'
        code, out, _ = run(['sysctl', '-n', 'hw.memsize'])
        facts['memory_bytes'] = int(out.strip()) if code == 0 and out.strip().isdigit() else 0
        return facts
    try:
        for line in Path('/proc/cpuinfo').read_text().splitlines():
            if line.startswith('model name'):
                facts['cpu'] = line.split(':', 1)[1].strip()
                break
        for line in Path('/proc/meminfo').read_text().splitlines():
            if line.startswith('MemTotal:'):
                facts['memory_bytes'] = int(line.split()[1]) * 1024
                break
    except OSError:
        pass
    return facts


def provenance(root: Path) -> dict[str, object]:
    """The umbrella commit (and dirt) from git, else the export manifest, else 'unknown' with the reason."""
    code, out, err = run(['git', '-C', str(root), 'rev-parse', 'HEAD'])
    if code == 0 and out.strip():
        _, status, _ = run(['git', '-C', str(root), 'status', '--porcelain'])
        return {'source': 'git', 'umbrella_commit': out.strip(), 'umbrella_dirty': bool(status.strip())}
    manifest = root / MANIFEST
    if manifest.is_file():
        raw = manifest.read_bytes()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as error:
            return {'source': 'manifest-unreadable', 'umbrella_commit': 'unknown', 'umbrella_dirty': False,
                    'error': str(error)}
        return {'source': 'export-manifest', 'umbrella_commit': data.get('umbrella', {}).get('sha', 'unknown'),
                'umbrella_dirty': False, 'manifest_sha256': hashlib.sha256(raw).hexdigest(),
                'gitlinks': data.get('gitlinks', {}), 'gateway': data.get('gateway'),
                'extra_files': data.get('extra_files', {})}
    return {'source': 'none', 'umbrella_commit': 'unknown', 'umbrella_dirty': False,
            'error': (err.strip() or 'not a git checkout') + f'; no {MANIFEST}'}


def container_facts(cid: str, keep: list[str]) -> dict[str, object]:
    code, out, err = run(['docker', 'inspect', cid])
    parsed = first_json(out)
    inspected = parsed[0] if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict) else None
    if inspected is None:
        return {'id': cid, 'error': err.strip() or f'docker inspect exited {code}'}
    config = inspected.get('Config') or {}
    host = inspected.get('HostConfig') or {}
    env = dict(e.split('=', 1) for e in config.get('Env') or [] if '=' in e)
    labels = config.get('Labels') or {}
    return {
        'id': cid,
        'name': (inspected.get('Name') or '').lstrip('/'),
        'image': config.get('Image'),
        'image_id': inspected.get('Image'),
        'built_from': {name: labels[name] for name in COMMIT_LABELS if name in labels},
        'cpus': (host.get('NanoCpus') or 0) / 1e9,
        'cpuset': host.get('CpusetCpus') or '',
        'memory_limit_bytes': host.get('Memory') or 0,
        'started_at': (inspected.get('State') or {}).get('StartedAt'),
        'env': {name: env[name] for name in keep if name in env},
    }


def build(args: argparse.Namespace) -> dict[str, object]:
    code, out, err = run(['docker', 'info', '--format', '{{json .}}'])
    info = first_json(out)
    docker = ({k: info.get(k) for k in ('ServerVersion', 'OperatingSystem', 'Architecture', 'KernelVersion',
                                         'NCPU', 'MemTotal', 'CgroupVersion', 'CgroupDriver')}
              if isinstance(info, dict) else {'error': err.strip() or f'docker info exited {code}'})
    knobs = {}
    for item in args.knob:
        name, sep, value = item.partition('=')
        if not sep or not name:
            raise SystemExit(f'error: --knob takes NAME=VALUE, got "{item}"')
        if value:
            knobs[name] = value
    containers = [container_facts(cid, args.env_keep) for cid in args.container]
    record: dict[str, object] = {
        'run_id': args.run_id,
        'recorded_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'host': host_facts(),
        'docker': docker,
        'containers': containers,
        'knobs': knobs,
    }
    # The rig's report.sh reads `engine` (the measured container) and the flat provenance keys.
    if containers:
        record['engine'] = containers[0]
    prov = provenance(Path(args.umbrella))
    record['umbrella_commit'] = prov['umbrella_commit']
    record['umbrella_dirty'] = prov['umbrella_dirty']
    record['provenance'] = prov
    if args.extra:
        record['extra'] = json.loads(Path(args.extra).read_text())
    return record


def write_once(path: Path, record: dict[str, object]) -> None:
    """Write to a temporary name, then link it into place: a partial or second write never replaces a record."""
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    with open(tmp, 'x') as fh:
        json.dump(record, fh, indent=2)
        fh.write('\n')
    try:
        os.link(tmp, path)
    finally:
        tmp.unlink()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--out', required=True, help='a new file, or - for the standard output')
    parser.add_argument('--run-id', required=True)
    parser.add_argument('--container', action='append', default=[])
    parser.add_argument('--knob', action='append', default=[])
    parser.add_argument('--env-keep', action='append', default=[])
    parser.add_argument('--umbrella', default=str(Path(__file__).resolve().parents[2]))
    parser.add_argument('--extra')
    args = parser.parse_args(argv)
    if args.out == '-':
        json.dump(build(args), sys.stdout, indent=2)
        print()
        return 0
    out = Path(args.out)
    if out.exists():
        print(f'error: {out} exists: a record is never overwritten', file=sys.stderr)
        return 3
    try:
        write_once(out, build(args))
    except FileExistsError:
        print(f'error: {out} appeared meanwhile: a record is never overwritten', file=sys.stderr)
        return 3
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
