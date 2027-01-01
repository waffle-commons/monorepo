"""The npm pin of the PostgreSQL MCP launcher (scripts/mcp/postgres.sh), as `wfl ai:check` holds it.

The launcher installs the server and its whole tree from the committed lockfile, without install
scripts (`npm ci --ignore-scripts`), and never through `npx` or `npm install`, which re-resolve
ranges. Every package in the lockfile carries a sha512 integrity and a registry tarball URL, and the
package.json pins exact versions, so `npm ci` refuses any byte that differs.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
REGISTRY = 'https://registry.npmjs.org/'


def code_lines(script: str) -> list[str]:
    """The launcher's lines without comments."""
    return [line for line in (raw.split('#', 1)[0].strip() for raw in script.splitlines()) if line]


def problems(script: str, package_json: str, lockfile: str) -> list[str]:
    """What breaks the pin, one line each; empty when it holds."""
    out: list[str] = []
    code = code_lines(script)
    if any(re.search(r'(^|[\s;&|(])npx(\s|$)', line) for line in code):
        out.append('postgres.sh runs npx, which installs whatever the registry serves now')
    if any(re.search(r'\bnpm\s+(install|i|add|update|exec)\b', line) for line in code):
        out.append('postgres.sh runs npm install/exec, which re-resolves ranges: use npm ci')
    ci = [line for line in code if re.search(r'\bnpm\s+ci\b', line)]
    if not ci:
        out.append('postgres.sh does not install with npm ci from the lockfile')
    elif not all('--ignore-scripts' in line for line in ci):
        out.append('postgres.sh runs npm ci without --ignore-scripts: install scripts would run on the host')
    try:
        package = json.loads(package_json)
        lock = json.loads(lockfile)
    except ValueError as e:
        return [*out, f'the pin does not read as JSON ({e})']
    for name, version in {**package.get('dependencies', {}), **package.get('devDependencies', {})}.items():
        if not re.fullmatch(r'\d+\.\d+\.\d+(-[\w.]+)?', str(version)):
            out.append(f'package.json: {name} is "{version}", not an exact version')
    if int(lock.get('lockfileVersion', 0)) < 2:
        out.append('package-lock.json: lockfileVersion below 2 has no packages map to check')
    packages = {path: entry for path, entry in lock.get('packages', {}).items() if path != ''}
    if not packages:
        out.append('package-lock.json: no packages')
    for path, entry in sorted(packages.items()):
        if entry.get('link'):
            out.append(f'package-lock.json: {path} is a link, not a registry tarball')
            continue
        if not str(entry.get('integrity', '')).startswith('sha512-'):
            out.append(f'package-lock.json: {path} has no sha512 integrity')
        if not str(entry.get('resolved', '')).startswith(REGISTRY):
            out.append(f'package-lock.json: {path} resolves outside {REGISTRY}')
    return out


def check(here: Path = HERE) -> list[str]:
    """The pin's problems, read from the files on disk."""
    try:
        return problems((here / 'postgres.sh').read_text(encoding='utf-8'),
                        (here / 'postgres' / 'package.json').read_text(encoding='utf-8'),
                        (here / 'postgres' / 'package-lock.json').read_text(encoding='utf-8'))
    except OSError as e:
        return [f'the pin is missing a file ({e})']
