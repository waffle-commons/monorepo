"""Tests for bench/scripts/clean-export.py (plan 4.2, D4): the build context of every image that leaves the laptop.

  * export: the recorded commit set and nothing else. Nested gitlinks come at their recorded SHAs; ignored,
    untracked and uncommitted files stay out; every `.env*` file is dropped and listed. `--only` limits the
    gitlinks, `--extra` copies a named untracked file with its hash, and the gateway goes to its own folder.
    An existing output, an output inside the umbrella or a tracked forbidden path is refused, and nothing is
    left behind;
  * the forbidden-path checks, on a folder and on an image's file list.

stdlib unittest, throwaway git repositories (the global and system git configuration ignored); no Docker,
no network. Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parent.parent / 'scripts' / 'clean-export.py'


def load_module():
    spec = importlib.util.spec_from_file_location('clean_export', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


clean_export = load_module()

GIT_ENV = {'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_AUTHOR_NAME': 'test',
           'GIT_AUTHOR_EMAIL': 'test@example.invalid', 'GIT_COMMITTER_NAME': 'test',
           'GIT_COMMITTER_EMAIL': 'test@example.invalid'}


def git(repo: Path, *args: str) -> str:
    return subprocess.run(['git', '-C', str(repo), '-c', 'core.hooksPath=' + os.devnull, *args], check=True,
                          capture_output=True, text=True).stdout.strip()


def repo(path: Path, files: dict[str, str]) -> str:
    """A repository at path whose one commit holds files; its SHA. The folder may already hold a nested one."""
    path.mkdir(parents=True, exist_ok=True)
    git(path, 'init', '-q', '-b', 'main')
    for name, text in files.items():
        (path / name).parent.mkdir(parents=True, exist_ok=True)
        (path / name).write_text(text, encoding='utf-8')
        git(path, 'add', '--', name)
    git(path, 'commit', '-q', '-m', 'fixture')
    return git(path, 'rev-parse', 'HEAD')


def link(parent: Path, path: str, sha: str) -> None:
    git(parent, 'update-index', '--add', '--cacheinfo', f'160000,{sha},{path}')


class ExportTest(unittest.TestCase):
    def setUp(self) -> None:
        patcher = mock.patch.dict(os.environ, GIT_ENV)
        patcher.start()
        self.addCleanup(patcher.stop)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.umbrella = self.tmp / 'umbrella'
        self.inner_sha = repo(self.umbrella / 'sub' / 'inner', {'i.txt': 'inner\n'})
        self.sub_sha = repo(self.umbrella / 'sub', {'s.txt': 'sub\n', '.env.dist': 'A=1\n'})
        link(self.umbrella / 'sub', 'inner', self.inner_sha)
        git(self.umbrella / 'sub', 'commit', '-q', '-m', 'inner')
        self.sub_sha = git(self.umbrella / 'sub', 'rev-parse', 'HEAD')
        self.umbrella_sha = self.umbrella_commit({'README.md': 'v1\n', '.gitignore': 'ignored.txt\n',
                                                  '.env.example': 'APP_KEY=\n', 'docs/.env': 'X=1\n',
                                                  'bench/a.txt': 'a\n'})
        (self.umbrella / 'ignored.txt').write_text('ignored\n', encoding='utf-8')
        (self.umbrella / 'untracked.txt').write_text('untracked\n', encoding='utf-8')
        self.out = self.tmp / 'out'

    def umbrella_commit(self, files: dict[str, str]) -> str:
        """The umbrella's first commit: files plus the sub gitlink (sub/ holds a repository of its own)."""
        self.umbrella.mkdir(exist_ok=True)
        git(self.umbrella, 'init', '-q', '-b', 'main')
        for name, text in files.items():
            (self.umbrella / name).parent.mkdir(parents=True, exist_ok=True)
            (self.umbrella / name).write_text(text, encoding='utf-8')
            git(self.umbrella, 'add', '--', name)
        link(self.umbrella, 'sub', self.sub_sha)
        git(self.umbrella, 'commit', '-q', '-m', 'umbrella')
        return git(self.umbrella, 'rev-parse', 'HEAD')

    def run_cli(self, *args: str) -> tuple[int, str]:
        err = io.StringIO()
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            code = clean_export.main(list(args))
        return code, err.getvalue()

    def export(self, *extra: str) -> tuple[int, str]:
        return self.run_cli('export', '--out', str(self.out), '--umbrella', str(self.umbrella), *extra)

    def manifest(self, folder: Path) -> dict:
        return json.loads((folder / clean_export.MANIFEST).read_text(encoding='utf-8'))

    def leftovers(self) -> list[str]:
        return sorted(p.name for p in self.tmp.iterdir() if p.name.startswith('.'))

    def test_the_export_is_the_recorded_commit_set_and_nothing_else(self) -> None:
        (self.umbrella / 'README.md').write_text('v2, not committed\n', encoding='utf-8')
        self.assertEqual(self.export()[0], 0)
        self.assertEqual((self.out / 'README.md').read_text(encoding='utf-8'), 'v1\n')
        for present in ('bench/a.txt', 'sub/s.txt', 'sub/inner/i.txt'):
            self.assertTrue((self.out / present).is_file(), present)
        for absent in ('ignored.txt', 'untracked.txt', '.env.example', 'docs/.env', 'sub/.env.dist', 'sub/.git'):
            self.assertFalse((self.out / absent).exists(), absent)
        manifest = self.manifest(self.out)
        self.assertEqual(manifest['umbrella'], {'sha': self.umbrella_sha, 'requested': 'HEAD'})
        self.assertEqual(manifest['gitlinks'], {'sub': self.sub_sha, 'sub/inner': self.inner_sha})
        self.assertEqual(manifest['dropped'], ['.env.example', 'docs/.env', 'sub/.env.dist'])
        self.assertEqual((manifest['role'], manifest['check']['result'], manifest['gateway']), ('umbrella', 'clean', None))

    def test_only_limits_the_gitlinks_and_keeps_the_folders_that_hold_them(self) -> None:
        self.assertEqual(self.export('--only', 'sub/inner')[0], 0)
        self.assertEqual(self.manifest(self.out)['gitlinks'], {'sub': self.sub_sha, 'sub/inner': self.inner_sha})

    def test_a_gitlink_left_out_brings_none_of_its_files(self) -> None:
        self.assertEqual(self.export('--only', 'elsewhere')[0], 0)
        self.assertEqual(self.manifest(self.out)['gitlinks'], {})
        self.assertFalse((self.out / 'sub' / 's.txt').exists())

    def test_an_existing_output_is_never_overwritten(self) -> None:
        self.out.mkdir()
        self.assertEqual(self.export()[0], 3)
        self.assertEqual(list(self.out.iterdir()), [])

    def test_an_output_inside_the_umbrella_is_refused(self) -> None:
        code, err = self.run_cli('export', '--out', str(self.umbrella / 'export'), '--umbrella', str(self.umbrella))
        self.assertEqual(code, 2)
        self.assertIn('inside the umbrella', err)

    def test_a_tracked_forbidden_path_fails_and_leaves_nothing(self) -> None:
        (self.umbrella / 'tmp').mkdir()
        (self.umbrella / 'tmp' / 'x.txt').write_text('x\n', encoding='utf-8')
        git(self.umbrella, 'add', '--', 'tmp/x.txt')
        git(self.umbrella, 'commit', '-q', '-m', 'tracked tmp')
        code, err = self.export()
        self.assertEqual(code, 1)
        self.assertIn('tmp/ (tmp/)', err)
        self.assertFalse(self.out.exists())
        self.assertEqual(self.leftovers(), [])

    def test_a_gitlink_that_is_not_checked_out_is_an_error(self) -> None:
        link(self.umbrella, 'missing', self.inner_sha)
        git(self.umbrella, 'commit', '-q', '-m', 'a gitlink with no checkout')
        code, err = self.export()
        self.assertEqual(code, 2)
        self.assertIn('missing: the gitlink is not checked out here', err)
        self.assertFalse(self.out.exists())

    def test_git_may_write_its_padding_after_the_end_marker(self) -> None:
        stub = self.tmp / 'bin' / 'git'
        stub.parent.mkdir()
        stub.write_text(f"""#!{sys.executable}
import subprocess, sys, time
out = sys.stdout.buffer
out.write(subprocess.run([{shutil.which('git')!r}, *sys.argv[1:]], stdout=subprocess.PIPE, check=True).stdout)
out.flush()
time.sleep(0.3)
out.write(bytes(10240))
""", encoding='utf-8')
        stub.chmod(0o755)
        with mock.patch.dict(os.environ, {'PATH': f'{stub.parent}{os.pathsep}{os.environ["PATH"]}'}):
            clean_export.unpack(self.umbrella / 'sub' / 'inner', self.inner_sha, self.tmp / 'unpacked')
        self.assertEqual('inner\n', (self.tmp / 'unpacked' / 'i.txt').read_text(encoding='utf-8'))

    def test_an_extra_file_is_copied_with_its_hash(self) -> None:
        (self.umbrella / 'bench' / 'extra.json').write_text('{}\n', encoding='utf-8')
        self.assertEqual(self.export('--extra', 'bench/extra.json')[0], 0)
        record = self.manifest(self.out)['extra_files']['bench/extra.json']
        self.assertEqual(record['sha256'], hashlib.sha256(b'{}\n').hexdigest())
        self.assertEqual((record['bytes'], record['source']), (3, 'working tree'))

    def test_an_extra_outside_the_umbrella_or_on_a_forbidden_path_is_refused(self) -> None:
        (self.umbrella / '.env.local').write_text('SECRET=1\n', encoding='utf-8')
        (self.umbrella / 'tmp').mkdir()
        (self.umbrella / 'tmp' / 'x.txt').write_text('x\n', encoding='utf-8')
        for n, extra in enumerate(('../outside.txt', '/etc/hosts', '.env.local', 'tmp/x.txt', 'untracked-missing.txt')):
            code, _ = self.run_cli('export', '--out', str(self.tmp / f'out-{n}'),
                                   '--umbrella', str(self.umbrella), '--extra', extra)
            self.assertEqual(code, 2, extra)
        self.assertEqual(self.leftovers(), [])

    def test_the_gateway_goes_to_its_own_folder(self) -> None:
        gateway_sha = repo(self.tmp / 'gateway', {'g.txt': 'g\n', '.env': 'TOKEN=x\n'})
        gateway_out = self.tmp / 'gateway-out'
        self.assertEqual(self.export('--gateway', str(self.tmp / 'gateway'), '--gateway-commit', 'HEAD',
                                     '--gateway-out', str(gateway_out))[0], 0)
        self.assertTrue((gateway_out / 'g.txt').is_file())
        self.assertFalse((gateway_out / '.env').exists())
        self.assertFalse((self.out / 'g.txt').exists())
        gateway = self.manifest(gateway_out)
        self.assertEqual(gateway['role'], 'gateway')
        self.assertEqual(gateway['gateway']['sha'], gateway_sha)
        self.assertEqual(self.manifest(self.out)['gateway']['dropped'], ['.env'])

    def test_a_gateway_output_inside_the_umbrella_export_is_refused(self) -> None:
        repo(self.tmp / 'gateway', {'g.txt': 'g\n'})
        code, _ = self.export('--gateway', str(self.tmp / 'gateway'), '--gateway-commit', 'HEAD',
                              '--gateway-out', str(self.out / 'gateway'))
        self.assertEqual(code, 2)
        self.assertFalse(self.out.exists())


class ForbiddenPathTest(unittest.TestCase):
    def test_a_folder_reports_each_forbidden_path_once(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            for rel in ('.scratch/x', 'project_system/Audits/a.md', 'contributions/g/x', 'tmp/x', 'app/tmp/ok',
                        'app/vendor/autoload.php', 'app/.git', 'app/.env.example', 'keys/release.jks', 'app/ok.php'):
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_text('x', encoding='utf-8')
            self.assertEqual(sorted(clean_export.tree_findings(root)), [
                '.scratch/ (.scratch/)',
                'app/.env.example (**/.env*)',
                'app/.git (**/.git)',
                'app/vendor/ (**/vendor/)',
                'contributions/ (contributions/)',
                'keys/release.jks (*.jks)',
                'project_system/Audits/ (project_system/Audits/)',
                'tmp/ (tmp/)',
            ])

    def test_an_image_keeps_its_app_roots_own_vendor_and_honours_the_allow_list(self) -> None:
        paths = ['app/vendor/autoload.php', 'app/vendor/pkg/vendor/x.php', 'app/src/vendor/x.php', 'app/tmp/cache',
                 'usr/share/vendor/x', 'app/.env', 'opt/.git/config', 'app/config/release.jks',
                 'app/var/.scratch/x', 'app/vendor/pkg/.env.dist']
        self.assertEqual(clean_export.image_findings(paths, ['/app'], ['/app/vendor/pkg/.env.dist']), [
            '/app/.env (**/.env*)',
            '/app/config/release.jks (*.jks)',
            "/app/src/vendor/x.php (**/vendor/ (not the app root's own))",
            '/app/tmp/cache (tmp/ under an app root)',
            '/app/var/.scratch/x (.scratch/)',
            '/opt/.git/config (**/.git)',
        ])


if __name__ == '__main__':
    unittest.main()
