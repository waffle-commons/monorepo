"""Tests for bench/soak/soak.py, the 72 h soak harness ([STAB-01], plan 4.3).

  * prepare: a run directory of its own (never an existing one), private env files with fresh secrets, the
    record with MAX_REQUESTS above the run's total, nothing left behind when the image is missing;
  * what the containers report: docker stats and compose ps (both output forms), the Prometheus text of
    /waffle-metrics and of Caddy (FrankenPHP's restart and crash counters absent until they count), /proc;
  * the log classes: the benign boot lines apart, errors, warnings and orphaned connections;
  * the statistics: least squares with its 95 % bound, envelopes, counters across resets, and the analysis
    window (settle, chaos windows and their recovery tail, the cut at the rolling restart);
  * alerts: one per key and interval, held inside a chaos window, a failing phone service recorded and never
    raised, the ntfy / Pushover / JSON requests, an alert file refused when readable by others or in the checkout;
  * the monitor and the commands, on a fake Docker: state and restart alerts, k6's failure lines dated against
    the windows, one fault at a time with the rolling restart last, the logs collected before the stack goes.

stdlib unittest, no Docker, no network. Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import argparse
import contextlib
import importlib.util
import io
import json
import os
import stat
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parent.parent / 'soak' / 'soak.py'


def load_module():
    spec = importlib.util.spec_from_file_location('soak', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    # Registered first: dataclasses resolve their string annotations through sys.modules.
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


soak = load_module()

T0 = datetime(2026, 12, 23, 10, 0, tzinfo=timezone.utc)


def at(minutes: float) -> datetime:
    return T0 + timedelta(minutes=minutes)


class FakeDocker:
    """Answers the harness's docker commands from a table; records every command."""

    def __init__(self, ps=None, stats='', execs=None, logs=None, fail=(), restarts=None):
        self.ps = ps if ps is not None else []
        self.stats = stats
        self.restarts = restarts or {}
        self.execs = execs or {}
        self.logs = logs or {}
        self.fail = set(fail)
        self.commands: list[list[str]] = []

    def __call__(self, cmd, timeout=60):
        self.commands.append(cmd)
        if cmd[:3] == ['docker', 'image', 'inspect']:
            return (0, 'sha256:abc\n', '') if 'image' not in self.fail else (1, '', 'No such image')
        if cmd[:2] == ['docker', 'stats']:
            return 0, self.stats, ''
        if cmd[:2] == ['docker', 'inspect']:
            return 0, ''.join(f'/{name} {self.restarts.get(name, 0)}\n' for name in cmd[4:]), ''
        if cmd[:2] == ['docker', 'compose']:
            args = cmd[6:]
            verb = args[0]
            if verb in self.fail:
                return 1, '', f'{verb} failed'
            if verb == 'ps':
                return 0, '\n'.join(json.dumps(item) for item in self.ps), ''
            if verb == 'exec':
                service = args[args.index('root') + 1] if '-u' in args else args[2]
                return self.execs.get(service, (0, '', ''))
            if verb == 'logs':
                return 0, self.logs.get(args[-1], ''), ''
            return 0, '', ''
        return 0, '', ''


def prepare_args(run_dir: Path, **overrides) -> argparse.Namespace:
    values = dict(run_dir=str(run_dir), run_id=None, image='waffle-workspace:prod', app_cpus='0-5', data_cpus='6-7',
                  lb_cpus='8', k6_cpus='9-11', rate=300, queue_rate=10, workers=4, tracker='on', bind='127.0.0.1',
                  port=18094, leak_alert=1.0, shakedown=False)
    values.update({name: None for name in soak.PROFILES['soak']})
    values.update(overrides)
    return argparse.Namespace(**values)


def quiet(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return function(*args, **kwargs)


class DurationsTest(unittest.TestCase):
    def test_units_and_bare_seconds(self):
        self.assertEqual(259200, soak.parse_duration('72h'))
        self.assertEqual(5400, soak.parse_duration('1h30m'))
        self.assertEqual(90, soak.parse_duration('90s'))
        self.assertEqual(60, soak.parse_duration('60'))

    def test_garbage_is_refused(self):
        for text in ('', 'h', '72 hours', '5d', '1h-30m'):
            with self.subTest(text=text), self.assertRaises(soak.UsageError):
                soak.parse_duration(text)

    def test_max_requests_is_above_the_whole_load(self):
        seconds = 259200 + 600
        value = soak.max_requests(300, seconds)
        self.assertEqual(2 * 302 * seconds, value)
        self.assertGreater(value, 300 * seconds)


class PrepareTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_run_gets_its_own_private_files(self):
        run_dir = self.root / 'stab01-a'
        self.assertEqual(0, quiet(soak.cmd_prepare, prepare_args(run_dir), FakeDocker()))

        env = run_dir / 'env'
        self.assertEqual(0o700, stat.S_IMODE(env.stat().st_mode))
        for name in ('app.env', 'db.env', 'stack.env'):
            self.assertEqual(0o600, stat.S_IMODE((env / name).stat().st_mode), name)
        app = soak.read_env(env / 'app.env')
        self.assertEqual(app['DB_PASSWORD'], soak.read_env(env / 'db.env')['POSTGRES_PASSWORD'])
        secrets = [app[name] for name in soak.SECRET_NAMES]
        self.assertEqual(len(secrets), len(set(secrets)))
        self.assertTrue(all(len(value) == 64 and int(value, 16) >= 0 for value in secrets))
        stack = soak.read_env(env / 'stack.env')
        self.assertEqual('soak-stab01-a', stack['SOAK_PROJECT'])
        self.assertEqual(str(env / 'app.env'), stack['SOAK_APP_ENV_FILE'])
        self.assertEqual('1', stack['WAFFLE_CONNECTION_TRACKER'])

        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual('sha256:abc', run['image_id'])
        self.assertEqual(259200, run['timing_s']['duration'])
        self.assertEqual(soak.max_requests(300, 259200 + 600), run['max_requests']['value'])
        self.assertEqual(str(run['max_requests']['value']), stack['MAX_REQUESTS'])
        self.assertTrue(soak.has_event(run_dir, 'prepared'))

    def test_an_existing_run_is_never_overwritten(self):
        run_dir = self.root / 'stab01-a'
        run_dir.mkdir()
        with mock.patch.object(soak, 'run_command', FakeDocker()):
            self.assertEqual(3, quiet(soak.main, ['prepare', '--run-dir', str(run_dir), '--image', 'i',
                                                  '--app-cpus', '0', '--data-cpus', '1', '--lb-cpus', '2']))
        self.assertEqual([], list(run_dir.iterdir()))

    def test_a_run_inside_the_checkout_is_refused(self):
        run_dir = soak.UMBRELLA / 'bench' / 'soak' / 'runs-unit-never-created'
        docker = FakeDocker()
        with self.assertRaisesRegex(soak.UsageError, 'inside the checkout'):
            soak.cmd_prepare(prepare_args(run_dir), docker)
        self.assertFalse(run_dir.exists())
        self.assertEqual([], docker.commands)

    def test_a_missing_image_leaves_nothing_behind(self):
        run_dir = self.root / 'stab01-b'
        with self.assertRaises(soak.UsageError):
            soak.cmd_prepare(prepare_args(run_dir), FakeDocker(fail={'image'}))
        self.assertFalse(run_dir.exists())

    def test_names_k6_or_compose_would_misread_are_refused(self):
        for run_dir, run_id in ((self.root / 'a:b', None), (self.root / 'ok', 'Bad Id!')):
            with self.subTest(run_dir=run_dir.name), self.assertRaises(soak.UsageError):
                soak.cmd_prepare(prepare_args(run_dir, run_id=run_id), FakeDocker())

    def test_the_shakedown_profile_and_an_override(self):
        run_dir = self.root / 'shake'
        quiet(soak.cmd_prepare, prepare_args(run_dir, shakedown=True, interval='30s', tracker='off'), FakeDocker())
        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual('shakedown', run['profile'])
        self.assertEqual(45 * 60, run['timing_s']['duration'])
        self.assertEqual(30, run['timing_s']['interval'])
        self.assertEqual('0', soak.read_env(run_dir / 'env' / 'stack.env')['WAFFLE_CONNECTION_TRACKER'])


WAFFLE_METRICS = """# HELP waffle_memory_usage_bytes Current memory.
waffle_memory_usage_bytes 4194304
waffle_memory_peak_bytes 6291456
waffle_gc_roots 519
waffle_db_pool_active 1
waffle_db_pool_idle 3
waffle_db_pool_capacity 4
waffle_http_requests_total{method="GET",status="200"} 120
waffle_http_requests_total{method="POST",status="503"} 2
waffle_http_requests_total{method="GET",status="500"} 1
waffle_http_requests_total{method="GET",status="422"} 7
"""
CADDY_METRICS = """frankenphp_ready_workers{worker="/app/public/index.php"} 4
frankenphp_total_workers{worker="/app/public/index.php"} 4
frankenphp_worker_request_count{worker="/app/public/index.php"} 1343
frankenphp_opcache_restarts{reason="hash"} 0
frankenphp_opcache_restarts{reason="oom"} 0
"""
PROC = 'VmRSS:\t  81234 kB\nThreads:\t17\nfds: 42\n'


def app_probe(waffle=WAFFLE_METRICS, caddy=CADDY_METRICS, proc=PROC) -> str:
    return f'{waffle}@@caddy\n{caddy}@@proc\n{proc}'


class ParsingTest(unittest.TestCase):
    def test_sizes(self):
        self.assertEqual(int(12.5 * 1024 ** 2), soak.parse_size('12.5MiB'))
        self.assertEqual(2 * 1000 ** 3, soak.parse_size('2GB'))
        self.assertEqual(100, soak.parse_size('100B'))
        self.assertIsNone(soak.parse_size('n/a'))

    def test_compose_ps_in_both_forms(self):
        items = [{'Service': 'app-1', 'State': 'running'}, {'Service': 'redis', 'State': 'exited'}]
        lines = '\n'.join(json.dumps(item) for item in items)
        self.assertEqual(soak.parse_compose_ps(lines), soak.parse_compose_ps(json.dumps(items)))
        self.assertEqual('exited', soak.parse_compose_ps(lines)['redis']['State'])
        self.assertEqual({}, soak.parse_compose_ps(''))

    def test_docker_stats(self):
        line = json.dumps({'Name': 'soak-x-app-1-1', 'MemUsage': '81.5MiB / 31.3GiB', 'CPUPerc': '12.50%',
                           'PIDs': '23'})
        stats = soak.parse_docker_stats(line)['soak-x-app-1-1']
        self.assertEqual(int(81.5 * 1024 ** 2), stats['mem_bytes'])
        self.assertEqual(12.5, stats['cpu_pct'])
        self.assertEqual(23, stats['pids'])

    def test_the_app_probe(self):
        row = soak.parse_app_probe(app_probe())
        self.assertEqual(4194304, row['php_mem'])
        self.assertEqual(1, row['pool_active'])
        self.assertEqual(130, row['http_total'])
        self.assertEqual(3, row['http_5xx'])
        self.assertEqual(4, row['fp_ready'])
        # Absent until they count: zero, not unknown.
        self.assertEqual(0, row['fp_restarts'])
        self.assertEqual(0, row['fp_crashes'])
        self.assertEqual(0, row['opcache_restarts'])
        self.assertEqual(81234 * 1024, row['rss_bytes'])
        self.assertEqual(17, row['threads'])
        self.assertEqual(42, row['fds'])

    def test_restart_and_crash_counters_once_they_count(self):
        caddy = CADDY_METRICS + ('frankenphp_worker_restarts{worker="/app/public/index.php"} 2\n'
                                 'frankenphp_worker_crashes{worker="/app/public/index.php"} 1\n')
        row = soak.parse_app_probe(app_probe(caddy=caddy))
        self.assertEqual(2, row['fp_restarts'])
        self.assertEqual(1, row['fp_crashes'])

    def test_an_unanswered_scrape_is_unknown_not_zero(self):
        row = soak.parse_app_probe(app_probe(waffle='', caddy=''))
        self.assertIsNone(row['http_5xx'])
        self.assertIsNone(row['fp_restarts'])
        self.assertEqual(42, row['fds'])

    def test_an_unreadable_descriptor_count_is_unknown(self):
        self.assertIsNone(soak.parse_proc('VmRSS:\t 1024 kB\nThreads:\t3\n')['fds'])
        self.assertEqual(1024 * 1024, soak.parse_proc('VmRSS:\t 1024 kB\n')['rss_bytes'])

    def test_restart_counts(self):
        counts = soak.parse_restart_counts('/soak-x-worker-1 2\n/soak-x-app-1-1 0\ngarbage\n')
        self.assertEqual({'soak-x-worker-1': 2, 'soak-x-app-1-1': 0}, counts)

    def test_redis_info_lines(self):
        values = soak.parse_key_values('connected_clients:9\r\nused_memory:1048576\r\nqueue_len:0\n')
        self.assertEqual({'connected_clients': '9', 'used_memory': '1048576', 'queue_len': '0'}, values)


class LogClassTest(unittest.TestCase):
    def test_classes(self):
        cases = {
            'benign': '{"channel":"core","message":"AOT compiled container loaded — …","level":300}',
            'error': '{"channel":"app","message":"Could not resolve host","level":500}',
            'warning': '{"channel":"app","message":"slow","level":300}',
            'orphan': '{"message":"Orphaned connection #3 was not released","level":300}',
            'info': '{"channel":"app","message":"Courriel envoyé","level":200}',
        }
        for expected, line in cases.items():
            with self.subTest(expected=expected):
                self.assertEqual(expected, soak.classify_log_line(line))

    def test_caddy_and_plain_lines(self):
        self.assertEqual('benign', soak.classify_log_line(
            '{"level":"warn","msg":"HTTP/2 skipped because it requires TLS"}'))
        self.assertEqual('error', soak.classify_log_line('{"level":"error","msg":"no upstreams available"}'))
        self.assertEqual('warning', soak.classify_log_line('{"level":"warn","msg":"something"}'))
        self.assertEqual('error', soak.classify_log_line('PHP Fatal error:  Allowed memory size exhausted'))
        self.assertEqual('info', soak.classify_log_line('Applying database migrations…'))
        self.assertEqual('info', soak.classify_log_line('{"level":250,"message":"notice"}'))


class StatisticsTest(unittest.TestCase):
    def test_a_straight_line(self):
        fit = soak.ols([(x, 3.0 + 0.5 * x) for x in range(10)])
        self.assertAlmostEqual(0.5, fit['slope_per_hour'])
        self.assertAlmostEqual(0.0, fit['se'])
        self.assertEqual(9, fit['hours'])

    def test_the_bound_holds_the_true_slope(self):
        noise = [0.3, -0.2, 0.1, -0.4, 0.2, 0.0, -0.1, 0.3, -0.3, 0.1, 0.2, -0.2]
        fit = soak.ols([(x, 100 + 0.25 * x + noise[x]) for x in range(12)])
        self.assertLess(fit['lo95'], 0.25)
        self.assertGreater(fit['hi95'], 0.25)
        self.assertGreater(fit['se'], 0)

    def test_too_few_points_or_one_instant(self):
        self.assertIsNone(soak.ols([(0, 1), (1, 2)]))
        self.assertIsNone(soak.ols([(1, 1), (1, 2), (1, 3)]))

    def test_envelope_keeps_each_bucket_maximum(self):
        points = [(0.0, 10), (0.1, 30), (0.2, 20), (0.3, 11), (0.4, 31)]
        self.assertEqual([(0.1, 30), (0.4, 31)], soak.envelope(points, 0.25))

    def test_counter_increase_across_a_reset(self):
        values = [(at(0), 0.0), (at(1), 2.0), (at(2), 2.0), (at(3), 1.0), (at(4), 4.0)]
        steps = soak.increase(values)
        self.assertEqual(2 + 1 + 3, sum(delta for _, _, delta in steps))


def make_run(root: Path, settle=600, recovery=120, interval=60) -> tuple[Path, dict]:
    run_dir = root / 'run'
    for name in ('k6', 'analysis', 'logs'):
        (run_dir / name).mkdir(parents=True)
    cfg = {
        'run_id': 'unit', 'leak_alert_mb_per_hour': 1.0, 'rate': 300,
        'timing_s': {'duration': 7200, 'warmup': 60, 'rest': 60, 'interval': interval, 'settle': settle,
                     'recovery': recovery, 'analysis_every': 600, 'heartbeat_every': 3600},
    }
    (run_dir / 'run.json').write_text(json.dumps(cfg))
    soak.append_jsonl(run_dir / 'events.jsonl', {'ts': soak.iso(T0), 'event': 'load-started'})
    return run_dir, cfg


class AnalysisTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run_dir, self.cfg = make_run(Path(self.tmp.name).resolve())

    def tearDown(self):
        self.tmp.cleanup()

    def test_the_window_skips_settle_chaos_and_the_rolling_restart(self):
        rows = []
        for minute in range(0, 121):
            rss = (100 + minute / 60) * soak.BYTES_PER_MB  # 1 MB/h
            if 60 <= minute <= 62:
                rss += 500 * soak.BYTES_PER_MB  # a spike inside the Redis window: excluded
            if minute >= 100:
                rss = 50 * soak.BYTES_PER_MB  # after the rolling restart: excluded
            five = 1 if minute >= 61 else 0  # a 5xx inside the window
            five += 1 if minute >= 80 else 0  # and one outside
            rows.append({'ts': soak.iso(at(minute)), 'service': 'app-1', 'state': 'running', 'rss_bytes': rss,
                         'http_5xx': five, 'fp_restarts': 0, 'fp_crashes': 0, 'opcache_restarts': 0})
        soak.append_csv(self.run_dir / 'samples.csv', soak.SAMPLE_FIELDS, rows)
        for fault, start, end in (('redis', 60, 61), ('rolling', 100, None)):
            soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(start)), 'fault': fault,
                                                            'phase': 'start'})
            if end is not None:
                soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(end)), 'fault': fault,
                                                                'phase': 'end'})
        soak.append_csv(self.run_dir / 'k6-failures.csv', soak.FAILURE_FIELDS, [
            {'ts': soak.iso(at(61)), 'kind': 'fanout', 'status': 503, 'error': 1503, 'fault': 'redis'},
            {'ts': soak.iso(at(80)), 'kind': 'home', 'status': 502, 'error': 1502, 'fault': ''},
        ])

        analysis = soak.analyze_run(self.run_dir, self.cfg, at(121))

        fit = analysis['series']['app-1']['rss_mb']
        self.assertAlmostEqual(1.0, fit['slope_per_hour'], places=6)
        # minutes 10..99 minus the window 60..61 and its 2-minute tail (60..63)
        self.assertEqual(90 - 4, fit['n'])
        self.assertEqual(soak.iso(at(100)), analysis['cut_at_rolling_restart'])
        self.assertEqual({'total': 2, 'outside_windows': 1}, analysis['counters']['app-1']['http_5xx'])
        self.assertEqual({'total': 2, 'outside_windows': 1, 'outside_by_status': {'502': 1}},
                         analysis['k6_failures'])
        path = soak.write_analysis(self.run_dir, analysis)
        self.assertNotEqual(path, soak.write_analysis(self.run_dir, analysis))

    def test_a_restart_read_inside_a_window_belongs_to_it_even_if_its_pass_began_before(self):
        def row(start, end, restarts):
            return {'ts': soak.iso(at(start)), 'ts_end': soak.iso(at(end)), 'service': 'worker',
                    'state': 'running', 'restarts': restarts, 'rss_bytes': 1}

        # The pass begins at minute 29.9, before the window opens at 30, and reads the count at about 30.1.
        soak.append_csv(self.run_dir / 'samples.csv', soak.SAMPLE_FIELDS, [
            row(28.9, 29.0, 0), row(29.9, 30.1, 1), row(30.9, 31.0, 1), row(59.9, 60.0, 1), row(60.9, 61.0, 2),
        ])
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(30)), 'fault': 'redis', 'phase': 'start'})
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(30.05)), 'fault': 'redis', 'phase': 'end'})

        counters = soak.analyze_run(self.run_dir, self.cfg, at(62))['counters']['worker']['restarts']

        self.assertEqual({'total': 2, 'outside_windows': 1}, counters)

    def test_nothing_to_analyse_before_the_load(self):
        (self.run_dir / 'events.jsonl').unlink()
        with self.assertRaises(soak.UsageError):
            soak.analyze_run(self.run_dir, self.cfg)

    def test_a_sampling_gap_is_flagged(self):
        rows = [{'ts': soak.iso(at(m)), 'service': 'worker', 'state': 'running', 'rss_bytes': 1}
                for m in (0, 1, 2, 9, 10)]
        soak.append_csv(self.run_dir / 'samples.csv', soak.SAMPLE_FIELDS, rows)
        analysis = soak.analyze_run(self.run_dir, self.cfg, at(11))
        self.assertEqual(['worker'], analysis['sampling']['gaps_over_5x'])
        self.assertEqual(420, analysis['sampling']['max_gap_s']['worker'])


class AlertsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.sent = []
        self.now = [1000.0]
        self.config = soak.AlertConfig('ntfy', 'https://ntfy.example/soak-topic', token='tk')
        self.alerts = soak.Alerts(self.config, self.root / 'alerts.jsonl', self.sent.append, lambda: self.now[0])

    def tearDown(self):
        self.tmp.cleanup()

    def test_one_alert_per_key_and_interval(self):
        self.assertTrue(self.alerts.notify('k', 'high', 'T', 'm', every=60))
        self.assertFalse(self.alerts.notify('k', 'high', 'T', 'm', every=60))
        self.now[0] += 61
        self.assertTrue(self.alerts.notify('k', 'high', 'T', 'm', every=60))
        self.assertEqual(2, len(self.sent))
        self.assertEqual(2, len(soak.read_jsonl(self.root / 'alerts.jsonl')))

    def test_held_inside_a_window_is_recorded_not_sent(self):
        self.assertFalse(self.alerts.notify('k', 'high', 'T', 'm', deliver=False))
        self.assertEqual([], self.sent)
        self.assertEqual('inside a chaos window', soak.read_jsonl(self.root / 'alerts.jsonl')[0]['held'])

    def test_a_held_alert_never_silences_the_same_alert_after_the_window(self):
        self.assertFalse(self.alerts.notify('k', 'high', 'T', 'm', every=1800, deliver=False))
        self.assertFalse(self.alerts.notify('k', 'high', 'T', 'm', every=1800, deliver=False))
        self.now[0] += 60
        self.assertTrue(self.alerts.notify('k', 'high', 'T', 'm', every=1800))
        self.assertEqual(1, len(self.sent))
        self.assertEqual(2, len(soak.read_jsonl(self.root / 'alerts.jsonl')))

    def test_a_failing_phone_service_never_stops_the_soak(self):
        def refuse(_request):
            raise OSError('network unreachable')

        alerts = soak.Alerts(self.config, self.root / 'alerts.jsonl', refuse, lambda: 0.0)
        self.assertFalse(alerts.notify('k', 'critical', 'T', 'm'))
        self.assertIn('network unreachable', soak.read_jsonl(self.root / 'alerts.jsonl')[0]['error'])

    def test_the_three_request_shapes(self):
        ntfy = soak.build_request(self.config, 'critical', 'Soak: app-1 is exited — vu', 'corps é')
        self.assertEqual('urgent', ntfy.get_header('Priority'))
        self.assertEqual('Bearer tk', ntfy.get_header('Authorization'))
        self.assertTrue(ntfy.get_header('Title').isascii())
        self.assertEqual('corps é'.encode(), ntfy.data)

        pushover = soak.build_request(soak.AlertConfig('pushover', 'https://api.pushover.net/1/messages.json',
                                                       token='app', user='usr'), 'high', 'T', 'm')
        form = dict(pair.split('=') for pair in pushover.data.decode().split('&'))
        self.assertEqual(('app', 'usr', '1'), (form['token'], form['user'], form['priority']))

        hook = soak.build_request(soak.AlertConfig('json', 'https://hooks.example/x'), 'info', 'T', 'm')
        self.assertEqual({'title': 'T', 'message': 'm', 'priority': 'info'}, json.loads(hook.data))

    def test_the_alert_file_rules(self):
        path = self.root / 'alert.env'
        with self.assertRaises(soak.UsageError):
            soak.load_alert_config(path)
        path.write_text('SOAK_ALERT_KIND=ntfy\nSOAK_ALERT_URL=https://ntfy.example/t\n')
        path.chmod(0o644)
        with self.assertRaises(soak.UsageError):
            soak.load_alert_config(path)
        path.chmod(0o600)
        self.assertEqual('https://ntfy.example/t', soak.load_alert_config(path).url)
        with mock.patch.object(soak, 'UMBRELLA', self.root), self.assertRaises(soak.UsageError):
            soak.load_alert_config(path)
        path.write_text('SOAK_ALERT_KIND=pushover\nSOAK_ALERT_TOKEN=app\n')
        with self.assertRaises(soak.UsageError):
            soak.load_alert_config(path)


class MonitorTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run_dir, self.cfg = make_run(Path(self.tmp.name).resolve())
        (self.run_dir / 'env').mkdir()
        self.sent = []
        self.alerts = soak.Alerts(soak.AlertConfig('json', 'https://hooks.example/x'),
                                  self.run_dir / 'alerts.jsonl', self.sent.append, lambda: 0.0)
        self.clock = [at(30)]

    def tearDown(self):
        self.tmp.cleanup()

    def monitor(self, docker: FakeDocker):
        return soak.Monitor(self.run_dir, self.cfg, self.alerts, docker, lambda: self.clock[0])

    @staticmethod
    def docker(states: dict[str, str], caddy: str = CADDY_METRICS, restarts=None,
               waffle: str = WAFFLE_METRICS) -> FakeDocker:
        ps = [{'Service': service, 'State': state, 'Name': f'soak-unit-{service}-1', 'ID': service}
              for service, state in states.items()]
        return FakeDocker(ps=ps, restarts={f'soak-unit-{s}-1': n for s, n in (restarts or {}).items()}, execs={
            'app-1': (0, app_probe(waffle=waffle, caddy=caddy), ''), 'app-2': (0, app_probe(), ''),
            'downstream': (0, app_probe(), ''), 'worker': (0, PROC, ''), 'producer': (0, PROC, ''),
            'postgres': (0, '8\n', ''), 'redis': (0, 'connected_clients:9\r\nused_memory:1024\r\nqueue_len:0\n', ''),
        })

    def test_a_stopped_container_and_a_restarted_worker_alert(self):
        states = {service: 'running' for service in soak.SERVICES}
        monitor = self.monitor(self.docker(states))
        monitor.sample()
        self.assertEqual([], self.sent)

        states['worker'] = 'exited'
        restarted = CADDY_METRICS + 'frankenphp_worker_restarts{worker="/app/public/index.php"} 1\n'
        monitor.runner = monitor.sampler.runner = self.docker(states, caddy=restarted)
        rows = monitor.sample()

        titles = [json.loads(request.data)['title'] for request in self.sent]
        self.assertIn('Soak: worker is exited', titles)
        self.assertIn('Soak: a app-1 worker restarted', titles)
        self.assertEqual(8, rows['postgres']['pg_clients'])
        self.assertEqual(9, rows['redis']['redis_clients'])
        self.assertEqual(2 * len(soak.SERVICES), len(soak.read_csv(self.run_dir / 'samples.csv')))

    def test_a_5xx_seen_after_the_tail_but_grown_inside_it_is_a_reaction(self):
        states = {service: 'running' for service in soak.SERVICES}
        for minute, phase in ((20, 'start'), (21, 'end')):
            soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(minute)), 'fault': 'upstream',
                                                            'phase': phase})

        def errors(count):
            return WAFFLE_METRICS.replace('status="503"} 2', f'status="503"}} {count}')

        # The recovery tail ends at minute 23 (2 minutes): one sample inside it, the next one just after it.
        monitor = self.monitor(self.docker(states))
        self.clock[0] = at(22.5)
        monitor.sample()
        monitor.runner = monitor.sampler.runner = self.docker(states, waffle=errors(5))
        self.clock[0] = at(23.5)
        monitor.sample()
        self.assertEqual(0, monitor.findings['http_5xx'])
        self.assertEqual([], self.sent)

        # The same growth over an interval wholly after the tail: a finding.
        monitor.runner = monitor.sampler.runner = self.docker(states, waffle=errors(9))
        self.clock[0] = at(24.5)
        monitor.sample()
        self.assertEqual(1, monitor.findings['http_5xx'])
        self.assertEqual(['Soak: 5xx on app-1'], [json.loads(r.data)['title'] for r in self.sent])

    def test_a_leak_alert_waits_for_its_window(self):
        self.cfg['timing_s']['leak_window'] = 3600

        def rss_rows(minutes):
            return [{'ts': soak.iso(at(m)), 'service': 'app-1', 'state': 'running',
                     'rss_bytes': (100 + 5 * m / 60) * soak.BYTES_PER_MB} for m in minutes]

        soak.append_csv(self.run_dir / 'samples.csv', soak.SAMPLE_FIELDS, rss_rows(range(0, 41)))
        monitor = self.monitor(self.docker({}))
        self.clock[0] = at(41)
        self.assertAlmostEqual(5.0, monitor.analyze()['series']['app-1']['rss_mb']['slope_per_hour'], places=6)
        self.assertEqual([], self.sent)

        soak.append_csv(self.run_dir / 'samples.csv', soak.SAMPLE_FIELDS, rss_rows(range(41, 81)))
        self.clock[0] = at(81)
        monitor.analyze()
        self.assertEqual(['Soak: app-1 rss_mb is growing'], [json.loads(r.data)['title'] for r in self.sent])

    def test_the_worker_supervised_restart_is_part_of_the_redis_fault_only(self):
        states = {service: 'running' for service in soak.SERVICES}
        monitor = self.monitor(self.docker(states))
        monitor.sample()
        monitor.runner = monitor.sampler.runner = self.docker(states, restarts={'worker': 1})
        rows = monitor.sample()
        self.assertEqual(1, rows['worker']['restarts'])
        self.assertEqual(['Soak: worker was restarted'], [json.loads(r.data)['title'] for r in self.sent])

        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(29)), 'fault': 'redis',
                                                        'phase': 'start'})
        monitor.runner = monitor.sampler.runner = self.docker(states, restarts={'worker': 2})
        monitor.alerts.last.clear()
        monitor.sample()
        self.assertEqual(1, len(self.sent))
        self.assertEqual('inside a chaos window', soak.read_jsonl(self.run_dir / 'alerts.jsonl')[-1]['held'])

    def test_the_faulted_service_is_held_inside_its_window(self):
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(29)), 'fault': 'upstream',
                                                        'phase': 'start'})
        states = {service: 'running' for service in soak.SERVICES}
        states['downstream'] = 'exited'
        self.monitor(self.docker(states)).sample()
        self.assertEqual([], self.sent)
        held = soak.read_jsonl(self.run_dir / 'alerts.jsonl')
        self.assertEqual(['state:downstream:exited'], [record['key'] for record in held])

    def test_k6_failures_are_dated_against_the_windows(self):
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(10)), 'fault': 'db', 'phase': 'start'})
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(11)), 'fault': 'db', 'phase': 'end'})

        def line(minute, status, kind='db'):
            msg = json.dumps({'soak_failure': True, 'kind': kind, 'status': status, 'error': 1000 + status})
            return json.dumps({'level': 'warning', 'msg': msg, 'source': 'console',
                               'time': (at(minute)).astimezone(timezone(timedelta(hours=1))).isoformat()})

        log = self.run_dir / 'k6' / 'load.log'
        log.write_text('\n'.join([line(10.5, 503), line(25, 500, 'home'),
                                  json.dumps({'level': 'info', 'msg': 'hello', 'time': soak.iso(at(26))})])
                       + '\n' + line(27, 500)[:30])
        monitor = self.monitor(FakeDocker())
        monitor.scan_k6()

        failures = soak.read_csv(self.run_dir / 'k6-failures.csv')
        self.assertEqual(['db', ''], [row['fault'] for row in failures])
        self.assertEqual(1, monitor.findings['k6_failures'])
        self.assertEqual(1, len(self.sent))
        # The half-written last line is read on the next pass, once complete.
        self.assertEqual(len(log.read_bytes()) - 30, monitor.k6_offset)

    def test_a_failure_stamped_the_second_a_window_opens_belongs_to_it(self):
        opened = at(30) + timedelta(milliseconds=335)
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(opened), 'fault': 'db', 'phase': 'start'})
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(30.05)), 'fault': 'db', 'phase': 'end'})
        msg = json.dumps({'soak_failure': True, 'kind': 'db', 'status': 500, 'error': 1500})
        stamped = [at(30), at(29.98)]  # k6's second; and a failure a full second before the window
        (self.run_dir / 'k6' / 'load.log').write_text(''.join(
            json.dumps({'level': 'warning', 'msg': msg, 'time': moment.replace(microsecond=0).isoformat()}) + '\n'
            for moment in stamped
        ))
        monitor = self.monitor(FakeDocker())
        monitor.scan_k6()

        self.assertEqual(['db', ''], [row['fault'] for row in soak.read_csv(self.run_dir / 'k6-failures.csv')])
        self.assertEqual(1, monitor.findings['k6_failures'])
        analysis = soak.analyze_run(self.run_dir, self.cfg, at(31))
        self.assertEqual({'total': 2, 'outside_windows': 1, 'outside_by_status': {'500': 1}}, analysis['k6_failures'])

    def test_log_errors_and_orphans(self):
        logs = {
            'app-1': '{"message":"AOT compiled container loaded","level":300}\n'
                     '{"message":"Orphaned connection #1 was not released","level":300}\n'
                     '{"message":"boom","level":500}\n',
        }
        monitor = self.monitor(FakeDocker(logs=logs))
        monitor.log_since = at(29)
        monitor.scan_logs()

        rows = {row['service']: row for row in soak.read_csv(self.run_dir / 'logs.csv')}
        self.assertEqual(('1', '1', '1'), (rows['app-1']['benign'], rows['app-1']['orphan'], rows['app-1']['error']))
        self.assertEqual({'orphan': 1, 'log_error': 1}, dict(monitor.findings))
        self.assertEqual(2, len(self.sent))
        self.assertEqual(2, len(soak.read_jsonl(self.run_dir / 'log-events.jsonl')))


class TickerTest(unittest.TestCase):
    """One pass of the run's loop, on a fake clock and a fake monitor."""

    class FakeMonitor:
        def __init__(self):
            self.failing = False
            self.calls = []

        def sample(self):
            self.calls.append('sample')
            if self.failing:
                raise OSError('docker is gone')

        def scan_logs(self):
            self.calls.append('scan_logs')

        def scan_k6(self):
            self.calls.append('scan_k6')

        def analyze(self):
            self.calls.append('analyze')

        def summary(self, alive):
            return f'alive={alive}'

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run_dir = Path(self.tmp.name).resolve()
        self.now = [0.0]
        self.sent = []
        self.alerts = soak.Alerts(soak.AlertConfig('json', 'https://hooks.example/x'), self.run_dir / 'alerts.jsonl',
                                  self.sent.append, lambda: self.now[0])
        self.monitor = self.FakeMonitor()
        timing = {'interval': 10, 'analysis_every': 60, 'heartbeat_every': 120}
        self.ticker = soak.Ticker(self.run_dir, timing, self.monitor, self.alerts, lambda: self.now[0])

    def tearDown(self):
        self.tmp.cleanup()

    def run_ticks(self, count):
        for _ in range(count):
            self.now[0] += 10
            self.ticker.tick(True)

    def events(self, name):
        return [r for r in soak.read_jsonl(self.run_dir / 'events.jsonl') if r['event'] == name]

    def test_healthy_samples_never_report_a_gap(self):
        self.run_ticks(30)
        self.assertEqual([], self.events('sampling-gap'))
        self.assertEqual(5, self.monitor.calls.count('analyze'))
        self.assertEqual(['Soak heartbeat'] * 2, [json.loads(r.data)['title'] for r in self.sent])

    def test_a_gap_is_reported_once_per_episode(self):
        self.monitor.failing = True
        self.run_ticks(12)
        gaps = self.events('sampling-gap')
        self.assertEqual(1, len(gaps))
        self.assertEqual(60, gaps[0]['seconds'])
        self.assertEqual(12, len(self.events('sampler-failed')))
        self.monitor.failing = False
        self.run_ticks(1)
        self.monitor.failing = True
        self.run_ticks(6)
        self.assertEqual(2, len(self.events('sampling-gap')))

    def test_a_failing_analysis_is_reported_and_the_loop_goes_on(self):
        def broken():
            raise ValueError('a malformed row')

        self.monitor.analyze = broken
        self.run_ticks(7)
        self.assertEqual(['analyze'], [e['step'] for e in self.events('sampler-failed')])
        self.assertEqual(7, self.monitor.calls.count('sample'))
        self.assertEqual(['Soak: the instrument failed'], [json.loads(r.data)['title'] for r in self.sent])

    def test_the_heartbeat_reads_in_minutes_on_a_short_run(self):
        self.assertEqual('45 min', soak.human(45 * 60))
        self.assertEqual('72.0 h', soak.human(72 * 3600))

    def test_every_step_runs_even_when_one_fails(self):
        self.monitor.failing = True
        self.run_ticks(1)
        self.assertEqual(['sample', 'scan_logs', 'scan_k6'], self.monitor.calls)


class CommandsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run_dir, self.cfg = make_run(Path(self.tmp.name).resolve())
        (self.run_dir / 'env').mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def chaos(self, fault, docker=None):
        args = argparse.Namespace(run_dir=str(self.run_dir), fault=fault, hold=5)
        states = [{'Service': s, 'State': 'running', 'Health': 'healthy'} for s in ('redis', 'postgres')]
        return quiet(soak.cmd_chaos, args, docker or FakeDocker(ps=states), lambda _seconds: None)

    def test_one_fault_at_a_time_and_the_rolling_restart_last(self):
        self.assertEqual(0, self.chaos('redis'))
        windows = soak.chaos_windows(self.run_dir)
        self.assertEqual(['redis'], [w.fault for w in windows])
        self.assertIsNotNone(windows[0].end)

        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(soak.utc_now()), 'fault': 'db',
                                                        'phase': 'start'})
        with self.assertRaises(soak.UsageError):
            self.chaos('upstream')
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(soak.utc_now()), 'fault': 'db',
                                                        'phase': 'end'})
        self.assertEqual(0, self.chaos('rolling'))
        with self.assertRaises(soak.UsageError):
            self.chaos('db')

    def test_a_failed_injection_still_closes_its_window(self):
        self.assertEqual(1, self.chaos('upstream', FakeDocker(fail={'stop'})))
        window = soak.chaos_windows(self.run_dir)[0]
        self.assertIsNotNone(window.end)
        self.assertFalse(soak.read_jsonl(self.run_dir / 'chaos.jsonl')[-1]['ok'])

    def test_no_fault_outside_the_load(self):
        soak.event(self.run_dir, 'load-ended')
        with self.assertRaises(soak.UsageError):
            self.chaos('redis')

    def test_down_collects_every_log_before_removing_the_stack(self):
        written = []

        def stream(command, path):
            written.append(path.name)
            path.write_text('log\n')
            return 0

        docker = FakeDocker()
        args = argparse.Namespace(run_dir=str(self.run_dir), keep=False)
        self.assertEqual(0, quiet(soak.cmd_down, args, docker, stream))
        self.assertEqual(len(soak.SERVICES), len(written))
        self.assertEqual('down', docker.commands[-1][6])
        self.assertTrue(soak.has_event(self.run_dir, 'down'))

    def test_down_keeps_the_stack_when_a_log_is_missing(self):
        docker = FakeDocker()
        args = argparse.Namespace(run_dir=str(self.run_dir), keep=False)
        self.assertEqual(1, quiet(soak.cmd_down, args, docker, lambda command, path: 1))
        self.assertEqual([], docker.commands)

    def test_analyze_needs_the_load(self):
        (self.run_dir / 'events.jsonl').unlink()
        self.assertEqual(2, quiet(soak.main, ['analyze', '--run-dir', str(self.run_dir)]))

    def test_k6_runs_on_its_own_cpus(self):
        cfg = dict(self.cfg, bind='127.0.0.1', port=18094, cpus={'k6': '12-15'})
        command = soak.k6_command(self.run_dir, cfg, 'load', 3600)
        self.assertEqual(['taskset', '-c', '12-15', 'k6', 'run'], command[:5])
        self.assertIn('DURATION=3600s', command)
        self.assertIn(f'--log-output=file={self.run_dir / "k6" / "load.log"}', command)


if __name__ == '__main__':
    unittest.main()
