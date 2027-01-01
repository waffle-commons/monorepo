"""Tests for scripts/php-floor.py (`wfl php:floor`): one command moves the PHP release every repository requires.

Each test runs a copy of the script in a temporary umbrella: two libraries and one template application, each a git
repository, and a `docker` stub on PATH that plays `composer update --lock` (it writes the lock's hash, and moves a
package when told to). stdlib unittest; no Docker, no network.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / 'php-floor.py'
WORKFLOW = """\
      # composer.json requires php ^8.5.13: stop here, before anything installs, when
      # setup-php resolves an older 8.5 release.
      - name: Assert the PHP floor
        run: |
          php -r 'exit(PHP_VERSION_ID >= 80513 ? 0 : 1);' \\
            || { echo "::error::PHP 8.5.13 or later is required"; exit 1; }
"""
# `docker exec -w /waffle-commons/<repo> waffle-dev composer update --lock …`
DOCKER_STUB = '''#!/usr/bin/env python3
import json, os, pathlib, sys
root = pathlib.Path(os.environ['STUB_ROOT'])
repository = sys.argv[sys.argv.index('-w') + 1].removeprefix('/waffle-commons/')
with (root / 'docker.log').open('a') as log:
    log.write(' '.join(sys.argv[1:]) + '\\n')
lock = root / repository / 'composer.lock'
data = json.loads(lock.read_text())
data['content-hash'] = 'fresh'
if repository == os.environ.get('STUB_MOVES'):
    data['packages'][0]['version'] = '9.9.9'
lock.write_text(json.dumps(data))
'''


class PhpFloorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='php-floor-')).resolve()
        self.addCleanup(shutil.rmtree, self.root)
        self.write('scripts/php-floor.py', SCRIPT.read_text())
        self.write('scripts/list-components.sh', '#!/bin/sh\necho cache component-template skeleton documentation\n', 0o755)
        self.write('bin/docker', DOCKER_STUB, 0o755)
        self.write('.php-floor', '8.5.13\n')
        self.write('.github/workflows/umbrella-ci.yml', WORKFLOW + WORKFLOW)
        self.write('documentation/how-to/install.md', 'PHP 8.5.13 or later.\n')
        for name in ('cache', 'component-template', 'skeleton'):
            self.write(f'{name}/composer.json', '{\n    "require": {\n        "php": "^8.5.13",\n        "psr/log": "^3.0"\n    }\n}\n')
        self.write('cache/.github/workflows/main.yml', WORKFLOW)
        self.write('cache/README.md', 'Needs PHP 8.5.13.\n')
        self.write('cache/CHANGELOG.md', '- PHP `^8.5.13`.\n')
        self.lock = json.dumps({'content-hash': 'old', 'packages': [{'name': 'psr/log', 'version': '3.0.2'}], 'packages-dev': []})
        self.write('cache/composer.lock', self.lock)
        self.write('skeleton/.gitignore', 'composer.lock\n')
        self.write('skeleton/composer.lock', self.lock)
        for name in ('.', 'cache', 'component-template', 'skeleton', 'documentation'):
            subprocess.run(['git', 'init', '-q', str(self.root / name)], check=True)
            subprocess.run(['git', '-C', str(self.root / name), 'add', '-A'], check=True, capture_output=True)

    def write(self, name: str, text: str, mode: int = 0o644) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        path.chmod(mode)

    def text(self, name: str) -> str:
        return (self.root / name).read_text()

    def floor(self, *args: str, **extra: str) -> subprocess.CompletedProcess[str]:
        env = os.environ | {'PATH': f'{self.root / "bin"}{os.pathsep}{os.environ["PATH"]}', 'STUB_ROOT': str(self.root)} | extra
        return subprocess.run(['python3', '-I', str(self.root / 'scripts/php-floor.py'), *args],
                              env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def test_it_moves_every_manifest_every_assertion_and_each_locks_hash(self) -> None:
        done = self.floor('8.5.14')

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.text('.php-floor'), '8.5.14\n')
        for name in ('cache', 'component-template', 'skeleton'):
            self.assertIn('"php": "^8.5.14"', self.text(f'{name}/composer.json'))
        for name in ('.github/workflows/umbrella-ci.yml', 'cache/.github/workflows/main.yml'):
            self.assertNotIn('8.5.13', self.text(name))
            self.assertNotIn('80513', self.text(name))
            self.assertIn('PHP_VERSION_ID >= 80514', self.text(name))
        self.assertEqual(json.loads(self.text('cache/composer.lock'))['content-hash'], 'fresh')
        self.assertEqual(self.text('docker.log').splitlines(), [
            'exec -w /waffle-commons/cache waffle-dev composer update --lock --no-interaction --no-progress --no-scripts'])

    def test_it_lists_the_prose_that_still_names_the_old_release_but_no_history(self) -> None:
        done = self.floor('8.5.14')

        self.assertIn('documentation/how-to/install.md:1: PHP 8.5.13 or later.', done.stdout)
        self.assertIn('cache/README.md:1: Needs PHP 8.5.13.', done.stdout)
        self.assertNotIn('CHANGELOG', done.stdout)

    def test_a_lock_whose_packages_would_move_is_put_back_and_reported(self) -> None:
        done = self.floor('8.5.14', STUB_MOVES='cache')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertEqual(self.text('cache/composer.lock'), self.lock)
        self.assertIn('psr/log', done.stdout)

    def test_a_lock_that_git_ignores_is_left_alone(self) -> None:
        self.assertEqual(self.floor('8.5.14').returncode, 0)

        self.assertEqual(self.text('skeleton/composer.lock'), self.lock)
        self.assertNotIn('skeleton', self.text('docker.log'))

    def test_it_never_goes_back_and_takes_only_a_release(self) -> None:
        for bad in ('8.5.13', '8.5.12', '8.5', 'latest'):
            self.assertEqual(self.floor(bad).returncode, 2, bad)
        self.assertEqual(self.text('.php-floor'), '8.5.13\n')
        self.assertFalse((self.root / 'docker.log').exists())


if __name__ == '__main__':
    unittest.main()
