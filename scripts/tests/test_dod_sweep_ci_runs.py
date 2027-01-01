"""Tests for scripts/dod-sweep.sh (`wfl dod:sweep`) and scripts/ci-runs.sh (`wfl ci:runs`).

Each test copies the script into a temporary umbrella with stub collaborators: a `scripts/dod.sh` and a
`scripts/list-components.sh` for the sweep; local git repositories and a `gh` on PATH for the CI report.
stdlib unittest; no network, no Docker.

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
GIT_ENV = {**{k: v for k, v in os.environ.items() if not k.startswith('GIT_')},
           'GIT_AUTHOR_NAME': 'Test', 'GIT_AUTHOR_EMAIL': 't@example.invalid',
           'GIT_COMMITTER_NAME': 'Test', 'GIT_COMMITTER_EMAIL': 't@example.invalid',
           'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_NOSYSTEM': '1'}
DOD_STUB = '#!/bin/sh\nif [ "$1" = good ]; then echo "✓ DoD PASS — $1"; exit 0; fi\necho "✗ DoD FAIL — $1"; exit 1\n'
LIST_STUB = '#!/bin/sh\nprintf "%s\\n" good bad component-template no-composer\n'
# Answers the three gh calls ci-runs.sh makes: the run list, a failed run's jobs, a failed run's log.
GH_STUB = r'''#!/bin/sh
case "$1 $2" in
  "run list")
    case "$*" in
      *acme/lib*) printf '[{"databaseId":7,"headSha":"%s","status":"completed","conclusion":"failure","workflowName":"CI","event":"pull_request"},{"databaseId":6,"headSha":"0ld","status":"completed","conclusion":"success","workflowName":"CI","event":"pull_request"}]' "$LIB_HEAD" ;;
      *acme/monorepo*) printf '[{"databaseId":8,"headSha":"%s","status":"completed","conclusion":"success","workflowName":"umbrella-ci","event":"pull_request"}]' "$UMB_HEAD" ;;
      *) printf '[]' ;;
    esac ;;
  "run view")
    case "$*" in
      *--log-failed*) printf 'Tests\tRun PHPUnit\t2026-12-04T09:52:11.9133921Z Error: Class "Acme\\Missing" not found\n'
        printf 'Tests\tRun\t2026-12-04T09:52:12.9133921Z FAIL: test_a_thing (test_b.C)\n'
        printf 'Tests\tRun\t2026-12-04T09:52:13.9133921Z ##[error]Invalid argument type for argument #1\n'
        printf 'Tests\tRun\t2026-12-04T09:52:14.9133921Z ##[error]Process completed with exit code 1.\n' ;;
      *) printf 'Tests (PHP 8.5)\n' ;;
    esac ;;
esac
'''


def write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if executable:
        path.chmod(0o755)


def run(args: list[str], env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def git(cwd: Path, *args: str) -> str:
    done = run(['git', '-C', str(cwd), *args], GIT_ENV)
    if done.returncode != 0:
        raise AssertionError(f'git {" ".join(args)} exited {done.returncode}:\n{done.stdout}')
    return done.stdout.strip()


class DodSweepTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        write(self.root / 'scripts' / 'dod-sweep.sh', (SCRIPTS / 'dod-sweep.sh').read_text(), executable=True)
        write(self.root / 'scripts' / 'dod.sh', DOD_STUB, executable=True)
        write(self.root / 'scripts' / 'list-components.sh', LIST_STUB, executable=True)
        for comp in ('good', 'bad', 'component-template'):
            write(self.root / comp / 'composer.json', '{"scripts": {"mago": "mago"}}\n')
        (self.root / 'no-composer').mkdir()

    def sweep(self, *args: str) -> subprocess.CompletedProcess[str]:
        return run(['bash', str(self.root / 'scripts' / 'dod-sweep.sh'), *args], dict(os.environ))

    def test_every_gateable_component_by_default(self) -> None:
        done = self.sweep()
        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertRegex(done.stdout, r'good\s+PASS')
        self.assertRegex(done.stdout, r'bad\s+FAIL')
        self.assertNotIn('component-template', done.stdout)
        self.assertNotIn('no-composer', done.stdout)
        self.assertIn('1/2 PASS', done.stdout)
        self.assertIn('failed: bad', done.stdout)
        logs = list((self.root / 'tmp' / 'dod-sweep').glob('*/bad.log'))
        self.assertEqual(len(logs), 1)
        self.assertIn('DoD FAIL', logs[0].read_text())

    def test_academys_sandbox_is_swept_by_its_path_and_the_labs_are_not(self) -> None:
        write(self.root / 'scripts' / 'list-components.sh', '#!/bin/sh\nprintf "%s\\n" good academy\n', executable=True)
        for repo in ('academy/sandbox', 'academy/labs'):
            write(self.root / repo / 'composer.json', '{"scripts": {"mago": "mago"}}\n')
        (self.root / 'academy' / 'docs').mkdir()

        done = self.sweep()

        self.assertRegex(done.stdout, r'(?m)^good\s+PASS')
        self.assertRegex(done.stdout, r'(?m)^academy/sandbox\s+FAIL')
        self.assertNotRegex(done.stdout, r'(?m)^academy\s')
        self.assertNotIn('academy/labs', done.stdout)
        self.assertNotIn('academy/docs', done.stdout)
        self.assertIn('1/2 PASS', done.stdout)
        self.assertEqual(len(list((self.root / 'tmp' / 'dod-sweep').glob('*/academy/sandbox.log'))), 1)

    def test_the_named_components_only(self) -> None:
        done = self.sweep('good')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('1/1 PASS', done.stdout)
        self.assertNotIn('bad', done.stdout)

    def test_an_unknown_option_is_refused(self) -> None:
        done = self.sweep('--fast')
        self.assertEqual(done.returncode, 1)
        self.assertIn('unknown option', done.stdout)


class CiRunsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        write(self.root / 'scripts' / 'ci-runs.sh', (SCRIPTS / 'ci-runs.sh').read_text(), executable=True)
        write(self.root / 'scripts' / 'list-components.sh', '#!/bin/sh\necho lib\n', executable=True)
        write(self.root / 'bin' / 'gh', GH_STUB, executable=True)
        self.heads = {}
        for repo, slug in ((self.root, 'acme/monorepo'), (self.root / 'lib', 'acme/lib')):
            repo.mkdir(exist_ok=True)
            git(repo, 'init', '-q', '-b', 'pre-release/x')
            git(repo, 'remote', 'add', 'origin', f'git@github.com:{slug}.git')
            git(repo, 'commit', '-q', '--allow-empty', '-m', 'head')
            self.heads[slug] = git(repo, 'rev-parse', 'HEAD')

    def report(self, *args: str) -> subprocess.CompletedProcess[str]:
        env = {**GIT_ENV, 'PATH': f'{self.root / "bin"}{os.pathsep}{os.environ["PATH"]}',
               'LIB_HEAD': self.heads['acme/lib'], 'UMB_HEAD': self.heads['acme/monorepo']}
        return run(['bash', str(self.root / 'scripts' / 'ci-runs.sh'), *args], env)

    def test_only_the_runs_of_the_local_head_count(self) -> None:
        done = self.report()
        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertRegex(done.stdout, r'umbrella\s+\w{7}\s+PASS\s+umbrella-ci\[pull_request\]=success')
        # The older run passed; the one on the local head failed, so lib fails.
        self.assertRegex(done.stdout, r'lib\s+\w{7}\s+FAIL\s+CI\[pull_request\]=failure')
        self.assertIn('1 pass · 1 fail · 0 running · 0 no run', done.stdout)

    def test_failures_add_the_failed_jobs_and_error_lines(self) -> None:
        done = self.report('--failures', 'lib')
        self.assertIn('run 7, failed jobs: Tests (PHP 8.5)', done.stdout)
        self.assertIn('Error: Class "Acme\\Missing" not found', done.stdout)
        self.assertIn('FAIL: test_a_thing', done.stdout)
        self.assertIn('##[error]Invalid argument type', done.stdout)
        self.assertNotIn('Process completed', done.stdout)
        self.assertNotIn('umbrella', done.stdout)

    def test_a_head_without_a_run_is_reported(self) -> None:
        git(self.root / 'lib', 'commit', '-q', '--allow-empty', '-m', 'not pushed yet')
        done = self.report('lib')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertRegex(done.stdout, r'lib\s+\w{7}\s+NONE\s+no run on this head')

    def test_pushed_reads_the_last_push_while_newer_commits_wait(self) -> None:
        lib, pushed = self.root / 'lib', self.heads['acme/lib']
        git(lib, 'update-ref', 'refs/remotes/origin/pre-release/x', pushed)
        git(lib, 'commit', '-q', '--allow-empty', '-m', 'not pushed yet')
        self.assertRegex(self.report('lib').stdout, r'lib\s+\w{7}\s+NONE\s+1 commit\(s\) not pushed: --pushed reads the last push')

        done = self.report('--pushed', 'lib')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertRegex(done.stdout, rf'lib\s+{pushed[:7]}\s+FAIL\s+CI')
        git(lib, 'update-ref', '-d', 'refs/remotes/origin/pre-release/x')
        self.assertRegex(self.report('--pushed', 'lib').stdout, r'lib\s+never pushed')


if __name__ == '__main__':
    unittest.main()
