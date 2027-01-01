"""Tests for igor.sh (`wfl igor`): which directories it audits, and what it runs there.

Each test copies igor.sh into a temporary umbrella with stub components: a composer.json that declares
igor-php (or not), and a `scripts/igor-pinned.sh` stub that answers the pinned version and passes or fails
the audit of the component it is run from. `vendor/bin/igor-php`, the bootstrapper that downloads what it
runs, leaves a file behind: no test may find it. igor.sh runs in --local mode. stdlib unittest; no network,
no Docker.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import os
import shutil
import signal
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

UMBRELLA = Path(__file__).resolve().parent.parent.parent
IGOR_VERSION = '0.11.0'
WITH_IGOR = '{"require-dev": {"igor-php/igor-php": "^0.11.0"}}\n'
WITHOUT_IGOR = '{"require-dev": {"phpunit/phpunit": "^12.5"}}\n'
# The auditor's two answers: the version banner (on stderr, as igor-php prints it), then the audit, which
# fails when the component holds a FAIL file. A REFUSED file stands for a release that did not check out, a SLOW
# file for an audit that takes two seconds; AUDITED is left where an audit ran.
IGOR_STUB = '''#!/bin/sh
if [ -f REFUSED ]; then echo "✗ not the pinned sum: nothing was run" >&2; exit 1; fi
if [ "$1" = --version ]; then echo "igor-php version $IGOR_VERSION" >&2; exit 0; fi
touch AUDITED
if [ -f SLOW ]; then sleep 2; fi
echo "auditor called with: $*"
if [ -f FAIL ]; then echo "KO (Dangerous State): 1"; exit 1; fi
echo "KO (Dangerous State): 0"
'''
BOOTSTRAPPER_STUB = '#!/bin/sh\ntouch BOOTSTRAPPER_RAN\necho "igor-php version $IGOR_VERSION" >&2\n'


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
        write(self.root / 'scripts/igor-pinned.sh', IGOR_STUB)

    def component(self, name: str, audited: bool = True, failing: bool = False) -> None:
        directory = self.root / name
        write(directory / 'composer.json', WITH_IGOR if audited else WITHOUT_IGOR)
        if audited:
            write(directory / 'vendor/bin/igor-php', BOOTSTRAPPER_STUB, executable=True)
        if failing:
            write(directory / 'FAIL', '')

    def igor(self, *args: str, mode: str = '--silent') -> subprocess.CompletedProcess[str]:
        env = {k: v for k, v in os.environ.items() if k not in ('IGOR_VERSION', 'WAFFLE_IN_CONTAINER')}
        return subprocess.run([str(self.root / 'igor.sh'), '--local', mode, *args], env=env,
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

    def test_extra_arguments_come_before_the_directory_where_igor_reads_them(self) -> None:
        self.component('cache')

        done = self.igor('--', '--output', 'json', mode='--verbose')

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('auditor called with: --output json .', done.stdout)

    def test_the_bootstrapper_is_never_run(self) -> None:
        self.component('cache')

        done = self.igor()

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertFalse((self.root / 'cache/BOOTSTRAPPER_RAN').exists())

    def test_a_release_that_does_not_check_out_fails_the_run_and_says_why(self) -> None:
        self.component('cache')
        write(self.root / 'cache/REFUSED', '')

        done = self.igor()

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('not the pinned sum: nothing was run', done.stdout)
        self.assertIn('failed: cache', done.stdout)

    def test_a_stop_signal_ends_the_run_and_removes_its_files(self) -> None:
        self.component('cache')
        self.component('routing')
        write(self.root / 'cache/SLOW', '')
        temporary = self.root / 'tmp'
        temporary.mkdir()
        env = {k: v for k, v in os.environ.items() if k not in ('IGOR_VERSION', 'WAFFLE_IN_CONTAINER')}

        run = subprocess.Popen([str(self.root / 'igor.sh'), '--local', '--silent'],
                               env={**env, 'TMPDIR': str(temporary)}, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True)
        started = time.monotonic()
        while not (self.root / 'cache/AUDITED').exists() and time.monotonic() - started < 20:
            time.sleep(0.05)
        run.terminate()
        output, _ = run.communicate(timeout=20)

        self.assertEqual(run.returncode, -signal.SIGTERM, output)
        self.assertFalse((self.root / 'routing/AUDITED').exists(), 'no other component is audited after the signal')
        self.assertEqual(list(temporary.iterdir()), [], 'its temporary files are gone')

    def test_directories_that_are_never_components_stay_skipped_under_academy(self) -> None:
        self.component('academy/vendor')

        done = self.igor()

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertNotIn('academy/vendor', done.stdout)


if __name__ == '__main__':
    unittest.main()
