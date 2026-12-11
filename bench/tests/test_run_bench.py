"""Tests for bench/scripts/run-bench.sh, host-record.py, report.sh and run-remote.sh (plan 4.7, D14).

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

    def test_the_serve_steps_need_a_run_id(self) -> None:
        done = self.bench('--serve-start', 'engine-a', 'smoke')
        self.assertEqual(done.returncode, 2, done.stdout)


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
        out = self.box.root / 'rec.json'
        done = self.record(out, '--container', 'gone', PATH='/usr/bin:/bin')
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


if __name__ == '__main__':
    unittest.main()
