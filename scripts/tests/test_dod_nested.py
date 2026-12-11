"""Tests for scripts/dod.sh (`wfl dod`): which names it gates, and where each gate runs.

Each test copies dod.sh and phpunit-verdict.sh into a temporary umbrella with stub collaborators: a
`scripts/list-components.sh`, and a `docker` on PATH that logs each call's working directory and command,
then answers every gate as clean. stdlib unittest; no network, no Docker.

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
LIST_STUB = '#!/bin/sh\nprintf "%s\\n" academy auth\n'
# `docker inspect` reports the container running. `docker exec` logs "<workdir> <command>", then answers
# each gate as clean: Mago and PHPUnit pass, coverage is 100 %, igor finds nothing, and there is no igor
# binary to version-check and no lock file to audit.
DOCKER_STUB = r'''#!/bin/sh
if [ "$1" = inspect ]; then echo running; exit 0; fi
shift
workdir=""
while [ $# -gt 0 ]; do
  case "$1" in
    -w) workdir="$2"; shift 2 ;;
    -e) shift 2 ;;
    -*) shift ;;
    *) break ;;
  esac
done
shift
echo "$workdir $*" >> "$DOCKER_LOG"
case "$*" in
  "composer mago") echo " INFO No issues found." ;;
  "composer tests") echo "OK (1 test, 1 assertion)" ;;
  "php scripts/coverage-percent.php "*) echo "100.00" ;;
  "composer igor") echo "KO (Dangerous State): 0" ;;
  "test -x vendor/bin/igor-php"|"test -f composer.lock") exit 1 ;;
esac
exit 0
'''


def write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if executable:
        path.chmod(0o755)


class DodNestedTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='dod-nested-'))
        self.addCleanup(shutil.rmtree, self.root)
        (self.root / 'scripts').mkdir()
        for script in ('dod.sh', 'phpunit-verdict.sh'):
            shutil.copy2(SCRIPTS / script, self.root / 'scripts' / script)
        write(self.root / 'scripts/list-components.sh', LIST_STUB, executable=True)
        write(self.root / '.igor-version', '0.11.0\n')
        write(self.root / 'bin/docker', DOCKER_STUB, executable=True)
        self.log = self.root / 'docker.log'

    def repository(self, name: str, composer: bool = True) -> None:
        if composer:
            write(self.root / name / 'composer.json', '{}\n')
        write(self.root / name / 'src/Example.php', '<?php\n')

    def dod(self, name: str) -> subprocess.CompletedProcess[str]:
        env = {k: v for k, v in os.environ.items() if k != 'IGOR_VERSION'}
        env['PATH'] = f'{self.root / "bin"}{os.pathsep}{env.get("PATH", "")}'
        env['DOCKER_LOG'] = str(self.log)
        return subprocess.run([str(self.root / 'scripts/dod.sh'), name], env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def calls(self) -> list[str]:
        return self.log.read_text().splitlines() if self.log.exists() else []

    def test_academy_sandbox_takes_the_full_gate_by_its_path(self) -> None:
        self.repository('academy/sandbox')

        done = self.dod('academy/sandbox')

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('Definition of Done — academy/sandbox', done.stdout)
        self.assertIn('DoD PASS — academy/sandbox', done.stdout)
        for gate in ('composer mago', 'composer tests', 'composer igor'):
            self.assertIn(f'/waffle-commons/academy/sandbox {gate}', self.calls())
        self.assertIn('/waffle-commons php scripts/coverage-percent.php academy/sandbox', self.calls())

    def test_a_listed_component_keeps_its_gate(self) -> None:
        self.repository('auth')

        done = self.dod('auth')

        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('DoD PASS — auth', done.stdout)
        self.assertIn('/waffle-commons/auth composer mago', self.calls())

    def test_academy_alone_names_where_its_gates_are(self) -> None:
        self.repository('academy/sandbox')

        done = self.dod('academy')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn("wfl dod academy/sandbox", done.stdout)
        self.assertIn("answer key ('composer verify' in academy/labs)", done.stdout)
        self.assertEqual(self.calls(), [])

    def test_the_labs_keep_their_own_gate(self) -> None:
        self.repository('academy/labs')

        done = self.dod('academy/labs')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn("gated by its answer key: run 'composer verify' in academy/labs", done.stdout)
        self.assertIn("'wfl academy:test' runs the students' suite", done.stdout)
        self.assertEqual(self.calls(), [])

    def test_a_folder_of_academy_without_composer_json_is_not_gated(self) -> None:
        self.repository('academy/docs', composer=False)

        done = self.dod('academy/docs')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('no composer.json', done.stdout)
        self.assertEqual(self.calls(), [])

    def test_other_nested_names_are_refused_before_anything_runs(self) -> None:
        self.repository('academy/sandbox')
        self.repository('auth')

        for name in ('auth/src', 'academy/../auth', 'academy/Sandbox', 'academy/sandbox/src', 'academy/',
                     'academy/missing'):
            with self.subTest(name=name):
                done = self.dod(name)

                self.assertEqual(done.returncode, 1, done.stdout)
                self.assertNotIn('DoD PASS', done.stdout)
                self.assertEqual(self.calls(), [])

    def test_a_nested_name_needs_academy_among_the_components(self) -> None:
        write(self.root / 'scripts/list-components.sh', '#!/bin/sh\necho auth\n', executable=True)
        self.repository('academy/sandbox')

        done = self.dod('academy/sandbox')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('unknown component', done.stdout)
        self.assertEqual(self.calls(), [])


if __name__ == '__main__':
    unittest.main()
