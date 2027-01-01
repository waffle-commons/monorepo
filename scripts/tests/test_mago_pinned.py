"""Tests for scripts/mago-pinned.sh: the Mago release runs only once its archive is checked.

Each test copies the script into a temporary project with an installed (empty) carthage-software/mago package, and
serves a fake release through a `curl` stub on PATH that logs every call. The script's pinned sums are replaced by
the fake archive's, so the tests take the pinned path on any machine (test_ci_check.py holds the committed sums to
one per platform). stdlib unittest; no network, no Docker.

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
SCRIPT = UMBRELLA / 'scripts' / 'mago-pinned.sh'
VERSION = re.search(r"^VERSION='([^']+)'$", SCRIPT.read_text(), re.M).group(1) if SCRIPT.is_file() else ''
PINS = re.compile(r"platform='([\w-]+)'\s+sha256='([0-9a-f]{64})'")
PLATFORM = r'(x86_64|aarch64)-(unknown-linux-(gnu|musl)|apple-darwin)'
# `curl … -o <target> <url>`: logs the URL, then serves the archive built for the platform that URL names, or fails
# as curl -f does on a 404.
CURL_STUB = '''#!/bin/sh
for last in "$@"; do :; done
echo "$last" >> "$CURL_LOG"
while [ $# -gt 0 ]; do [ "$1" = -o ] && target="$2"; shift; done
[ -f "$CURL_SERVES/${last##*/}" ] || exit 22
cp "$CURL_SERVES/${last##*/}" "$target"
'''


def release(platform: str, text: str) -> bytes:
    """A release archive whose `mago-<version>-<platform>/mago` member is this shell script."""
    buffer = io.BytesIO()
    folder = f'mago-{VERSION}-{platform}'
    with tarfile.open(fileobj=buffer, mode='w:gz') as archive:
        for name, body, mode in (('LICENSE-MIT', 'MIT\n', 0o644), ('mago', '#!/bin/sh\n' + text, 0o755)):
            member = tarfile.TarInfo(f'{folder}/{name}')
            member.size, member.mode = len(body.encode()), mode
            archive.addfile(member, io.BytesIO(body.encode()))
    return buffer.getvalue()


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


class MagoPinnedTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='mago-pinned-'))
        self.addCleanup(shutil.rmtree, self.root)
        self.package = self.root / 'vendor/carthage-software/mago'
        self.package.mkdir(parents=True)
        self.served = self.root / 'served'
        self.served.mkdir()
        (self.root / 'scripts').mkdir()
        text = SCRIPT.read_text()
        self.platforms = [platform for platform, _ in PINS.findall(text)]
        for platform, pinned in PINS.findall(text):
            text = text.replace(pinned, sha256(self.serve(platform, 'echo "genuine $*"\nexit 3\n')))
        (self.root / 'scripts/mago-pinned.sh').write_text(text)
        (self.root / 'bin').mkdir()
        (self.root / 'bin/curl').write_text(CURL_STUB)
        (self.root / 'bin/curl').chmod(0o755)
        self.log = self.root / 'curl.log'

    def serve(self, platform: str, text: str) -> bytes:
        content = release(platform, text)
        (self.served / f'mago-{VERSION}-{platform}.tar.gz').write_bytes(content)
        return content

    def mago(self, *args: str) -> subprocess.CompletedProcess[str]:
        env = os.environ | {'PATH': f'{self.root / "bin"}{os.pathsep}{os.environ.get("PATH", "")}',
                            'CURL_LOG': str(self.log), 'CURL_SERVES': str(self.served)}
        return subprocess.run(['bash', 'scripts/mago-pinned.sh', *args], cwd=self.root, env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def downloads(self) -> list[str]:
        return self.log.read_text().splitlines() if self.log.exists() else []

    def files(self) -> list[Path]:
        return sorted(p for p in (self.package / 'composer/bin').rglob('*') if p.is_file())

    def program(self) -> Path:
        return next(p for p in self.files() if p.name == 'mago')

    def test_the_pinned_release_is_fetched_checked_and_run_with_its_arguments(self) -> None:
        done = self.mago('lint', '--reporting-format=json', 'src/A B.php')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('genuine lint --reporting-format=json src/A B.php', done.stdout)
        self.assertEqual(len(self.downloads()), 1)
        self.assertRegex(self.downloads()[0], '^https://github.com/carthage-software/mago/releases/download/'
                         rf'{re.escape(VERSION)}/mago-{re.escape(VERSION)}-{PLATFORM}\.tar\.gz$')

    def test_only_mago_writes_to_standard_output(self) -> None:
        env = os.environ | {'PATH': f'{self.root / "bin"}{os.pathsep}{os.environ.get("PATH", "")}',
                            'CURL_LOG': str(self.log), 'CURL_SERVES': str(self.served)}
        done = subprocess.run(['bash', 'scripts/mago-pinned.sh', 'lint'], cwd=self.root, env=env, capture_output=True, text=True)

        self.assertEqual(done.stdout, 'genuine lint\n')

    def test_the_program_lands_where_the_package_looks(self) -> None:
        self.mago('lint')

        self.assertRegex(str(self.program().relative_to(self.package)),
                         rf'^composer/bin/{re.escape(VERSION)}/mago-{re.escape(VERSION)}-{PLATFORM}/mago$')
        self.assertTrue(os.access(self.program(), os.X_OK))

    def test_a_second_run_needs_no_network_and_rewrites_nothing(self) -> None:
        self.mago('lint')
        kept = {p: p.stat().st_mtime_ns for p in self.files()}
        shutil.rmtree(self.served)

        done = self.mago('lint')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertEqual(len(self.downloads()), 1)
        self.assertEqual({p: p.stat().st_mtime_ns for p in self.files()}, kept)
        self.assertEqual(len(kept), 2, kept)

    def test_an_archive_with_another_sum_is_refused_and_nothing_runs(self) -> None:
        for platform in self.platforms:
            self.serve(platform, f'touch "{self.root}/ran"\n')

        done = self.mago('lint')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertRegex(done.stdout, r'SHA-256 [0-9a-f]{64}, not the pinned [0-9a-f]{64}')
        self.assertFalse((self.root / 'ran').exists())
        self.assertEqual(self.files(), [])

    def test_a_program_that_is_not_the_archives_is_replaced_never_run(self) -> None:
        self.mago('lint')
        self.program().write_text(f'#!/bin/sh\ntouch "{self.root}/ran"\n')

        done = self.mago('lint')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('genuine lint', done.stdout)
        self.assertFalse((self.root / 'ran').exists())
        self.assertEqual(len(self.downloads()), 1)

    def test_a_program_left_by_the_package_is_replaced_never_run(self) -> None:
        self.mago('lint')
        folder = self.program().parent
        for path in self.files():
            path.unlink()
        (folder / 'mago').write_text(f'#!/bin/sh\ntouch "{self.root}/ran"\n')
        (folder / 'mago').chmod(0o755)

        done = self.mago('lint')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertFalse((self.root / 'ran').exists())
        self.assertEqual(len(self.downloads()), 2)

    def test_a_damaged_archive_on_disk_is_fetched_again(self) -> None:
        self.mago('lint')
        next(p for p in self.files() if p.name.endswith('.tar.gz')).write_bytes(b'damaged')

        done = self.mago('lint')

        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertEqual(len(self.downloads()), 2)

    def test_a_failed_download_is_an_error_that_leaves_nothing_behind(self) -> None:
        shutil.rmtree(self.served)

        done = self.mago('lint')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('could not download', done.stdout)
        self.assertEqual(self.files(), [])
        self.assertEqual([p.name for p in (self.package / f'composer/bin/{VERSION}').iterdir()], [])

    def test_without_the_composer_package_it_names_what_to_install(self) -> None:
        shutil.rmtree(self.root / 'vendor')

        done = self.mago('lint')

        self.assertEqual(done.returncode, 1, done.stdout)
        self.assertIn('composer install', done.stdout)
        self.assertEqual(self.downloads(), [])
        self.assertFalse((self.root / 'vendor').exists())


if __name__ == '__main__':
    unittest.main()
