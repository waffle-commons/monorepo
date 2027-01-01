"""bench/soak/soak_ladder.py — the breaking point of a stack, which the soak's rate is half of.

The breaking point is the highest rate the stack holds for a whole step with
  * no failed request,
  * no request k6 could not send (every virtual user still waiting for an answer),
  * no queue growing in front of the workers: a stack that is 1 % too slow still answers everything for a minute,
while the generator keeps CPU to spare: past 80 % of its own CPU, a slow answer may be the generator's fault, and the
step says nothing about the stack.

`search` climbs by half from a low rate until a step fails, narrows the gap between the last rate held and the first
one lost, then holds the result three times longer: a rate that only survives a minute is not one a soak can use.

Pure logic and parsers, no process: soak.py runs the steps. Tests: bench/tests/test_soak_ladder.py.
"""
from __future__ import annotations

import json
import math
import re
import statistics
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable

GROWTH = 1.5
PRECISION = 0.05
GENERATOR_LIMIT = 80.0
LOWEST_RATE = 5
CONFIRMATIONS = 4

HELD, BROKEN, GENERATOR = 'held', 'broken', 'generator'

# Runs inside a replica for the length of a step, one `docker exec` in all: every two seconds, the machine's CPU
# counters (/proc/stat is not namespaced) and FrankenPHP's queue. $1 is the number of seconds. The queue has no series
# before a request has waited: the worker count, always there, tells an empty queue from a page that did not answer.
WATCH = (
    'end=$(($(date +%s) + $1)); while [ "$(date +%s)" -lt "$end" ]; do '
    "echo '@@sample'; head -n 1 /proc/stat; "
    "curl -s -m 2 http://localhost:2019/metrics | grep -E '^frankenphp_(total_workers|worker_queue_depth|queue_depth)'; "
    'sleep 2; done'
)


@dataclass(frozen=True)
class Step:
    """What one step measured. None: not measured (the queue without Caddy's metrics, the CPU outside Linux)."""

    rate: int
    seconds: int
    requests: int
    failed: int
    dropped: int
    p95_ms: float | None = None
    p99_ms: float | None = None
    queue_first: float | None = None
    queue_last: float | None = None
    subject_cpu: float | None = None
    generator_cpu: float | None = None

    def problems(self, workers: int) -> list[str]:
        """Why the stack did not hold this rate; empty when it did."""
        found = []
        if self.failed:
            found.append(f'{self.failed} failed request(s)')
        if self.dropped:
            found.append(f'{self.dropped} request(s) never sent: every virtual user was waiting')
        if self.queue_first is not None and self.queue_last is not None \
                and self.queue_last > 2 * self.queue_first + workers:
            found.append(f'the queue grew from {self.queue_first:.0f} to {self.queue_last:.0f} requests')
        return found

    def outcome(self, workers: int) -> str:
        if self.generator_cpu is not None and self.generator_cpu >= GENERATOR_LIMIT:
            return GENERATOR
        return BROKEN if self.problems(workers) else HELD

    def record(self, workers: int) -> dict:
        return {**asdict(self), 'outcome': self.outcome(workers), 'problems': self.problems(workers)}


@dataclass(frozen=True)
class Result:
    """`rate` is the breaking point when `limited_by` is 'subject', and only a lower bound of it otherwise."""

    rate: int
    limited_by: str
    confirmed: bool


def search(measure: Callable[[int, bool], str], start: int, ceiling: int) -> Result:
    """`measure(rate, confirm)` runs one step and returns its outcome; the last ones are longer (`confirm`)."""
    held, broken, rate = 0, 0, min(start, ceiling)
    while True:
        outcome = measure(rate, False)
        if outcome == GENERATOR:
            return Result(held, 'generator', False)
        if outcome == HELD:
            held = rate
            if rate >= ceiling:
                return confirm(measure, Result(held, 'ceiling', False))
        else:
            broken = rate
        if not broken:
            rate = min(ceiling, math.ceil(rate * GROWTH))
            continue
        if broken - held <= max(1, PRECISION * broken) or broken <= LOWEST_RATE:
            return confirm(measure, Result(held, 'subject', False)) if held else Result(0, 'subject', False)
        rate = (held + broken) // 2


def confirm(measure: Callable[[int, bool], str], found: Result) -> Result:
    """Holds the rate for a longer step, a tenth lower each time it does not."""
    rate, limited_by = found.rate, found.limited_by
    for _ in range(CONFIRMATIONS):
        outcome = measure(rate, True)
        if outcome == HELD:
            return Result(rate, limited_by, True)
        limited_by = 'generator' if outcome == GENERATOR else 'subject'
        rate = max(1, rate * 9 // 10)
    return Result(rate, limited_by, False)


# --- what a step reads ----------------------------------------------------------------------------------------

_QUEUE = re.compile(r'^frankenphp_(?:worker_)?queue_depth(?:\{[^}]*\})?\s+(\S+)')
_ANSWERED = 'frankenphp_total_workers'


def cpu_times(line: str) -> tuple[int, int] | None:
    """(busy, total) from the `cpu` line of /proc/stat; the guest fields are already inside user and nice."""
    parts = line.split()
    if len(parts) < 9 or parts[0] != 'cpu' or not all(value.isdigit() for value in parts[1:9]):
        return None
    values = [int(value) for value in parts[1:9]]
    return sum(values) - values[3] - values[4], sum(values)


def cpu_percent(before: tuple[int, int] | None, after: tuple[int, int] | None) -> float | None:
    if before is None or after is None or after[1] <= before[1]:
        return None
    return 100 * (after[0] - before[0]) / (after[1] - before[1])


def own_cpu(path: Path = Path('/proc/stat')) -> tuple[int, int] | None:
    """This machine's CPU counters; None outside Linux."""
    try:
        with path.open() as handle:
            return cpu_times(handle.readline())
    except OSError:
        return None


def parse_watch(out: str) -> tuple[list[float], float | None]:
    """One replica's queue depths over the step, and the CPU of the machine under it."""
    queues, cpus = [], []
    for block in out.split('@@sample')[1:]:
        depths = [0.0] if _ANSWERED in block else []
        for line in block.splitlines():
            if (times := cpu_times(line)) is not None:
                cpus.append(times)
            elif (match := _QUEUE.match(line)) is not None:
                depths.append(float(match.group(1)))
        if depths:
            queues.append(sum(depths))
    return queues, cpu_percent(cpus[0], cpus[-1]) if len(cpus) > 1 else None


def queue_ends(replicas: list[list[float]]) -> tuple[float | None, float | None]:
    """The stack's median queue over the first and the last third of the step, its replicas added up."""
    length = min((len(series) for series in replicas), default=0)
    if length < 3:
        return None, None
    total = [sum(series[i] for series in replicas) for i in range(length)]
    third = max(1, length // 3)
    return statistics.median(total[:third]), statistics.median(total[-third:])


def read_summary(path: Path) -> dict:
    """What k6 counted: the requests, those that failed, those it could not send, and two percentiles."""
    metrics = json.loads(path.read_text())['metrics']

    def value(metric: str, name: str) -> float | None:
        found = metrics.get(metric, {}).get('values', {}).get(name)
        return float(found) if isinstance(found, (int, float)) else None

    requests = int(value('http_reqs', 'count') or 0)
    return {
        'requests': requests,
        # A k6 rate counts its true values as passes: here, the failed requests.
        'failed': int(value('http_req_failed', 'passes') or 0),
        'dropped': int(value('dropped_iterations', 'count') or 0),
        'p95_ms': value('http_req_duration', 'p(95)'),
        'p99_ms': value('http_req_duration', 'p(99)'),
    }
