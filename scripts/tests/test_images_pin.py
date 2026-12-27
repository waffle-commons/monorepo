"""Tests for scripts/images-pin.py, the digest pins of the base and service images.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SPEC = importlib.util.spec_from_file_location('images_pin', Path(__file__).resolve().parent.parent / 'images-pin.py')
assert SPEC is not None and SPEC.loader is not None
images = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(images)

OLD, NEW = 'sha256:' + 'a' * 64, 'sha256:' + 'b' * 64


class ImagesPinTest(unittest.TestCase):
    def check(self, name: str, text: str, *options: str, here: list[str] | None = None) -> tuple[int, str, str]:
        """(exit code, report, the file afterwards) of one run over one file; `here` = the digests Docker answers."""
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / name
            path.write_text(text)
            out = io.StringIO()
            with mock.patch.object(sys, 'argv', ['images-pin.py', *options, str(path)]), \
                    mock.patch.object(images, 'digests_of', lambda ref, pull: here or []), contextlib.redirect_stdout(out):
                code = images.main()
            return code, out.getvalue(), path.read_text()

    def test_an_image_the_caller_must_give_is_named_and_not_a_problem(self) -> None:
        for value in ('${WORKSPACE_IMAGE:?the workspace production image, by digest}', '"${WORKSPACE_IMAGE?by digest}"'):
            code, report, _ = self.check('docker-compose.yml', f'services:\n  app:\n    image: {value}\n', '--verify')
            self.assertEqual(code, 0, report)
            self.assertIn('WORKSPACE_IMAGE: given at run time', report)

    def test_an_image_with_no_digest_is_still_a_problem(self) -> None:
        for name, text in [
            ('docker-compose.yml', 'services:\n  redis:\n    image: redis:7-alpine\n'),
            ('docker-compose.yml', 'services:\n  app:\n    image: ${APP_IMAGE:-redis:7-alpine}\n'),
            ('Dockerfile', "ARG TAG='7-alpine'\nFROM redis:${TAG}\n"),
        ]:
            code, report, _ = self.check(name, text, here=[NEW])
            self.assertEqual(code, 1, report)

    def test_a_stale_digest_is_caught_then_rewritten_where_it_is_declared(self) -> None:
        text = f"ARG V='2'\nARG D='@{OLD}'\nFROM dunglas/frankenphp:${{V}}${{D}} AS base\n"
        self.assertEqual(self.check('Dockerfile', text, '--verify', here=[NEW])[0], 1)
        code, report, after = self.check('Dockerfile', text, '--verify', '--write', here=[NEW])
        self.assertEqual(code, 0, report)
        self.assertEqual(after, text.replace(OLD, NEW))


if __name__ == '__main__':
    unittest.main()
