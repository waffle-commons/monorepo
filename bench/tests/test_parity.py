"""Tests of bench/soak/parity.py: two replicas, one compiled, that must answer alike. No Docker, no network."""
from __future__ import annotations

import contextlib
import io
import json
import re
import shlex
import sys
import tempfile
import unittest
from pathlib import Path

BENCH = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BENCH / 'soak'))

import parity  # noqa: E402

LIST = {
    'flag': 'WAFFLE_AOT',
    'proof': 'normalizers loaded',
    'requests': [
        {'name': 'home', 'path': '/', 'status': 200},
        {'name': 'a DTO', 'method': 'POST', 'path': '/register', 'status': 422, 'body': {'age': 17},
         'headers': {'Content-Type': 'application/json'}},
    ],
}


def answer(status: int, body: object, moment: int) -> str:
    """As curl -i prints it; the date and the trace id change with every call."""
    text = json.dumps({**body, 'trace_id': f'{moment:032x}'}) if isinstance(body, dict) else str(body)
    return (f'HTTP/1.1 {status} Whatever\r\nDate: {moment}\r\nContent-Type: application/json\r\n'
            f'Content-Length: {len(text)}\r\n\r\n{text}')


class Replicas:
    """Docker, as parity.py calls it: printenv, the log, then the script of requests, answered from `sides`."""

    def __init__(self, sides: dict[str, dict]) -> None:
        self.sides = sides
        self.moment = 0
        self.scripts: list[str] = []

    def __call__(self, command: list[str], timeout: float) -> tuple[int, str, str]:
        replica = next(name for name in self.sides if f'soak-t-{name}-1' in command)
        side = self.sides[replica]
        if 'printenv' in command:
            return 0, f'{side["flag"]}\n', ''
        if command[:2] == ['docker', 'logs']:
            return 0, '', side.get('log', '')
        self.scripts.append(command[-1])
        out = ''
        for number in re.findall(r"printf '\\n@@(\d+)\\n'", command[-1]):
            self.moment += 1
            out += f'\n@@{number}\n' + answer(*side['answers'][int(number)], self.moment)
        return 0, out, ''


class ParityTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.run_dir = Path(folder.name).resolve()
        self.requests = self.run_dir / 'requests.json'
        self.requests.write_text(json.dumps(LIST))
        subject = json.loads((BENCH / 'soak' / 'workspace.json').read_text())
        (self.run_dir / 'run.json').write_text(json.dumps({'subject': subject, 'project': 'soak-t', 'images': {}}))

    def compare(self, compiled: dict, normal: dict) -> tuple[int, str, dict | None]:
        self.docker = Replicas({'app-1': {'flag': 1, 'log': 'AOT normalizers loaded', **compiled},
                                'app-2': {'flag': 0, **normal}})
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed), contextlib.redirect_stderr(printed):
            code = parity.main(['--run-dir', str(self.run_dir), '--requests', str(self.requests)], self.docker)
        records = list(self.run_dir.glob('parity-*.json'))
        return code, printed.getvalue(), json.loads(records[0].read_text()) if records else None

    def test_the_same_answers_pass_whatever_changes_at_each_call(self) -> None:
        answers = {'answers': [(200, {'hello': 'Ada'}), (422, {'errors': [{'message': 'out of range'}]})]}
        code, printed, record = self.compare(answers, answers)
        self.assertEqual(0, code, printed)
        self.assertEqual(('app-1', 'app-2', True), (record['compiled'], record['normal'], record['same']))
        self.assertEqual(['body.trace_id', 'header content-length', 'header date'], record['requests'][1]['changing'])
        self.assertIn("--data-binary '{\"age\": 17}'", self.docker.scripts[0])

    def test_a_different_value_a_missing_one_and_another_type_are_named(self) -> None:
        code, printed, record = self.compare(
            {'answers': [(200, {'hello': 'Ada', 'age': 36}), (422, {'errors': []})]},
            {'answers': [(200, {'hello': 'Bob', 'age': '36'}), (422, {'errors': [], 'field': 'age'})]})
        self.assertEqual(1, code)
        self.assertFalse(record['same'])
        self.assertEqual(["body.age: 36 compiled, '36' normal", "body.hello: 'Ada' compiled, 'Bob' normal"],
                         record['requests'][0]['differences'])
        self.assertEqual(['body.field: only normal'], record['requests'][1]['differences'])

    def test_a_length_counts_unless_the_body_changes_at_each_call(self) -> None:
        plain = parity.flatten(answer(200, 'steady', 1))
        self.assertEqual('6', parity.steady(plain, plain)['header content-length'])
        code, printed, _ = self.compare({'answers': [(200, 'one'), (422, {})]}, {'answers': [(200, 'other'), (422, {})]})
        self.assertEqual(1, code)
        self.assertIn("header content-length: '3' compiled, '5' normal", printed)

    def test_two_replicas_that_fail_alike_are_not_the_same(self) -> None:
        answers = {'answers': [(503, 'no'), (422, {'errors': []})]}
        code, printed, _ = self.compare(answers, answers)
        self.assertEqual(1, code)
        self.assertIn('status: 503 compiled, 200 expected', printed)

    def test_replicas_that_run_the_same_code_are_refused(self) -> None:
        answers = [(200, {}), (422, {})]
        for compiled, normal, reason in (
            ({'flag': 0, 'log': ''}, {}, 'every replica runs the same way'),
            ({}, {'flag': 1, 'log': 'AOT normalizers loaded'}, 'every replica runs the same way'),
            ({'log': 'no build was found'}, {}, 'app-1 has WAFFLE_AOT=1, but its log says it never loaded'),
        ):
            with self.subTest(reason):
                code, printed, record = self.compare({'answers': answers, **compiled}, {'answers': answers, **normal})
                self.assertEqual((2, None), (code, record))
                self.assertIn(reason, printed)

    def test_the_shipped_list_loads_and_every_call_is_one_shell_command(self) -> None:
        _, _, requests = parity.load(parity.DEFAULT_REQUESTS)
        self.assertGreater(len(requests), 20)
        for request in requests:
            words = shlex.split(request.curl())
            self.assertEqual('curl', words[0])
            self.assertEqual(f'http://localhost{request.path}', words[-1])
        self.assertIn('-I', next(r for r in requests if r.method == 'HEAD').curl())


if __name__ == '__main__':
    unittest.main()
