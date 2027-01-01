"""Tests for bench/scripts/workspace-image.sh: the measured image comes from the recorded commits, and from nothing else.

  * the build context holds the workspace and the packages its committed composer.json names, never another submodule;
  * an uncommitted change stays out, and a workspace checked out elsewhere than the recorded commit is said;
  * the image carries both commits as labels and is checked after its build: a forbidden path fails the script;
  * an existing folder is refused before anything is built.

stdlib unittest, throwaway git repositories, a stub docker on PATH; no Docker, no network.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent / 'scripts'
GIT_ENV = {'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_AUTHOR_NAME': 'test',
           'GIT_AUTHOR_EMAIL': 'test@example.invalid', 'GIT_COMMITTER_NAME': 'test',
           'GIT_COMMITTER_EMAIL': 'test@example.invalid'}

# `docker build` keeps the list of its context's files; `docker export` answers with an archive of one file.
DOCKER_STUB = r'''#!/usr/bin/env python3
import io, json, os, sys, tarfile
from pathlib import Path

state = Path(os.environ['STUB_STATE'])
argv = sys.argv[1:]
with (state / 'calls.jsonl').open('a') as log:
    log.write(json.dumps(argv) + '\n')
if argv[0] == 'build':
    context = Path(argv[-1])
    (state / 'context.json').write_text(json.dumps(sorted(
        str(p.relative_to(context)) for p in context.rglob('*') if p.is_file())))
    (state / 'app.txt').write_text((context / 'workspace' / 'app.txt').read_text())
elif argv[:2] == ['image', 'inspect']:
    print(json.dumps([{'Id': 'sha256:feed', 'RepoTags': [argv[2]], 'Architecture': 'amd64'}]))
elif argv[0] == 'create':
    print('cid')
elif argv[0] == 'export':
    with tarfile.open(fileobj=sys.stdout.buffer, mode='w|') as archive:
        entry = tarfile.TarInfo(os.environ.get('STUB_IMAGE_FILE', 'app/public/index.php'))
        archive.addfile(entry, io.BytesIO(b''))
'''


def git(repo: Path, *args: str) -> str:
    return subprocess.run(['git', '-C', str(repo), '-c', 'core.hooksPath=' + os.devnull, *args], check=True,
                          capture_output=True, text=True, env={**os.environ, **GIT_ENV}).stdout.strip()


def commit(repo: Path, files: dict[str, str]) -> str:
    for name, text in files.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(text, encoding='utf-8')
        git(repo, 'add', '--', name)
    git(repo, 'commit', '-q', '-m', 'fixture')
    return git(repo, 'rev-parse', 'HEAD')


class WorkspaceImageTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name).resolve()
        self.umbrella = self.tmp / 'umbrella'
        composer = {'repositories': [{'type': 'path', 'url': '../contracts'}, {'type': 'path', 'url': '../utils/'},
                                     {'type': 'composer', 'url': 'https://repo.example.invalid'}]}
        self.shas = {}
        for name in ('workspace', 'contracts', 'utils', 'academy'):
            (self.umbrella / name).mkdir(parents=True)
            git(self.umbrella / name, 'init', '-q', '-b', 'main')
            self.shas[name] = commit(self.umbrella / name, {
                'composer.json': json.dumps(composer), 'docker/prod/Dockerfile': 'FROM scratch\n', 'app.txt': 'v1\n',
            } if name == 'workspace' else {f'{name}.txt': f'{name}\n'})
        git(self.umbrella, 'init', '-q', '-b', 'main')
        for name, sha in self.shas.items():
            git(self.umbrella, 'update-index', '--add', '--cacheinfo', f'160000,{sha},{name}')
        self.sha = commit(self.umbrella, {'README.md': 'umbrella\n'})
        (self.umbrella / 'bench' / 'scripts').mkdir(parents=True)
        shutil.copy(SCRIPTS / 'clean-export.py', self.umbrella / 'bench' / 'scripts')
        (self.tmp / 'bin').mkdir()
        (self.tmp / 'bin' / 'docker').write_text(DOCKER_STUB)
        (self.tmp / 'bin' / 'docker').chmod(0o755)
        self.out = self.tmp / 'export'

    def build(self, *arguments: str, **extra: str) -> subprocess.CompletedProcess:
        env = {**os.environ, **GIT_ENV, 'WAFFLE_UMBRELLA': str(self.umbrella), 'STUB_STATE': str(self.tmp),
               'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', **extra}
        return subprocess.run(['bash', str(SCRIPTS / 'workspace-image.sh'), *arguments], capture_output=True, text=True,
                              env=env, timeout=60)

    def calls(self, verb: str) -> list[list[str]]:
        log = self.tmp / 'calls.jsonl'
        lines = log.read_text().splitlines() if log.exists() else []
        return [call for call in map(json.loads, lines) if call[0] == verb]

    def test_the_context_is_the_workspace_and_its_packages_at_the_recorded_commits(self) -> None:
        (self.umbrella / 'workspace' / 'app.txt').write_text('v2, not committed\n')
        done = self.build(str(self.out))
        self.assertEqual(0, done.returncode, done.stderr)
        context = json.loads((self.tmp / 'context.json').read_text())
        for present in ('workspace/composer.json', 'contracts/contracts.txt', 'utils/utils.txt'):
            self.assertIn(present, context)
        self.assertEqual([], [path for path in context if path.startswith('academy/')])
        self.assertEqual('v1\n', (self.tmp / 'app.txt').read_text())

        build = self.calls('build')[0]
        self.assertIn(f'io.waffle-commons.umbrella={self.sha}', build)
        self.assertIn(f'org.opencontainers.image.revision={self.shas["workspace"]}', build)
        self.assertEqual('waffle-workspace:prod', build[build.index('-t') + 1])
        record = json.loads((self.out / 'image-check.json').read_text())
        self.assertEqual(('sha256:feed', 'clean'), (record['id'], record['result']))
        self.assertNotIn('warning', done.stderr)

    def test_a_workspace_elsewhere_than_the_recorded_commit_is_said_and_left_out(self) -> None:
        commit(self.umbrella / 'workspace', {'app.txt': 'v3, committed there only\n'})
        done = self.build(str(self.out), 'waffle-workspace:trial')
        self.assertEqual(0, done.returncode, done.stderr)
        self.assertIn('warning: the workspace is not at the commit the umbrella records', done.stderr)
        self.assertEqual('v1\n', (self.tmp / 'app.txt').read_text())
        self.assertIn('waffle-workspace:trial', self.calls('build')[0])

    def test_a_forbidden_path_in_the_image_fails_the_script(self) -> None:
        done = self.build(str(self.out), STUB_IMAGE_FILE='app/.env')
        self.assertNotEqual(0, done.returncode)
        self.assertIn('/app/.env', done.stdout)

    def test_an_existing_folder_or_no_folder_builds_nothing(self) -> None:
        self.out.mkdir()
        self.assertNotEqual(0, self.build(str(self.out)).returncode)
        self.assertNotEqual(0, self.build().returncode)
        self.assertEqual([], self.calls('build'))


if __name__ == '__main__':
    unittest.main()
