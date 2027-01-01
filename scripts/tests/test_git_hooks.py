"""Tests for the git hooks (scripts/install-git-hooks.sh, scripts/hooks/): a commit or a push inside a submodule is
gated on that submodule's own PHP changes, in both git-dir layouts (a `.git` file pointing into the umbrella's
`.git/modules/`, and an in-tree `.git` directory, as auth, async, telemetry and telemetry-otel have).
stdlib unittest, local repositories, a stub `docker` on PATH; no network, no Docker.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent
# No user or system config (no hooksPath, no signing), and the file protocol allowed for local submodule URLs.
# Variables a calling hook may have exported (GIT_DIR, GIT_INDEX_FILE...) must not leak into these repositories.
GIT_ENV = {**{k: v for k, v in os.environ.items() if not k.startswith('GIT_')},
           'GIT_AUTHOR_NAME': 'Test', 'GIT_AUTHOR_EMAIL': 't@example.invalid',
           'GIT_COMMITTER_NAME': 'Test', 'GIT_COMMITTER_EMAIL': 't@example.invalid',
           'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_COUNT': '1',
           'GIT_CONFIG_KEY_0': 'protocol.file.allow', 'GIT_CONFIG_VALUE_0': 'always'}
COMPOSER_JSON = '{\n    "scripts": {\n        "mago": "mago",\n        "tests": "phpunit"\n    }\n}\n'
DOCKER_STUB = '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$DOCKER_LOG"\n[ "$1" = inspect ] && echo running\nexit 0\n'
LAYOUTS = ('gitfile', 'intree')


def run(args: list[str], env: dict[str, str]) -> str:
    done = subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if done.returncode != 0:
        raise AssertionError(f'{" ".join(args)} exited {done.returncode}:\n{done.stdout}')
    return done.stdout


def git(cwd: Path, *args: str) -> str:
    return run(['git', '-C', str(cwd), *args], GIT_ENV).strip()


def component(path: Path) -> None:
    (path / 'src').mkdir(parents=True)
    (path / 'composer.json').write_text(COMPOSER_JSON)
    (path / 'src' / 'Example.php').write_text('<?php\n\ndeclare(strict_types=1);\n')
    git(path, 'init', '-q', '-b', 'main')
    git(path, 'add', '-A')
    git(path, 'commit', '-q', '-m', 'component')


class SubmoduleHooksTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.umbrella = umbrella = root / 'umbrella'
        (umbrella / 'scripts' / 'hooks').mkdir(parents=True)
        git(umbrella, 'init', '-q', '-b', 'main')
        shutil.copy2(SCRIPTS / 'install-git-hooks.sh', umbrella / 'scripts')
        for hook in ('pre-commit-mago.sh', 'pre-push-sanity.sh'):
            shutil.copy2(SCRIPTS / 'hooks' / hook, umbrella / 'scripts' / 'hooks')

        # gitfile: cloned by `submodule add`, so its git directory lives in the umbrella's .git/modules.
        seed, remote = root / 'seed', root / 'remotes' / 'gitfile.git'
        component(seed)
        git(root, 'init', '-q', '--bare', '-b', 'main', str(remote))
        git(seed, 'push', '-q', str(remote), 'main')
        git(umbrella, 'submodule', 'add', '-q', str(remote), 'gitfile')

        # intree: a repository already at its path is added in place and keeps its own .git directory.
        intree, remote = umbrella / 'intree', root / 'remotes' / 'intree.git'
        component(intree)
        git(root, 'init', '-q', '--bare', '-b', 'main', str(remote))
        git(intree, 'remote', 'add', 'origin', str(remote))
        git(intree, 'push', '-q', '-u', 'origin', 'main')
        git(umbrella, 'submodule', 'add', '-q', str(remote), 'intree')
        git(umbrella, 'commit', '-q', '-m', 'components')
        assert (umbrella / 'gitfile' / '.git').is_file() and (intree / '.git').is_dir()

        stub = root / 'bin'
        stub.mkdir()
        (stub / 'docker').write_text(DOCKER_STUB)
        (stub / 'docker').chmod(0o755)
        self.log = root / 'docker.log'
        self.env = {**GIT_ENV, 'PATH': f'{stub}{os.pathsep}{os.environ["PATH"]}', 'DOCKER_LOG': str(self.log)}
        run(['bash', str(umbrella / 'scripts' / 'install-git-hooks.sh')], self.env)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def docker_calls(self) -> str:
        return self.log.read_text() if self.log.exists() else ''

    def commit_php(self, sub: str) -> str:
        path = self.umbrella / sub
        (path / 'src' / 'Example.php').write_text('<?php\n\ndeclare(strict_types=1);\n\n// changed\n')
        git(path, 'add', 'src/Example.php')
        return run(['git', '-C', str(path), 'commit', '-m', 'change'], self.env)

    def test_pre_commit_checks_the_submodules_staged_php(self) -> None:
        for sub in LAYOUTS:
            with self.subTest(layout=sub):
                out = self.commit_php(sub)
                self.assertNotIn('no staged PHP files', out)
                self.assertIn(f'exec -w /waffle-commons/{sub} waffle-dev bash /waffle-commons/scripts/mago-pinned.sh fmt --check', self.docker_calls())

    def test_pre_push_gates_the_submodules_php_changes(self) -> None:
        for sub in LAYOUTS:
            with self.subTest(layout=sub):
                path = self.umbrella / sub
                git(path, 'checkout', '-q', '-b', 'feature')
                self.commit_php(sub)
                out = run(['git', '-C', str(path), 'push', '-q', '-u', 'origin', 'feature'], self.env)
                self.assertNotIn('no PHP changes', out)
                calls = self.docker_calls()
                self.assertIn(f'exec -w /waffle-commons/{sub} waffle-dev composer mago', calls)
                self.assertIn(f'exec -w /waffle-commons/{sub} waffle-dev composer tests', calls)


if __name__ == '__main__':
    unittest.main()
