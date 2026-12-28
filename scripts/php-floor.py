#!/usr/bin/env python3
"""scripts/php-floor.py — move the PHP release every repository requires to a later one.

    wfl php:floor 8.5.15

The release lives in `.php-floor`. In component-template, every library, the template applications, the Academy's
labs and sandbox, and the gateway when its checkout is there, this rewrites `require.php` in composer.json and the
CI step that asserts it, the umbrella's workflow included. Then Composer refreshes the hash of each tracked lock
(`composer update --lock`, in waffle-dev): a lock whose packages would move is put back, and reported.

It commits nothing. The other tracked lines that still name the old release (documentation, READMEs) are listed for
a person to judge; changelogs, logs and locks are history, and left out. `wfl ci:check` holds every repository to
the file.

Exit: 0 when everything moved, 1 when a repository did not, 2 on a release that is not one, or not a later one.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXTRA = ('academy/labs', 'academy/sandbox', 'contributions/ecoshield-gateway')
HISTORY = re.compile(r'(^|/)(CHANGELOG\.md|composer\.(json|lock))$|/(Logs|Audits|Notes)/')
JOBS = 4


def version_id(release: str) -> int:
    major, minor, patch = (int(part) for part in release.split('.'))
    return major * 10000 + minor * 100 + patch


def packages(lock: str) -> dict[str, tuple[str, str]]:
    """Each locked package's version and commit; a path repository's commit is only its checkout's HEAD."""
    data = json.loads(lock)
    return {p['name']: (p['version'], '' if p.get('dist', {}).get('type') == 'path' else p.get('source', {}).get('reference', ''))
            for p in data.get('packages', []) + data.get('packages-dev', [])}


def move(repository: str, old: str, new: str) -> str | None:
    """Moves one repository. Returns what went wrong, or None."""
    folder = ROOT / repository
    manifest = folder / 'composer.json'
    text, count = re.subn(rf'("php":\s*"\^){re.escape(old)}"', rf'\g<1>{new}"', manifest.read_text(encoding='utf-8'))
    if count != 1:
        return f'composer.json requires "php": "^{old}" {count} times, expected once'
    manifest.write_text(text, encoding='utf-8')
    lock = folder / 'composer.lock'
    if subprocess.run(['git', '-C', str(folder), 'ls-files', '--error-unmatch', 'composer.lock'], capture_output=True).returncode != 0:
        return None  # no lock, or one that git ignores: the skeleton resolves at each install
    before = lock.read_text(encoding='utf-8')
    done = subprocess.run(['docker', 'exec', '-w', f'/waffle-commons/{repository}', 'waffle-dev', 'composer', 'update', '--lock',
                           '--no-interaction', '--no-progress', '--no-scripts'], capture_output=True, text=True)
    if done.returncode != 0:
        lock.write_text(before, encoding='utf-8')
        return f'composer update --lock failed: {(done.stderr or done.stdout).strip()[-400:]}'
    was, now = packages(before), packages(lock.read_text(encoding='utf-8'))
    moved = sorted(name for name in was.keys() | now.keys() if was.get(name) != now.get(name))
    if moved:
        lock.write_text(before, encoding='utf-8')
        return f'its lock would move {", ".join(moved)}: put back'
    return None


def mentions(repository: str, old: str) -> list[str]:
    grep = subprocess.run(['git', '-C', str(ROOT / repository), 'grep', '-nI', '-e', old.replace('.', r'\.'), '-e', str(version_id(old))],
                          capture_output=True, text=True).stdout.splitlines()
    prefix = '' if repository == '.' else f'{repository}/'
    return [prefix + re.sub(r'^([^:]*:\d+):\s*', r'\1: ', line)[:200] for line in grep if not HISTORY.search(prefix + line.split(':', 1)[0])]


def main(argv: list[str]) -> int:
    old = (ROOT / '.php-floor').read_text(encoding='utf-8').strip()
    if len(argv) != 1 or not re.fullmatch(r'\d+\.\d+\.\d+', argv[0]) or version_id(argv[0]) <= version_id(old):
        print(f'usage: wfl php:floor <release>, a PHP release later than {old} (.php-floor)', file=sys.stderr)
        return 2
    new = argv[0]
    components = subprocess.run([ROOT / 'scripts/list-components.sh'], capture_output=True, text=True, check=True).stdout.split()
    repositories = [r for r in (*components, *EXTRA) if (ROOT / r / 'composer.json').is_file()]

    workflows = [w for r in ('.', *repositories) for w in sorted((ROOT / r / '.github/workflows').glob('*.yml'))]
    for workflow in workflows:
        text = workflow.read_text(encoding='utf-8')
        moved = re.sub(rf'(php \^|PHP ){re.escape(old)}\b', rf'\g<1>{new}', text).replace(f'>= {version_id(old)}', f'>= {version_id(new)}')
        if moved != text:
            workflow.write_text(moved, encoding='utf-8')

    failed = 0
    with ThreadPoolExecutor(JOBS) as pool:
        for repository, problem in zip(repositories, pool.map(lambda r: move(r, old, new), repositories)):
            failed += problem is not None
            print(f'  {"✗" if problem else "✓"} {repository}{f": {problem}" if problem else ""}')
    (ROOT / '.php-floor').write_text(new + '\n', encoding='utf-8')

    left = [line for r in ('.', *dict.fromkeys((*components, *repositories))) for line in mentions(r, old)]
    if left:
        print(f'Still naming {old}, for a person to judge:')
        print('\n'.join(f'  {line}' for line in left))
    print(f'php:floor — {len(repositories) - failed} of {len(repositories)} repositories require ^{new}; nothing committed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
