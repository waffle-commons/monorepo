"""Tests for bench/soak/soak.py, the endurance harness ([STAB-01], plan 4.3), and the machine it drives.

  * prepare: a run directory of its own (never an existing one), its own copy of the stack, private env files with
    fresh secrets, the record with MAX_REQUESTS above the run's total, nothing left behind when the image is missing,
    and every argument that would spoil a run refused before anything is written;
  * a client VM: each command quoted into one SSH command, the shared connection opened once, the run sent to a new
    directory and its secrets removed at the end;
  * the faults: planned at their time in a process of their own, one at a time, the full pool lifted whatever happens;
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
import re
import shlex
import stat
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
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
soak_host = sys.modules['soak_host']

SUBJECT = soak.soak_subject.load(soak.DEFAULT_SUBJECT)
SERVICES = tuple(SUBJECT['services'])

T0 = datetime(2026, 12, 23, 10, 0, tzinfo=timezone.utc)


def at(minutes: float) -> datetime:
    return T0 + timedelta(minutes=minutes)


class FakeDocker:
    """Answers the harness's docker commands from a table, those sent through SSH included; records every command."""

    def __init__(self, ps=None, stats='', execs=None, logs=None, fail=(), restarts=None):
        self.ps = ps if ps is not None else []
        self.stats = stats
        self.restarts = restarts or {}
        self.execs = execs or {}
        self.logs = logs or {}
        self.fail = set(fail)
        self.commands: list[list[str]] = []

    @staticmethod
    def service(container):
        return re.sub(r'^soak-unit-(.+)-1$', r'\1', container)

    def sent(self):
        """Every command as the machine that runs the stack received it."""
        return [shlex.split(cmd[-1]) if cmd[0] == 'ssh' else cmd for cmd in self.commands]

    def __call__(self, cmd, timeout=60):
        self.commands.append(cmd)
        cmd = shlex.split(cmd[-1]) if cmd[0] == 'ssh' else cmd
        if cmd[:2] == ['docker', 'exec']:
            answer = self.execs.get(self.service(cmd[4]), (0, '', ''))
            return answer(cmd[5:]) if callable(answer) else answer
        if cmd[:2] == ['docker', 'logs']:
            return 0, self.logs.get(self.service(cmd[-1]), ''), ''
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
            return 0, '', ''
        return 0, '', ''


def prepare_args(run_dir: Path, **overrides) -> argparse.Namespace:
    values = dict(run_dir=str(run_dir), run_id=None, subject=str(soak.DEFAULT_SUBJECT), image=['waffle-workspace:prod'],
                  client=None, client_dir=None, app_cpus='0-5', data_cpus='6-7', lb_cpus='8', k6_cpus='9-11',
                  rate=None, half_of=None, queue_rate=None, workers=None, tracker=None, bind=None, port=18094,
                  leak_alert=1.0, shakedown=False, ladder=False, faults=None, hold=120, ember='60s', set=[])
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
        database = soak.read_env(env / 'db.env')
        self.assertEqual(app['DB_PASSWORD'], database['SOAK_DB_PASSWORD'])
        self.assertNotEqual(app['DB_PASSWORD'], database['POSTGRES_PASSWORD'])
        secrets = [app[name] for name in SUBJECT['secrets']]
        self.assertEqual(len(secrets), len(set(secrets)))
        self.assertTrue(all(len(value) == 64 and int(value, 16) >= 0 for value in secrets))
        stack = soak.read_env(env / 'stack.env')
        self.assertEqual('soak-stab01-a', stack['SOAK_PROJECT'])
        self.assertEqual(str(env / 'app.env'), stack['SOAK_APP_ENV_FILE'])
        self.assertEqual('1', stack['WAFFLE_CONNECTION_TRACKER'])
        # The run's own copy of the stack, which the containers' users can read.
        self.assertEqual((soak.HERE / SUBJECT['compose']).read_text(), (run_dir / 'stack' / SUBJECT['compose']).read_text())
        for name in SUBJECT['files']:
            self.assertTrue((run_dir / 'stack' / name).stat().st_mode & stat.S_IROTH, name)

        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual({'WORKSPACE_IMAGE': {'reference': 'waffle-workspace:prod', 'id': 'sha256:abc'}}, run['images'])
        self.assertEqual(['upstream', 'redis', 'db', 'rolling'], [planned['fault'] for planned in run['faults']])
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

    def test_what_would_spoil_a_run_is_refused_before_anything_is_written(self):
        (self.root / 'none.json').write_text(json.dumps({'rate': 900, 'confirmed': False}))
        refused = {
            'no worker': {'workers': 0},
            'some CPU sets': {'data_cpus': None},
            'every interface': {'bind': '0.0.0.0'},
            'a client without its address': {'client': 'ubuntu@client'},
            'a variable nobody reads': {'set': ['WAFLE_AOT=0']},
            'an image for a variable nobody reads': {'image': ['OTHER_IMAGE=x']},
            'a fault nobody knows': {'faults': 'meteor@1h'},
            'a fault after the end': {'faults': 'redis@80h'},
            'a rolling restart that is not last': {'faults': 'rolling@1h,redis@2h'},
            'a rate no ladder confirmed': {'half_of': str(self.root / 'none.json')},
            'two rates': {'half_of': str(self.root / 'none.json'), 'rate': 5},
            'two profiles': {'shakedown': True, 'ladder': True},
        }
        for name, overrides in refused.items():
            run_dir = self.root / 'refused'
            docker = FakeDocker()
            with self.subTest(name=name), self.assertRaises(soak.UsageError):
                soak.cmd_prepare(prepare_args(run_dir, **overrides), docker)
            self.assertFalse(run_dir.exists(), name)

    def test_the_rate_is_half_of_a_measured_breaking_point(self):
        point = self.root / 'breaking-point.json'
        point.write_text(json.dumps({'rate': 901, 'confirmed': True, 'limited_by': 'subject'}))
        run_dir = self.root / 'half'
        quiet(soak.cmd_prepare, prepare_args(run_dir, half_of=str(point)), FakeDocker())
        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual(450, run['rate'])
        self.assertEqual({'file': str(point), 'breaking_point': 901, 'limited_by': 'subject'}, run['half_of'])

    def test_a_variable_of_the_compose_file_and_no_recorder(self):
        run_dir = self.root / 'control'
        quiet(soak.cmd_prepare, prepare_args(run_dir, set=['CADDY_SHUTDOWN_DELAY=0s', 'WAFFLE_AOT=0'], ember='off',
                                             app_cpus=None, data_cpus=None, lb_cpus=None), FakeDocker())
        stack = soak.read_env(run_dir / 'env' / 'stack.env')
        self.assertEqual(('0s', '0'), (stack['CADDY_SHUTDOWN_DELAY'], stack['WAFFLE_AOT']))
        self.assertEqual('', stack['APP_CPUS'])
        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual({'CADDY_SHUTDOWN_DELAY': '0s', 'WAFFLE_AOT': '0'}, run['overrides'])
        self.assertEqual({}, soak.Stack(run_dir, run, FakeDocker()).recorders)

    def client_args(self, run_dir):
        return prepare_args(run_dir, client='ubuntu@client', client_dir='/srv/soak runs/a', bind='10.0.0.7')

    def test_the_subject_s_own_workers_unless_told_otherwise(self):
        for name, given, expected in (('shipped', None, SUBJECT['workers']), ('told', 9, 9)):
            with self.subTest(name=name):
                run_dir = self.root / name
                quiet(soak.cmd_prepare, prepare_args(run_dir, workers=given), FakeDocker())
                self.assertEqual(expected, json.loads((run_dir / 'run.json').read_text())['workers'])
                self.assertEqual(str(expected), soak.read_env(run_dir / 'env' / 'stack.env')['WORKER_COUNT'])

    def test_a_client_vm_gets_the_run_in_a_directory_of_its_own(self):
        docker = FakeDocker()
        run_dir = self.root / 'remote'
        with mock.patch.object(soak_host, 'quietly', lambda _command: 0):
            quiet(soak.cmd_prepare, self.client_args(run_dir), docker)

        sent = docker.sent()
        self.assertEqual(['docker', 'image', 'inspect'], sent[0][:3])
        self.assertIn('mkdir -m 700 -- \'/srv/soak runs/a\'', sent[1][-1])
        self.assertEqual('rsync', docker.commands[2][0])
        self.assertEqual([str(run_dir / 'env'), str(run_dir / 'stack'), 'ubuntu@client:/srv/soak runs/a/'],
                         docker.commands[2][-3:])
        stack = soak.read_env(run_dir / 'env' / 'stack.env')
        self.assertEqual('/srv/soak runs/a/env/app.env', stack['SOAK_APP_ENV_FILE'])
        self.assertEqual('10.0.0.7', stack['SOAK_BIND'])

    def test_a_directory_that_exists_on_the_client_is_refused_and_nothing_stays_here(self):
        def runner(cmd, timeout=60):
            return (1, '', 'mkdir: File exists') if 'mkdir' in cmd[-1] else (0, 'sha256:abc', '')

        run_dir = self.root / 'remote'
        with mock.patch.object(soak_host, 'quietly', lambda _command: 0), \
                self.assertRaisesRegex(OSError, 'a run is never overwritten'):
            soak.cmd_prepare(self.client_args(run_dir), runner)
        self.assertFalse(run_dir.exists())

    def test_the_shakedown_profile_and_an_override(self):
        run_dir = self.root / 'shake'
        quiet(soak.cmd_prepare, prepare_args(run_dir, shakedown=True, interval='30s', tracker='off'), FakeDocker())
        run = json.loads((run_dir / 'run.json').read_text())
        self.assertEqual('shakedown', run['profile'])
        self.assertEqual(45 * 60, run['timing_s']['duration'])
        self.assertEqual(30, run['timing_s']['interval'])
        self.assertEqual('0', soak.read_env(run_dir / 'env' / 'stack.env')['WAFFLE_CONNECTION_TRACKER'])
        # The rehearsal plays every fault the stack has, once.
        self.assertEqual(sorted(SUBJECT['faults']), sorted(planned['fault'] for planned in run['faults']))


class SubjectTest(unittest.TestCase):
    """The shipped description, against the compose file it describes, and what a wrong one costs."""

    def test_it_describes_its_compose_file(self):
        text = (soak.HERE / SUBJECT['compose']).read_text()
        body = text[text.index('\nservices:\n'):text.index('\nnetworks:\n')]
        declared = set(re.findall(r'^  ([a-z0-9-]+):', body, re.M))
        run_once = {stage['run'] for stage in SUBJECT['stages'] if 'run' in stage}
        self.assertEqual(set(SERVICES) | run_once | set(SUBJECT['recorders']), declared)
        for recorder, replica in SUBJECT['recorders'].items():
            self.assertRegex(body, rf'(?s)\n  {recorder}:.*?network_mode: "service:{replica}"')
        for variable in SUBJECT['images']:
            self.assertIn('${' + variable, text)
        for name in SUBJECT['files']:
            self.assertIn(f'source: ./{name}', text)
        self.assertIn(f'SOAK_DB_ROLE: {SUBJECT["database"]["role"]}', text)
        self.assertIn(f'POSTGRES_USER: {SUBJECT["database"]["admin"]}', text)

    def test_its_files_and_scenario_exist(self):
        for source in (SUBJECT['compose'], SUBJECT['scenario'], *SUBJECT['files'].values()):
            self.assertTrue((soak.HERE / source).is_file(), source)

    def test_a_wrong_description_is_refused(self):
        wrong = {
            'an unknown key': {'colour': 'red'},
            'an unknown probe': {'services': {**SUBJECT['services'], 'lb': 'telepathy'}},
            'an unknown action': {'faults': {'x': {'action': 'meteor', 'services': [], 'scope': []}}},
            'a service nobody declares': {'watched': ['app-9']},
            'a service nothing starts': {'services': {**SUBJECT['services'], 'forgotten': 'state'}},
            'a role that is no identifier': {'database': {**SUBJECT['database'], 'role': "x'; drop"}},
            'no worker': {'workers': 0},
            'a worker count in words': {'workers': '4'},
        }
        for name, change in wrong.items():
            with self.subTest(name=name), self.assertRaises(soak.SubjectError):
                soak.soak_subject.parse({**SUBJECT, **change})
        with self.assertRaisesRegex(soak.SubjectError, 'missing keys'):
            soak.soak_subject.parse({})


class HostTest(unittest.TestCase):
    """The client VM: what is sent, and that the shared connection is opened once."""

    host = soak_host.Host('/srv/run', 'ubuntu@client')

    def test_a_command_travels_as_one_quoted_string(self):
        command = ['sh', '-c', 'echo "$HOME"; it\'s'], ['docker', 'ps']
        for original in command:
            sent = self.host.command(original)
            self.assertEqual(('ssh', 'ubuntu@client'), (sent[0], sent[-2]))
            self.assertEqual(original, shlex.split(sent[-1]))
        self.assertEqual(['docker', 'ps'], soak_host.Host('/srv/run').command(['docker', 'ps']))

    def test_the_shared_connection_is_opened_only_when_none_answers(self):
        for answers, opened in ((0, 0), (255, 1)):
            calls = []

            def start(command):
                calls.append(command)
                return answers if 'check' in command else 0

            with mock.patch.object(soak_host, 'quietly', start):
                self.host.connect()
            self.assertEqual(opened, sum('ControlMaster=yes' in command for command in calls))
        with mock.patch.object(soak_host, 'quietly', lambda _command: self.fail('a local run opens no connection')):
            soak_host.Host('/srv/run').connect()
            soak_host.Host('/srv/run').disconnect()

    def test_the_run_goes_there_and_comes_away_through_a_real_shell(self):
        """A stand-in for ssh runs each command in this machine's shell: the quoting and rsync are the real ones."""
        with tempfile.TemporaryDirectory() as name:
            root = Path(name).resolve()
            (root / 'bin').mkdir()
            ssh = root / 'bin' / 'ssh'
            # rsync's own command: the options, the host, then the words of the remote command.
            ssh.write_text('#!/bin/sh\nwhile [ "${1#-}" != "$1" ]; do shift 2; done\nshift\nexec sh -c "$*"\n')
            ssh.chmod(0o755)
            run_dir = root / 'run'
            (run_dir / 'env').mkdir(parents=True)
            (run_dir / 'env' / 'app.env').write_text('A=1\n')
            (run_dir / 'env' / 'app.env').chmod(0o600)
            (run_dir / 'stack' / 'lb').mkdir(parents=True)
            (run_dir / 'stack' / 'lb' / 'Caddyfile').write_text(':80\n')
            host = soak_host.Host(str(root / 'client' / 'runs' / 'a'), 'ubuntu@client')
            path = {'PATH': f'{root / "bin"}:{os.environ["PATH"]}'}
            with mock.patch.dict(os.environ, path):
                host.send(run_dir, ('env', 'stack'), soak.run_command)
                there = Path(host.directory)
                self.assertEqual('A=1\n', (there / 'env' / 'app.env').read_text())
                self.assertEqual(0o600, stat.S_IMODE((there / 'env' / 'app.env').stat().st_mode))
                self.assertEqual(0o700, stat.S_IMODE(there.stat().st_mode))
                self.assertTrue((there / 'stack' / 'lb' / 'Caddyfile').is_file())
                with self.assertRaisesRegex(OSError, 'never overwritten'):
                    host.send(run_dir, ('env', 'stack'), soak.run_command)
                self.assertEqual(0, host.forget(('env', 'stack'), soak.run_command))
            self.assertFalse(there.exists())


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
frankenphp_worker_queue_depth{worker="/app/public/index.php"} 3
frankenphp_busy_workers{worker="/app/public/index.php"} 2
frankenphp_opcache_restarts{reason="hash"} 0
frankenphp_opcache_restarts{reason="oom"} 0
"""
THREADS = json.dumps({'ThreadDebugStates': [
    {'Name': 'Regular PHP Thread', 'MemoryUsage': 999},
    {'Name': 'Worker PHP Thread - /app/public/index.php', 'MemoryUsage': 4_000_000},
    {'Name': 'Worker PHP Thread - /app/public/index.php', 'MemoryUsage': 5_000_000},
]}, indent=4)
MACHINE = ('MemAvailable:    2048000 kB\ncpu  600 0 200 1000 100 0 50 50 0 0\n'
           'overlay 53000000000 13000000000 40000000000 25% /\n')
PROC = 'VmRSS:\t  81234 kB\nThreads:\t17\nfds: 42\n'


def app_probe(waffle=WAFFLE_METRICS, caddy=CADDY_METRICS, proc=PROC, threads=THREADS, machine=MACHINE) -> str:
    return f'\n@@waffle\n{waffle}\n@@caddy\n{caddy}\n@@threads\n{threads}\n@@host\n{machine}\n@@proc\n{proc}'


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
        self.assertEqual((3, 2), (row['fp_queue'], row['fp_busy']))
        quiet_queue = CADDY_METRICS.replace('frankenphp_worker_queue_depth{worker="/app/public/index.php"} 3\n', '')
        self.assertEqual(0, soak.parse_app_probe(app_probe(caddy=quiet_queue))['fp_queue'])

    def test_the_heap_of_every_worker_and_none_of_a_regular_thread(self):
        row = soak.parse_app_probe(app_probe())
        self.assertEqual((9_000_000, 5_000_000), (row['heap_sum'], row['heap_max']))
        for broken in ('', '404 page not found', '{}', '{"ThreadDebugStates": []}'):
            with self.subTest(broken=broken):
                self.assertNotIn('heap_sum', soak.parse_app_probe(app_probe(threads=broken)))

    def test_the_machine_under_the_container(self):
        row = soak.parse_app_probe(app_probe())
        self.assertEqual(2048000 * 1024, row['host_mem_avail'])
        self.assertEqual(40000000000, row['host_disk_free'])
        # user, system, softirq and steal; idle and iowait are not work.
        self.assertEqual((900, 2000, 50), (row['host_cpu_busy'], row['host_cpu_total'], row['host_cpu_steal']))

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
            'benign': '{"channel":"core","message":"AOT compiled normalizers loaded — …","level":300}',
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
        'run_id': 'unit', 'project': 'soak-unit', 'subject': SUBJECT, 'profile': 'soak', 'ember': 0, 'faults': [],
        'hold_s': 5, 'workers': 4, 'cpus': {}, 'scenario': '/scenarios/soak.js', 'bind': '127.0.0.1', 'port': 18094,
        'leak_alert_mb_per_hour': 1.0, 'rate': 300,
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
        self.assertEqual({'total': 2, 'outside_windows': 1, 'outside_by_status': {'502': 1},
                          'by_fault': {'redis': {'fanout': {'503': 1}}}, 'unexpected': {'redis': {'fanout': 1}}},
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
        states = {service: 'running' for service in SERVICES}
        monitor = self.monitor(self.docker(states))
        monitor.sample()
        self.assertEqual([], self.sent)

        states['worker'] = 'exited'
        restarted = CADDY_METRICS + 'frankenphp_worker_restarts{worker="/app/public/index.php"} 1\n'
        monitor.stack.runner = self.docker(states, caddy=restarted)
        rows = monitor.sample()

        titles = [json.loads(request.data)['title'] for request in self.sent]
        self.assertIn('Soak: worker is exited', titles)
        self.assertIn('Soak: a app-1 worker restarted', titles)
        self.assertEqual(8, rows['postgres']['pg_clients'])
        self.assertEqual(9, rows['redis']['redis_clients'])
        self.assertEqual(2 * len(SERVICES), len(soak.read_csv(self.run_dir / 'samples.csv')))

    def test_a_5xx_seen_after_the_tail_but_grown_inside_it_is_a_reaction(self):
        states = {service: 'running' for service in SERVICES}
        for minute, phase in ((20, 'start'), (21, 'end')):
            soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(minute)), 'fault': 'upstream',
                                                            'phase': phase})

        def errors(count):
            return WAFFLE_METRICS.replace('status="503"} 2', f'status="503"}} {count}')

        # The recovery tail ends at minute 23 (2 minutes): one sample inside it, the next one just after it.
        monitor = self.monitor(self.docker(states))
        self.clock[0] = at(22.5)
        monitor.sample()
        monitor.stack.runner = self.docker(states, waffle=errors(5))
        self.clock[0] = at(23.5)
        monitor.sample()
        self.assertEqual(0, monitor.findings['http_5xx'])
        self.assertEqual([], self.sent)

        # The same growth over an interval wholly after the tail: a finding.
        monitor.stack.runner = self.docker(states, waffle=errors(9))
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
        states = {service: 'running' for service in SERVICES}
        monitor = self.monitor(self.docker(states))
        monitor.sample()
        monitor.stack.runner = self.docker(states, restarts={'worker': 1})
        rows = monitor.sample()
        self.assertEqual(1, rows['worker']['restarts'])
        self.assertEqual(['Soak: worker was restarted'], [json.loads(r.data)['title'] for r in self.sent])

        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(29)), 'fault': 'redis',
                                                        'phase': 'start'})
        monitor.stack.runner = self.docker(states, restarts={'worker': 2})
        monitor.alerts.last.clear()
        monitor.sample()
        self.assertEqual(1, len(self.sent))
        self.assertEqual('inside a chaos window', soak.read_jsonl(self.run_dir / 'alerts.jsonl')[-1]['held'])

    def test_a_stopped_recorder_is_news_and_never_a_finding(self):
        self.cfg['ember'] = 60
        monitor = self.monitor(self.docker({service: 'running' for service in SERVICES} | {'ember-1': 'exited',
                                                                                          'ember-2': 'running'}))
        monitor.sample()
        self.assertEqual([('Soak: ember-1 is exited', 'info')],
                         [(json.loads(r.data)['title'], json.loads(r.data)['priority']) for r in self.sent])
        self.assertEqual({}, {name: count for name, count in monitor.findings.items() if count})
        self.assertNotIn('ember-1', {row['service'] for row in soak.read_csv(self.run_dir / 'samples.csv')})

    def test_a_disk_that_fills_up_warns_before_it_ends_the_run(self):
        full = MACHINE.replace('40000000000 25%', '4000000000 95%')
        docker = self.docker({service: 'running' for service in SERVICES})
        docker.execs['app-1'] = (0, app_probe(machine=full), '')
        self.monitor(docker).sample()
        self.assertEqual(['Soak: little disk left under the stack'], [json.loads(r.data)['title'] for r in self.sent])

    def test_the_logs_of_a_client_that_does_not_answer_are_read_on_the_next_pass(self):
        self.cfg['client'] = {'ssh': 'ubuntu@client', 'dir': '/srv/run'}
        monitor = self.monitor(lambda cmd, timeout=60: (255, '', 'Connection timed out'))
        monitor.log_since = at(29)
        with self.assertRaisesRegex(OSError, 'Connection timed out'):
            monitor.scan_logs()
        self.assertEqual(at(29), monitor.log_since)
        self.assertEqual([], soak.read_csv(self.run_dir / 'logs.csv'))

    def test_two_soaks_on_one_phone_name_their_stack(self):
        self.alerts.label = 'workspace'
        self.alerts.notify('k', 'high', 'Soak: worker is exited', 'm')
        self.assertEqual('[workspace] Soak: worker is exited', json.loads(self.sent[0].data)['title'])

    def test_the_faulted_service_is_held_inside_its_window(self):
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(29)), 'fault': 'upstream',
                                                        'phase': 'start'})
        states = {service: 'running' for service in SERVICES}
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

    def test_a_fault_that_fails_more_than_its_own_requests_is_a_finding(self):
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(10)), 'fault': 'upstream', 'phase': 'start'})
        soak.append_jsonl(self.run_dir / 'chaos.jsonl', {'ts': soak.iso(at(12)), 'fault': 'upstream', 'phase': 'end'})
        (self.run_dir / 'k6' / 'load.log').write_text(''.join(
            json.dumps({'level': 'warning', 'time': soak.iso(at(11)),
                        'msg': json.dumps({'soak_failure': True, 'kind': kind, 'status': 503, 'error': 1503})}) + '\n'
            for kind in ('fanout', 'home', 'home')
        ))
        monitor = self.monitor(FakeDocker())
        monitor.scan_k6()

        self.assertEqual({'k6_unexpected': 2}, {name: count for name, count in monitor.findings.items() if count})
        self.assertEqual(['k6:reaction'], [json.loads(line)['key'] for line in
                                          (self.run_dir / 'alerts.jsonl').read_text().splitlines()])
        failures = soak.analyze_run(self.run_dir, self.cfg, at(13))['k6_failures']
        self.assertEqual({'upstream': {'fanout': {'503': 1}, 'home': {'503': 2}}}, failures['by_fault'])
        self.assertEqual({'upstream': {'home': 2}}, failures['unexpected'])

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
        self.assertEqual((2, 1, {'500': 1}), tuple(
            analysis['k6_failures'][name] for name in ('total', 'outside_windows', 'outside_by_status')))

    def test_log_errors_and_orphans(self):
        logs = {
            'app-1': '{"message":"AOT compiled normalizers loaded","level":300}\n'
                     '{"message":"Orphaned connection #1 was not released","level":300}\n'
                     '{"message":"boom","level":500}\n',
        }
        monitor = self.monitor(FakeDocker(logs=logs))
        monitor.log_since = at(29)
        monitor.scan_logs()
        # A line stamped by a client's clock slightly behind this one is not lost between two windows.
        self.assertEqual(at(30) - soak.LOG_MARGIN, monitor.log_since)

        rows = {row['service']: row for row in soak.read_csv(self.run_dir / 'logs.csv')}
        self.assertEqual(('1', '1', '1'), (rows['app-1']['benign'], rows['app-1']['orphan'], rows['app-1']['error']))
        self.assertEqual({'orphan': 1, 'log_error': 1}, dict(monitor.findings))
        self.assertEqual(2, len(self.sent))
        self.assertEqual(2, len(soak.read_jsonl(self.run_dir / 'log-events.jsonl')))


class FaultPlanTest(unittest.TestCase):
    """The planned faults, on a fake clock: each at its time, one at a time, a broken one told at once."""

    class Process:
        def __init__(self):
            self.code = None

        def poll(self):
            return self.code

        def wait(self, timeout):
            self.code = 0 if self.code is None else self.code

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run_dir = Path(self.tmp.name).resolve()
        self.now = [100.0]
        self.sent, self.started, self.findings = [], [], Counter()
        alerts = soak.Alerts(soak.AlertConfig('json', 'https://hooks.example/x'), self.run_dir / 'alerts.jsonl',
                             self.sent.append, lambda: self.now[0])

        def start(_run_dir, fault):
            self.started.append((fault, self.Process()))
            return self.started[-1][1]

        self.plan = soak.FaultPlan(self.run_dir, [{'fault': 'upstream', 'at_s': 60}, {'fault': 'redis', 'at_s': 90}],
                                   alerts, self.findings, lambda: self.now[0], start)

    def tearDown(self):
        self.tmp.cleanup()

    def tick(self, elapsed):
        self.now[0] = 100.0 + elapsed
        self.plan.tick()
        return [fault for fault, _ in self.started]

    def test_each_fault_starts_at_its_time_and_never_over_another(self):
        self.assertEqual([], self.tick(59))
        self.assertEqual(['upstream'], self.tick(60))
        self.assertEqual(['upstream'], self.tick(95))
        self.started[0][1].code = 0
        self.assertEqual(['upstream', 'redis'], self.tick(96))
        self.assertEqual(['fault-planned'] * 2, [e['event'] for e in soak.read_jsonl(self.run_dir / 'events.jsonl')])
        self.assertEqual([], self.sent)

    def test_a_fault_that_did_not_recover_is_critical(self):
        self.tick(60)
        self.started[0][1].code = 1
        self.tick(61)
        self.assertEqual(1, self.findings['faults'])
        self.assertEqual('critical', json.loads(self.sent[0].data)['priority'])

    def test_the_end_of_the_load_starts_nothing_and_waits_for_the_fault_in_progress(self):
        self.tick(60)
        self.now[0] = 100.0 + 95
        self.plan.finish()
        self.assertEqual(['upstream'], [fault for fault, _ in self.started])
        self.assertIsNone(self.plan.current)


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

    def test_an_unknown_fault_is_refused(self):
        with self.assertRaisesRegex(soak.UsageError, 'pool'):
            self.chaos('meteor')

    def test_a_restarted_replica_gets_its_recorder_back(self):
        (self.run_dir / 'run.json').write_text(json.dumps({**self.cfg, 'ember': 60}))
        docker = FakeDocker()
        self.assertEqual(0, self.chaos('rolling', docker))
        steps = [command[6:] for command in docker.commands if command[:2] == ['docker', 'compose']]
        self.assertEqual([['stop', '-t', '35', 'app-1'], ['start', 'app-1'], ['restart', '-t', '5', 'ember-1'],
                          ['stop', '-t', '35', 'app-2'], ['start', 'app-2'], ['restart', '-t', '5', 'ember-2']], steps)

    def full_pool(self, answer):
        statements = []

        def psql(command):
            statements.append(command[-1])
            return answer(command[-1], statements)

        return self.chaos('pool', FakeDocker(execs={'postgres': psql})), statements

    def test_the_full_pool_leaves_one_connection_then_lifts_the_limit(self):
        code, statements = self.full_pool(lambda _sql, _seen: (0, '8\n', ''))
        self.assertEqual(0, code)
        self.assertEqual(['alter role "waffle" connection limit 1', 'alter role "waffle" connection limit -1'],
                         [s for s in statements if s.startswith('alter')])
        self.assertTrue(statements[2].startswith('select count(pg_terminate_backend(pid))'))
        self.assertIn('waffle', statements[2])

    def test_the_limit_is_lifted_even_when_the_fault_fails_and_is_tried_again(self):
        def answer(sql, seen):
            if 'terminate' in sql:
                return 1, '', 'server closed the connection'
            if sql.endswith('limit -1') and sum(s.endswith('limit -1') for s in seen) < 3:
                return 2, '', 'the database system is starting up'
            return 0, '8', ''

        code, statements = self.full_pool(answer)
        self.assertEqual(1, code)
        self.assertEqual(3, sum(s.endswith('limit -1') for s in statements))
        self.assertIsNotNone(soak.chaos_windows(self.run_dir)[0].end)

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
        self.assertEqual(len(SERVICES), len(written))
        # Every profile: Ember's recorders sit behind one, and a plain `down` leaves their containers behind.
        self.assertEqual(['--profile', '*', 'down', '--volumes', '--remove-orphans'], docker.commands[-1][6:])
        self.assertTrue(soak.has_event(self.run_dir, 'down'))

    def test_down_leaves_no_secret_on_the_client(self):
        self.cfg['client'] = {'ssh': 'ubuntu@client', 'dir': '/srv/run'}
        (self.run_dir / 'run.json').write_text(json.dumps(self.cfg))
        docker = FakeDocker()
        args = argparse.Namespace(run_dir=str(self.run_dir), keep=False)
        with mock.patch.object(soak_host, 'quietly', lambda _command: 0):
            self.assertEqual(0, quiet(soak.cmd_down, args, docker, lambda command, path: 0))
        self.assertIn('down', docker.sent()[-2])
        self.assertEqual('rm -rf -- /srv/run/env /srv/run/stack && rmdir -- /srv/run', docker.sent()[-1][-1])

    def test_a_ladder_and_a_soak_never_share_a_run(self):
        args = argparse.Namespace(run_dir=str(self.run_dir), start=100, step='60s', no_alerts=True, alert_env='')
        with self.assertRaisesRegex(soak.UsageError, 'prepare a run of its own'):
            soak.cmd_ladder(args, FakeDocker())
        (self.run_dir / 'run.json').write_text(json.dumps({**self.cfg, 'profile': 'ladder'}))
        with self.assertRaisesRegex(soak.UsageError, 'soak.py ladder'):
            soak.cmd_run(args, FakeDocker())

    def test_a_client_whose_clock_is_off_is_refused(self):
        self.cfg['client'] = {'ssh': 'ubuntu@client', 'dir': '/srv/run'}
        for offset, refused in ((0.2, False), (3.0, True), (None, True)):
            def runner(_cmd, timeout=60):
                return (0, f'{soak.time.time() + offset}\n', '') if offset is not None else (127, '', 'no python3')

            stack = soak.Stack(self.run_dir, self.cfg, runner)
            with self.subTest(offset=offset):
                if refused:
                    with self.assertRaises(soak.UsageError):
                        soak.check_clocks(stack)
                else:
                    self.assertAlmostEqual(offset, soak.check_clocks(stack), places=1)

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
