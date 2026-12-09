#!/usr/bin/env python3
"""bench/soak/soak.py — the 72 h soak harness of the workspace production stack ([STAB-01], plan 4.3).

    soak.py prepare --run-dir DIR --image REF --app-cpus SET --data-cpus SET --lb-cpus SET [--k6-cpus SET]
                    [--rate 300] [--duration 72h] [--queue-rate 10] [--workers 4] [--tracker on|off] [--shakedown]
    soak.py up --run-dir DIR             # PostgreSQL and Redis, the migrations, then the stack, until /readyz
    soak.py alert-test [--run-dir DIR]   # one test alert to the phone, before anything long starts
    soak.py run --run-dir DIR            # environment record, warm-up, rest, sampling, then the k6 load
    soak.py chaos --run-dir DIR --fault upstream|redis|db|rolling [--hold 120]
    soak.py analyze --run-dir DIR        # slopes with their 95 % bound, counters, failures outside the windows
    soak.py down --run-dir DIR [--keep]  # every container's log into the run, then the stack removed

The method is the soak-endurance skill's: the production image only, settle then sample, MAX_REQUESTS above the
run's total (recorded), a leak judged as a slope with its 95 % bound, envelopes for the multi-worker heap, a
watched instrument (a sampling gap past 5× the cadence is the host failing), run-unique files never overwritten.

It never restarts anything. A container that stops, a worker that restarts, a 5xx or an orphaned connection is
a finding: it goes to the maintainer's phone (an ntfy, Pushover or JSON webhook configured in a file outside the
checkout, mode 0600) and into the run's files. The restarts are those `chaos` injects, one fault at a time, each
with its window, and the queue worker's: `queue:work` exits when Redis goes and counts on a supervisor, which
Docker's restart policy plays for it alone. Inside a window and its recovery tail, alerts on the faulted
services' state and restarts, and every 5xx, error line and failed request (the reactions the chaos-runner
checks), are recorded and not sent. `run` returns when k6 ends, or on SIGTERM/SIGINT, after k6 has written its
summary.

Exit codes: 0 done (run: nothing unexplained), 1 a command failed or the run ended with findings, 2 usage
error, 3 a run, a record or a result already exists (a run is never overwritten).
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Iterable

HERE = Path(__file__).resolve().parent
UMBRELLA = HERE.parents[1]
COMPOSE_FILE = HERE / 'docker-compose.workspace.yml'
SCENARIO = UMBRELLA / 'bench' / 'k6' / 'scenarios' / 'soak-workspace.js'
HOST_RECORD = UMBRELLA / 'bench' / 'scripts' / 'host-record.py'
DEFAULT_ALERT_ENV = Path.home() / '.config' / 'waffle-soak' / 'alert.env'

APP_SERVICES = ('app-1', 'app-2', 'downstream')
CLI_SERVICES = ('worker', 'producer')
SERVICES = ('app-1', 'app-2', 'downstream', 'worker', 'producer', 'lb', 'postgres', 'redis')
# The series the verdict reads: the two replicas and the queue worker.
SUBJECT = ('app-1', 'app-2', 'worker')
# What each fault stops or restarts: inside its window, those services' state alerts are recorded, not sent.
# The queue worker exits 1 when Redis goes and its supervisor starts it again: part of the Redis fault.
FAULT_SCOPE = {
    'upstream': ('downstream',),
    'redis': ('redis', 'worker'),
    'db': ('postgres',),
    'rolling': ('app-1', 'app-2'),
}
SECRET_NAMES = (
    'APP_SECRET',
    'WAFFLE_CSRF_SECRET',
    'WAFFLE_AUTH_SECRET',
    'WAFFLE_AUTH_ASSERTION_SECRET',
    'WAFFLE_AUTH_JWT_SECRET',
    'WAFFLE_AUTH_OAUTH_SECRET',
    'METRICS_TOKEN',
    'WAFFLE_DEMO_API_KEY',
    'WAFFLE_QUEUE_SIGNING_KEY',
)
PROFILES = {
    'soak': {
        'duration': '72h', 'warmup': '10m', 'rest': '2m', 'interval': '60s', 'settle': '2h',
        'recovery': '15m', 'analysis_every': '1h', 'heartbeat_every': '6h', 'leak_window': '6h',
    },
    'shakedown': {
        'duration': '45m', 'warmup': '2m', 'rest': '1m', 'interval': '15s', 'settle': '10m',
        'recovery': '2m', 'analysis_every': '10m', 'heartbeat_every': '15m', 'leak_window': '20m',
    },
}
# The load balancer checks /readyz on each replica every second: those requests count toward MAX_REQUESTS too.
PROBES_PER_SECOND = 2
ALERT_EVERY = 1800
# k6 stamps its log lines to the second: a failure stamped t happened within [t, t + 1 s).
K6_RESOLUTION = timedelta(seconds=1)
ENVELOPE_BUCKET = 900
BYTES_PER_MB = 1024 * 1024

EXIT_OK, EXIT_FINDINGS, EXIT_USAGE, EXIT_EXISTS = 0, 1, 2, 3

Runner = Callable[[list[str], float], tuple[int, str, str]]


class UsageError(Exception):
    """A wrong argument or a run in the wrong state: exit 2."""


class RunExists(Exception):
    """A run, a record or a result that already exists: exit 3."""


def run_command(cmd: list[str], timeout: float = 60) -> tuple[int, str, str]:
    """Run a command; never raise (a missing binary is 127, a timeout 124)."""
    try:
        done = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout)
    except FileNotFoundError as missing:
        return 127, '', str(missing)
    except subprocess.TimeoutExpired:
        return 124, '', f'timed out after {timeout:.0f} s'
    return done.returncode, done.stdout, done.stderr


# --- time and durations ---------------------------------------------------------------------------------------

def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def parse_time(text: str) -> datetime:
    value = datetime.fromisoformat(text.strip().replace('Z', '+00:00'))
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def stamp(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')


_DURATION_PART = re.compile(r'(\d+(?:\.\d+)?)(h|m|s)')


def parse_duration(text: str) -> int:
    """'72h', '1h30m', '45m', '90s' or a bare number of seconds."""
    text = text.strip()
    if text.isdigit():
        return int(text)
    total, position = 0.0, 0
    for part in _DURATION_PART.finditer(text):
        if part.start() != position:
            break
        total += float(part.group(1)) * {'h': 3600, 'm': 60, 's': 1}[part.group(2)]
        position = part.end()
    if position == 0 or position != len(text):
        raise UsageError(f'not a duration: {text!r} (examples: 72h, 1h30m, 45m, 90s)')
    return int(total)


def max_requests(rate: int, seconds: int) -> int:
    """Above every request one replica could serve: the whole load and its probes, twice over."""
    return 2 * (rate + PROBES_PER_SECOND) * seconds


# --- files: private, append-only, never overwritten -----------------------------------------------------------

def write_private(path: Path, values: dict[str, str]) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w') as handle:
        handle.writelines(f'{name}={value}\n' for name, value in values.items())


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            name, _, value = line.partition('=')
            values[name.strip()] = value.strip()
    return values


def write_new(path: Path, text: str) -> None:
    """Writes a file that must not exist yet: a record is never overwritten."""
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    except FileExistsError as exists:
        raise RunExists(f'{path} exists: a record is never overwritten') from exists
    with os.fdopen(descriptor, 'w') as handle:
        handle.write(text)


def write_new_json(path: Path, data: object) -> None:
    write_new(path, json.dumps(data, indent=2, sort_keys=True) + '\n')


def append_jsonl(path: Path, record: dict) -> None:
    with path.open('a') as handle:
        handle.write(json.dumps(record, sort_keys=True) + '\n')


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    records = []
    for line in path.read_text().splitlines():
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(record, dict):
            records.append(record)
    return records


def append_csv(path: Path, fields: Iterable[str], rows: Iterable[dict]) -> None:
    fields = list(fields)
    new = not path.exists()
    with path.open('a', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction='ignore')
        if new:
            writer.writeheader()
        for row in rows:
            writer.writerow({name: '' if row.get(name) is None else row.get(name) for name in fields})


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline='') as handle:
        return list(csv.DictReader(handle))


def event(run_dir: Path, name: str, **fields: object) -> None:
    append_jsonl(run_dir / 'events.jsonl', {'ts': iso(utc_now()), 'event': name, **fields})


def has_event(run_dir: Path, name: str) -> bool:
    return any(record.get('event') == name for record in read_jsonl(run_dir / 'events.jsonl'))


def first_event(run_dir: Path, name: str) -> dict | None:
    return next((r for r in read_jsonl(run_dir / 'events.jsonl') if r.get('event') == name), None)


def load_run(run_dir: Path) -> dict:
    path = run_dir / 'run.json'
    if not path.exists():
        raise UsageError(f'{run_dir} is not a prepared run (no run.json): run `soak.py prepare` first')
    return json.loads(path.read_text())


def compose(run_dir: Path, *args: str) -> list[str]:
    return ['docker', 'compose', '--env-file', str(run_dir / 'env' / 'stack.env'), '-f', str(COMPOSE_FILE), *args]


def tail(text: str, lines: int = 12) -> str:
    return '\n'.join(text.strip().splitlines()[-lines:])


# --- parsing what the containers report -----------------------------------------------------------------------

_SIZE = re.compile(r'\s*([\d.]+)\s*([A-Za-z]*)\s*')
_SIZE_UNITS = {
    '': 1, 'B': 1, 'KiB': 1024, 'MiB': 1024 ** 2, 'GiB': 1024 ** 3, 'TiB': 1024 ** 4,
    'kB': 1000, 'KB': 1000, 'MB': 1000 ** 2, 'GB': 1000 ** 3, 'TB': 1000 ** 4,
}


def parse_size(text: str) -> int | None:
    match = _SIZE.fullmatch(text)
    if not match or match.group(2) not in _SIZE_UNITS:
        return None
    return int(float(match.group(1)) * _SIZE_UNITS[match.group(2)])


def parse_json_lines(out: str) -> list[dict]:
    """`docker compose ps --format json` prints one object per line (Compose ≥ 2.21) or one array (older)."""
    out = out.strip()
    if not out:
        return []
    if out.startswith('['):
        data = json.loads(out)
        return [item for item in data if isinstance(item, dict)]
    return [json.loads(line) for line in out.splitlines() if line.strip().startswith('{')]


def parse_compose_ps(out: str) -> dict[str, dict]:
    states: dict[str, dict] = {}
    for item in parse_json_lines(out):
        service = item.get('Service')
        if isinstance(service, str):
            states[service] = item
    return states


def parse_docker_stats(out: str) -> dict[str, dict]:
    stats: dict[str, dict] = {}
    for item in parse_json_lines(out):
        name = item.get('Name')
        if not isinstance(name, str):
            continue
        used = str(item.get('MemUsage', '')).split('/')[0]
        cpu = str(item.get('CPUPerc', '')).rstrip('%')
        pids = str(item.get('PIDs', ''))
        stats[name] = {
            'mem_bytes': parse_size(used),
            'cpu_pct': float(cpu) if re.fullmatch(r'[\d.]+', cpu) else None,
            'pids': int(pids) if pids.isdigit() else None,
        }
    return stats


_PROM_LINE = re.compile(r'^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+(\S+)')
_PROM_LABEL = re.compile(r'([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"')


def prom_samples(text: str) -> list[tuple[str, dict[str, str], float]]:
    samples = []
    for line in text.splitlines():
        if not line or line.startswith('#'):
            continue
        match = _PROM_LINE.match(line)
        if not match:
            continue
        try:
            value = float(match.group(3))
        except ValueError:
            continue
        labels = dict(_PROM_LABEL.findall(match.group(2) or ''))
        samples.append((match.group(1), labels, value))
    return samples


def prom_sum(samples: list[tuple[str, dict[str, str], float]], name: str,
             keep: Callable[[dict[str, str]], bool] | None = None) -> float | None:
    values = [value for metric, labels, value in samples if metric == name and (keep is None or keep(labels))]
    return sum(values) if values else None


def parse_proc(text: str) -> dict:
    """VmRSS and Threads from /proc/1/status, and the `fds: N` line the probe prints."""
    found: dict = {'rss_bytes': None, 'threads': None, 'fds': None}
    for line in text.splitlines():
        if line.startswith('VmRSS:'):
            parts = line.split()
            if len(parts) >= 2 and parts[1].isdigit():
                found['rss_bytes'] = int(parts[1]) * 1024
        elif line.startswith('Threads:'):
            parts = line.split()
            if len(parts) >= 2 and parts[1].isdigit():
                found['threads'] = int(parts[1])
        elif line.startswith('fds:'):
            value = line.split(':', 1)[1].strip()
            if value.isdigit():
                found['fds'] = int(value)
    return found


def parse_app_probe(out: str) -> dict:
    """The app probe's three sections: /waffle-metrics, Caddy's admin metrics, then /proc."""
    waffle_text, _, rest = out.partition('@@caddy')
    caddy_text, _, proc_text = rest.partition('@@proc')
    waffle = prom_samples(waffle_text)
    caddy = prom_samples(caddy_text)
    row: dict = {
        'php_mem': prom_sum(waffle, 'waffle_memory_usage_bytes'),
        'php_peak': prom_sum(waffle, 'waffle_memory_peak_bytes'),
        'gc_roots': prom_sum(waffle, 'waffle_gc_roots'),
        'pool_active': prom_sum(waffle, 'waffle_db_pool_active'),
        'pool_idle': prom_sum(waffle, 'waffle_db_pool_idle'),
        'pool_capacity': prom_sum(waffle, 'waffle_db_pool_capacity'),
        'http_total': None,
        'http_5xx': None,
        'fp_ready': prom_sum(caddy, 'frankenphp_ready_workers'),
        'fp_total': prom_sum(caddy, 'frankenphp_total_workers'),
        'fp_requests': prom_sum(caddy, 'frankenphp_worker_request_count'),
        'fp_restarts': None,
        'fp_crashes': None,
        'opcache_restarts': None,
    }
    if waffle:
        row['http_total'] = prom_sum(waffle, 'waffle_http_requests_total') or 0.0
        row['http_5xx'] = prom_sum(
            waffle, 'waffle_http_requests_total', lambda labels: labels.get('status', '').startswith('5'),
        ) or 0.0
    if caddy:
        # FrankenPHP exports its restart and crash counters only once they have counted: absent is zero.
        row['fp_restarts'] = sum(v for n, _, v in caddy if n.startswith('frankenphp_') and 'restart' in n
                                 and 'opcache' not in n)
        row['fp_crashes'] = sum(v for n, _, v in caddy if n.startswith('frankenphp_') and 'crash' in n)
        row['opcache_restarts'] = prom_sum(caddy, 'frankenphp_opcache_restarts') or 0.0
    row.update(parse_proc(proc_text))
    return row


def parse_restart_counts(out: str) -> dict[str, int]:
    counts = {}
    for line in out.splitlines():
        name, _, count = line.strip().rpartition(' ')
        if name and count.isdigit():
            counts[name.lstrip('/')] = int(count)
    return counts


def parse_key_values(text: str) -> dict[str, str]:
    values = {}
    for line in text.splitlines():
        name, separator, value = line.strip().partition(':')
        if separator:
            values[name] = value.strip()
    return values


# --- logs: what counts, what is known and benign --------------------------------------------------------------

# Lines every healthy boot prints: counted apart, never alerted on.
BENIGN = (
    'AOT compiled container loaded',
    'AOT compiled normalizers loaded',
    'AOT compiled routes loaded',
    'HTTP/2 skipped because it requires TLS',
    'HTTP/3 skipped because it requires TLS',
    'admin endpoint disabled',
    'server is listening only on the HTTP port',
)
_NON_JSON_ERRORS = ('Fatal error', 'PHP Warning', 'PHP Notice', 'Segmentation fault', 'panic:', 'Uncaught')


def classify_log_line(line: str) -> str:
    """'error', 'orphan', 'warning', 'benign' or 'info'."""
    line = line.strip()
    if not line:
        return 'info'
    if any(marker in line for marker in BENIGN):
        return 'benign'
    if 'Orphaned connection' in line:
        return 'orphan'
    if line.startswith('{'):
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            record = None
        if isinstance(record, dict):
            level = record.get('level')
            if isinstance(level, (int, float)):
                return 'error' if level >= 400 else 'warning' if level >= 300 else 'info'
            if isinstance(level, str):
                level = level.lower()
                return ('error' if level in ('error', 'fatal', 'panic', 'dpanic', 'critical', 'alert', 'emergency')
                        else 'warning' if level in ('warn', 'warning') else 'info')
            return 'info'
    return 'error' if any(marker in line for marker in _NON_JSON_ERRORS) else 'info'


# --- chaos windows --------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Window:
    fault: str
    start: datetime
    end: datetime | None

    def covers(self, moment: datetime, recovery: float) -> bool:
        if moment < self.start:
            return False
        return self.end is None or (moment - self.end).total_seconds() <= recovery

    def overlaps(self, begin: datetime, finish: datetime, recovery: float) -> bool:
        if finish < self.start:
            return False
        return self.end is None or (begin - self.end).total_seconds() <= recovery


def chaos_windows(run_dir: Path) -> list[Window]:
    windows: list[Window] = []
    for record in read_jsonl(run_dir / 'chaos.jsonl'):
        fault = str(record.get('fault', ''))
        if record.get('phase') == 'start':
            windows.append(Window(fault, parse_time(str(record['ts'])), None))
        elif record.get('phase') == 'end':
            for index in range(len(windows) - 1, -1, -1):
                if windows[index].fault == fault and windows[index].end is None:
                    windows[index] = Window(fault, windows[index].start, parse_time(str(record['ts'])))
                    break
    return windows


def faults_covering(windows: list[Window], begin: datetime, finish: datetime, recovery: float) -> list[str]:
    return [w.fault for w in windows if w.overlaps(begin, finish, recovery)]


# --- statistics -----------------------------------------------------------------------------------------------

def ols(points: list[tuple[float, float]]) -> dict | None:
    """Least-squares slope with its standard error and 95 % bound (independent residuals assumed)."""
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
    return {
        'n': n,
        'slope_per_hour': slope,
        'se': se,
        'lo95': slope - 1.96 * se,
        'hi95': slope + 1.96 * se,
        'hours': max(x for x, _ in points) - min(x for x, _ in points),
        'mean': mean_y,
    }


def envelope(points: list[tuple[float, float]], bucket_hours: float) -> list[tuple[float, float]]:
    """The highest point of each bucket: a multi-worker heap series alternates between workers."""
    best: dict[int, tuple[float, float]] = {}
    for x, y in points:
        key = int(x // bucket_hours)
        if key not in best or y > best[key][1]:
            best[key] = (x, y)
    return [best[key] for key in sorted(best)]


def increase(values: list[tuple[datetime, float]]) -> list[tuple[datetime, datetime, float]]:
    """A counter's increases between consecutive samples; a reset (a restarted process) counts from zero."""
    steps = []
    for (t0, v0), (t1, v1) in zip(values, values[1:]):
        delta = v1 - v0 if v1 >= v0 else v1
        if delta > 0:
            steps.append((t0, t1, delta))
    return steps


# Columns sampled per service, and how the analysis reads them.
SAMPLE_FIELDS = (
    'ts', 'ts_end', 'service', 'state', 'health', 'exit_code', 'restarts', 'mem_bytes', 'cpu_pct', 'pids',
    'rss_bytes', 'threads', 'fds', 'php_mem', 'php_peak', 'gc_roots', 'pool_active', 'pool_idle', 'pool_capacity',
    'http_total',
    'http_5xx', 'fp_ready', 'fp_total', 'fp_requests', 'fp_restarts', 'fp_crashes', 'opcache_restarts',
    'pg_clients', 'redis_clients', 'redis_mem', 'queue_len', 'error',
)
SERIES = {
    'rss_mb': ('rss_bytes', 1 / BYTES_PER_MB, False),
    'container_mem_mb': ('mem_bytes', 1 / BYTES_PER_MB, False),
    'php_heap_envelope_mb': ('php_mem', 1 / BYTES_PER_MB, True),
    'fds': ('fds', 1.0, False),
    'threads': ('threads', 1.0, False),
    'pg_clients': ('pg_clients', 1.0, False),
    'redis_clients': ('redis_clients', 1.0, False),
    'redis_mem_mb': ('redis_mem', 1 / BYTES_PER_MB, False),
    'queue_len': ('queue_len', 1.0, False),
}
# The pool gauges are sampled but not analysed: no beta8 pool feeds them yet (D-162), they read 0. Connection
# leaks show in PostgreSQL's client count and in the tracker's orphan lines.
COUNTERS = ('restarts', 'http_5xx', 'fp_restarts', 'fp_crashes', 'opcache_restarts')


def _number(text: str | None) -> float | None:
    if text is None or text == '':
        return None
    try:
        return float(text)
    except ValueError:
        return None


def analyze_run(run_dir: Path, cfg: dict, now: datetime | None = None) -> dict:
    timing = cfg['timing_s']
    settle, recovery, interval = timing['settle'], timing['recovery'], timing['interval']
    started = first_event(run_dir, 'load-started')
    if started is None:
        raise UsageError('the load has not started: nothing to analyse')
    load_start = parse_time(str(started['ts']))
    windows = chaos_windows(run_dir)
    rolling = [w.start for w in windows if w.fault == 'rolling']
    cut = min(rolling) if rolling else None
    rows = read_csv(run_dir / 'samples.csv')

    by_service: dict[str, list[dict]] = {}
    for row in rows:
        by_service.setdefault(row['service'], []).append(row)

    series: dict[str, dict] = {}
    counters: dict[str, dict] = {}
    gaps: dict[str, float] = {}
    for service, service_rows in by_service.items():
        times = [parse_time(r['ts']) for r in service_rows]
        gaps[service] = max(((b - a).total_seconds() for a, b in zip(times, times[1:])), default=0.0)
        kept = [
            (moment, row) for moment, row in zip(times, service_rows)
            if (moment - load_start).total_seconds() >= settle
            and (cut is None or moment < cut)
            and not any(w.covers(moment, recovery) for w in windows)
        ]
        fitted: dict[str, dict] = {}
        for name, (column, scale, use_envelope) in SERIES.items():
            points = [
                ((moment - load_start).total_seconds() / 3600, value * scale)
                for moment, row in kept
                if (value := _number(row.get(column))) is not None
            ]
            if use_envelope:
                points = envelope(points, ENVELOPE_BUCKET / 3600)
            fit = ols(points)
            if fit is not None:
                fitted[name] = fit
        if fitted:
            series[service] = fitted
        ends = [parse_time(r.get('ts_end') or r['ts']) for r in service_rows]
        service_counters: dict[str, dict] = {}
        for column in COUNTERS:
            points = [(start, end, value) for start, end, row in zip(times, ends, service_rows)
                      if start >= load_start and (value := _number(row.get(column))) is not None]
            steps = increase([(start, value) for start, _, value in points])
            end_of = {start: end for start, end, _ in points}
            if points:
                service_counters[column] = {
                    'total': sum(delta for _, _, delta in steps),
                    # A counter grew after the earlier pass began and before the later one ended: a fault's reaction
                    # when that interval meets its window or recovery tail.
                    'outside_windows': sum(
                        delta for t0, t1, delta in steps
                        if not faults_covering(windows, t0, end_of[t1], recovery)
                    ),
                }
        if service_counters:
            counters[service] = service_counters

    # Dated again against the windows as they stand now, at k6's resolution: chaos.jsonl is the source.
    failures = read_csv(run_dir / 'k6-failures.csv')
    outside = [
        f for f in failures
        if not faults_covering(windows, (moment := parse_time(f['ts'])), moment + K6_RESOLUTION, recovery)
    ]
    log_rows = read_csv(run_dir / 'logs.csv')
    return {
        'analysed_at': iso(now or utc_now()),
        'run_id': cfg['run_id'],
        'load_started': iso(load_start),
        'last_sample': rows[-1]['ts'] if rows else None,
        'settle_s': settle,
        'recovery_s': recovery,
        'cut_at_rolling_restart': iso(cut) if cut else None,
        'windows': [
            {'fault': w.fault, 'start': iso(w.start), 'end': iso(w.end) if w.end else None} for w in windows
        ],
        'series': series,
        'counters': counters,
        'k6_failures': {
            'total': len(failures),
            'outside_windows': len(outside),
            'outside_by_status': dict(Counter(f.get('status', '') for f in outside)),
        },
        'log_lines': {
            'errors_outside_windows': sum(int(r['error']) for r in log_rows if not r.get('fault')),
            'orphans': sum(int(r['orphan']) for r in log_rows),
            'warnings': sum(int(r['warning']) for r in log_rows),
        },
        'sampling': {
            'interval_s': interval,
            'max_gap_s': gaps,
            'gaps_over_5x': sorted(s for s, gap in gaps.items() if gap > 5 * interval),
        },
        'note': (
            'Slopes are least squares over the settled window (after settle_s, outside every chaos window and its '
            'recovery tail, before the rolling restart), per hour, with ±1.96·SE. OLS assumes independent '
            'residuals; a memory series is autocorrelated, so the bound is optimistic: the soak-analyst checks it. '
            'php_heap_envelope_mb regresses the 15-minute maxima of a series that alternates between workers.'
        ),
    }


def write_analysis(run_dir: Path, analysis: dict) -> Path:
    base = run_dir / 'analysis' / f"analysis-{stamp(parse_time(analysis['analysed_at']))}"
    for suffix in [''] + [f'-{n}' for n in range(1, 100)]:
        path = Path(f'{base}{suffix}.json')
        if not path.exists():
            write_new_json(path, analysis)
            return path
    raise RunExists(f'{base}*.json: too many analyses in one second')


# --- alerts ---------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class AlertConfig:
    kind: str
    url: str
    token: str = ''
    user: str = ''
    heartbeat_url: str = ''


def load_alert_config(path: Path) -> AlertConfig:
    if not path.exists():
        raise UsageError(
            f'no alert configuration at {path}: write it (README, "Alerts") or pass --no-alerts for a local trial'
        )
    if path.stat().st_mode & 0o077:
        raise UsageError(f'{path} is readable by others: chmod 600 it (it holds the alert topic or token)')
    resolved = path.resolve()
    if resolved == UMBRELLA or UMBRELLA in resolved.parents:
        raise UsageError(f'{path} is inside the checkout: keep the alert configuration outside git')
    values = read_env(path)
    kind = values.get('SOAK_ALERT_KIND', 'ntfy')
    if kind not in ('ntfy', 'pushover', 'json'):
        raise UsageError(f'SOAK_ALERT_KIND={kind}: expected ntfy, pushover or json')
    url = values.get('SOAK_ALERT_URL', 'https://api.pushover.net/1/messages.json' if kind == 'pushover' else '')
    if not url.startswith('https://') and not url.startswith('http://'):
        raise UsageError('SOAK_ALERT_URL: an http(s) URL is required (the ntfy topic URL, or the JSON webhook)')
    if kind == 'pushover' and not (values.get('SOAK_ALERT_TOKEN') and values.get('SOAK_ALERT_USER')):
        raise UsageError('Pushover needs SOAK_ALERT_TOKEN (the application token) and SOAK_ALERT_USER (the user key)')
    return AlertConfig(
        kind=kind,
        url=url,
        token=values.get('SOAK_ALERT_TOKEN', ''),
        user=values.get('SOAK_ALERT_USER', ''),
        heartbeat_url=values.get('SOAK_HEARTBEAT_URL', ''),
    )


PRIORITIES = {
    'ntfy': {'critical': 'urgent', 'high': 'high', 'info': 'default'},
    'pushover': {'critical': '1', 'high': '1', 'info': '0'},
}


def build_request(config: AlertConfig, priority: str, title: str, message: str) -> urllib.request.Request:
    if config.kind == 'ntfy':
        headers = {
            # HTTP headers are Latin-1: the title is kept to ASCII, the body carries the rest in UTF-8.
            'Title': title.encode('ascii', 'replace').decode('ascii'),
            'Priority': PRIORITIES['ntfy'][priority],
            'Tags': 'rotating_light' if priority == 'critical' else 'warning' if priority == 'high' else 'hourglass',
        }
        if config.token:
            headers['Authorization'] = f'Bearer {config.token}'
        return urllib.request.Request(config.url, data=message.encode(), headers=headers, method='POST')
    if config.kind == 'pushover':
        form = urllib.parse.urlencode({
            'token': config.token, 'user': config.user, 'title': title, 'message': message,
            'priority': PRIORITIES['pushover'][priority],
        }).encode()
        return urllib.request.Request(config.url, data=form, method='POST')
    body = json.dumps({'title': title, 'message': message, 'priority': priority}).encode()
    return urllib.request.Request(config.url, data=body, headers={'Content-Type': 'application/json'}, method='POST')


def send_request(request: urllib.request.Request) -> None:
    with urllib.request.urlopen(request, timeout=15) as response:
        if response.status >= 300:
            raise OSError(f'HTTP {response.status}')


class Alerts:
    """Sends an alert at most every `every` seconds per key, records each one, never raises."""

    def __init__(self, config: AlertConfig | None, log_path: Path | None,
                 send: Callable[[urllib.request.Request], None] = send_request,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.config = config
        self.log_path = log_path
        self.send = send
        self.clock = clock
        self.last: dict[str, float] = {}
        self.last_ping: float | None = None

    def notify(self, key: str, priority: str, title: str, message: str, every: float | None = None,
               deliver: bool = True) -> bool:
        now = self.clock()
        # Held and sent alerts are limited apart: a reaction recorded inside a fault window must never silence the
        # same alert once the window and its tail are over.
        slot = key if deliver else f'held:{key}'
        if every is not None and slot in self.last and now - self.last[slot] < every:
            return False
        self.last[slot] = now
        record = {'ts': iso(utc_now()), 'key': key, 'priority': priority, 'title': title, 'message': message,
                  'sent': False}
        if deliver and self.config is not None:
            try:
                self.send(build_request(self.config, priority, title, message))
                record['sent'] = True
            except Exception as failure:  # an unreachable phone service must never stop the soak
                record['error'] = f'{type(failure).__name__}: {failure}'
        elif not deliver:
            record['held'] = 'inside a chaos window'
        if self.log_path is not None:
            append_jsonl(self.log_path, record)
        return record['sent']

    def ping(self, every: float = 300) -> None:
        """The dead-man ping (SOAK_HEARTBEAT_URL): its service alerts when the pings stop."""
        if self.config is None or not self.config.heartbeat_url:
            return
        now = self.clock()
        if self.last_ping is not None and now - self.last_ping < every:
            return
        self.last_ping = now
        try:
            self.send(urllib.request.Request(self.config.heartbeat_url, method='GET'))
        except Exception as failure:
            if self.log_path is not None:
                append_jsonl(self.log_path, {'ts': iso(utc_now()), 'key': 'ping', 'error': str(failure)})


# --- sampling -------------------------------------------------------------------------------------------------

APP_PROBE = (
    "curl -s -m 5 http://localhost/waffle-metrics; echo '@@caddy'; "
    "curl -s -m 5 http://localhost:2019/metrics; echo '@@proc'; "
    "grep -E '^(VmRSS|Threads):' /proc/1/status; [ -r /proc/1/fd ] && echo \"fds: $(ls /proc/1/fd | wc -l)\""
)
# The FrankenPHP binary carries a file capability (binding :80 as non-root), which makes its process non-dumpable:
# its /proc/1/fd belongs to root. The probes run as root, read only, and an unreadable count is unknown, never 0.
PROC_PROBE = "grep -E '^(VmRSS|Threads):' /proc/1/status; [ -r /proc/1/fd ] && echo \"fds: $(ls /proc/1/fd | wc -l)\""
REDIS_PROBE = (
    "redis-cli info clients | grep '^connected_clients:'; redis-cli info memory | grep '^used_memory:'; "
    "echo \"queue_len:$(redis-cli xlen waffle:queue:default)\""
)
PG_QUERY = "select count(*) from pg_stat_activity where datname = 'waffle'"


class Sampler:
    def __init__(self, run_dir: Path, runner: Runner = run_command,
                 now: Callable[[], datetime] = utc_now) -> None:
        self.run_dir = run_dir
        self.runner = runner
        self.now = now

    def exec(self, service: str, *command: str) -> tuple[int, str, str]:
        return self.runner(compose(self.run_dir, 'exec', '-T', '-u', 'root', service, *command), 30)

    def sample(self) -> dict[str, dict]:
        moment = iso(self.now())
        code, out, err = self.runner(compose(self.run_dir, 'ps', '--all', '--format', 'json'), 30)
        if code != 0:
            raise OSError(f'docker compose ps: {tail(err, 3)}')
        states = parse_compose_ps(out)
        running = {s: item for s, item in states.items() if item.get('State') == 'running'}
        stats: dict[str, dict] = {}
        if running:
            names = [str(item.get('Name')) for item in running.values()]
            code, out, _ = self.runner(['docker', 'stats', '--no-stream', '--format', '{{json .}}', *names], 60)
            if code == 0:
                stats = parse_docker_stats(out)
        restarts: dict[str, int] = {}
        names = [str(item.get('Name')) for item in states.values() if item.get('Name')]
        if names:
            # One field per container: the restarts its restart policy made (the worker's supervisor).
            code, out, _ = self.runner(['docker', 'inspect', '-f', '{{.Name}} {{.RestartCount}}', *names], 30)
            if code == 0:
                restarts = parse_restart_counts(out)
        rows: dict[str, dict] = {}
        for service in SERVICES:
            item = states.get(service, {})
            row: dict = {
                'ts': moment, 'service': service, 'state': item.get('State', 'absent'),
                'health': item.get('Health', ''), 'exit_code': item.get('ExitCode'),
            }
            row.update(stats.get(str(item.get('Name')), {}))
            row['restarts'] = restarts.get(str(item.get('Name')))
            if service in running:
                try:
                    row.update(self.probe(service))
                except (OSError, ValueError) as failure:
                    row['error'] = str(failure)[:300]
            rows[service] = row
        # A pass takes seconds (docker stats alone takes about two): its values were read between `ts` and `ts_end`.
        finished = iso(self.now())
        for row in rows.values():
            row['ts_end'] = finished
        append_csv(self.run_dir / 'samples.csv', SAMPLE_FIELDS, rows.values())
        return rows

    def probe(self, service: str) -> dict:
        if service in APP_SERVICES:
            code, out, err = self.exec(service, 'sh', '-c', APP_PROBE)
            if code != 0 and not out:
                raise OSError(f'probe {service}: {tail(err, 2)}')
            return parse_app_probe(out)
        if service in CLI_SERVICES:
            return parse_proc(self.exec(service, 'sh', '-c', PROC_PROBE)[1])
        if service == 'postgres':
            code, out, _ = self.exec(service, 'psql', '-U', 'waffle', '-d', 'waffle', '-tAc', PG_QUERY)
            value = out.strip()
            return {'pg_clients': int(value) if code == 0 and value.isdigit() else None}
        if service == 'redis':
            values = parse_key_values(self.exec(service, 'sh', '-c', REDIS_PROBE)[1])
            return {
                'redis_clients': _number(values.get('connected_clients')),
                'redis_mem': _number(values.get('used_memory')),
                'queue_len': _number(values.get('queue_len')),
            }
        return {}


LOG_FIELDS = ('from', 'to', 'service', 'error', 'orphan', 'warning', 'benign', 'info', 'fault')
FAILURE_FIELDS = ('ts', 'kind', 'status', 'error', 'fault')


class Monitor:
    """The run's loop: sample, scan the logs and k6's failures, alert, analyse, beat."""

    def __init__(self, run_dir: Path, cfg: dict, alerts: Alerts, runner: Runner = run_command,
                 now: Callable[[], datetime] = utc_now) -> None:
        self.run_dir = run_dir
        self.cfg = cfg
        self.alerts = alerts
        self.runner = runner
        self.now = now
        self.sampler = Sampler(run_dir, runner, now)
        self.previous: dict[str, dict] = {}
        self.not_ready: dict[str, int] = {}
        self.log_since: datetime | None = None
        self.k6_offset = 0
        self.recovery = float(cfg['timing_s']['recovery'])
        self.findings: Counter = Counter()

    # Inside a window and its recovery tail, a fault's own services may stop or restart (service given), and the
    # whole stack may answer 5xx, log errors and fail requests (service None): the reactions chaos checks.
    def held(self, service: str | None, begin: datetime, finish: datetime) -> list[str]:
        faults = faults_covering(chaos_windows(self.run_dir), begin, finish, self.recovery)
        if service is None:
            return faults
        return [fault for fault in faults if service in FAULT_SCOPE.get(fault, ())]

    def sample(self) -> dict[str, dict]:
        rows = self.sampler.sample()
        moment = self.now()
        for service, row in rows.items():
            held = self.held(service, moment, moment)
            note = f' [chaos: {", ".join(held)}]' if held else ''
            if row['state'] != 'running':
                self.findings['stopped'] += 0 if held else 1
                self.alerts.notify(
                    f'state:{service}:{row["state"]}', 'critical', f'Soak: {service} is {row["state"]}',
                    f'{service} is {row["state"]} (exit {row.get("exit_code")}). The harness does not restart it.'
                    f'{note}', every=ALERT_EVERY, deliver=not held,
                )
            before = self.previous.get(service, {})
            # A counter that grew since the previous sample grew somewhere in that interval: it is a fault's reaction
            # when the interval meets the window or its recovery tail, even if this sample falls just after the tail.
            since = parse_time(str(before['ts'])) if before.get('ts') else moment
            scoped = self.held(service, since, moment)
            scoped_note = f' [chaos: {", ".join(scoped)}]' if scoped else ''
            reacting = self.held(None, since, moment)
            if _grew(before.get('restarts'), row.get('restarts')):
                self.findings['restarts'] += 0 if scoped else 1
                self.alerts.notify(
                    f'restart:{service}', 'high', f'Soak: {service} was restarted',
                    f'{service}: its restart policy started it again ({before.get("restarts")} -> '
                    f'{row.get("restarts")}); see its log.{scoped_note}', every=ALERT_EVERY, deliver=not scoped,
                )
            for column, label in (('fp_crashes', 'crashed'), ('fp_restarts', 'restarted')):
                if _grew(before.get(column), row.get(column)):
                    self.findings[column] += 0 if scoped else 1
                    self.alerts.notify(
                        f'{column}:{service}', 'high', f'Soak: a {service} worker {label}',
                        f'{service}: {column} went from {before.get(column)} to {row.get(column)}.{scoped_note}',
                        every=ALERT_EVERY, deliver=not scoped,
                    )
            reaction = f' [chaos: {", ".join(reacting)}]' if reacting else ''
            if _grew(before.get('http_5xx'), row.get('http_5xx')):
                self.findings['http_5xx'] += 0 if reacting else 1
                self.alerts.notify(
                    f'5xx:{service}', 'high', f'Soak: 5xx on {service}',
                    f'{service}: waffle_http_requests_total 5xx went from {before.get("http_5xx")} to '
                    f'{row.get("http_5xx")}.{reaction}', every=ALERT_EVERY, deliver=not reacting,
                )
            ready, total = row.get('fp_ready'), row.get('fp_total')
            if ready is not None and total is not None and ready < total:
                self.not_ready[service] = self.not_ready.get(service, 0) + 1
                if self.not_ready[service] >= 2:
                    self.alerts.notify(
                        f'ready:{service}', 'high', f'Soak: {service} has workers not ready',
                        f'{service}: {ready:.0f} of {total:.0f} workers ready, two samples running.{reaction}',
                        every=ALERT_EVERY, deliver=not reacting,
                    )
            else:
                self.not_ready[service] = 0
            self.previous[service] = row
        return rows

    def scan_logs(self) -> None:
        until = self.now()
        since = self.log_since or until
        self.log_since = until
        if since >= until:
            return
        rows = []
        for service in SERVICES:
            code, out, _ = self.runner(
                compose(self.run_dir, 'logs', '--no-log-prefix', '--since', iso(since), '--until', iso(until),
                        service), 120,
            )
            if code != 0:
                continue
            counts: Counter = Counter()
            for line in out.splitlines():
                kind = classify_log_line(line)
                counts[kind] += 1
                if kind in ('error', 'orphan', 'warning'):
                    append_jsonl(self.run_dir / 'log-events.jsonl',
                                 {'from': iso(since), 'to': iso(until), 'service': service, 'kind': kind,
                                  'line': line[:4000]})
            held = self.held(None, since, until)
            rows.append({'from': iso(since), 'to': iso(until), 'service': service, **{
                k: counts.get(k, 0) for k in ('error', 'orphan', 'warning', 'benign', 'info')
            }, 'fault': ','.join(held)})
            deliver = not held
            note = f' [chaos: {", ".join(held)}]' if held else ''
            if counts.get('orphan'):
                self.findings['orphan'] += counts['orphan']
                self.alerts.notify(
                    f'orphan:{service}', 'high', f'Soak: orphaned connection on {service}',
                    f'{service}: {counts["orphan"]} "Orphaned connection" line(s) between {iso(since)} and '
                    f'{iso(until)}.{note}', every=ALERT_EVERY,
                )
            if counts.get('error'):
                self.findings['log_error'] += counts['error'] if deliver else 0
                self.alerts.notify(
                    f'logs:{service}', 'high', f'Soak: errors in the {service} log',
                    f'{service}: {counts["error"]} error line(s) between {iso(since)} and {iso(until)}; '
                    f'see log-events.jsonl.{note}', every=ALERT_EVERY, deliver=deliver,
                )
        append_csv(self.run_dir / 'logs.csv', LOG_FIELDS, rows)

    def scan_k6(self) -> None:
        path = self.run_dir / 'k6' / 'load.log'
        if not path.exists():
            return
        with path.open('rb') as handle:
            handle.seek(self.k6_offset)
            data = handle.read()
        complete = data.rfind(b'\n') + 1
        self.k6_offset += complete
        failures = []
        for raw in data[:complete].decode('utf-8', 'replace').splitlines():
            try:
                record = json.loads(raw)
                detail = json.loads(record.get('msg', ''))
            except (json.JSONDecodeError, TypeError, AttributeError):
                continue
            if not isinstance(detail, dict) or not detail.get('soak_failure'):
                continue
            moment = parse_time(str(record.get('time')))
            faults = self.held(None, moment, moment + K6_RESOLUTION)
            failures.append({'ts': iso(moment), 'kind': detail.get('kind'), 'status': detail.get('status'),
                             'error': detail.get('error'), 'fault': ','.join(faults)})
        if not failures:
            return
        append_csv(self.run_dir / 'k6-failures.csv', FAILURE_FIELDS, failures)
        outside = [f for f in failures if not f['fault']]
        if outside:
            self.findings['k6_failures'] += len(outside)
            statuses = Counter(str(f['status']) for f in outside)
            self.alerts.notify(
                'k6:failures', 'high', 'Soak: failed requests outside any fault window',
                f'{len(outside)} failed request(s) since the last check, by status: {dict(statuses)}; '
                f'first at {outside[0]["ts"]} ({outside[0]["kind"]}).', every=ALERT_EVERY,
            )

    def analyze(self) -> dict | None:
        try:
            analysis = analyze_run(self.run_dir, self.cfg, self.now())
        except UsageError:
            return None
        write_analysis(self.run_dir, analysis)
        threshold = float(self.cfg['leak_alert_mb_per_hour'])
        # A slope over the first minutes after the settle is warm-up growth, not a leak: no alert before the fit
        # spans the profile's leak window.
        window_hours = float(self.cfg['timing_s'].get('leak_window', 0)) / 3600
        for service in SUBJECT:
            for name in ('rss_mb', 'php_heap_envelope_mb'):
                fit = analysis['series'].get(service, {}).get(name)
                if fit is not None and fit['hours'] >= window_hours and fit['lo95'] > threshold:
                    self.alerts.notify(
                        f'leak:{service}:{name}', 'high', f'Soak: {service} {name} is growing',
                        f'{service} {name}: {fit["slope_per_hour"]:.3f} MB/h (95 % {fit["lo95"]:.3f} to '
                        f'{fit["hi95"]:.3f}) over {fit["hours"]:.1f} h settled. An early warning, not the verdict.',
                        every=6 * 3600,
                    )
        return analysis

    def summary(self, k6_alive: bool) -> str:
        started = first_event(self.run_dir, 'load-started')
        elapsed = (self.now() - parse_time(str(started['ts']))).total_seconds() if started else 0.0
        running = sum(1 for row in self.previous.values() if row.get('state') == 'running')
        parts = [f'{human(elapsed)} of {human(self.cfg["timing_s"]["duration"])}, '
                 f'k6 {"running" if k6_alive else "ended"}, {running}/{len(SERVICES)} containers running.']
        for service in SUBJECT:
            row = self.previous.get(service, {})
            rss = row.get('rss_bytes')
            if rss:
                parts.append(f'{service} RSS {rss / BYTES_PER_MB:.0f} MB.')
        findings = {k: v for k, v in self.findings.items() if v}
        parts.append(f'Findings: {findings}.' if findings else 'No finding so far.')
        return ' '.join(parts)


class Ticker:
    """One pass of the run's loop: sample, scan, watch the instrument, then analyse and beat on schedule."""

    STEPS = ('sample', 'scan_logs', 'scan_k6')

    def __init__(self, run_dir: Path, timing: dict, monitor: Monitor, alerts: Alerts,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.run_dir = run_dir
        self.monitor = monitor
        self.alerts = alerts
        self.clock = clock
        self.interval = float(timing['interval'])
        self.analysis_every = float(timing['analysis_every'])
        self.heartbeat_every = float(timing['heartbeat_every'])
        start = clock()
        self.next_analysis = start + self.analysis_every
        self.next_heartbeat = start + self.heartbeat_every
        self.last_ok = start
        self.gap_reported = False

    def tick(self, alive: bool) -> None:
        for name in self.STEPS:
            ok, _ = self.guarded(name, getattr(self.monitor, name))
            if ok and name == 'sample':
                self.last_ok = self.clock()
                self.gap_reported = False
        gap = self.clock() - self.last_ok
        if gap > 5 * self.interval and not self.gap_reported:
            self.gap_reported = True
            event(self.run_dir, 'sampling-gap', seconds=round(gap))
            self.alerts.notify('instrument', 'critical', 'Soak: sampling gap',
                               f'No sample for {gap:.0f} s (cadence {self.interval:.0f} s): the host may be '
                               'failing. Cut the series at the last stationary point.', every=3600)
        now = self.clock()
        if now >= self.next_analysis:
            self.next_analysis += self.analysis_every
            self.guarded('analyze', self.monitor.analyze)
        if now >= self.next_heartbeat:
            self.next_heartbeat += self.heartbeat_every
            self.guarded('heartbeat', lambda: self.alerts.notify('heartbeat', 'info', 'Soak heartbeat',
                                                                 self.monitor.summary(alive)))
        self.alerts.ping()

    def guarded(self, name: str, step: Callable[[], object]) -> tuple[bool, object]:
        """Runs one step of the instrument: a failure is recorded and alerted, never fatal."""
        try:
            return True, step()
        except Exception as failure:  # the instrument failing is reported, never fatal
            event(self.run_dir, 'sampler-failed', step=name, error=f'{type(failure).__name__}: {failure}')
            self.alerts.notify(f'sampler:{name}', 'high', 'Soak: the instrument failed',
                               f'{name}: {type(failure).__name__}: {failure}', every=ALERT_EVERY)
            return False, None


def human(seconds: float) -> str:
    return f'{seconds / 3600:.1f} h' if seconds >= 3600 else f'{seconds / 60:.0f} min'


def _grew(before: object, after: object) -> bool:
    return isinstance(before, (int, float)) and isinstance(after, (int, float)) and after > before


# --- commands -------------------------------------------------------------------------------------------------

def run_dir_of(args: argparse.Namespace) -> Path:
    return Path(args.run_dir).expanduser().resolve()


def cmd_prepare(args: argparse.Namespace, runner: Runner = run_command) -> int:
    run_dir = run_dir_of(args)
    if run_dir.exists():
        raise RunExists(f'{run_dir} exists: a run is never overwritten, give each run its own directory')
    resolved = run_dir.resolve()
    if resolved == UMBRELLA or UMBRELLA in resolved.parents:
        # env/ holds the run's secrets: inside the checkout, one `git add` would publish them.
        raise UsageError(f'{run_dir} is inside the checkout: put runs outside it (e.g. ~/soak-runs/<run id>)')
    if ':' in str(run_dir):
        raise UsageError('the run directory must not contain ":" (k6 reads it as a log level)')
    run_id = (args.run_id or run_dir.name).lower()
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,40}', run_id):
        raise UsageError(f'run id {run_id!r}: lowercase letters, digits, "-" and "_" (a Compose project name)')
    profile = 'shakedown' if args.shakedown else 'soak'
    timing = {name: parse_duration(getattr(args, name) or default) for name, default in PROFILES[profile].items()}
    if not 1 <= args.rate <= 5000 or not 1 <= args.queue_rate <= 1000 or not 1 <= args.workers <= 64:
        raise UsageError('--rate 1..5000, --queue-rate 1..1000, --workers 1..64')
    code, image_id, err = runner(['docker', 'image', 'inspect', '-f', '{{.Id}}', args.image], 60)
    if code != 0:
        raise UsageError(f'image {args.image} not found locally (build it from the clean export): {tail(err, 2)}')
    requests_total = max_requests(args.rate, timing['warmup'] + timing['duration'])

    run_dir.mkdir(parents=True)
    env_dir = run_dir / 'env'
    env_dir.mkdir(mode=0o700)
    for name in ('k6', 'analysis', 'logs'):
        (run_dir / name).mkdir()
    db_password = secrets.token_hex(32)
    app_env = {name: secrets.token_hex(32) for name in SECRET_NAMES}
    app_env['DB_PASSWORD'] = db_password
    write_private(env_dir / 'app.env', app_env)
    write_private(env_dir / 'db.env', {'POSTGRES_PASSWORD': db_password})
    project = f'soak-{run_id}'
    write_private(env_dir / 'stack.env', {
        'SOAK_PROJECT': project,
        'WORKSPACE_IMAGE': args.image,
        'SOAK_APP_ENV_FILE': str(env_dir / 'app.env'),
        'SOAK_DB_ENV_FILE': str(env_dir / 'db.env'),
        'MAX_REQUESTS': str(requests_total),
        'WORKER_COUNT': str(args.workers),
        'WAFFLE_CONNECTION_TRACKER': '1' if args.tracker == 'on' else '0',
        'APP_CPUS': args.app_cpus,
        'DATA_CPUS': args.data_cpus,
        'LB_CPUS': args.lb_cpus,
        'QUEUE_RATE': str(args.queue_rate),
        'SOAK_BIND': args.bind,
        'SOAK_PORT': str(args.port),
    })
    write_new_json(run_dir / 'run.json', {
        'run_id': run_id,
        'project': project,
        'profile': profile,
        'prepared_at': iso(utc_now()),
        'image': args.image,
        'image_id': image_id.strip(),
        'rate': args.rate,
        'expected_requests': args.rate * timing['duration'],
        'queue_rate': args.queue_rate,
        'workers': args.workers,
        'tracker': args.tracker,
        'cpus': {'app': args.app_cpus, 'data': args.data_cpus, 'lb': args.lb_cpus, 'k6': args.k6_cpus or ''},
        'bind': args.bind,
        'port': args.port,
        'timing_s': timing,
        'max_requests': {
            'value': requests_total,
            'rule': '2 × (rate + 2 probes/s) × (warm-up + duration): above every request one replica could serve',
        },
        'leak_alert_mb_per_hour': args.leak_alert,
    })
    event(run_dir, 'prepared', profile=profile)
    print(f'soak: prepared {run_dir} (project {project}, MAX_REQUESTS {requests_total}); next: soak.py up')
    return EXIT_OK


def http_status(url: str) -> int:
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
    except (urllib.error.URLError, OSError):
        return 0


def wait_until(check: Callable[[], bool], timeout: float, sleep: Callable[[float], None] = time.sleep,
               step: float = 2.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return True
        sleep(step)
    return check()


def cmd_up(args: argparse.Namespace, runner: Runner = run_command) -> int:
    run_dir = run_dir_of(args)
    cfg = load_run(run_dir)
    if has_event(run_dir, 'load-started'):
        raise RunExists('this run has already run its load: prepare a new run')
    steps = (
        ('data', compose(run_dir, 'up', '-d', '--wait', 'postgres', 'redis')),
        ('migrate', compose(run_dir, 'run', '--rm', 'migrate')),
        ('stack', compose(run_dir, 'up', '-d', 'app-1', 'app-2', 'downstream', 'worker', 'producer', 'lb')),
    )
    for name, command in steps:
        code, _, err = runner(command, 600)
        if code != 0:
            event(run_dir, 'up-failed', step=name, error=tail(err))
            print(f'soak: {name} failed:\n{tail(err)}', file=sys.stderr)
            return EXIT_FINDINGS
    readyz = f'http://{cfg["bind"]}:{cfg["port"]}/readyz'
    if not wait_until(lambda: http_status(readyz) == 200, 180):
        event(run_dir, 'up-failed', step='readyz')
        print(f'soak: {readyz} did not answer 200 within 180 s', file=sys.stderr)
        return EXIT_FINDINGS
    event(run_dir, 'up')
    print(f'soak: the stack answers on {readyz}; next: soak.py alert-test, then soak.py run (in tmux)')
    return EXIT_OK


def cmd_alert_test(args: argparse.Namespace, send: Callable = send_request) -> int:
    config = load_alert_config(Path(args.alert_env).expanduser())
    log_path = run_dir_of(args) / 'alerts.jsonl' if args.run_dir else None
    alerts = Alerts(config, log_path, send)
    sent = alerts.notify('test', 'high', 'Waffle soak: test alert',
                         f'Test alert from soak.py on {socket.gethostname()}: if this reached your phone, '
                         'the soak can reach you.')
    alerts.ping(every=0)
    print('soak: test alert sent' if sent else 'soak: the test alert was NOT sent (see the error above or in '
          'alerts.jsonl)')
    return EXIT_OK if sent else EXIT_FINDINGS


def record_environment(run_dir: Path, cfg: dict, runner: Runner) -> None:
    """host-record.py's record, before the measured window, plus what it cannot see."""
    _, out, _ = runner(compose(run_dir, 'ps', '--all', '--format', 'json'), 30)
    containers = [str(item['ID']) for item in parse_compose_ps(out).values() if item.get('ID')]
    php = runner(compose(run_dir, 'exec', '-T', 'app-1', 'php', '-v'), 120)[1].strip().splitlines()
    frankenphp = runner(compose(run_dir, 'exec', '-T', 'app-1', 'frankenphp', 'version'), 60)[1].strip()
    extra = {
        'soak': {
            'image': cfg['image'], 'image_id': cfg['image_id'], 'max_requests': cfg['max_requests'],
            'rate': cfg['rate'], 'expected_requests': cfg['expected_requests'], 'queue_rate': cfg['queue_rate'],
            'workers': cfg['workers'], 'tracker': cfg['tracker'], 'cpus': cfg['cpus'], 'timing_s': cfg['timing_s'],
            'k6': runner(['k6', 'version'], 30)[1].strip(), 'php': php[0] if php else '',
            'frankenphp': frankenphp, 'compose_file': str(COMPOSE_FILE.relative_to(UMBRELLA)),
            'scenario': str(SCENARIO.relative_to(UMBRELLA)),
        },
    }
    extra_path = run_dir / 'environment-extra.json'
    write_new_json(extra_path, extra)
    command = [sys.executable, str(HOST_RECORD), '--out', str(run_dir / 'host.json'), '--run-id', cfg['run_id'],
               '--umbrella', str(UMBRELLA), '--extra', str(extra_path)]
    for container in containers:
        command += ['--container', container]
    for name, value in (('RATE', cfg['rate']), ('DURATION_S', cfg['timing_s']['duration']),
                        ('MAX_REQUESTS', cfg['max_requests']['value']), ('WORKER_COUNT', cfg['workers']),
                        ('WAFFLE_CONNECTION_TRACKER', cfg['tracker']), ('QUEUE_RATE', cfg['queue_rate'])):
        command += ['--knob', f'{name}={value}']
    for name in ('APP_ENV', 'MAX_REQUESTS', 'FRANKENPHP_CONFIG', 'WAFFLE_AOT', 'WAFFLE_CONNECTION_TRACKER',
                 'CADDY_SHUTDOWN_DELAY', 'CADDY_GRACE_PERIOD'):
        command += ['--env-keep', name]
    code, _, err = runner(command, 300)
    if code != 0:
        raise OSError(f'host-record.py exited {code}: {tail(err, 4)}')


def k6_command(run_dir: Path, cfg: dict, phase: str, seconds: int) -> list[str]:
    command = [
        'k6', 'run', '--quiet', '--log-format=json', f'--log-output=file={run_dir / "k6" / (phase + ".log")}',
        '-e', f'TARGET=http://{cfg["bind"]}:{cfg["port"]}', '-e', f'RATE={cfg["rate"]}',
        '-e', f'DURATION={seconds}s', '-e', f'RUN_ID={cfg["run_id"]}-{phase}', '-e', f'RESULTS={run_dir / "k6"}',
        str(SCENARIO),
    ]
    k6_cpus = cfg['cpus'].get('k6')
    return ['taskset', '-c', k6_cpus, *command] if k6_cpus else command


def start_k6(run_dir: Path, cfg: dict, phase: str, seconds: int) -> subprocess.Popen:
    output = (run_dir / 'k6' / f'{phase}.out').open('ab')
    return subprocess.Popen(k6_command(run_dir, cfg, phase, seconds), stdout=output, stderr=subprocess.STDOUT,
                            start_new_session=True)


def stop_k6(process: subprocess.Popen, grace: float = 90) -> None:
    """SIGINT first: k6 then ends its iterations and writes its summary."""
    if process.poll() is None:
        process.send_signal(signal.SIGINT)
        try:
            process.wait(timeout=grace)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def cmd_run(args: argparse.Namespace, runner: Runner = run_command, send: Callable = send_request) -> int:
    run_dir = run_dir_of(args)
    cfg = load_run(run_dir)
    if not has_event(run_dir, 'up'):
        raise UsageError('the stack is not up: run `soak.py up` first')
    if has_event(run_dir, 'load-started'):
        raise RunExists('this run has already run its load: a run is never overwritten, prepare a new one')
    config = None if args.no_alerts else load_alert_config(Path(args.alert_env).expanduser())
    alerts = Alerts(config, run_dir / 'alerts.jsonl', send)
    timing = cfg['timing_s']
    stop = {'signal': 0}

    def on_signal(signum: int, _frame: object) -> None:
        stop['signal'] = signum

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    record_environment(run_dir, cfg, runner)
    event(run_dir, 'warmup-started', seconds=timing['warmup'])
    warmup = start_k6(run_dir, cfg, 'warmup', timing['warmup'])
    while warmup.poll() is None:
        if stop['signal']:
            stop_k6(warmup)
            event(run_dir, 'interrupted', during='warm-up', signal=stop['signal'])
            return EXIT_FINDINGS
        time.sleep(1)
    event(run_dir, 'warmup-ended', k6_exit=warmup.returncode)
    time.sleep(timing['rest'])

    monitor = Monitor(run_dir, cfg, alerts, runner)
    monitor.sample()
    monitor.log_since = utc_now()
    load = start_k6(run_dir, cfg, 'load', timing['duration'])
    event(run_dir, 'load-started', pid=load.pid, seconds=timing['duration'])
    alerts.notify('started', 'info', 'Soak started',
                  f'{cfg["run_id"]}: {cfg["rate"]} rps for {human(timing["duration"])} on '
                  f'{socket.gethostname()}. Heartbeat every {human(timing["heartbeat_every"])}.')

    interval = timing['interval']
    ticker = Ticker(run_dir, timing, monitor, alerts)
    next_tick = time.monotonic() + interval
    interrupted = 0
    while True:
        alive = load.poll() is None
        if alive and not stop['signal']:
            time.sleep(max(0.0, min(1.0, next_tick - time.monotonic())))
            if time.monotonic() < next_tick:
                continue
        if stop['signal'] and alive:
            interrupted = stop['signal']
            event(run_dir, 'interrupted', during='load', signal=interrupted)
            stop_k6(load)
            alive = False
        # A late tick moves the cadence on, never a burst of catch-up samples.
        now = time.monotonic()
        next_tick = next_tick + interval if next_tick + interval > now else now + interval
        ticker.tick(alive)
        if not alive:
            break

    event(run_dir, 'load-ended', k6_exit=load.returncode, interrupted=interrupted)
    _, analysis = ticker.guarded('analyze', monitor.analyze)
    unexplained = sum(monitor.findings.values())
    alerts.notify('finished', 'high', 'Soak finished' if not interrupted else 'Soak interrupted',
                  f'{monitor.summary(False)} k6 exit {load.returncode}. Run `soak.py analyze`, then `soak.py down`.')
    print(f'soak: load ended (k6 exit {load.returncode}); findings {dict(monitor.findings) or "none"}; '
          f'last analysis {"written" if analysis else "not written"}')
    return EXIT_FINDINGS if unexplained or interrupted else EXIT_OK


def readyz_inside(run_dir: Path, service: str, runner: Runner) -> bool:
    code, _, _ = runner(compose(run_dir, 'exec', '-T', service, 'curl', '-fsS', '-m', '2',
                                'http://localhost/readyz'), 30)
    return code == 0


def healthy(run_dir: Path, service: str, runner: Runner) -> bool:
    code, out, _ = runner(compose(run_dir, 'ps', '--all', '--format', 'json'), 30)
    return code == 0 and parse_compose_ps(out).get(service, {}).get('Health') == 'healthy'


def inject(run_dir: Path, fault: str, hold: int, runner: Runner, sleep: Callable[[float], None]) -> tuple[bool, str]:
    def step(*command: str, timeout: float = 120) -> None:
        code, _, err = runner(compose(run_dir, *command), timeout)
        if code != 0:
            raise OSError(f'{" ".join(command)}: {tail(err, 3)}')

    try:
        if fault == 'upstream':
            step('stop', '-t', '10', 'downstream')
            sleep(hold)
            step('start', 'downstream')
            if not wait_until(lambda: readyz_inside(run_dir, 'downstream', runner), 180, sleep):
                return False, 'downstream not ready 180 s after its start'
        elif fault in ('redis', 'db'):
            service = 'redis' if fault == 'redis' else 'postgres'
            step('restart', '-t', '30', service)
            if not wait_until(lambda: healthy(run_dir, service, runner), 180, sleep):
                return False, f'{service} not healthy 180 s after its restart'
        elif fault == 'rolling':
            for service in ('app-1', 'app-2'):
                step('stop', '-t', '35', service, timeout=120)
                step('start', service)
                if not wait_until(lambda: readyz_inside(run_dir, service, runner), 180, sleep):
                    return False, f'{service} not ready 180 s after its start'
                sleep(30)
        else:
            raise UsageError(f'unknown fault {fault!r}')
    except OSError as failure:
        return False, str(failure)
    return True, 'injected and recovered'


def cmd_chaos(args: argparse.Namespace, runner: Runner = run_command, sleep: Callable = time.sleep) -> int:
    run_dir = run_dir_of(args)
    load_run(run_dir)
    if not has_event(run_dir, 'load-started') or has_event(run_dir, 'load-ended'):
        raise UsageError('a fault is injected during the load, between `run`\'s start and its end')
    windows = chaos_windows(run_dir)
    if any(w.end is None for w in windows):
        raise UsageError('a fault window is still open: one fault at a time')
    if any(w.fault == 'rolling' for w in windows):
        raise UsageError('the rolling restart has run: it is the last fault (it ends the analysis window)')
    path = run_dir / 'chaos.jsonl'
    append_jsonl(path, {'ts': iso(utc_now()), 'fault': args.fault, 'phase': 'start', 'hold_s': args.hold})
    ok, detail = inject(run_dir, args.fault, args.hold, runner, sleep)
    append_jsonl(path, {'ts': iso(utc_now()), 'fault': args.fault, 'phase': 'end', 'ok': ok, 'detail': detail})
    print(f'soak: {args.fault}: {detail}')
    return EXIT_OK if ok else EXIT_FINDINGS


def cmd_analyze(args: argparse.Namespace) -> int:
    run_dir = run_dir_of(args)
    analysis = analyze_run(run_dir, load_run(run_dir))
    path = write_analysis(run_dir, analysis)
    print(f'soak: {path}')
    for service, fits in sorted(analysis['series'].items()):
        for name, fit in sorted(fits.items()):
            print(f'  {service:10} {name:22} {fit["slope_per_hour"]:+10.4f}/h  95 % [{fit["lo95"]:+.4f}, '
                  f'{fit["hi95"]:+.4f}]  n={fit["n"]}  {fit["hours"]:.1f} h')
    print(f'  k6 failures: {analysis["k6_failures"]}')
    print(f'  logs: {analysis["log_lines"]}')
    print(f'  sampling gaps over 5x: {analysis["sampling"]["gaps_over_5x"] or "none"}')
    return EXIT_OK


def stream_to_file(command: list[str], path: Path) -> int:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    with os.fdopen(descriptor, 'wb') as handle:
        return subprocess.run(command, stdout=handle, stderr=subprocess.STDOUT, timeout=1800).returncode


def cmd_down(args: argparse.Namespace, runner: Runner = run_command,
             stream: Callable[[list[str], Path], int] = stream_to_file) -> int:
    run_dir = run_dir_of(args)
    load_run(run_dir)
    moment = stamp(utc_now())
    failed = []
    for service in SERVICES:
        code = stream(compose(run_dir, 'logs', '--no-log-prefix', '--timestamps', service),
                      run_dir / 'logs' / f'{service}-{moment}.log')
        if code != 0:
            failed.append(service)
    event(run_dir, 'logs-collected', failed=failed)
    if failed:
        print(f'soak: could not collect the logs of {failed}: the stack is left up', file=sys.stderr)
        return EXIT_FINDINGS
    if args.keep:
        return EXIT_OK
    code, _, err = runner(compose(run_dir, 'down', '--volumes', '--remove-orphans'), 600)
    event(run_dir, 'down', exit=code)
    if code != 0:
        print(f'soak: docker compose down failed:\n{tail(err)}', file=sys.stderr)
        return EXIT_FINDINGS
    print(f'soak: logs in {run_dir / "logs"}; the stack is removed. Archive the run directory without env/.')
    return EXIT_OK


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog='soak.py', description=__doc__.split('\n\n')[0])
    commands = root.add_subparsers(dest='command', required=True)

    prepare = commands.add_parser('prepare', help='create the run directory, its env files and its record')
    prepare.add_argument('--run-dir', required=True)
    prepare.add_argument('--run-id')
    prepare.add_argument('--image', required=True, help='the workspace production image, built from the export')
    prepare.add_argument('--app-cpus', required=True, help='CPU set of the two replicas and the queue worker')
    prepare.add_argument('--data-cpus', required=True, help='CPU set of PostgreSQL and Redis')
    prepare.add_argument('--lb-cpus', required=True, help='CPU set of the load balancer, producer and downstream')
    prepare.add_argument('--k6-cpus', help='CPU set k6 runs on (taskset); never the subject\'s')
    prepare.add_argument('--rate', type=int, default=300)
    prepare.add_argument('--queue-rate', type=int, default=10)
    prepare.add_argument('--workers', type=int, default=4)
    prepare.add_argument('--tracker', choices=('on', 'off'), default='on')
    prepare.add_argument('--bind', default='127.0.0.1')
    prepare.add_argument('--port', type=int, default=18094)
    prepare.add_argument('--leak-alert', type=float, default=1.0,
                         help='MB/h: alert when the lower 95 %% bound of a subject\'s RSS slope passes it')
    prepare.add_argument('--shakedown', action='store_true', help='the short rehearsal profile (45 min)')
    for name in PROFILES['soak']:
        prepare.add_argument(f'--{name.replace("_", "-")}', dest=name)

    for name, text in (('up', 'start the stack and wait for /readyz'),
                       ('analyze', 'write a new analysis of the samples so far')):
        command = commands.add_parser(name, help=text)
        command.add_argument('--run-dir', required=True)

    alert = commands.add_parser('alert-test', help='send one test alert')
    alert.add_argument('--run-dir')
    alert.add_argument('--alert-env', default=str(DEFAULT_ALERT_ENV))

    run = commands.add_parser('run', help='warm up, rest, then sample and alert until the load ends')
    run.add_argument('--run-dir', required=True)
    run.add_argument('--alert-env', default=str(DEFAULT_ALERT_ENV))
    run.add_argument('--no-alerts', action='store_true', help='record alerts without sending them (local trial)')

    chaos = commands.add_parser('chaos', help='inject one fault and record its window')
    chaos.add_argument('--run-dir', required=True)
    chaos.add_argument('--fault', required=True, choices=tuple(FAULT_SCOPE))
    chaos.add_argument('--hold', type=int, default=120, help='seconds the upstream stays down')

    down = commands.add_parser('down', help='collect every log, then remove the stack')
    down.add_argument('--run-dir', required=True)
    down.add_argument('--keep', action='store_true', help='collect the logs and leave the stack up')
    return root


def main(argv: list[str]) -> int:
    args = parser().parse_args(argv)
    handlers = {
        'prepare': cmd_prepare, 'up': cmd_up, 'alert-test': cmd_alert_test, 'run': cmd_run,
        'chaos': cmd_chaos, 'analyze': cmd_analyze, 'down': cmd_down,
    }
    try:
        return handlers[args.command](args)
    except UsageError as usage:
        print(f'soak: {usage}', file=sys.stderr)
        return EXIT_USAGE
    except RunExists as exists:
        print(f'soak: {exists}', file=sys.stderr)
        return EXIT_EXISTS
    except OSError as failure:
        print(f'soak: {failure}', file=sys.stderr)
        return EXIT_FINDINGS


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
