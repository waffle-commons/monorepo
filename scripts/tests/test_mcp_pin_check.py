"""Tests for scripts/mcp/pin_check.py, the npm pin of the PostgreSQL MCP launcher (S-AG-08).

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import importlib.util
import json
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('pin_check', Path(__file__).resolve().parent.parent / 'mcp' / 'pin_check.py')
assert SPEC is not None and SPEC.loader is not None
pin = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pin)

GOOD_SCRIPT = '# npx is gone\nnpm ci --ignore-scripts --no-audit --prefix "$TREE" >&2\nexec node "$ENTRY"\n'
GOOD_PACKAGE = json.dumps({'dependencies': {'@henkey/postgres-mcp-server': '1.0.7'}})


def lock(**entries: dict) -> str:
    base = {'node_modules/a': {'version': '1.0.0', 'resolved': 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', 'integrity': 'sha512-x'}}
    return json.dumps({'lockfileVersion': 3, 'packages': {'': {'name': 'root'}, **base, **entries}})


class PinCheckTest(unittest.TestCase):
    def test_the_committed_pin_holds(self) -> None:
        self.assertEqual(pin.check(), [])

    def test_a_good_pin_holds(self) -> None:
        self.assertEqual(pin.problems(GOOD_SCRIPT, GOOD_PACKAGE, lock()), [])

    def test_npx_npm_install_and_scripts_are_caught(self) -> None:
        for script, expected in [
            ('npx --yes @henkey/postgres-mcp-server\n', 'npx'),
            ('npm install --prefix "$TREE"\n', 'npm install'),
            ('npm ci --prefix "$TREE"\n', '--ignore-scripts'),
            ('exec node "$ENTRY"\n', 'npm ci'),
        ]:
            self.assertTrue(any(expected in p for p in pin.problems(script, GOOD_PACKAGE, lock())), script)

    def test_a_lock_entry_without_integrity_or_off_registry_is_caught(self) -> None:
        for entries, expected in [
            ({'node_modules/b': {'resolved': 'https://registry.npmjs.org/b/-/b-1.tgz'}}, 'no sha512 integrity'),
            ({'node_modules/b': {'resolved': 'https://registry.npmjs.org/b/-/b-1.tgz', 'integrity': 'sha1-x'}}, 'no sha512 integrity'),
            ({'node_modules/b': {'resolved': 'git+https://x/b.git', 'integrity': 'sha512-x'}}, 'resolves outside'),
            ({'node_modules/b': {'link': True}}, 'is a link'),
        ]:
            self.assertTrue(any(expected in p for p in pin.problems(GOOD_SCRIPT, GOOD_PACKAGE, lock(**entries))), expected)

    def test_a_range_in_package_json_is_caught(self) -> None:
        loose = json.dumps({'dependencies': {'@henkey/postgres-mcp-server': '^1.0.7'}})
        self.assertTrue(any('exact version' in p for p in pin.problems(GOOD_SCRIPT, loose, lock())))


if __name__ == '__main__':
    unittest.main()
