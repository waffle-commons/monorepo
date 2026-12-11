"""Tests for igor.sh's component discovery (`wfl igor`): which directories it audits.

Each test copies igor.sh into a temporary umbrella with stub components: a composer.json that declares
igor-php (or not), and a `vendor/bin/igor-php` stub that answers the pinned version and passes or fails
the audit. igor.sh runs in --local mode. stdlib unittest; no network, no Docker.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

UMBRELLA = Path(__file__).resolve().parent.parent.parent
IGOR_VERSION = '0.11.0'
WITH_IGOR = '{"require-dev": {"igor-php/igor-php": "^0.11.0"}}\n'
WITHOUT_IGOR = '{"require-dev": {"phpunit/phpunit": "^12.5"}}\n'
# The bootstrapper's two answers: the version banner (on stderr, as igor-php prints it), then the audit,
# which fails when the component holds a FAIL file.
IGOR_STUB = '''#!/bin/sh
if [ "$1" = --version ]; then echo "igor-php version $IGOR_VERSION" >&2; exit 0; fi
if [ -f FAIL ]; then echo "KO (Dangerous State): 1"; exit 1; fi
echo "KO (Dangerous State): 0"
'''


def write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if executable:
        path.chmod(0o755)


class IgorDiscoveryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='igor-discovery-'))
        self.addCleanup(shutil.rmtree, self.root)
        shutil.copy2(UMBRELLA / 'igor.sh', self.root / 'igor.sh')
        write(self.root / '.igor-version', IGOR_VERSION + '\n')

    def component(self, name: str, audited: bool = True, failing: bool = False) -> None:
        directory = self.root / name
        write(directory / 'composer.json', WITH_IGOR if audited else WITHOUT_IGOR)
        if audited:
            write(directory / 'vendor/bin/igor-php', IGOR_STUB, executable=True)
        if failing:
            write(directory / 'FAIL', '')

    def igor(self, *args: str) -> subprocess.CompletedProcess[str]:
        env = {k: v for k, v in os.environ.items() if k not in ('IGOR_VERSION', 'WAFFLE_IN_CONTAINER')}
        return subprocess.run([str(self.root / 'igor.sh'), '--local', '--silent', *args], env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def test_academy_nested_repositories_are_audited_by_their_path(self) -> None:
        self.component('cache')
        self.component('academy/sandbox')
        self.component('academy/labs', audited=False)

        done = self.igor()

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('Audited: 2', done.stdout)
        self.assertRegex(done.stdout, r'\[OK\]\s+academy/sandbox')
        self.assertRegex(done.stdout, r'\[OK\]\s+cache')
        self.assertNotIn('academy/labs', done.stdout)

    def test_a_nested_repository_can_be_selected_alone(self) -> None:
        self.component('cache')
        self.component('academy/sandbox')

        done = self.igor('-c', 'academy/sandbox')

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('Audited: 1', done.stdout)
        self.assertNotRegex(done.stdout, r'\[OK\]\s+cache')

    def test_a_failing_nested_audit_fails_the_run(self) -> None:
        self.component('cache')
        self.component('academy/sandbox', failing=True)

        done = self.igor()

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('failed: academy/sandbox', done.stdout)

    def test_directories_that_are_never_components_stay_skipped_under_academy(self) -> None:
        self.component('academy/vendor')

        done = self.igor()

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertNotIn('academy/vendor', done.stdout)


if __name__ == '__main__':
    unittest.main()
