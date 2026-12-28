"""Tests for bench/soak/soak_ladder.py: the search of a stack's breaking point, and the figures it reads.

  * the search finds the capacity of a simulated stack to 5 %, never above it, and holds the result longer;
  * a generator out of CPU, a ceiling reached or a stack that holds nothing are never called a breaking point;
  * a step fails on a failed request, a request never sent, or a queue that grows, and only on those;
  * the figures: /proc/stat, FrankenPHP's queue, k6's summary (its failed requests are the rate's "passes").

stdlib unittest, no Docker, no network. Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'soak'))

import soak_ladder  # noqa: E402
from soak_ladder import BROKEN, GENERATOR, HELD, Step  # noqa: E402


class SearchTest(unittest.TestCase):
    def search(self, capacity, start=100, ceiling=20000, sustained=None, generator=10 ** 9):
        """A stack that holds `capacity` for a step and `sustained` for a longer one."""
        self.asked = []

        def measure(rate, confirm):
            self.asked.append((rate, confirm))
            if rate > generator:
                return GENERATOR
            limit = sustained if confirm and sustained is not None else capacity
            return HELD if rate <= limit else BROKEN

        return soak_ladder.search(measure, start, ceiling)

    def test_it_finds_the_capacity_within_five_percent_and_never_above(self):
        for capacity in (7, 40, 100, 333, 1234, 9000):
            with self.subTest(capacity=capacity):
                result = self.search(capacity)
                self.assertEqual(('subject', True), (result.limited_by, result.confirmed))
                self.assertLessEqual(result.rate, capacity)
                self.assertGreaterEqual(result.rate, capacity * 0.94 - 1)
                self.assertLess(len(self.asked), 20)

    def test_the_last_step_is_the_longer_one(self):
        self.search(800)
        self.assertEqual([True], [confirm for _, confirm in self.asked if confirm])
        self.assertTrue(self.asked[-1][1])

    def test_a_rate_that_does_not_last_is_lowered(self):
        result = self.search(1000, sustained=850)
        self.assertTrue(result.confirmed)
        self.assertLessEqual(result.rate, 850)
        self.assertGreater(result.rate, 700)

    def test_a_rate_that_never_lasts_is_not_confirmed(self):
        self.assertFalse(self.search(1000, sustained=10).confirmed)

    def test_a_generator_out_of_cpu_is_no_breaking_point(self):
        result = self.search(5000, generator=2000)
        self.assertEqual(('generator', False), (result.limited_by, result.confirmed))
        self.assertLess(result.rate, 2000)

    def test_the_ceiling_is_no_breaking_point_either(self):
        result = self.search(5000, ceiling=700)
        self.assertEqual((700, 'ceiling'), (result.rate, result.limited_by))

    def test_a_stack_that_holds_nothing(self):
        self.assertEqual(0, self.search(0).rate)


class StepTest(unittest.TestCase):
    held = dict(rate=300, seconds=60, requests=18000, failed=0, dropped=0, queue_first=1.0, queue_last=4.0,
                generator_cpu=20.0)

    def test_a_held_step(self):
        self.assertEqual(HELD, Step(**self.held).outcome(8))
        # Nothing measured is no reason to fail: Caddy may hide its metrics, and macOS has no /proc.
        self.assertEqual(HELD, Step(**{**self.held, 'queue_first': None, 'queue_last': None,
                                       'generator_cpu': None}).outcome(8))

    def test_each_reason_to_fail(self):
        for change, reason in (({'failed': 3}, '3 failed'), ({'dropped': 9}, 'never sent'),
                               ({'queue_first': 50.0, 'queue_last': 250.0}, 'grew from 50 to 250')):
            step = Step(**{**self.held, **change})
            with self.subTest(change=change):
                self.assertEqual(BROKEN, step.outcome(8))
                self.assertIn(reason, step.record(8)['problems'][0])

    def test_a_busy_but_steady_queue_holds(self):
        self.assertEqual(HELD, Step(**{**self.held, 'queue_first': 20.0, 'queue_last': 24.0}).outcome(8))

    def test_a_busy_generator_says_nothing_about_the_stack(self):
        self.assertEqual(GENERATOR, Step(**{**self.held, 'failed': 3, 'generator_cpu': 91.0}).outcome(8))


class ReadingTest(unittest.TestCase):
    def test_cpu(self):
        before = soak_ladder.cpu_times('cpu  100 0 100 800 0 0 0 0 0 0')
        after = soak_ladder.cpu_times('cpu  160 0 120 810 10 0 0 0 0 0')
        self.assertEqual((200, 1000), before)
        self.assertEqual(80.0, soak_ladder.cpu_percent(before, after))
        self.assertIsNone(soak_ladder.cpu_percent(None, after))
        self.assertIsNone(soak_ladder.cpu_percent(after, after))
        self.assertIsNone(soak_ladder.cpu_times('cpu0 1 2 3 4 5 6 7 8'))
        self.assertIsNone(soak_ladder.own_cpu(Path('/nowhere/stat')))

    def test_a_replica_seen_over_a_step(self):
        out = ''.join(
            f'@@sample\ncpu  {100 * i} 0 0 {300 * i} 0 0 0 0 0 0\n'
            f'frankenphp_worker_queue_depth{{worker="/app/public/index.php"}} {i}\nfrankenphp_queue_depth 1\n'
            'frankenphp_total_workers{worker="/app/public/index.php"} 4\n'
            for i in range(1, 7)
        )
        queues, cpu = soak_ladder.parse_watch(out)
        self.assertEqual([2, 3, 4, 5, 6, 7], queues)
        self.assertEqual(25.0, cpu)
        # Two replicas add up; the shorter series decides the length.
        self.assertEqual((5.0, 13.0), soak_ladder.queue_ends([queues, queues + [99]]))
        self.assertEqual((None, None), soak_ladder.queue_ends([queues, []]))
        self.assertEqual(([], None), soak_ladder.parse_watch(''))
        # No series before a request has waited: an empty queue, unless the page itself did not answer.
        self.assertEqual([0.0], soak_ladder.parse_watch('@@sample\nfrankenphp_total_workers{worker="w"} 4\n')[0])
        self.assertEqual([], soak_ladder.parse_watch('@@sample\ncpu  1 1 1 1 1 1 1 1\n')[0])

    def test_the_watch_is_a_shell_script_that_ends(self):
        done = subprocess.run(['sh', '-n', '-c', soak_ladder.WATCH], capture_output=True)
        self.assertEqual(0, done.returncode, done.stderr)

    def test_k6_summary(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / 'summary.json'
            path.write_text(json.dumps({'metrics': {
                'http_reqs': {'values': {'count': 1200, 'rate': 20}},
                'http_req_failed': {'values': {'rate': 0.01, 'passes': 12, 'fails': 1188}},
                'http_req_duration': {'values': {'p(95)': 21.5, 'p(99)': 40}},
            }}))
            self.assertEqual({'requests': 1200, 'failed': 12, 'dropped': 0, 'p95_ms': 21.5, 'p99_ms': 40.0},
                             soak_ladder.read_summary(path))


if __name__ == '__main__':
    unittest.main()
