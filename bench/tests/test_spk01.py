"""Tests for bench/spk01/spk01.py, the harness of the SPK-01 gate ([SPK-01] [ASYNC-01], D11).

  * the statistics: Student's t, a mean with its 95 % interval, the least-squares line with its bound;
  * the CPU counters: cgroup v2 text from the host and through docker exec, the interpolation between samples, the
    gaps that void a step;
  * the analysis on a synthetic run whose costs are known: the cost per deferred task recovered, the three
    thresholds, a run that does not hold its rate, the pre-fix behaviour (deferred work left on the response) and a
    function check, which never gets a verdict;
  * the subject's log: the runner's own warnings and errors counted, the benign boot lines apart;
  * the commands on fakes: serve-start refuses an existing run, the checkout and 0.0.0.0, writes private env files
    and starts the sampler detached; serve-stop collects the logs before the stack goes; drive runs serve-stop even
    when k6 fails and copies the run back without env/; local is marked a function check.

stdlib unittest, no Docker, no network. Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import stat
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / 'spk01' / 'spk01.py'


def load_module():
    spec = importlib.util.spec_from_file_location('spk01', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules['spk01'] = module
    spec.loader.exec_module(module)
    return module


spk01 = load_module()

T0 = 1_765_000_000.0
RATE = 100
CPUS = 4
WORKERS = 8
VUS = 32


def plan(repeats: int = 3, step: int = 60, rest: int = 10) -> list[dict]:
    """The scenario's plan, rebuilt: overhead, latency, capacity per repeat (the order does not matter here)."""
    shapes = {'none': (0, 1, 0), 'zero16': (16, 1, 0), 'zero64': (64, 1, 0), 'zero8x8': (8, 8, 0),
              'light': (4, 1, 500), 'heavy': (16, 1, 2500)}
    steps, offset = [], 40
    for repeat in range(1, repeats + 1):
        items = [('overhead', 'none', 'none', 'open'), ('overhead', 'zero16', 'deferred', 'open'),
                 ('overhead', 'zero64', 'deferred', 'open'), ('overhead', 'zero8x8', 'deferred', 'open'),
                 ('saturation', 'none', 'none', 'closed'), ('saturation', 'zero64', 'deferred', 'closed')]
        for group, model in (('latency', 'open'), ('capacity', 'closed')):
            items += [(group, profile, mode, model) for profile in ('light', 'heavy')
                      for mode in ('none', 'deferred', 'inline')]
        for group, profile, mode, model in items:
            tasks, rounds, work = shapes[profile]
            steps.append({'name': f'r{repeat}_{group}_{profile}_{mode}', 'repeat': repeat, 'group': group,
                          'profile': profile, 'mode': mode, 'model': model, 'offset_s': offset, 'duration_s': step,
                          'tasks': tasks, 'rounds': rounds, 'work': work})
            offset += step + rest
    return steps


BASE_US, TASK_US, HASH_US = 800.0, 4.0, 0.5


def cpu_us(step: dict, saturated_task_us: float = TASK_US) -> float:
    """The synthetic subject: a base cost, the runner's cost per deferred task (another one with the CPUs
    saturated, in the closed-model steps), half a microsecond a hash."""
    tasks = 0 if step['mode'] == 'none' else step['tasks'] * step['rounds']
    work = 0 if step['mode'] == 'none' else tasks * step['work'] * HASH_US
    per_task = saturated_task_us if step['model'] == 'closed' else TASK_US
    runner = per_task * tasks if step['mode'] == 'deferred' else 0.0
    return BASE_US + runner + work


def latency_ms(step: dict, deferred_share: float) -> float:
    work_ms = step['tasks'] * step['rounds'] * step['work'] * HASH_US / 1000
    return 2.0 + {'none': 0.0, 'inline': work_ms, 'deferred': deferred_share * work_ms}[step['mode']]


def synthetic(deferred_share: float = 0.02, rate_factor: float = 1.0, repeats: int = 3,
              saturated_task_us: float = TASK_US, wall_task_us: float = 0.0,
              client_waiting: float = 1.0) -> tuple[dict, list]:
    """A k6 summary and CPU samples consistent with each other, every step at its known cost."""
    steps = plan(repeats)
    metrics, samples, usage, now = {}, [], 0.0, T0
    for step in steps:
        cost = cpu_us(step, saturated_task_us)
        if step['model'] == 'open':
            rps = RATE * rate_factor
            med = latency_ms(step, deferred_share)
        else:
            # Every worker busy: the workers share 95 % of 4 CPUs, unless a task holds its worker longer than it uses
            # the CPU (wall_task_us); the virtual users wait on the subject client_waiting of the time.
            tasks = 0 if step['mode'] == 'none' else step['tasks'] * step['rounds']
            occupancy = max(cost * WORKERS / 3.8, cost + tasks * wall_task_us)
            rps = WORKERS * 1e6 / occupancy
            med = VUS * 1000 / rps * client_waiting
        cores = cost * rps / 1e6
        name = step['name']
        metrics[f'http_reqs{{scenario:{name}}}'] = {'values': {'count': rps * step['duration_s']}}
        metrics[f'http_req_failed{{scenario:{name}}}'] = {'values': {'rate': 0.0}}
        metrics[f'http_req_duration{{scenario:{name}}}'] = {'values': {'med': med, 'avg': med, 'p(95)': med * 1.2,
                                                                       'p(99)': med * 1.5}}
        metrics[f'dropped_iterations{{scenario:{name}}}'] = {'values': {'count': 0}}
        begin, end = T0 + step['offset_s'], T0 + step['offset_s'] + step['duration_s']
        while now < end:
            samples.append({'ts': now, 'usage_usec': usage})
            usage += (cores if begin <= now < end else 0.01) * 1e6
            now += 1.0
        # the rest between steps: the subject idles
        rest_end = end + 10
        while now < rest_end:
            samples.append({'ts': now, 'usage_usec': usage})
            usage += 0.01 * 1e6
            now += 1.0
    summary = {'metrics': metrics, 'setup_data': {'t0_ms': int(T0 * 1000)},
               'spk01': {'run_id': 'test', 'rate': RATE, 'plan': steps, 'target': 'http://10.0.0.2:18095',
                         'vus': VUS, 'step_s': 60, 'rest_s': 10, 'warmup_s': 30, 'repeats': repeats}}
    return summary, samples


END = {'runner_lines': 0, 'log_counts': {'info': 10, 'benign': 4}}


class StatisticsTest(unittest.TestCase):
    def test_student_t(self) -> None:
        self.assertEqual(spk01.t975(1), 12.706)
        self.assertEqual(spk01.t975(17), spk01.T975[16])
        self.assertEqual(spk01.t975(31), 1.96)

    def test_mean_ci(self) -> None:
        stats = spk01.mean_ci([1.0, 2.0, 3.0])
        self.assertAlmostEqual(stats['mean'], 2.0)
        self.assertAlmostEqual(stats['sd'], 1.0)
        self.assertAlmostEqual(stats['hi95'] - stats['mean'], 4.303 / 3 ** 0.5, places=6)
        self.assertIsNone(spk01.mean_ci([5.0])['lo95'])
        self.assertIsNone(spk01.mean_ci([]))

    def test_fit_line_recovers_an_exact_line_and_bounds_a_noisy_one(self) -> None:
        exact = spk01.fit_line([(0, 800.0), (16, 864.0), (64, 1056.0)])
        self.assertAlmostEqual(exact['slope'], 4.0)
        self.assertAlmostEqual(exact['intercept'], 800.0)
        self.assertAlmostEqual(exact['hi95'], 4.0)
        noisy = spk01.fit_line([(0, 801.0), (16, 862.0), (64, 1057.0), (0, 799.0), (16, 866.0), (64, 1055.0)])
        self.assertLess(noisy['lo95'], noisy['slope'])
        self.assertGreater(noisy['hi95'], noisy['slope'])
        self.assertIsNone(spk01.fit_line([(0, 1.0), (1, 2.0)]))
        self.assertIsNone(spk01.fit_line([(3, 1.0), (3, 2.0), (3, 3.0)]))


class CountersTest(unittest.TestCase):
    STAT = 'usage_usec 123456\nuser_usec 100000\nsystem_usec 23456\nnr_periods 0\nnr_throttled 0\nthrottled_usec 0\n'

    def test_parse_cgroup_reads_cpu_stat_then_memory_current(self) -> None:
        values = spk01.parse_cgroup(self.STAT + '52428800\ncpu  600 0 200 1000 100 0 50 50 0 0\ncpu0 1 2 3 4\n')
        self.assertEqual(values['usage_usec'], 123456)
        self.assertEqual(values['memory_bytes'], 52428800)
        self.assertEqual((values['machine_busy'], values['machine_total']), (900, 2000))

    def test_read_counters_from_the_host_or_through_docker_exec(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            group = Path(tmp) / 'system.slice' / 'docker-abc.scope'
            group.mkdir(parents=True)
            (group / 'cpu.stat').write_text(self.STAT)
            (group / 'memory.current').write_text('1024\n')
            self.assertEqual(spk01.cgroup_dir('abc', Path(tmp)), group)
            self.assertIsNone(spk01.cgroup_dir('other', Path(tmp)))
            self.assertEqual(spk01.read_counters('abc', group, None)['memory_bytes'], 1024)
        calls = []

        def runner(command, timeout):
            calls.append(command)
            return 0, self.STAT + '2048\n', ''

        self.assertEqual(spk01.read_counters('abc', None, runner)['usage_usec'], 123456)
        self.assertEqual(calls[0][:3], ['docker', 'exec', 'abc'])
        self.assertIsNone(spk01.read_counters('abc', None, lambda c, t: (1, '', 'gone')))

    def test_cpu_rate_interpolates_and_reports_gaps(self) -> None:
        samples = [{'ts': float(t), 'usage_usec': t * 2e6} for t in range(0, 11)]
        rate = spk01.cpu_rate(samples, 2.5, 7.5)
        self.assertAlmostEqual(rate['cores'], 2.0)
        self.assertEqual(rate['max_gap_s'], 1.0)
        gappy = [row for row in samples if row['ts'] not in (4.0, 5.0, 6.0, 7.0)]
        self.assertEqual(spk01.cpu_rate(gappy, 2.5, 8.5)['max_gap_s'], 5.0)
        self.assertIsNone(spk01.cpu_rate(samples, 2.0, 20.0))
        self.assertIsNone(spk01.cpu_rate(samples, 5.0, 5.0))

    def test_the_whole_machine_counts_when_the_stack_has_it(self) -> None:
        samples = [{'ts': float(t), 'usage_usec': t * 1e6, 'machine_busy': t * 180.0, 'machine_total': t * 200.0}
                   for t in range(0, 11)]
        self.assertAlmostEqual(spk01.machine_share(samples, 2.5, 7.5), 0.9)
        # Samples from before the machine's CPU was recorded: unknown, never zero.
        self.assertIsNone(spk01.machine_share([{'ts': 0.0, 'usage_usec': 0.0}, {'ts': 9.0, 'usage_usec': 1.0}], 1, 2))

    def test_sample_writes_one_row_a_tick(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            args = argparse.Namespace(run_dir=tmp, container='abc', cgroup='', interval=1.0)
            ticks = iter([10.0, 10.2, 11.0, 11.2])
            spk01.cmd_sample(args, runner=lambda c, t: (0, self.STAT + '1\n', ''), clock=lambda: next(ticks),
                             sleep=lambda s: None, limit=2)
            rows = spk01.read_samples(Path(tmp) / 'cpu.csv')
        self.assertEqual([row['ts'] for row in rows], [10.1, 11.1])


class AnalysisTest(unittest.TestCase):
    def test_a_good_run_recovers_the_cost_per_task_and_proceeds(self) -> None:
        summary, samples = synthetic()
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertEqual(result['issues'], [])
        self.assertAlmostEqual(result['cost_per_task']['slope'], TASK_US, places=1)
        self.assertAlmostEqual(result['cost_per_task']['intercept'], BASE_US, delta=2.0)
        self.assertAlmostEqual(result['cost_per_task_saturated']['mean'], TASK_US, places=1)
        self.assertAlmostEqual(result['worker_time_per_task']['mean'], TASK_US * WORKERS / 3.8, places=1)
        self.assertAlmostEqual(result['profiles']['heavy']['us_per_hash']['mean'], HASH_US, places=2)
        self.assertAlmostEqual(result['profiles']['heavy']['deferral_us_per_task_with_work']['mean'], TASK_US,
                               places=1)
        self.assertAlmostEqual(result['per_extra_round_us']['mean'], 0.0, places=1)
        capacity = result['profiles']['heavy']['capacity'][0]
        self.assertLess(capacity['deferred_over_inline'], 1.0)
        self.assertTrue(all(item['pass'] for item in result['checks'].values()))
        self.assertEqual(result['verdict'], 'proceed')
        self.assertIn('**Verdict:** proceed', spk01.render(result))

    def test_work_left_on_the_response_fails_t2(self) -> None:
        # The runtime before dadc622: the client waited for every deferred task.
        summary, samples = synthetic(deferred_share=1.0)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertFalse(result['checks']['T2']['pass'])
        self.assertEqual(result['verdict'], 'returns to the maintainer: T2')

    def test_a_cost_that_grows_under_saturation_fails_t3(self) -> None:
        # The low-load line alone would pass: the saturation steps are what catches it.
        summary, samples = synthetic(saturated_task_us=400.0)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertEqual(result['issues'], [])
        self.assertLessEqual(result['cost_per_task']['hi95'], spk01.THRESHOLDS['cost_per_task_us'])
        self.assertAlmostEqual(result['cost_per_task_saturated']['mean'], 400.0, places=0)
        self.assertFalse(result['checks']['T3']['pass'])
        self.assertEqual(result['verdict'], 'returns to the maintainer: T3')

    def test_a_task_that_holds_its_worker_off_the_cpu_fails_t3_on_a_valid_run(self) -> None:
        # The CPU stays idle and the throughput falls: the closed-model steps are still a measurement.
        summary, samples = synthetic(wall_task_us=400.0)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertEqual(result['issues'], [])
        self.assertAlmostEqual(result['cost_per_task_saturated']['mean'], TASK_US, places=1)
        self.assertGreater(result['worker_time_per_task']['mean'], 350.0)
        self.assertFalse(result['checks']['T3']['pass'])
        self.assertEqual(result['verdict'], 'returns to the maintainer: T3')

    def test_a_generator_that_sets_the_pace_voids_the_closed_steps(self) -> None:
        summary, samples = synthetic(client_waiting=0.5)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertFalse(result['valid'])
        self.assertTrue(any('the generator set the pace' in issue for issue in result['issues']))

    def test_too_few_virtual_users_for_the_workers_voids_the_run(self) -> None:
        summary, samples = synthetic()
        summary['spk01']['vus'] = WORKERS
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertFalse(result['valid'])
        self.assertIn('virtual users for 8 workers', result['issues'][0])
        unknown = spk01.analyze_run(*synthetic(), CPUS, None, END, function_check=False)
        self.assertIn('worker count is unknown', unknown['issues'][0])
        self.assertFalse(unknown['checks']['T3']['pass'])

    def test_one_repeat_gives_no_saturated_bound_and_fails_t3(self) -> None:
        summary, samples = synthetic(repeats=1)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertIsNone(result['cost_per_task_saturated']['hi95'])
        self.assertFalse(result['checks']['T3']['pass'])

    def test_a_failure_at_the_bound_under_saturation_fails_t1(self) -> None:
        summary, samples = synthetic()
        summary['metrics']['http_req_failed{scenario:r2_saturation_zero64_deferred}'] = {'values': {'rate': 0.001}}
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertFalse(result['checks']['T1']['pass'])

    def test_runner_warnings_or_a_missing_end_record_fail_t1(self) -> None:
        summary, samples = synthetic()
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, {'runner_lines': 2}, function_check=False)
        self.assertFalse(result['checks']['T1']['pass'])
        self.assertFalse(spk01.analyze_run(summary, samples, CPUS, WORKERS, {}, function_check=False)['checks']['T1']['pass'])

    def test_a_rate_not_held_voids_the_run(self) -> None:
        summary, samples = synthetic(rate_factor=0.9)
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertFalse(result['valid'])
        self.assertTrue(any('offered rate was not held' in issue for issue in result['issues']))
        self.assertTrue(result['verdict'].startswith('invalid'))

    def test_a_full_machine_voids_the_low_load_steps_even_when_the_subject_has_cpu_left(self) -> None:
        summary, samples = synthetic()
        for index, row in enumerate(samples):
            row['machine_busy'], row['machine_total'] = index * 190.0, index * 200.0
        apart = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False)
        self.assertEqual(apart['issues'], [])
        together = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=False, shared=True)
        self.assertTrue(any('95% of its CPUs' in issue for issue in together['issues']))
        self.assertTrue(together['verdict'].startswith('invalid'))

    def test_a_function_check_never_gets_a_verdict(self) -> None:
        summary, samples = synthetic()
        result = spk01.analyze_run(summary, samples, CPUS, WORKERS, END, function_check=True)
        self.assertTrue(result['verdict'].startswith('function check'))
        self.assertIn('not a measurement', spk01.render(result))

    def test_the_start_time_comes_from_setup_data_or_the_k6_log(self) -> None:
        self.assertEqual(spk01.start_of({'setup_data': {'t0_ms': 1500}}, None), 1.5)
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / 'k6.log'
            log.write_text(json.dumps({'level': 'info', 'msg': json.dumps({'spk01_t0_ms': 2500})}) + '\n')
            self.assertEqual(spk01.start_of({}, log), 2.5)
        with self.assertRaises(spk01.UsageError):
            spk01.start_of({}, None)

    def test_a_summary_without_the_plan_is_refused(self) -> None:
        with self.assertRaises(spk01.UsageError):
            spk01.analyze_run({'metrics': {}}, [], CPUS, WORKERS, END, function_check=False)


class LogTest(unittest.TestCase):
    def test_the_runner_lines_are_counted_apart(self) -> None:
        lines = [
            '2026-12-09T14:20:31.820123Z {"channel":"core","message":"AOT compiled normalizers loaded — x","level":300}',
            '2026-12-09T14:20:32.000000Z {"channel":"app","message":"3 deferred task(s) were still pending after 8 '
            'drain rounds and will be discarded at reset","level":300}',
            '2026-12-09T14:20:33.000000Z {"channel":"app","message":"Deferred task \\"x\\" failed: boom","level":400}',
            '2026-12-09T14:20:34.000000Z {"channel":"app","message":"Tâche différée exécutée","level":200}',
            '{"level":"error","msg":"another error"}',
        ]
        counts, runner = spk01.scan_log('\n'.join(lines))
        self.assertEqual(counts, {'benign': 1, 'warning': 1, 'error': 2, 'info': 1})
        self.assertEqual(len(runner), 2)


class FakeRunner:
    def __init__(self, failing: tuple[str, ...] = ()) -> None:
        self.calls: list[list[str]] = []
        self.failing = failing

    def __call__(self, command: list[str], timeout: float) -> tuple[int, str, str]:
        self.calls.append(command)
        joined = ' '.join(command)
        if any(word in joined for word in self.failing):
            return 1, '', 'refused'
        if command[:3] == ['docker', 'image', 'inspect']:
            return 0, 'sha256:feed\n', ''
        if 'ps' in command and '-q' in command:
            return 0, f'cid-{command[-1]}\n', ''
        if command[:2] == ['k6', 'version']:
            return 0, 'k6 v2.3.0\n', ''
        if command[:2] == ['docker', 'info']:
            return 0, '2\n', ''
        return 0, '', ''


class FakeProcess:
    pid = 4242


class CommandsTest(unittest.TestCase):
    def serve_args(self, run_dir: Path, **extra: str) -> argparse.Namespace:
        words = ['serve-start', '--run-dir', str(run_dir), '--image', 'waffle-workspace:prod-x']
        for name, value in extra.items():
            words += [f'--{name.replace("_", "-")}', value]
        return spk01.parser().parse_args(words)

    def test_serve_start_refuses_an_existing_run_the_checkout_and_every_interface(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(spk01.RunExists):
                spk01.cmd_serve_start(self.serve_args(Path(tmp)), FakeRunner())
            with self.assertRaises(spk01.UsageError):
                spk01.cmd_serve_start(self.serve_args(Path(tmp) / 'r', bind='0.0.0.0'), FakeRunner())
            with self.assertRaises(spk01.UsageError):
                spk01.cmd_serve_start(self.serve_args(Path(tmp) / 'r', app_cpus='0-3;rm'), FakeRunner())
            with self.assertRaises(spk01.UsageError):
                spk01.cmd_serve_start(self.serve_args(Path(tmp) / 'r'), FakeRunner(failing=('image inspect',)))
            self.assertFalse((Path(tmp) / 'r').exists())
        with self.assertRaises(spk01.UsageError):
            spk01.cmd_serve_start(self.serve_args(spk01.UMBRELLA / 'bench' / 'spk01-run'), FakeRunner())

    def test_serve_start_writes_private_env_files_and_starts_the_sampler_detached(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp) / 'run1'
            runner, started = FakeRunner(), []

            def popen(command, **options):
                started.append((command, options))
                return FakeProcess()

            code = spk01.cmd_serve_start(self.serve_args(run_dir, bind='10.0.0.2', app_cpus='0-3', data_cpus='4-5'),
                                         runner, popen=popen, wait=lambda check, timeout: True)
            self.assertEqual(code, spk01.EXIT_OK)
            for name in ('app.env', 'db.env', 'stack.env'):
                self.assertEqual(stat.S_IMODE((run_dir / 'env' / name).stat().st_mode), 0o600)
            stack = (run_dir / 'env' / 'stack.env').read_text()
            self.assertIn('SPK01_BIND=10.0.0.2', stack)
            self.assertIn('MAX_REQUESTS=10000000', stack)
            run = json.loads((run_dir / 'run.json').read_text())
            self.assertEqual(run['cpus']['app_count'], 4)
            self.assertFalse(run['function_check'])
            up = next(call for call in runner.calls if 'up' in call)
            self.assertEqual(up[-6:], ['up', '-d', '--wait', 'postgres', 'redis', 'app'])
            record = next(call for call in runner.calls if str(spk01.HOST_RECORD) in call)
            self.assertIn('cid-app', record)
            command, options = started[0]
            self.assertIn('sample', command)
            self.assertTrue(options['start_new_session'])
            self.assertEqual(options['stdin'], spk01.subprocess.DEVNULL)
            self.assertEqual(json.loads((run_dir / 'serving.json').read_text())['sampler_pid'], 4242)

    def test_without_cpu_sets_the_subject_has_the_machine(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp) / 'vm'
            code = spk01.cmd_serve_start(self.serve_args(run_dir), FakeRunner(), popen=lambda *_, **__: FakeProcess(),
                                         wait=lambda check, timeout: True)
            self.assertEqual(code, spk01.EXIT_OK)
            self.assertEqual(json.loads((run_dir / 'run.json').read_text())['cpus'],
                             {'app': '', 'app_count': 2, 'data': ''})
            self.assertIn('APP_CPUS=\n', (run_dir / 'env' / 'stack.env').read_text())
            words = spk01.serve_arguments(self.serve_args(run_dir), '/r', 'vm', '10.0.0.2', False)
            self.assertNotIn('--app-cpus', words)
            with self.assertRaises(spk01.UsageError):
                spk01.cmd_serve_start(self.serve_args(Path(tmp) / 'half', app_cpus='0-3'), FakeRunner())

    def test_serve_stop_collects_the_logs_before_the_stack_goes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp)
            (run_dir / 'logs').mkdir()
            (run_dir / 'serving.json').write_text(json.dumps({'sampler_pid': 99}))
            killed, streamed, runner = [], [], FakeRunner()

            def stream(command, path):
                streamed.append(command)
                path.write_text('{"message":"Deferred-task flush failed during finish-request teardown","level":400}\n'
                                if path.name == 'app.log' else '')
                return 0

            code = spk01.cmd_serve_stop(argparse.Namespace(run_dir=str(run_dir)), runner, stream=stream,
                                        kill=lambda pid, sig: killed.append(pid), sleep=lambda s: None)
            self.assertEqual(code, spk01.EXIT_OK)
            self.assertEqual(killed, [99])
            self.assertEqual(len(streamed), 3)
            end = json.loads((run_dir / 'end.json').read_text())
            self.assertEqual(end['runner_lines'], 1)
            self.assertIn('down', runner.calls[-1])

    def drive_args(self, run_dir: Path, **extra: str) -> argparse.Namespace:
        words = ['drive', '--run-dir', str(run_dir), '--ssh', 'bench@10.0.0.2', '--bind', '10.0.0.2',
                 '--remote-umbrella', '/home/bench/waffle-commons', '--remote-run-dir', '/home/bench/spk01-runs/a',
                 '--image', 'waffle-workspace:prod-x']
        for name, value in extra.items():
            words += [f'--{name.replace("_", "-")}', value]
        return spk01.parser().parse_args(words)

    def test_drive_refuses_loopback_and_unplain_values(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            for extra in ({'bind': '127.0.0.1'}, {'ssh': 'bench@host;rm'}, {'remote_run_dir': 'relative/path'},
                          {'step': '60 s'}):
                with self.assertRaises(spk01.UsageError):
                    spk01.cmd_drive(self.drive_args(Path(tmp) / 'r', **extra), FakeRunner(),
                                    k6=lambda c, o: 0, tools=lambda *t: None)

    def test_drive_stops_host_2_even_when_k6_fails_and_copies_without_env(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run_dir, runner = Path(tmp) / 'run1', FakeRunner()

            def k6(command, out):
                self.assertIn('TARGET=http://10.0.0.2:18095', command)
                raise RuntimeError('k6 crashed')

            with self.assertRaises(RuntimeError):
                spk01.cmd_drive(self.drive_args(run_dir), runner, k6=k6, tools=lambda *t: None)
            self.assertIn('serve-stop', runner.calls[-1])

            run_dir2, runner2 = Path(tmp) / 'run2', FakeRunner()
            code = spk01.cmd_drive(self.drive_args(run_dir2), runner2, k6=lambda c, o: 0, tools=lambda *t: None)
            self.assertEqual(code, spk01.EXIT_OK)
            ssh = [call for call in runner2.calls if call[0] == 'ssh']
            self.assertIn('serve-start', ssh[0])
            self.assertIn('serve-stop', ssh[1])
            rsync = runner2.calls[-1]
            self.assertEqual(rsync[:4], ['rsync', '-a', '--exclude', 'env/'])
            drive = json.loads((run_dir2 / 'drive.json').read_text())
            self.assertFalse(drive['function_check'])
            self.assertEqual(drive['k6_exit'], 0)

    def test_local_is_a_function_check(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run_dir, served, stopped = Path(tmp) / 'check', [], []

            def serve_start(args, runner):
                served.append(args)
                Path(args.run_dir).mkdir()
                (Path(args.run_dir) / 'serving.json').write_text('{}')
                return spk01.EXIT_OK

            args = spk01.parser().parse_args(['local', '--run-dir', str(run_dir), '--image', 'img:x', '--step', '10s'])
            code = spk01.cmd_local(args, FakeRunner(), k6=lambda c, o: 0, tools=lambda *t: None,
                                   serve_start=serve_start, serve_stop=lambda a, r: stopped.append(a) or 0)
            self.assertEqual(code, spk01.EXIT_OK)
            self.assertTrue(served[0].function_check)
            self.assertEqual(served[0].bind, '127.0.0.1')
            self.assertEqual(len(stopped), 1)
            self.assertTrue(json.loads((run_dir / 'drive.json').read_text())['function_check'])


if __name__ == '__main__':
    unittest.main()
