"""Tests for scripts/igor-pinned.sh: the igor-php release runs only once its archive is checked.

Each test copies the script into a temporary project with an installed (empty) igor-php package, and serves a
fake release through a `curl` stub on PATH that logs every call. The script's four pinned sums are replaced by
the fake archive's, so the tests take the pinned path on any machine (test_ci_check.py holds the committed sums
to .igor-sha256). stdlib unittest; no network, no Docker.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import hashlib
import io
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path

UMBRELLA = Path(__file__).resolve().parent.parent.parent
SCRIPT = UMBRELLA / 'scripts' / 'igor-pinned.sh'
VERSION = re.search(r"^VERSION='([^']+)'$", SCRIPT.read_text(), re.M).group(1) if SCRIPT.is_file() else ''
PINS = re.compile(r"platform='(\w+)'\s+sha256='([0-9a-f]{64})'")
# `curl … -o <target> <url>`: logs the URL, then serves $CURL_SERVES, or fails as curl -f does on a 404.
CURL_STUB = '''#!/bin/sh
for last in "$@"; do :; done
echo "$last" >> "$CURL_LOG"
while [ $# -gt 0 ]; do [ "$1" = -o ] && target="$2"; shift; done
[ -f "$CURL_SERVES" ] || exit 22
cp "$CURL_SERVES" "$target"
'''


def release(text: str) -> bytes:
    """A release archive whose igor-php member is this shell script."""
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w:gz') as archive:
        for name, body, mode in (('LICENSE', 'MIT\n', 0o644), ('igor-php', '#!/bin/sh\n' + text, 0o755)):
            member = tarfile.TarInfo(name)
            member.size, member.mode = len(body.encode()), mode
            archive.addfile(member, io.BytesIO(body.encode()))
    return buffer.getvalue()


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


class IgorPinnedTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='igor-pinned-'))
        self.addCleanup(shutil.rmtree, self.root)
        self.package = self.root / 'vendor/igor-php/igor-php'
        self.package.mkdir(parents=True)
        self.good = release('echo "genuine $*"\nexit 3\n')
        (self.root / 'scripts').mkdir()
        text = SCRIPT.read_text()
        for _, pinned in PINS.findall(text):
            text = text.replace(pinned, sha256(self.good))
        (self.root / 'scripts/igor-pinned.sh').write_text(text)
        (self.root / 'bin').mkdir()
        (self.root / 'bin/curl').write_text(CURL_STUB)
        (self.root / 'bin/curl').chmod(0o755)
        self.served = self.root / 'served.tar.gz'
        self.served.write_bytes(self.good)
        self.log = self.root / 'curl.log'

    def igor(self, *args: str, **extra: str) -> subprocess.CompletedProcess[str]:
        env = {k: v for k, v in os.environ.items() if not k.startswith('IGOR_')}
        env |= {'PATH': f'{self.root / "bin"}{os.pathsep}{env.get("PATH", "")}', 'CURL_LOG': str(self.log),
                'CURL_SERVES': str(self.served)} | extra
        return subprocess.run(['bash', 'scripts/igor-pinned.sh', *args], cwd=self.root, env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def downloads(self) -> list[str]:
        return self.log.read_text().splitlines() if self.log.exists() else []

    def files(self) -> list[Path]:
        return sorted(p for p in (self.package / 'resources/bin').rglob('*') if p.is_file())

    def binary(self) -> Path:
        return next(p for p in self.files() if p.name == 'igor-php')

    def test_the_pinned_release_is_fetched_checked_and_run_with_its_arguments(self) -> None:
        done = self.igor('.', '--output', 'json')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('genuine . --output json', done.stdout)
        self.assertEqual(len(self.downloads()), 1)
        self.assertRegex(self.downloads()[0], '^https://github.com/igor-php/igor-php/releases/download/'
                         rf'v{re.escape(VERSION)}/igor-php_{re.escape(VERSION)}_(linux|darwin)_(amd64|arm64)\.tar\.gz$')

    def test_the_binary_lands_where_the_bootstrapper_looks(self) -> None:
        self.igor('.')

        self.assertRegex(self.binary().parent.name, f"^{VERSION.replace('.', '-')}_(linux|darwin)_(amd64|arm64)$")
        self.assertTrue(os.access(self.binary(), os.X_OK))

    def test_a_second_run_needs_no_network_and_leaves_no_scratch_file(self) -> None:
        self.igor('.')
        kept = self.files()
        self.served.unlink()

        done = self.igor('.')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertEqual(len(self.downloads()), 1)
        self.assertEqual(self.files(), kept)
        self.assertEqual(len(kept), 2, kept)

    def test_an_archive_with_another_sum_is_refused_and_nothing_runs(self) -> None:
        self.served.write_bytes(release(f'touch "{self.root}/ran"\n'))

        done = self.igor('.')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn(sha256(self.served.read_bytes()), done.stdout)
        self.assertFalse((self.root / 'ran').exists())
        self.assertEqual(self.files(), [])

    def test_a_binary_that_is_not_the_archives_is_replaced_never_run(self) -> None:
        self.igor('.')
        self.binary().write_text(f'#!/bin/sh\ntouch "{self.root}/ran"\n')

        done = self.igor('.')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('genuine .', done.stdout)
        self.assertFalse((self.root / 'ran').exists())

    def test_a_binary_left_by_the_bootstrapper_is_replaced_never_run(self) -> None:
        self.igor('.')
        folder = self.binary().parent
        for path in self.files():
            path.unlink()
        (folder / 'igor-php').write_text(f'#!/bin/sh\ntouch "{self.root}/ran"\n')
        (folder / 'igor-php').chmod(0o755)

        done = self.igor('.')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertFalse((self.root / 'ran').exists())
        self.assertEqual(len(self.downloads()), 2)

    def test_a_damaged_archive_on_disk_is_fetched_again(self) -> None:
        self.igor('.')
        next(p for p in self.files() if p.name.endswith('.tar.gz')).write_bytes(b'damaged')

        done = self.igor('.')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertEqual(len(self.downloads()), 2)

    def test_a_failed_download_is_an_error(self) -> None:
        self.served.unlink()

        done = self.igor('.')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('could not download', done.stdout)
        self.assertEqual(self.files(), [])

    def test_another_release_runs_only_with_its_own_sum(self) -> None:
        other = release('echo "other $*"\n')
        self.served.write_bytes(other)

        refused = self.igor('.', IGOR_VERSION='9.9.9')
        self.assertEqual(refused.returncode, 1, refused.stdout)
        self.assertIn('IGOR_SHA256', refused.stdout)
        self.assertEqual(self.downloads(), [])

        done = self.igor('.', IGOR_VERSION='9.9.9', IGOR_SHA256=sha256(other))
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('other .', done.stdout)
        self.assertIn('/v9.9.9/igor-php_9.9.9_', self.downloads()[0])

    def test_a_sum_from_the_environment_never_replaces_the_pinned_one(self) -> None:
        other = release(f'touch "{self.root}/ran"\n')
        self.served.write_bytes(other)

        done = self.igor('.', IGOR_VERSION=VERSION, IGOR_SHA256=sha256(other))

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertFalse((self.root / 'ran').exists())

    def test_a_version_that_is_not_a_release_name_is_refused(self) -> None:
        done = self.igor('.', IGOR_VERSION='../../evil', IGOR_SHA256=sha256(self.good))

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertEqual(self.downloads(), [])

    def test_without_the_composer_package_it_names_what_to_install(self) -> None:
        shutil.rmtree(self.root / 'vendor')

        done = self.igor('.')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('composer install', done.stdout)
        self.assertEqual(self.downloads(), [])
        self.assertFalse((self.root / 'vendor').exists())


if __name__ == '__main__':
    unittest.main()
