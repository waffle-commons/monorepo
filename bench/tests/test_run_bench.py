"""Tests for bench/scripts/run-bench.sh, host-record.py, report.sh, run-remote.sh and run-pairs.sh (plan 4.7, D14).

The fix under test: a run can no longer lose its host record. Before it, an inherited or extra WORKLOAD
named the k6 summary differently from the host and memory files (report.sh then never paired them), the
record was written only after the warm-up, a clean export recorded `umbrella_commit: unknown`, and on Linux
the k6 container could not write into the invoking user's results folder.

stdlib unittest, stub docker/ssh/rsync on PATH (benchstubs.py); no Docker, no network.
Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import benchstubs  # noqa: E402

MANIFEST = {'umbrella': {'sha': 'a' * 40}, 'gitlinks': {'waffle': 'b' * 40}, 'gateway': None, 'extra_files': {}}


class RunBenchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.box = benchstubs.Sandbox()
        self.addCleanup(self.box.cleanup)
        self.umb = self.box.umbrella('umb')
        (self.umb / 'EXPORT-MANIFEST.json').write_text(json.dumps(MANIFEST))
        self.results = self.umb / 'bench' / 'results'

    def bench(self, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        return benchstubs.run(['bash', str(self.umb / 'bench' / 'scripts' / 'run-bench.sh'), *args],
                              self.box.env(**env))

    def files(self) -> list[str]:
        return sorted(p.name for p in self.results.iterdir()) if self.results.exists() else []

    def test_an_inherited_workload_cannot_split_the_series(self) -> None:
        done = self.bench('engine-a', 'soak', WORKLOAD='dbread', RUN_ID='R1')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.files(), ['engine-a-soak-all-R1-end.json', 'engine-a-soak-all-R1-host.json',
                                        'engine-a-soak-all-R1-mem.csv', 'engine-a-soak-all-R1.json'])

    def test_constant_without_an_argument_measures_json_whatever_the_environment(self) -> None:
        done = self.bench('engine-a', 'constant', WORKLOAD='dbread', RUN_ID='R2')
        self.assertEqual(done.returncode, 0, done.stdout)
        summary = json.loads((self.results / 'engine-a-constant-json-R2.json').read_text())
        self.assertEqual(summary['bench']['workload'], 'json')
        self.assertTrue((self.results / 'engine-a-constant-json-R2-host.json').is_file())

    def test_a_workload_is_refused_outside_the_constant_scenario(self) -> None:
        done = self.bench('engine-a', 'soak', 'dbread', RUN_ID='R3')
        self.assertEqual(done.returncode, 2, done.stdout)
        self.assertIn('constant scenario only', done.stdout)
        self.assertEqual(self.files(), [])

    def test_the_host_record_survives_a_failed_warmup(self) -> None:
        done = self.bench('engine-a', 'smoke', RUN_ID='R4', STUB_WARMUP_EXIT='1')
        self.assertNotEqual(done.returncode, 0)
        record = json.loads((self.results / 'engine-a-smoke-all-R4-host.json').read_text())
        self.assertEqual(record['run_id'], 'R4')
        self.assertEqual(record['engine']['env'], {'APP_ENV': 'prod', 'MAX_REQUESTS': '1000000'})
        self.assertNotIn('APP_SECRET', json.dumps(record))

    def test_a_clean_export_records_its_manifest_commit(self) -> None:
        done = self.bench('engine-a', 'smoke', RUN_ID='R5')
        self.assertEqual(done.returncode, 0, done.stdout)
        record = json.loads((self.results / 'engine-a-smoke-all-R5-host.json').read_text())
        self.assertEqual(record['umbrella_commit'], 'a' * 40)
        self.assertEqual(record['provenance']['source'], 'export-manifest')
        self.assertEqual(record['provenance']['gitlinks'], {'waffle': 'b' * 40})
        self.assertEqual(record['knobs']['STEM'], 'engine-a-smoke-all-R5')

    def test_k6_runs_as_the_invoking_user(self) -> None:
        done = self.bench('engine-a', 'smoke', RUN_ID='R6')
        self.assertEqual(done.returncode, 0, done.stdout)
        runs = [c for c in self.box.calls() if c[:1] == ['compose'] and 'run' in c]
        self.assertTrue(runs)
        for call in runs:
            self.assertEqual(call[call.index('--user') + 1], f'{os.getuid()}:{os.getgid()}')

    def test_a_series_is_never_overwritten(self) -> None:
        self.results.mkdir(parents=True)
        (self.results / 'engine-a-smoke-all-R7-host.json').write_text('{}')
        done = self.bench('engine-a', 'smoke', RUN_ID='R7')
        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertEqual((self.results / 'engine-a-smoke-all-R7-host.json').read_text(), '{}')

    def test_serve_start_then_stop(self) -> None:
        start = self.bench('--serve-start', 'engine-a', 'constant', 'dbread', RUN_ID='S1')
        self.assertEqual(start.returncode, 0, start.stdout)
        state = json.loads((self.results / 'engine-a-constant-dbread-S1.serving').read_text())
        self.assertTrue((self.results / 'engine-a-constant-dbread-S1-host.json').is_file())
        os.kill(state['sampler_pid'], 0)  # the detached sampler is running
        self.assertFalse(any(c[:1] == ['compose'] and 'stop' in c for c in self.box.calls()))
        stop = self.bench('--serve-stop', 'engine-a', 'constant', 'dbread', RUN_ID='S1')
        self.assertEqual(stop.returncode, 0, stop.stdout)
        self.assertFalse((self.results / 'engine-a-constant-dbread-S1.serving').exists())
        end = json.loads((self.results / 'engine-a-constant-dbread-S1-end.json').read_text())
        self.assertIsNone(end['k6_exit'])
        for _ in range(20):
            try:
                os.kill(state['sampler_pid'], 0)
            except ProcessLookupError:
                break
            time.sleep(0.5)
        else:
            self.fail('the sampler outlived --serve-stop')

    def test_a_stopped_start_tears_the_engine_down_and_never_says_it_serves(self) -> None:
        script = str(self.umb / 'bench' / 'scripts' / 'run-bench.sh')
        code, output = benchstubs.stop_during('warmup.js', ['bash', script, '--serve-start', 'engine-a', 'constant',
                                                            'dbread'], self.box, RUN_ID='S2')
        self.assertEqual(code, -signal.SIGTERM, output)
        self.assertNotIn('serving engine-a', output)
        self.assertEqual(self.files(), ['engine-a-constant-dbread-S2-host.json'])
        self.assertEqual(self.box.calls()[-1][-3:], ['rm', '-f', 'engine-a'])

    def test_a_stopped_run_leaves_no_end_record(self) -> None:
        script = str(self.umb / 'bench' / 'scripts' / 'run-bench.sh')
        code, output = benchstubs.stop_during('smoke.js', ['bash', script, 'engine-a', 'smoke'], self.box, RUN_ID='S3')
        self.assertEqual(code, -signal.SIGTERM, output)
        self.assertNotIn('engine-a-smoke-all-S3-end.json', self.files())
        self.assertEqual(self.box.calls()[-1][-3:], ['rm', '-f', 'engine-a'])

    def test_the_serve_steps_need_a_run_id(self) -> None:
        done = self.bench('--serve-start', 'engine-a', 'smoke')
        self.assertEqual(done.returncode, 2, done.stdout)

    def test_a_database_on_its_own_machine_is_used_and_never_started_here(self) -> None:
        start = self.bench('--serve-start', 'engine-a', 'constant', 'dbread', RUN_ID='D1', BENCH_DB_HOST='10.0.0.9')
        self.assertEqual(start.returncode, 0, start.stdout)
        started = len(self.box.calls())
        # The stop knows its database by itself, and seeds the same one again.
        stop = self.bench('--serve-stop', 'engine-a', 'constant', 'dbread', RUN_ID='D1')
        self.assertEqual(stop.returncode, 0, stop.stdout)
        compose = [call[3:] for call in self.box.calls() if call[:1] == ['compose']]
        self.assertEqual([['up', '-d', '--force-recreate', '--no-build', '--no-deps', 'engine-a']],
                         [call for call in compose if call[0] == 'up'])
        self.assertEqual([], [call for call in compose if call[0] == 'exec'])
        clients = [call for call in compose if call[0] == 'run' and 'bench-postgres' in call]
        for call in clients:
            self.assertEqual('10.0.0.9', call[call.index('-h') + 1])
            self.assertEqual('5432', call[call.index('-p') + 1])
        self.assertEqual(['pg_isready', 'psql'], [call[call.index('bench-postgres') + 1] for call in clients[:2]])
        self.assertTrue([call for call in self.box.calls()[started:] if 'psql' in call and '10.0.0.9' in call])
        knobs = json.loads((self.results / 'engine-a-constant-dbread-D1-host.json').read_text())['knobs']
        self.assertEqual('10.0.0.9', knobs['BENCH_DB_HOST'])

    def test_a_database_address_is_a_plain_name(self) -> None:
        for bad in ('10.0.0.9; true', '-h', '$HOME'):
            done = self.bench('engine-a', 'smoke', RUN_ID='D2', BENCH_DB_HOST=bad)
            self.assertEqual(done.returncode, 2, f'{bad}: {done.stdout}')
        self.assertEqual([], self.box.calls())

    def test_the_engines_and_the_overlay_name_the_database_once(self) -> None:
        compose = (benchstubs.BENCH / 'docker-compose.bench.yml').read_text()
        self.assertEqual({'"${BENCH_DB_HOST:-bench-postgres}"'}, set(re.findall(r'^ +DB_HOST: (.+)$', compose, re.M)))
        self.assertEqual({'"${BENCH_DB_PORT:-5432}"'}, set(re.findall(r'^ +DB_PORT: (.+)$', compose, re.M)))
        overlay = (benchstubs.BENCH / 'docker-compose.db.yml').read_text()
        self.assertIn('"${BENCH_DB_BIND:?', overlay)  # no address, no port published


class ScenarioTableTest(unittest.TestCase):
    """run-bench.sh's and run-remote.sh's stems must use each scenario's own default workload."""

    def test_the_scripts_agree_with_the_k6_files(self) -> None:
        defaults = benchstubs.scenario_defaults()
        for script in ('run-bench.sh', 'run-remote.sh'):
            text = (benchstubs.BENCH / 'scripts' / script).read_text()
            table = dict(re.findall(r'SCENARIO_FILE="?([a-z-]+\.js)"?;\s*RESULT_WORKLOAD="?([a-z]+|\$\{WORKLOAD_ARG:-json\})', text))
            for file, (_, default) in defaults.items():
                if file not in table:
                    continue
                expected = '${WORKLOAD_ARG:-json}' if file == 'constant-load.js' else default
                self.assertEqual(table[file], expected, f'{script}: {file}')
            self.assertEqual(set(table), {'smoke.js', 'constant-load.js', 'soak.js', 'pool-starvation.js',
                                          'memory-scaling.js'}, script)
            self.assertLessEqual(set(table), set(defaults), script)


class HostRecordTest(unittest.TestCase):
    def setUp(self) -> None:
        self.box = benchstubs.Sandbox()
        self.addCleanup(self.box.cleanup)
        self.script = benchstubs.BENCH / 'scripts' / 'host-record.py'

    def record(self, out: Path, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        return benchstubs.run([sys.executable, '-I', str(self.script), '--out', str(out), '--run-id', 'H1',
                               '--umbrella', str(self.box.root), *args], self.box.env(**env))

    def test_a_record_is_never_overwritten(self) -> None:
        out = self.box.root / 'rec.json'
        out.write_text('kept')
        done = self.record(out)
        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertEqual(out.read_text(), 'kept')

    def test_git_provenance_and_knobs(self) -> None:
        env = self.box.env()
        for cmd in (['git', 'init', '-q', str(self.box.root)],
                    ['git', '-C', str(self.box.root), '-c', 'user.name=t', '-c', 'user.email=t@example.invalid',
                     'commit', '-q', '--allow-empty', '-m', 'x']):
            subprocess.run(cmd, env=env, check=True)
        out = self.box.root / 'rec.json'
        done = self.record(out, '--knob', 'RATE=300', '--knob', 'EMPTY=')
        self.assertEqual(done.returncode, 0, done.stdout)
        record = json.loads(out.read_text())
        self.assertEqual(record['provenance']['source'], 'git')
        self.assertRegex(record['umbrella_commit'], r'^[0-9a-f]{40}$')
        self.assertEqual(record['knobs'], {'RATE': '300'})
        self.assertEqual(record['docker']['ServerVersion'], 'stub')

    def test_a_failing_inspect_is_recorded_not_fatal(self) -> None:
        # The machine's own Docker must never answer here: GitHub's runner has one in /usr/bin.
        failing, absent = self.box.root / 'failing', self.box.root / 'absent'
        benchstubs.write(failing / 'docker', '#!/bin/sh\necho "no daemon" >&2\nexit 1\n', executable=True)
        absent.mkdir()
        for path in (failing, absent):
            with self.subTest(docker=path.name):
                out = self.box.root / f'rec-{path.name}.json'
                done = self.record(out, '--container', 'gone', PATH=str(path))
                self.assertEqual(done.returncode, 0, done.stdout)
                record = json.loads(out.read_text())
                self.assertIn('error', record['containers'][0])
                self.assertIn('error', record['docker'])

    def test_first_json_reads_the_first_document(self) -> None:
        sys.path.insert(0, str(self.script.parent))
        import importlib.util
        spec = importlib.util.spec_from_file_location('host_record', self.script)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.first_json('[]\n[]\n'), [])
        self.assertIsNone(module.first_json(''))
        self.assertIsNone(module.first_json('Error: no such object'))


class ReportTest(unittest.TestCase):
    def test_a_diverged_summary_finds_its_host_and_orphans_are_listed(self) -> None:
        box = benchstubs.Sandbox()
        self.addCleanup(box.cleanup)
        results = box.root / 'results'
        results.mkdir()
        (results / 'engine-a-soak-dbread-R1.json').write_text(json.dumps({
            'bench': {'engine': 'engine-a', 'scenario': 'soak', 'workload': 'dbread', 'run_id': 'R1', 'env': {}},
            'metrics': {}}))
        (results / 'engine-a-soak-all-R1-host.json').write_text(json.dumps({
            'host': {'cpu': 'StubCPU', 'cores': 4, 'memory_bytes': 0}, 'docker': {}, 'engine': {},
            'umbrella_commit': 'c' * 40}))
        (results / 'engine-a-soak-all-R1-mem.csv').write_text('epoch,mem_used_bytes,mem_limit_bytes,mem_pct\n1,1048576,0,0\n')
        (results / 'engine-c-constant-json-R2-host.json').write_text('{}')
        done = benchstubs.run(['bash', str(benchstubs.BENCH / 'scripts' / 'report.sh'), str(results)], box.env())
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('| R1 | engine-a | StubCPU |', done.stdout)
        self.assertIn('| same machine | cccccccccc |', done.stdout)
        self.assertIn('`engine-c-constant-json-R2-host.json`', done.stdout)
        self.assertNotIn('`engine-a-soak-all-R1-host.json`', done.stdout)


class RunRemoteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.box = benchstubs.Sandbox()
        self.addCleanup(self.box.cleanup)
        self.gen = self.box.umbrella('g')
        self.host2 = self.box.umbrella('h2')
        for root in (self.gen, self.host2):
            (root / 'EXPORT-MANIFEST.json').write_text(json.dumps(MANIFEST))

    def remote(self, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        return benchstubs.run(['bash', str(self.gen / 'bench' / 'scripts' / 'run-remote.sh'), *args],
                              self.box.env(**env))

    def test_one_stem_on_both_machines_and_both_recorded(self) -> None:
        done = self.remote('bench@host2', '10.9.8.7', str(self.host2), 'engine-a', 'constant', 'dbread',
                           RUN_ID='G1', RATES='50,100')
        self.assertEqual(done.returncode, 0, done.stdout)
        results = sorted(p.name for p in (self.gen / 'bench' / 'results').iterdir())
        stem = 'engine-a-constant-dbread-G1'
        self.assertEqual(results, [f'{stem}-end.json', f'{stem}-generator.json', f'{stem}-host.json',
                                   f'{stem}-mem.csv', f'{stem}.json'])
        summary = json.loads((self.gen / 'bench' / 'results' / f'{stem}.json').read_text())
        self.assertEqual(summary['bench']['target'], 'http://10.9.8.7:8081')
        self.assertEqual(summary['bench']['host_header'], 'engine-a')
        self.assertEqual(summary['bench']['env']['RATES'], '50,100')
        generator = json.loads((self.gen / 'bench' / 'results' / f'{stem}-generator.json').read_text())
        self.assertEqual(generator['knobs']['ROLE'], 'generator')
        self.assertIn('@sha256:', generator['knobs']['K6_IMAGE'])
        self.assertFalse(list((self.host2 / 'bench' / 'results').glob('*.serving')))

    def test_public_or_loopback_binds_are_refused(self) -> None:
        for bind in ('0.0.0.0', '127.0.0.1', 'host2.example'):
            done = self.remote('bench@host2', bind, str(self.host2), 'engine-a', 'smoke', RUN_ID='G2')
            self.assertEqual(done.returncode, 2, f'{bind}: {done.stdout}')

    def test_k6_failure_still_stops_host_2(self) -> None:
        done = self.remote('bench@host2', '10.9.8.7', str(self.host2), 'engine-d', 'smoke', RUN_ID='G3',
                           STUB_K6_EXIT='99')
        self.assertEqual(done.returncode, 99, done.stdout)
        self.assertTrue((self.host2 / 'bench' / 'results' / 'engine-d-smoke-all-G3-end.json').is_file())
        self.assertFalse(list((self.host2 / 'bench' / 'results').glob('*.serving')))

    def test_a_stopped_run_stops_the_client_vm_and_says_where_its_files_are(self) -> None:
        script = str(self.gen / 'bench' / 'scripts' / 'run-remote.sh')
        code, output = benchstubs.stop_during('smoke.js', ['bash', script, 'bench@host2', '10.9.8.7', str(self.host2),
                                                           'engine-a', 'smoke'], self.box, RUN_ID='G4')
        self.assertEqual(code, -signal.SIGTERM, output)
        there = self.host2 / 'bench' / 'results'
        self.assertTrue((there / 'engine-a-smoke-all-G4-end.json').is_file(), output)
        self.assertFalse(list(there.glob('*.serving')))
        self.assertIn(f'cut short: its files stay on the client VM, {there}/engine-a-smoke-all-G4-*', output)
        self.assertNotIn('done: ', output)


class RunPairsTest(RunRemoteTest):
    """run-pairs.sh, on the two-machine sandbox of run-remote.sh (whose own tests run once, above)."""

    test_one_stem_on_both_machines_and_both_recorded = None
    test_public_or_loopback_binds_are_refused = None
    test_k6_failure_still_stops_host_2 = None
    test_a_stopped_run_stops_the_client_vm_and_says_where_its_files_are = None

    def pairs(self, **env: str) -> subprocess.CompletedProcess[str]:
        return benchstubs.run(
            ['bash', str(self.gen / 'bench' / 'scripts' / 'run-pairs.sh'), 'bench@host2', '10.9.8.7', str(self.host2)],
            self.box.env(RUN_ID='P1', WORKLOADS='dbread', RATES='50', **env))

    def summary(self) -> list[list[str]]:
        lines = (self.gen / 'bench' / 'results' / 'pairs-P1.summary').read_text().splitlines()
        return [line.split() for line in lines if line.startswith('engine-')]

    def test_the_order_turns_round_and_the_report_pairs_the_engines(self) -> None:
        done = self.pairs(ROUNDS='2', STUB_K6_LATENCY='engine-a=2.0,engine-d=1.5', BENCH_DB_HOST='10.0.0.9')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual([('engine-a', 'P1-smoke'), ('engine-d', 'P1-smoke'), ('engine-a', 'P1-r1'),
                          ('engine-d', 'P1-r1'), ('engine-d', 'P1-r2'), ('engine-a', 'P1-r2')],
                         [(line[0], line[2]) for line in self.summary()])
        report = (self.gen / 'bench' / 'results' / 'REPORT.md').read_text()
        self.assertIn('| P1 | dbread | 50 | engine-a − engine-d | 2 | +0.50 (+0.50 to +0.50) | +1.00 (', report)
        self.assertIn('| its own machine |', report)

    def test_the_same_command_resumes_and_a_broken_series_is_measured_again(self) -> None:
        self.assertEqual(self.pairs(ROUNDS='1').returncode, 0)
        results = self.gen / 'bench' / 'results'
        (results / 'engine-d-constant-dbread-P1-r1.json').unlink()  # it broke before its summary
        again = self.pairs(ROUNDS='1')
        self.assertEqual(again.returncode, 0, again.stdout)
        self.assertEqual(3, again.stdout.count('already measured'))
        self.assertTrue((results / 'engine-d-constant-dbread-P1-r1-try2.json').is_file())

    def test_a_failed_smoke_run_stops_the_sequence(self) -> None:
        done = self.pairs(ROUNDS='1', STUB_WARMUP_EXIT='1')
        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('engine-a fails its smoke run', done.stdout)
        self.assertEqual(1, len(self.summary()))


if __name__ == '__main__':
    unittest.main()
