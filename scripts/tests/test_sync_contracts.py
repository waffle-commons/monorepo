"""Tests for scripts/sync-contracts.sh (`wfl sync:contracts`): the vendor skew fix for contracts and utils.

Each test copies the script into a temporary umbrella with a stub `scripts/list-components.sh`, the two foundation
packages and consumers that vendor one, both, none, or a symlinked copy. stdlib unittest; no Docker, no network.

Run: python3 -m unittest discover -s scripts/tests   (wfl ai:check runs it too)
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent
COMPONENTS = ('contracts', 'utils', 'both', 'contracts-only', 'linked', 'none')


def write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if executable:
        path.chmod(0o755)


class SyncContractsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        write(self.root / 'scripts' / 'sync-contracts.sh', (SCRIPTS / 'sync-contracts.sh').read_text(), executable=True)
        write(self.root / 'scripts' / 'list-components.sh', '#!/bin/sh\nprintf "%s\\n" ' + ' '.join(COMPONENTS) + '\n',
              executable=True)
        write(self.root / 'contracts' / 'src' / 'Fresh.php', '<?php // contracts\n')
        write(self.root / 'utils' / 'src' / 'Security' / 'KeyMaterial.php', '<?php // utils\n')
        # utils vendors contracts; contracts vendors nothing of ours.
        write(self.root / 'utils' / 'vendor' / 'waffle-commons' / 'contracts' / 'src' / 'Stale.php', 'old')
        for pkg in ('contracts', 'utils'):
            write(self.root / 'both' / 'vendor' / 'waffle-commons' / pkg / 'src' / 'Stale.php', 'old')
        write(self.root / 'contracts-only' / 'vendor' / 'waffle-commons' / 'contracts' / 'src' / 'Stale.php', 'old')
        (self.root / 'linked' / 'vendor' / 'waffle-commons').mkdir(parents=True)
        (self.root / 'linked' / 'vendor' / 'waffle-commons' / 'utils').symlink_to('../../../utils')
        (self.root / 'none').mkdir()

    def sync(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(['bash', str(self.root / 'scripts' / 'sync-contracts.sh'), *args],
                              env=dict(os.environ), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def vendored(self, comp: str, pkg: str) -> list[str]:
        src = self.root / comp / 'vendor' / 'waffle-commons' / pkg / 'src'
        return sorted(p.relative_to(src).as_posix() for p in src.rglob('*.php'))

    def test_every_consumer_gets_fresh_copies_of_what_it_vendors(self) -> None:
        done = self.sync()
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.vendored('both', 'contracts'), ['Fresh.php'])
        self.assertEqual(self.vendored('both', 'utils'), ['Security/KeyMaterial.php'])
        self.assertEqual(self.vendored('contracts-only', 'contracts'), ['Fresh.php'])
        self.assertFalse((self.root / 'contracts-only' / 'vendor' / 'waffle-commons' / 'utils').exists(),
                         'A package the component does not vendor is never created.')
        self.assertEqual(self.vendored('utils', 'contracts'), ['Fresh.php'])
        self.assertIn('no vendored utils', done.stdout)

    def test_a_symlinked_copy_and_the_sources_themselves_are_left_alone(self) -> None:
        done = self.sync()
        self.assertIn('skip linked: utils is symlinked', done.stdout)
        self.assertEqual(sorted(p.name for p in (self.root / 'utils' / 'src').rglob('*.php')), ['KeyMaterial.php'])
        self.assertFalse((self.root / 'contracts' / 'vendor').exists())

    def test_one_named_component_only(self) -> None:
        done = self.sync('contracts-only')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.vendored('contracts-only', 'contracts'), ['Fresh.php'])
        self.assertEqual(self.vendored('both', 'contracts'), ['Stale.php'])

    def test_an_unknown_component_is_refused(self) -> None:
        done = self.sync('nope')
        self.assertEqual(done.returncode, 1)
        self.assertIn('unknown component', done.stdout)


if __name__ == '__main__':
    unittest.main()
