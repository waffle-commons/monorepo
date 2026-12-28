#!/usr/bin/env python3
"""bench/spk01/spk01.py — the harness of the SPK-01 gate ([SPK-01] [ASYNC-01], D11; bench/spk01/README.md).

What a request's deferred tasks cost the worker, and whether they stay off its response, measured on the workspace
production image's /bench/defer route. A throughput figure never comes from a generator on the measured host (D4):
a client VM serves the subject, a generator drives it over the private network.

    spk01.py serve-start --run-dir <dir> --image <image> --bind <its private address> [...]   on the client VM
    spk01.py serve-stop  --run-dir <dir>                                                      on the client VM
    spk01.py drive --ssh <target> --bind <address> --remote-umbrella <path> --remote-run-dir <path>
                   --image <image> --run-dir <dir> [k6 knobs]                                 on the generator
    spk01.py local --run-dir <dir> --image <image> [k6 knobs]       one machine: a function check, never a figure
    spk01.py analyze --run-dir <dir>                                                          anywhere

serve-start brings the subject up (docker-compose.spk01.yml next to this file), records the environment
(bench/scripts/host-record.py) and starts the CPU sampler, which reads the container's cgroup counters once a second
on the host. serve-stop stops the sampler, keeps the logs, counts the runner's own warnings and removes the stack.
drive runs both over SSH around k6 (bench/k6/scenarios/spk01-deferral.js) and copies the client's run back without its
env/. analyze lines each k6 step up with the CPU samples, fits the cost per deferred task with its 95 % bound and
checks the thresholds fixed before the first run (THRESHOLDS below; bench/spk01/GATE-RESULT.template.md).

Standard library only: it runs on the measurement VMs as they come. The soak harness's helpers are shared
(bench/soak/soak.py): the private env files, the run's events, the log classes.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable

HERE = Path(__file__).resolve().parent
BENCH = HERE.parent
UMBRELLA = BENCH.parent
COMPOSE_FILE = HERE / 'docker-compose.spk01.yml'
SCENARIO = BENCH / 'k6' / 'scenarios' / 'spk01-deferral.js'
HOST_RECORD = BENCH / 'scripts' / 'host-record.py'

sys.path.insert(0, str(BENCH / 'soak'))
import soak  # noqa: E402  (the soak harness's helpers: env files, events, log classes)

# Fixed on 2026-12-09, before the first measurement run (benchmark-gate protocol, step 3). The saturation steps, T3's
# saturated terms and the closed-model validity rule are a method amendment of the same day, made after the laptop's
# two function checks and before any measurement: the bound is unchanged, the gate only stricter.
THRESHOLDS = {
    # T2: deferring the heavy profile's work leaves at most this share of it on the response (median latency).
    'off_response_share': 0.10,
    # T3: the 95 % upper bound of the runner's own cost per deferred task, in microseconds: its CPU at low load (the
    # overhead steps' line), then its CPU and the time it holds its worker with every worker busy (the saturation
    # steps, over the repeats). A task can hold its worker longer than it uses the CPU: the worker count pays that.
    'cost_per_task_us': 50.0,
}
# What makes a step's figure usable. Open model: the offered rate held, the subject below 80 % of its CPUs (else the
# latency includes queueing). Closed model: the subject's workers set the pace, not the generator: at least two
# virtual users per worker, and the virtual users waiting on the subject at least 90 % of the time. The CPUs need not
# be saturated there: a task that holds its worker off the CPU is a result, not a broken run.
VALIDITY = {
    'rate_held': 0.99,
    'open_utilisation_max': 0.80,
    'vus_per_worker_min': 2,
    'client_waiting_min': 0.90,
    'sample_gap_s': 5.0,
}
TRIM_S = 5.0
SAMPLE_FIELDS = ('ts', 'usage_usec', 'user_usec', 'system_usec', 'nr_throttled', 'throttled_usec', 'memory_bytes',
                 'machine_busy', 'machine_total')
# The runner's own warnings and errors (async DeferredTaskRunner, waffle DeferredTaskFlushListener).
RUNNER_MARKERS = (
    'deferred task(s) were still pending',
    'was still suspended after its single cooperative resume',
    'Deferred task "',
    'Deferred-task flush failed',
    'budget',
)
MACHINE_STAT = Path('/proc/stat')
SERVICES = ('app', 'postgres', 'redis')
RUN_ID = re.compile(r'[a-z0-9][a-z0-9_-]{0,40}')
SSH_TARGET = re.compile(r'[A-Za-z0-9._@-]+')
ABSOLUTE_PATH = re.compile(r'/[A-Za-z0-9._/-]+')
IMAGE = re.compile(r'[A-Za-z0-9][A-Za-z0-9._/:@-]*')
CPUSET = re.compile(r'[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*')
IPV4 = re.compile(r'(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}')
DURATION = re.compile(r'[0-9]+[smh]')
# Student's t at 97.5 % by degrees of freedom: a fit over a few repeats is not a normal sample.
T975 = {1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
        11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131, 16: 2.120, 18: 2.101, 20: 2.086, 25: 2.060,
        30: 2.042}

EXIT_OK, EXIT_FINDINGS, EXIT_USAGE, EXIT_EXISTS = soak.EXIT_OK, soak.EXIT_FINDINGS, soak.EXIT_USAGE, soak.EXIT_EXISTS

Runner = Callable[[list[str], float], tuple[int, str, str]]


class UsageError(Exception):
    pass


class RunExists(Exception):
    pass


# --- small helpers --------------------------------------------------------------------------------------------

def check(pattern: re.Pattern[str], value: str, what: str) -> str:
    """A value interpolated into a command line, or an SSH one: plain characters only."""
    if not pattern.fullmatch(value):
        raise UsageError(f'{what}: {value!r} is not a plain value ({pattern.pattern})')
    return value


def cpu_count(cpuset: str) -> int:
    count = 0
    for part in check(CPUSET, cpuset, 'CPU set').split(','):
        first, _, last = part.partition('-')
        count += (int(last) - int(first) + 1) if last else 1
    return count


def cpu_sets(args: argparse.Namespace) -> int | None:
    """The subject's CPU count when it is given CPU sets, None when the stack has the machine to itself."""
    if bool(args.app_cpus) != bool(args.data_cpus):
        raise UsageError('--app-cpus and --data-cpus: both, or none (the stack has the machine)')
    if not args.app_cpus:
        return None
    cpu_count(args.data_cpus)
    return cpu_count(args.app_cpus)


def new_run_dir(path: Path) -> Path:
    if path.exists():
        raise RunExists(f'{path} exists: a run is never overwritten, give each run its own directory')
    resolved = path.resolve()
    if resolved == UMBRELLA or UMBRELLA in resolved.parents:
        # env/ holds the subject's secrets: inside the checkout, one `git add` would publish them.
        raise UsageError(f'{path} is inside the checkout: put runs outside it (e.g. ~/spk01-runs/<run id>)')
    if ':' in str(path):
        raise UsageError('the run directory must not contain ":" (k6 reads it as a log option)')
    return path


def run_id_of(args: argparse.Namespace, run_dir: Path) -> str:
    run_id = (args.run_id or run_dir.name).lower()
    if not RUN_ID.fullmatch(run_id):
        raise UsageError(f'run id {run_id!r}: lowercase letters, digits, "-" and "_" (a Compose project name)')
    return run_id


def machine_cpus(runner: Runner) -> int:
    """The CPUs Docker has: on a measurement VM, the stack's own machine, all of them the subject's."""
    code, out, err = runner(['docker', 'info', '--format', '{{.NCPU}}'], 30)
    if code != 0 or not out.strip().isdigit():
        raise UsageError(f'the machine\'s CPU count is unknown: {soak.tail(err, 2)}')
    return int(out.strip())


def compose(run_dir: Path, *args: str) -> list[str]:
    return ['docker', 'compose', '--env-file', str(run_dir / 'env' / 'stack.env'), '-f', str(COMPOSE_FILE), *args]


def load_json(path: Path) -> dict:
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        raise UsageError(f'{path}: a JSON object was expected')
    return data


def readyz(url: str) -> int:
    request = urllib.request.Request(url, headers={'Host': 'localhost'})
    try:
        with urllib.request.urlopen(request, timeout=2) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
    except (urllib.error.URLError, OSError):
        return 0


# --- the CPU sampler ------------------------------------------------------------------------------------------

def cgroup_dir(container: str, root: Path = Path('/sys/fs/cgroup')) -> Path | None:
    """The container's cgroup on the host: the systemd driver's scope, else the cgroupfs driver's folder."""
    for candidate in (root / 'system.slice' / f'docker-{container}.scope', root / 'docker' / container):
        if (candidate / 'cpu.stat').is_file():
            return candidate
    return None


def parse_cgroup(text: str) -> dict[str, int]:
    """cpu.stat's `name value` lines, memory.current's lone number, then the machine's own CPU line."""
    values: dict[str, int] = {}
    for line in text.splitlines():
        if (times := soak.soak_ladder.cpu_times(line)) is not None:
            values['machine_busy'], values['machine_total'] = times
            continue
        parts = line.split()
        if len(parts) == 2 and parts[1].isdigit():
            values[parts[0]] = int(parts[1])
        elif len(parts) == 1 and parts[0].isdigit():
            values['memory_bytes'] = int(parts[0])
    return values


def read_counters(container: str, cgroup: Path | None, runner: Runner) -> dict[str, int] | None:
    if cgroup is not None:
        try:
            text = (cgroup / 'cpu.stat').read_text() + (cgroup / 'memory.current').read_text()
        except OSError:
            return None
        if MACHINE_STAT.exists():
            text += MACHINE_STAT.read_text().partition('\n')[0]
    else:
        # Docker Desktop keeps the cgroups inside its VM: read them from inside the container (a function check).
        code, text, _ = runner(['docker', 'exec', container, 'cat', '/sys/fs/cgroup/cpu.stat',
                                '/sys/fs/cgroup/memory.current', '/proc/stat'], 10)
        if code != 0:
            return None
    values = parse_cgroup(text)
    return values if 'usage_usec' in values else None


def cmd_sample(args: argparse.Namespace, runner: Runner = soak.run_command, clock: Callable[[], float] = time.time,
               sleep: Callable[[float], None] = time.sleep, limit: int | None = None) -> int:
    run_dir = Path(args.run_dir)
    cgroup = Path(args.cgroup) if args.cgroup else None
    stopping = []
    signal.signal(signal.SIGTERM, lambda *_: stopping.append(True))
    path = run_dir / 'cpu.csv'
    fresh = not path.exists()
    taken = 0
    with path.open('a', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=SAMPLE_FIELDS, extrasaction='ignore')
        if fresh:
            writer.writeheader()
        next_tick = time.monotonic()
        while not stopping and (limit is None or taken < limit):
            before = clock()
            values = read_counters(args.container, cgroup, runner)
            after = clock()
            if values is not None:
                row = {name: values.get(name, '') for name in SAMPLE_FIELDS[1:]}
                writer.writerow({'ts': f'{(before + after) / 2:.3f}', **row})
                handle.flush()
            taken += 1
            next_tick += args.interval
            sleep(max(0.0, next_tick - time.monotonic()))
    return EXIT_OK


def read_samples(path: Path) -> list[dict[str, float]]:
    rows = []
    for row in soak.read_csv(path):
        try:
            values = {'ts': float(row['ts']), 'usage_usec': float(row['usage_usec'])}
        except (KeyError, ValueError):
            continue
        for name in ('machine_busy', 'machine_total'):
            if row.get(name):
                values[name] = float(row[name])
        rows.append(values)
    return sorted(rows, key=lambda row: row['ts'])


def usage_at(samples: list[dict[str, float]], moment: float, counter: str = 'usage_usec') -> float | None:
    """A CPU counter at a moment, interpolated between the two samples around it."""
    for left, right in zip(samples, samples[1:]):
        if left['ts'] <= moment <= right['ts']:
            if counter not in left or counter not in right:
                return None
            span = right['ts'] - left['ts']
            share = (moment - left['ts']) / span if span > 0 else 0.0
            return left[counter] + share * (right[counter] - left[counter])
    return None


def machine_share(samples: list[dict[str, float]], begin: float, end: float) -> float | None:
    """How busy the whole machine was over [begin, end]: the subject, its database and its Redis together."""
    ends = [usage_at(samples, moment, counter) for counter in ('machine_busy', 'machine_total')
            for moment in (begin, end)]
    if None in ends or ends[3] <= ends[2]:
        return None
    return (ends[1] - ends[0]) / (ends[3] - ends[2])


def cpu_rate(samples: list[dict[str, float]], begin: float, end: float) -> dict | None:
    """CPU cores used over [begin, end], with the widest gap between the samples that cover it."""
    if end <= begin:
        return None
    first, last = usage_at(samples, begin), usage_at(samples, end)
    if first is None or last is None:
        return None
    covering = [row['ts'] for row in samples if begin - VALIDITY['sample_gap_s'] <= row['ts'] <= end
                + VALIDITY['sample_gap_s']]
    gaps = [b - a for a, b in zip(covering, covering[1:])]
    return {'cores': (last - first) / 1e6 / (end - begin), 'max_gap_s': max(gaps) if gaps else end - begin}


# --- statistics ------------------------------------------------------------------------------------------------

def t975(dof: int) -> float:
    if dof < 1:
        return math.inf
    known = [key for key in T975 if key <= dof]
    return T975[max(known)] if dof <= 30 else 1.96


def mean_ci(values: list[float]) -> dict | None:
    n = len(values)
    if n == 0:
        return None
    mean = sum(values) / n
    if n == 1:
        return {'n': 1, 'mean': mean, 'sd': None, 'lo95': None, 'hi95': None}
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / (n - 1))
    half = t975(n - 1) * sd / math.sqrt(n)
    return {'n': n, 'mean': mean, 'sd': sd, 'lo95': mean - half, 'hi95': mean + half}


def fit_line(points: list[tuple[float, float]]) -> dict | None:
    """Least squares y = a + b·x, with b's 95 % bound from Student's t (independent residuals assumed)."""
    n = len(points)
    if n < 3:
        return None
    mean_x = sum(x for x, _ in points) / n
    mean_y = sum(y for _, y in points) / n
    sxx = sum((x - mean_x) ** 2 for x, _ in points)
    if sxx == 0:
        return None
    slope = sum((x - mean_x) * (y - mean_y) for x, y in points) / sxx
    intercept = mean_y - slope * mean_x
    residual = sum((y - intercept - slope * x) ** 2 for x, y in points)
    se = math.sqrt(residual / (n - 2) / sxx)
    half = t975(n - 2) * se
    return {'n': n, 'slope': slope, 'intercept': intercept, 'se': se, 'lo95': slope - half, 'hi95': slope + half}


# --- the analysis ----------------------------------------------------------------------------------------------

def metric(summary: dict, name: str, step: str) -> dict:
    found = summary.get('metrics', {}).get(f'{name}{{scenario:{step}}}', {})
    values = found.get('values', {}) if isinstance(found, dict) else {}
    return values if isinstance(values, dict) else {}


def start_of(summary: dict, k6_log: Path | None) -> float:
    """The epoch second the first scenario's clock started: setup()'s return, else its log line."""
    setup = summary.get('setup_data')
    if isinstance(setup, dict) and isinstance(setup.get('t0_ms'), (int, float)):
        return setup['t0_ms'] / 1000
    if k6_log is not None and k6_log.exists():
        for line in k6_log.read_text().splitlines():
            if 'spk01_t0_ms' in line:
                match = re.search(r'spk01_t0_ms\\?"?:\s*([0-9]+)', line)
                if match:
                    return int(match.group(1)) / 1000
    raise UsageError('the k6 summary carries no start time (setup_data.t0_ms): was it written by spk01-deferral.js?')


def step_metrics(summary: dict, step: dict, t0: float, samples: list[dict[str, float]], cpus: int,
                 rate: int, vus: int, workers: int | None, shared: bool = False) -> dict:
    name, duration = step['name'], float(step['duration_s'])
    count = float(metric(summary, 'http_reqs', name).get('count', 0))
    latency = metric(summary, 'http_req_duration', name)
    failed = round(float(metric(summary, 'http_req_failed', name).get('rate', 0)) * count)
    dropped = int(metric(summary, 'dropped_iterations', name).get('count', 0))
    rps = count / duration if duration > 0 else 0.0
    trim = min(TRIM_S, duration / 6)
    begin = t0 + float(step['offset_s']) + trim
    finish = t0 + float(step['offset_s']) + duration - trim
    cpu = cpu_rate(samples, begin, finish)
    # Without CPU sets the database and Redis share the subject's CPUs: the queue starts when the machine is full.
    shares = [cpu['cores'] / cpus if cpu and cpus else None, machine_share(samples, begin, finish) if shared else None]
    row = {key: step[key] for key in ('name', 'repeat', 'group', 'profile', 'mode', 'model', 'tasks', 'rounds',
                                      'work')}
    row.update({
        'requests': int(count), 'rps': rps, 'failed': failed, 'dropped': dropped,
        'med_ms': latency.get('med'), 'p95_ms': latency.get('p(95)'), 'p99_ms': latency.get('p(99)'),
        'cores': cpu['cores'] if cpu else None, 'max_gap_s': cpu['max_gap_s'] if cpu else None,
        'utilisation': max((share for share in shares if share is not None), default=None),
        'cpu_us_per_request': cpu['cores'] * 1e6 / rps if cpu and rps > 0 else None,
        # Every worker busy (closed model): each request held a worker workers / rps seconds (Little's law).
        'worker_us_per_request': workers * 1e6 / rps if step['model'] == 'closed' and workers and rps > 0 else None,
        'client_waiting': None,
    })
    issues = []
    if cpu is None:
        issues.append('no CPU samples cover the step')
    elif cpu['max_gap_s'] > VALIDITY['sample_gap_s']:
        issues.append(f'a {cpu["max_gap_s"]:.1f} s gap in the CPU samples')
    if step['model'] == 'open':
        if rps < VALIDITY['rate_held'] * rate or dropped > 0:
            issues.append(f'the offered rate was not held ({rps:.1f} of {rate} rps, {dropped} dropped)')
        if row['utilisation'] is not None and row['utilisation'] > VALIDITY['open_utilisation_max']:
            issues.append(f'the subject ran at {row["utilisation"]:.0%} of its CPUs: latency includes queueing')
    else:
        # The share of the time the virtual users spent waiting on the subject: rps × mean latency / VUs.
        avg = latency.get('avg')
        waiting = rps * float(avg) / 1000 / vus if isinstance(avg, (int, float)) and vus > 0 else None
        row['client_waiting'] = waiting
        if waiting is None or waiting < VALIDITY['client_waiting_min']:
            share = 'an unknown share' if waiting is None else f'{waiting:.0%}'
            issues.append(f'the virtual users waited on the subject {share} of the time: the generator set the pace')
    if failed:
        issues.append(f'{failed} failed requests')
    row['issues'] = issues
    return row


def by(rows: list[dict], **fields: object) -> list[dict]:
    return [row for row in rows if all(row.get(key) == value for key, value in fields.items())]


def one(rows: list[dict], **fields: object) -> dict | None:
    found = by(rows, **fields)
    return found[0] if len(found) == 1 else None


def analyze_run(summary: dict, samples: list[dict[str, float]], cpus: int, workers: int | None, end: dict,
                function_check: bool, k6_log: Path | None = None, shared: bool = False) -> dict:
    meta = summary.get('spk01')
    if not isinstance(meta, dict) or not isinstance(meta.get('plan'), list):
        raise UsageError('the k6 summary carries no SPK-01 plan: was it written by spk01-deferral.js?')
    t0 = start_of(summary, k6_log)
    rate = int(meta['rate'])
    vus = int(meta.get('vus', 0))
    rows = [step_metrics(summary, step, t0, samples, cpus, rate, vus, workers, shared) for step in meta['plan']]
    repeats = sorted({row['repeat'] for row in rows})

    # The runner's own cost: CPU per request against the deferred task count, work 0.
    overhead = [(float(row['tasks']), row['cpu_us_per_request']) for row in by(rows, group='overhead')
                if row['profile'] in ('none', 'zero16', 'zero64') and row['cpu_us_per_request'] is not None]
    cost = fit_line(overhead)
    rounds = []
    for repeat in repeats:
        eight, flat = one(rows, group='overhead', profile='zero8x8', repeat=repeat), one(
            rows, group='overhead', profile='zero64', repeat=repeat)
        if eight and flat and eight['cpu_us_per_request'] is not None and flat['cpu_us_per_request'] is not None:
            rounds.append((eight['cpu_us_per_request'] - flat['cpu_us_per_request']) / 7)

    # The same cost with every worker busy (closed model, work 0): 64 tasks against none, per repeat, in CPU and in
    # the time a task holds its worker.
    saturated, held = [], []
    for repeat in repeats:
        busy, idle = one(rows, group='saturation', profile='zero64', repeat=repeat), one(
            rows, group='saturation', profile='none', repeat=repeat)
        if not busy or not idle:
            continue
        tasks = busy['tasks'] * busy['rounds']
        if busy['cpu_us_per_request'] is not None and idle['cpu_us_per_request'] is not None:
            saturated.append((busy['cpu_us_per_request'] - idle['cpu_us_per_request']) / tasks)
        if busy['worker_us_per_request'] is not None and idle['worker_us_per_request'] is not None:
            held.append((busy['worker_us_per_request'] - idle['worker_us_per_request']) / tasks)
    saturated_cost, worker_cost = mean_ci(saturated), mean_ci(held)

    profiles = {}
    for profile in ('light', 'heavy'):
        hashes, deferral, shares, capacity = [], [], [], []
        for repeat in repeats:
            step = {mode: one(rows, group='latency', profile=profile, mode=mode, repeat=repeat)
                    for mode in ('none', 'deferred', 'inline')}
            if all(step.values()):
                work = step['inline']['tasks'] * step['inline']['rounds'] * step['inline']['work']
                cpu = {mode: row['cpu_us_per_request'] for mode, row in step.items()}
                if None not in cpu.values() and work > 0:
                    hashes.append((cpu['inline'] - cpu['none']) / work)
                    deferral.append((cpu['deferred'] - cpu['inline']) / step['deferred']['tasks'])
                med = {mode: row['med_ms'] for mode, row in step.items()}
                if None not in med.values() and med['inline'] > med['none']:
                    shares.append((med['deferred'] - med['none']) / (med['inline'] - med['none']))
            closed = {mode: one(rows, group='capacity', profile=profile, mode=mode, repeat=repeat)
                      for mode in ('none', 'deferred', 'inline')}
            if all(closed.values()) and closed['inline']['rps'] > 0 and closed['none']['rps'] > 0:
                capacity.append({'repeat': repeat, **{mode: row['rps'] for mode, row in closed.items()},
                                 'deferred_over_inline': closed['deferred']['rps'] / closed['inline']['rps'],
                                 'deferred_over_none': closed['deferred']['rps'] / closed['none']['rps']})
        profiles[profile] = {
            'us_per_hash': mean_ci(hashes),
            'deferral_us_per_task_with_work': mean_ci(deferral),
            'off_response_share': shares,
            'capacity': capacity,
        }

    issues = [f'{row["name"]}: {issue}' for row in rows for issue in row['issues']]
    if workers is None:
        issues.insert(0, 'the worker count is unknown (run.json): no worker time')
    elif vus < VALIDITY['vus_per_worker_min'] * workers:
        issues.insert(0, f'{vus} virtual users for {workers} workers: the closed-model steps need '
                         f'{VALIDITY["vus_per_worker_min"]} per worker to keep every worker busy')
    runner_lines = int(end.get('runner_lines', 0)) if end else 0
    # Every step at the budget's bound: 64 × 1 and 8 × 8, at low load and saturated.
    bound_failures = sum(row['failed'] for row in rows
                         if row['group'] in ('overhead', 'saturation') and row['profile'] in ('zero64', 'zero8x8'))
    heavy_shares = profiles['heavy']['off_response_share']
    bound = THRESHOLDS['cost_per_task_us']
    low_load = ('no fit' if cost is None else
                f'{cost["slope"]:.2f} µs, 95 % bound [{cost["lo95"]:.2f}, {cost["hi95"]:.2f}]')
    checks = {
        'T1': {'pass': bound_failures == 0 and runner_lines == 0 and bool(end),
               'detail': f'{bound_failures} failed requests at the 64-task steps; {runner_lines} runner warnings or '
                         'errors in the subject log' + ('' if end else '; no end record (serve-stop did not run)')},
        'T2': {'pass': len(heavy_shares) == len(repeats) and all(s <= THRESHOLDS['off_response_share']
                                                                for s in heavy_shares),
               'detail': 'heavy profile, share of the inline work left on the median response: '
                         + ', '.join(f'{s:.1%}' for s in heavy_shares)},
        'T3': {'pass': cost is not None and cost['hi95'] <= bound and bounded(saturated_cost, bound)
                       and bounded(worker_cost, bound),
               'detail': f'per deferred task: CPU at low load {low_load}; with every worker busy, CPU '
                         f'{interval(saturated_cost, unit=" µs")}, worker time {interval(worker_cost, unit=" µs")}'},
    }
    valid = not issues and bool(samples)
    if function_check:
        verdict = 'function check: no verdict (one machine, not a measurement)'
    elif not valid:
        verdict = 'invalid: the run does not support a figure (see issues); measure again'
    elif all(item['pass'] for item in checks.values()):
        verdict = 'proceed'
    else:
        verdict = 'returns to the maintainer: ' + ', '.join(name for name, item in checks.items()
                                                              if not item['pass'])
    return {
        'run_id': meta.get('run_id'), 'function_check': function_check, 'knobs': {
            key: meta.get(key) for key in ('target', 'rate', 'vus', 'step_s', 'rest_s', 'warmup_s', 'repeats')},
        'subject_cpus': cpus, 'cpus_shared': shared, 'thresholds': THRESHOLDS, 'validity': VALIDITY, 'steps': rows,
        'cost_per_task': cost, 'cost_per_task_saturated': saturated_cost, 'worker_time_per_task': worker_cost,
        'per_extra_round_us': mean_ci(rounds),
        'profiles': profiles,
        'checks': checks, 'issues': issues, 'valid': valid, 'verdict': verdict,
        'runner_lines': runner_lines, 'log_counts': end.get('log_counts', {}) if end else {},
    }


def bounded(stats: dict | None, bound: float) -> bool:
    """A mean whose 95 % upper bound exists (two values or more) and stays within the bound."""
    return stats is not None and stats.get('hi95') is not None and stats['hi95'] <= bound


def number(value: object, digits: int = 1) -> str:
    return f'{value:.{digits}f}' if isinstance(value, (int, float)) else 'n/a'


def interval(stats: dict | None, digits: int = 2, unit: str = '') -> str:
    if not stats:
        return 'n/a'
    if stats.get('lo95') is None:
        return f'{stats["mean"]:.{digits}f}{unit} (one value)'
    return f'{stats["mean"]:.{digits}f}{unit} [{stats["lo95"]:.{digits}f}, {stats["hi95"]:.{digits}f}]'


def render(result: dict) -> str:
    lines = [f'# SPK-01 analysis — {result["run_id"]}', '']
    if result['function_check']:
        lines += ['> **Function check on one machine: not a measurement. No figure from this file may be quoted.**', '']
    lines += [f'**Verdict:** {result["verdict"]}', '',
              f'Knobs: {json.dumps(result["knobs"], sort_keys=True)}; subject CPUs: {result["subject_cpus"]}.', '',
              '## Thresholds (fixed 2026-12-09, before the first run)', '',
              '| | Criterion | Result | Detail |', '|---|---|---|---|']
    criteria = {
        'T1': 'the budget holds at its bound: 0 failures at 64 tasks, 0 runner warnings or errors',
        'T2': f'deferral keeps ≥ {1 - THRESHOLDS["off_response_share"]:.0%} of the heavy work off the response',
        'T3': f'the runner costs ≤ {THRESHOLDS["cost_per_task_us"]:.0f} µs per deferred task (95 % bound): CPU at '
              'low load; CPU and worker time with every worker busy',
    }
    for name, item in result['checks'].items():
        lines.append(f'| {name} | {criteria[name]} | {"pass" if item["pass"] else "FAIL"} | {item["detail"]} |')
    cost = result['cost_per_task']
    lines += ['', '## The sizing rule, as measured', '']
    if cost:
        lines.append(f'- Worker CPU per request, work 0: {cost["intercept"]:.0f} µs, plus {cost["slope"]:.2f} µs '
                     f'per deferred task (95 % bound [{cost["lo95"]:.2f}, {cost["hi95"]:.2f}], {cost["n"]} steps).')
    lines.append(f'- With every worker busy, per deferred task: CPU '
                 f'{interval(result["cost_per_task_saturated"], unit=" µs")}; the time it holds its worker '
                 f'{interval(result["worker_time_per_task"], unit=" µs")} (what the worker count must cover).')
    lines.append(f'- Each drain round past the first: {interval(result["per_extra_round_us"], unit=" µs")}.')
    for profile, data in result['profiles'].items():
        lines.append(f'- {profile}: one hash costs {interval(data["us_per_hash"], 3, " µs")}; with work, deferral '
                     f'adds {interval(data["deferral_us_per_task_with_work"], unit=" µs")} per task over inline.')
        for item in data['capacity']:
            lines.append(f'  - capacity, repeat {item["repeat"]}: none {item["none"]:.0f} rps, deferred '
                         f'{item["deferred"]:.0f}, inline {item["inline"]:.0f} (deferred/inline '
                         f'{item["deferred_over_inline"]:.3f})')
    lines += ['', '## Steps', '',
              '| Step | rps | med ms | p99 ms | CPU cores | µs CPU / request | µs worker / request | failed | issues |',
              '|---|---|---|---|---|---|---|---|---|']
    for row in result['steps']:
        lines.append(f'| {row["name"]} | {number(row["rps"])} | {number(row["med_ms"], 2)} | '
                     f'{number(row["p99_ms"], 2)} | {number(row["cores"], 2)} | '
                     f'{number(row["cpu_us_per_request"], 0)} | {number(row["worker_us_per_request"], 0)} | '
                     f'{row["failed"]} | {"; ".join(row["issues"])} |')
    lines += ['', f'Subject log: {json.dumps(result["log_counts"], sort_keys=True)}; runner warnings or errors: '
              f'{result["runner_lines"]}.', '']
    return '\n'.join(lines)


# --- the logs ---------------------------------------------------------------------------------------------------

def scan_log(text: str) -> tuple[dict[str, int], list[str]]:
    """The soak's log classes, plus the runner's own warnings and errors (with up to 20 examples)."""
    counts: dict[str, int] = {}
    runner: list[str] = []
    for raw in text.splitlines():
        # `docker compose logs --timestamps` puts the time first.
        stamp, _, rest = raw.partition(' ')
        line = rest if re.fullmatch(r'\d{4}-\d{2}-\d{2}T\S+', stamp) else raw
        kind = soak.classify_log_line(line)
        counts[kind] = counts.get(kind, 0) + 1
        message = line
        if line.lstrip().startswith('{'):
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                record = None
            if isinstance(record, dict) and isinstance(record.get('message'), str):
                message = record['message']
        if kind in ('warning', 'error') and any(marker in message for marker in RUNNER_MARKERS):
            runner.append(line[:300])
    return counts, runner


# --- serve-start / serve-stop (the client VM) ---------------------------------------------------------------------

def cmd_serve_start(args: argparse.Namespace, runner: Runner = soak.run_command,
                    popen: Callable[..., subprocess.Popen] = subprocess.Popen,
                    wait: Callable[[Callable[[], bool], float], bool] = soak.wait_until) -> int:
    run_dir = new_run_dir(Path(args.run_dir).expanduser())
    run_id = run_id_of(args, run_dir)
    check(IPV4, args.bind, '--bind')
    if args.bind == '0.0.0.0':
        raise UsageError('--bind 0.0.0.0 would publish the subject on every interface: give the machine\'s private address')
    app_cpus = cpu_sets(args) or machine_cpus(runner)
    if not 1 <= args.workers <= 256 or not 1024 <= args.port <= 65535 or args.max_requests < 1:
        raise UsageError('--workers 1..256, --port 1024..65535, --max-requests above 0')
    check(IMAGE, args.image, '--image')
    code, image_id, err = runner(['docker', 'image', 'inspect', '-f', '{{.Id}}', args.image], 60)
    if code != 0:
        raise UsageError(f'image {args.image} not found (build it from the clean export): {soak.tail(err, 2)}')

    run_dir.mkdir(parents=True)
    env_dir = run_dir / 'env'
    env_dir.mkdir(mode=0o700)
    (run_dir / 'logs').mkdir()
    db_password = secrets.token_hex(32)
    # The same application as the soak's: its description names the secrets it needs.
    workspace = soak.soak_subject.load(soak.DEFAULT_SUBJECT)
    app_env = {name: secrets.token_hex(32) for name in workspace['secrets']}
    app_env['DB_PASSWORD'] = db_password
    soak.write_private(env_dir / 'app.env', app_env)
    soak.write_private(env_dir / 'db.env', {'POSTGRES_PASSWORD': db_password})
    project = f'spk01-{run_id}'
    soak.write_private(env_dir / 'stack.env', {
        'SPK01_PROJECT': project,
        'WORKSPACE_IMAGE': args.image,
        'SPK01_APP_ENV_FILE': str(env_dir / 'app.env'),
        'SPK01_DB_ENV_FILE': str(env_dir / 'db.env'),
        'MAX_REQUESTS': str(args.max_requests),
        'WORKER_COUNT': str(args.workers),
        'APP_CPUS': args.app_cpus or '',
        'DATA_CPUS': args.data_cpus or '',
        'SPK01_BIND': args.bind,
        'SPK01_PORT': str(args.port),
    })
    soak.write_new_json(run_dir / 'run.json', {
        'run_id': run_id, 'project': project, 'role': 'subject', 'image': args.image, 'image_id': image_id.strip(),
        'bind': args.bind, 'port': args.port, 'workers': args.workers, 'max_requests': args.max_requests,
        'cpus': {'app': args.app_cpus or '', 'app_count': app_cpus, 'data': args.data_cpus or ''},
        'function_check': bool(args.function_check), 'prepared_at': soak.iso(soak.utc_now()),
    })
    soak.event(run_dir, 'prepared')

    code, _, err = runner(compose(run_dir, 'up', '-d', '--wait', 'postgres', 'redis', 'app'), 600)
    if code != 0:
        soak.event(run_dir, 'up-failed', error=soak.tail(err))
        print(f'spk01: the stack did not come up:\n{soak.tail(err)}', file=sys.stderr)
        return EXIT_FINDINGS
    url = f'http://{args.bind}:{args.port}/readyz'
    if not wait(lambda: readyz(url) == 200, 180):
        soak.event(run_dir, 'up-failed', step='readyz')
        print(f'spk01: {url} did not answer 200 within 180 s', file=sys.stderr)
        return EXIT_FINDINGS
    containers = {}
    for service in SERVICES:
        code, out, _ = runner(compose(run_dir, 'ps', '-q', service), 60)
        containers[service] = out.strip()
    if not containers['app']:
        print('spk01: cannot resolve the app container', file=sys.stderr)
        return EXIT_FINDINGS

    record = ['python3', '-I', str(HOST_RECORD), '--out', str(run_dir / 'host.json'), '--run-id', run_id,
              '--umbrella', str(UMBRELLA), '--knob', 'ROLE=subject', '--knob', f'IMAGE={args.image}',
              '--knob', f'WORKERS={args.workers}', '--knob', f'MAX_REQUESTS={args.max_requests}',
              '--knob', f'APP_CPUS={args.app_cpus or "all"}', '--knob', f'DATA_CPUS={args.data_cpus or "all"}',
              '--knob', f'BIND={args.bind}:{args.port}', '--knob', f'FUNCTION_CHECK={int(bool(args.function_check))}']
    for service in SERVICES:
        if containers[service]:
            record += ['--container', containers[service]]
    for name in ('APP_ENV', 'MAX_REQUESTS', 'FRANKENPHP_CONFIG', 'WAFFLE_AOT', 'WAFFLE_CONNECTION_TRACKER'):
        record += ['--env-keep', name]
    code, _, err = runner(record, 120)
    if code != 0:
        print(f'spk01: the host record failed:\n{soak.tail(err)}', file=sys.stderr)
        return EXIT_FINDINGS

    cgroup = cgroup_dir(containers['app'])
    # Detached, stdin closed: over SSH an inherited stdin would keep the session, and `drive`, waiting. The
    # sampler keeps its own copy of the log's descriptor.
    with (run_dir / 'sampler.log').open('ab') as log:
        sampler = popen([sys.executable, '-I', str(Path(__file__).resolve()), 'sample', '--run-dir', str(run_dir),
                         '--container', containers['app'], '--cgroup', str(cgroup or ''), '--interval', '1'],
                        stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    soak.write_new_json(run_dir / 'serving.json', {
        'sampler_pid': sampler.pid, 'containers': containers,
        'sampling': 'cgroup on the host' if cgroup else 'docker exec (a function check only)',
        'cgroup': str(cgroup or ''), 'serving_since': soak.iso(soak.utc_now()),
    })
    soak.event(run_dir, 'serving', sampling='host' if cgroup else 'exec')
    print(f'spk01: serving {url} (run {run_id}); end with: spk01.py serve-stop --run-dir {run_dir}')
    return EXIT_OK


def cmd_serve_stop(args: argparse.Namespace, runner: Runner = soak.run_command,
                   stream: Callable[[list[str], Path], int] = soak.stream_to_file,
                   kill: Callable[[int, int], None] = os.kill,
                   sleep: Callable[[float], None] = time.sleep) -> int:
    run_dir = Path(args.run_dir).expanduser()
    serving = load_json(run_dir / 'serving.json')
    pid = serving.get('sampler_pid')
    if isinstance(pid, int):
        try:
            kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    # The sampler finishes its current tick and closes its file.
    sleep(1.5 if isinstance(pid, int) else 0)
    failed = []
    for service in SERVICES:
        if stream(compose(run_dir, 'logs', '--no-log-prefix', '--timestamps', service),
                  run_dir / 'logs' / f'{service}.log') != 0:
            failed.append(service)
    app_log = run_dir / 'logs' / 'app.log'
    counts, runner_lines = scan_log(app_log.read_text(errors='replace') if app_log.exists() else '')
    samples = read_samples(run_dir / 'cpu.csv') if (run_dir / 'cpu.csv').exists() else []
    soak.write_new_json(run_dir / 'end.json', {
        'ended_at': soak.iso(soak.utc_now()), 'cpu_samples': len(samples), 'logs_failed': failed,
        'log_counts': counts, 'runner_lines': len(runner_lines), 'runner_examples': runner_lines[:20],
    })
    if failed:
        print(f'spk01: could not collect the logs of {failed}: the stack is left up', file=sys.stderr)
        return EXIT_FINDINGS
    code, _, err = runner(compose(run_dir, 'down', '--volumes', '--remove-orphans'), 600)
    soak.event(run_dir, 'down', exit=code)
    if code != 0:
        print(f'spk01: docker compose down failed:\n{soak.tail(err)}', file=sys.stderr)
        return EXIT_FINDINGS
    print(f'spk01: stopped; {len(samples)} CPU samples, {len(runner_lines)} runner warnings or errors in the log')
    return EXIT_OK


# --- drive (G) and local (one machine) ---------------------------------------------------------------------------

def k6_command(run_dir: Path, target: str, run_id: str, args: argparse.Namespace) -> list[str]:
    for name in ('step', 'rest', 'warmup'):
        check(DURATION, getattr(args, name), f'--{name}')
    if not 1 <= args.rate <= 20000 or not 1 <= args.vus <= 2000 or not 1 <= args.repeats <= 20:
        raise UsageError('--rate 1..20000, --vus 1..2000, --repeats 1..20')
    return ['k6', 'run', '--log-format=json', f'--log-output=file={run_dir / "k6" / "k6.log"}',
            '-e', f'TARGET={target}', '-e', 'HOST_HEADER=localhost', '-e', f'RUN_ID={run_id}',
            '-e', f'RESULTS={run_dir / "k6"}', '-e', f'RATE={args.rate}', '-e', f'VUS={args.vus}',
            '-e', f'STEP={args.step}', '-e', f'REST={args.rest}', '-e', f'WARMUP={args.warmup}',
            '-e', f'REPEATS={args.repeats}', str(SCENARIO)]


def run_k6(command: list[str], out: Path) -> int:
    with out.open('xb') as handle:
        return subprocess.run(command, stdout=handle, stderr=subprocess.STDOUT).returncode


def require(*tools: str) -> None:
    """Before any subject starts: a missing tool would leave a stack serving with nothing to drive it."""
    missing = [tool for tool in tools if shutil.which(tool) is None]
    if missing:
        raise UsageError(f'not found on this machine: {", ".join(missing)} (bench/VM-SETUP.md)')


def generator_record(run_dir: Path, run_id: str, target: str, measured: str, runner: Runner) -> None:
    code, version, _ = runner(['k6', 'version'], 30)
    runner(['python3', '-I', str(HOST_RECORD), '--out', str(run_dir / 'generator.json'), '--run-id', run_id,
            '--umbrella', str(UMBRELLA), '--knob', 'ROLE=generator', '--knob', f'TARGET={target}',
            '--knob', f'K6_VERSION={version.strip() if code == 0 else "unknown"}',
            '--knob', f'MEASURED_HOST={measured}'], 120)


def serve_arguments(args: argparse.Namespace, run_dir: str, run_id: str, bind: str,
                    function_check: bool) -> list[str]:
    words = ['--run-dir', run_dir, '--run-id', run_id, '--image', args.image, '--bind', bind,
             '--port', str(args.port), '--workers', str(args.workers), '--max-requests', str(args.max_requests)]
    if args.app_cpus:
        words += ['--app-cpus', args.app_cpus, '--data-cpus', args.data_cpus or '']
    return words + (['--function-check'] if function_check else [])


def cmd_drive(args: argparse.Namespace, runner: Runner = soak.run_command,
              k6: Callable[[list[str], Path], int] = run_k6,
              tools: Callable[..., None] = require) -> int:
    tools('k6', 'ssh', 'rsync')
    target = check(SSH_TARGET, args.ssh, '--ssh')
    bind = check(IPV4, args.bind, '--bind')
    if bind in ('0.0.0.0', '127.0.0.1'):
        raise UsageError('--bind is the client VM\'s private address, reached from here over the private network')
    remote_root = check(ABSOLUTE_PATH, args.remote_umbrella, '--remote-umbrella')
    remote_run = check(ABSOLUTE_PATH, args.remote_run_dir, '--remote-run-dir')
    check(IMAGE, args.image, '--image')
    cpu_sets(args)
    run_dir = new_run_dir(Path(args.run_dir).expanduser())
    run_id = run_id_of(args, run_dir)
    command = k6_command(run_dir, f'http://{bind}:{args.port}', run_id, args)
    remote = ['ssh', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=30', target, 'python3', '-I',
              f'{remote_root}/bench/spk01/spk01.py']
    run_dir.mkdir(parents=True)
    (run_dir / 'k6').mkdir()
    started = soak.iso(soak.utc_now())
    code, out, err = runner([*remote, 'serve-start', *serve_arguments(args, remote_run, run_id, bind, False)], 900)
    if code != 0:
        print(f'spk01: serve-start failed on {target}:\n{soak.tail(out + err)}', file=sys.stderr)
        return EXIT_FINDINGS
    k6_exit = None
    try:
        generator_record(run_dir, run_id, f'http://{bind}:{args.port}', target, runner)
        k6_exit = k6(command, run_dir / 'k6' / 'k6.out')
    finally:
        code, out, err = runner([*remote, 'serve-stop', '--run-dir', remote_run], 900)
        if code != 0:
            print(f'spk01: serve-stop failed on {target}: stop the stack there by hand\n{soak.tail(out + err)}',
                  file=sys.stderr)
    copy = runner(['rsync', '-a', '--exclude', 'env/', f'{target}:{remote_run}/', f'{run_dir / "subject"}/'], 900)
    soak.write_new_json(run_dir / 'drive.json', {
        'run_id': run_id, 'function_check': False, 'measured_host': target, 'target': f'http://{bind}:{args.port}',
        'remote_run_dir': remote_run, 'started_at': started, 'ended_at': soak.iso(soak.utc_now()), 'k6_exit': k6_exit,
        'copied': copy[0] == 0,
    })
    if copy[0] != 0:
        print(f'spk01: the copy failed: fetch {target}:{remote_run} (without env/) before deleting the VM',
              file=sys.stderr)
        return EXIT_FINDINGS
    print(f'spk01: done (k6 exit {k6_exit}); next: spk01.py analyze --run-dir {run_dir}')
    return EXIT_OK


def cmd_local(args: argparse.Namespace, runner: Runner = soak.run_command,
              k6: Callable[[list[str], Path], int] = run_k6,
              tools: Callable[..., None] = require,
              serve_start: Callable[..., int] = cmd_serve_start,
              serve_stop: Callable[..., int] = cmd_serve_stop) -> int:
    tools('k6', 'docker')
    run_dir = new_run_dir(Path(args.run_dir).expanduser())
    run_id = run_id_of(args, run_dir)
    command = k6_command(run_dir, f'http://127.0.0.1:{args.port}', run_id, args)
    run_dir.mkdir(parents=True)
    (run_dir / 'k6').mkdir()
    subject = run_dir / 'subject'
    started = soak.iso(soak.utc_now())
    serve = parser().parse_args(['serve-start', *serve_arguments(args, str(subject), run_id, '127.0.0.1', True)])
    code = serve_start(serve, runner)
    k6_exit = None
    try:
        if code == EXIT_OK:
            generator_record(run_dir, run_id, f'http://127.0.0.1:{args.port}', 'localhost', runner)
            k6_exit = k6(command, run_dir / 'k6' / 'k6.out')
    finally:
        if (subject / 'serving.json').exists():
            serve_stop(parser().parse_args(['serve-stop', '--run-dir', str(subject)]), runner)
    soak.write_new_json(run_dir / 'drive.json', {
        'run_id': run_id, 'function_check': True, 'measured_host': 'localhost',
        'target': f'http://127.0.0.1:{args.port}', 'started_at': started, 'ended_at': soak.iso(soak.utc_now()),
        'k6_exit': k6_exit,
    })
    print(f'spk01: function check done (k6 exit {k6_exit}); next: spk01.py analyze --run-dir {run_dir}. '
          'Its subject/env/ holds secrets: never archive it.')
    return EXIT_OK if code == EXIT_OK else EXIT_FINDINGS


# --- analyze ------------------------------------------------------------------------------------------------------

def cmd_analyze(args: argparse.Namespace) -> int:
    run_dir = Path(args.run_dir).expanduser()
    drive = load_json(run_dir / 'drive.json')
    summaries = sorted((run_dir / 'k6').glob('spk01-*.json'))
    if len(summaries) != 1:
        raise UsageError(f'{run_dir / "k6"}: expected one spk01-*.json summary, found {len(summaries)}')
    subject = run_dir / 'subject'
    run = load_json(subject / 'run.json')
    end = load_json(subject / 'end.json') if (subject / 'end.json').exists() else {}
    samples = read_samples(subject / 'cpu.csv') if (subject / 'cpu.csv').exists() else []
    workers = run.get('workers')
    result = analyze_run(load_json(summaries[0]), samples, int(run['cpus']['app_count']),
                         workers if isinstance(workers, int) else None, end,
                         bool(drive.get('function_check')) or bool(run.get('function_check')),
                         run_dir / 'k6' / 'k6.log', shared=not run['cpus']['app'])
    moment = soak.stamp(soak.utc_now())
    soak.write_new_json(run_dir / f'analysis-{moment}.json', result)
    soak.write_new(run_dir / f'analysis-{moment}.md', render(result))
    print(f'spk01: {result["verdict"]}; {len(result["issues"])} issues; '
          f'{run_dir / f"analysis-{moment}.md"}')
    return EXIT_OK if result['valid'] or result['function_check'] else EXIT_FINDINGS


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog='spk01.py', description=__doc__.split('\n\n')[0])
    commands = root.add_subparsers(dest='command', required=True)

    def subject_options(command: argparse.ArgumentParser) -> None:
        command.add_argument('--image', required=True)
        command.add_argument('--port', type=int, default=18095)
        command.add_argument('--app-cpus', help='the subject\'s CPU set, on a machine it shares with the generator')
        command.add_argument('--data-cpus', help='the CPU set of PostgreSQL and Redis; both sets, or none')
        command.add_argument('--workers', type=int, default=4)
        command.add_argument('--max-requests', type=int, default=10_000_000)
        command.add_argument('--run-id')

    def k6_options(command: argparse.ArgumentParser) -> None:
        # A heavy inline request costs some 40 ms of CPU (a laptop, 2026-12-28): 20 of them a second leave a 2-vCPU
        # client VM below the 80 % its open-model steps may use.
        command.add_argument('--rate', type=int, default=20)
        command.add_argument('--vus', type=int, default=32)
        command.add_argument('--step', default='60s')
        command.add_argument('--rest', default='10s')
        command.add_argument('--warmup', default='30s')
        command.add_argument('--repeats', type=int, default=3)

    start = commands.add_parser('serve-start', help='on the client VM: bring the subject up and start the sampler')
    start.add_argument('--run-dir', required=True)
    start.add_argument('--bind', default='127.0.0.1')
    start.add_argument('--function-check', action='store_true')
    subject_options(start)

    stop = commands.add_parser('serve-stop', help='on the client VM: stop the sampler, keep the logs, remove the stack')
    stop.add_argument('--run-dir', required=True)

    sample = commands.add_parser('sample', help='internal: the CPU sampler serve-start starts')
    sample.add_argument('--run-dir', required=True)
    sample.add_argument('--container', required=True)
    sample.add_argument('--cgroup', default='')
    sample.add_argument('--interval', type=float, default=1.0)

    drive = commands.add_parser('drive', help='on the generator: serve-start on the client VM, k6 here, serve-stop, copy back')
    drive.add_argument('--run-dir', required=True)
    drive.add_argument('--ssh', required=True)
    drive.add_argument('--bind', required=True)
    drive.add_argument('--remote-umbrella', required=True)
    drive.add_argument('--remote-run-dir', required=True)
    subject_options(drive)
    k6_options(drive)

    local = commands.add_parser('local', help='one machine: a function check, never a figure')
    local.add_argument('--run-dir', required=True)
    subject_options(local)
    k6_options(local)

    analyze = commands.add_parser('analyze', help='line the steps up with the CPU samples, fit, check thresholds')
    analyze.add_argument('--run-dir', required=True)
    return root


def main(argv: list[str]) -> int:
    args = parser().parse_args(argv)
    handlers = {'serve-start': cmd_serve_start, 'serve-stop': cmd_serve_stop, 'sample': cmd_sample,
                'drive': cmd_drive, 'local': cmd_local, 'analyze': cmd_analyze}
    try:
        return handlers[args.command](args)
    except UsageError as error:
        print(f'spk01: {error}', file=sys.stderr)
        return EXIT_USAGE
    except RunExists as error:
        print(f'spk01: {error}', file=sys.stderr)
        return EXIT_EXISTS


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
