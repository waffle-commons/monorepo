"""Engine A's configuration mirrors the skeleton's, but for the deltas its header explains.

bench/engines/waffle/app.bench.yaml is mounted over the skeleton's config/app.yaml. When the skeleton gains a
setting the copy lacks, Engine A measures another application, or its production boot refuses to start (seen on
2026-12-27: the passkey store guard, two months after it shipped). Every difference must be listed here.

Run: python3 -m unittest discover -s bench/tests
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BENCH = ROOT / 'bench/engines/waffle/app.bench.yaml'
SKELETON = ROOT / 'skeleton/config/app.yaml'

# Settings the rig leaves out: they belong to a Redis the rig does not have (deltas 2 and 4).
ABSENT = {
    'waffle.cache.prefix',
    'waffle.cache.redis_dsn',
    *(f'waffle.http_client.breaker.{key}' for key in (
        'cool_down_seconds', 'failure_rate_percent', 'half_open_trials', 'minimum_calls', 'redis_dsn',
        'window_seconds')),
    *(f'waffle.security.rate_limit.{key}' for key in (
        'capacity', 'on_storage_failure', 'period_seconds', 'pre_auth', 'pre_auth.capacity', 'pre_auth.enabled',
        'pre_auth.period_seconds', 'probes', 'probes.capacity', 'probes.enabled', 'probes.period_seconds',
        'redis_dsn', 'trusted_proxies')),
}
# Settings with another value, each explained in the bench file's header (deltas 1, 2, 4 and 5).
CHANGED = {
    'waffle.auth.webauthn.enabled',
    'waffle.cache.adapter',
    'waffle.http_client.breaker.enabled',
    'waffle.security.rate_limit.enabled',
    'waffle.telemetry.metrics.allowed_ips',
    'waffle.trusted_hosts',
}

LINE = re.compile(r'^(?P<indent> *)(?:(?P<key>[A-Za-z_]\w*):(?: +(?P<value>.*))?|- +(?P<item>.*))$')


def without_comment(line: str) -> str:
    """The line up to its comment: a `#` that starts it or follows a space, outside quotes."""
    quoted = False
    for at, char in enumerate(line):
        if char == "'":
            quoted = not quoted
        elif char == '#' and not quoted and (at == 0 or line[at - 1] == ' '):
            return line[:at].rstrip()
    return line.rstrip()


def settings(path: Path) -> dict[str, str]:
    """Each setting's path and value, a list as its items joined. The two files use mappings and lists only."""
    found: dict[str, str] = {}
    stack: list[tuple[int, str]] = []
    for number, raw in enumerate(path.read_text().splitlines(), 1):
        line = without_comment(raw)
        if not line:
            continue
        match = LINE.match(line)
        assert match is not None, f'{path.name}:{number} is neither a setting nor a list item: {raw!r}'
        indent = len(match['indent'])
        if match['item'] is not None:
            owner = '.'.join(key for depth, key in stack if depth < indent)
            found[owner] = ', '.join(filter(None, [found[owner], match['item']]))
            continue
        stack = [entry for entry in stack if entry[0] < indent] + [(indent, match['key'])]
        found['.'.join(key for _, key in stack)] = match['value'] or ''
    return found


class EngineConfigTest(unittest.TestCase):
    def setUp(self) -> None:
        self.bench, self.skeleton = settings(BENCH), settings(SKELETON)

    def test_the_rig_has_every_setting_of_the_skeleton_but_the_listed_ones(self) -> None:
        self.assertEqual(ABSENT, self.skeleton.keys() - self.bench.keys())
        self.assertEqual(set(), self.bench.keys() - self.skeleton.keys())

    def test_only_the_listed_settings_have_another_value(self) -> None:
        shared = self.bench.keys() & self.skeleton.keys()
        self.assertEqual(CHANGED, {key for key in shared if self.bench[key] != self.skeleton[key]})

    def test_the_reader_sees_values_lists_and_quoted_hashes(self) -> None:
        self.assertEqual("'redis'", self.skeleton['waffle.cache.adapter'])
        self.assertEqual('engine-a, engine-a-mem, localhost', self.bench['waffle.trusted_hosts'])


if __name__ == '__main__':
    unittest.main()
