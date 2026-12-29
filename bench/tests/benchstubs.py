"""Shared helpers for the bench tests: a temporary umbrella and stub collaborators on PATH.

The stubs stand in for `docker`, `ssh` and `rsync`, so the scripts run end to end without Docker, a network
or a second machine. The docker stub writes a k6 summary under the same name bench/k6/lib/common.js gives it:
`<ENGINE or the TARGET host>-<scenario>-<WORKLOAD or the scenario's default>-<RUN_ID>.json`, the defaults read
from the scenario files themselves, so a test catches any disagreement with the scripts' stems.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

BENCH = Path(__file__).resolve().parent.parent
UMBRELLA = BENCH.parent

# The docker stub. Every call is appended to $STUB_LOG as one JSON line (argv + the k6 env it saw).
DOCKER_STUB = r'''#!/usr/bin/env python3
import json, os, re, sys, time
from pathlib import Path

argv = sys.argv[1:]
log = os.environ.get('STUB_LOG')
if log:
    with open(log, 'a') as fh:
        fh.write(json.dumps({'argv': argv}) + '\n')

def k6_summary(args, results):
    env = {}
    script = None
    i = 0
    while i < len(args):
        if args[i] == '-e':
            k, _, v = args[i + 1].partition('=')
            env[k] = v
            i += 2
            continue
        if args[i].endswith('.js'):
            script = args[i]
        i += 1
    if script is None:
        sys.exit(0)
    name = Path(script).name
    if name in os.environ.get('STUB_SLOW', '').split(','):  # a script that takes two seconds, to be stopped in
        time.sleep(2)
    if '/lib/' in script:  # probe.js, warmup.js
        if name == 'warmup.js' and os.environ.get('STUB_WARMUP_EXIT'):
            sys.exit(int(os.environ['STUB_WARMUP_EXIT']))
        sys.exit(0)
    text = (Path(os.environ['STUB_K6_SCRIPTS']) / name).read_text()
    m = re.search(r"makeHandleSummary\('([a-z]+)',\s*(?:'([a-z]+)'|WORKLOAD)\)", text)
    scenario = m.group(1)
    default = m.group(2) or re.search(r"__ENV\.WORKLOAD \|\| '([a-z]+)'", text).group(1)
    target = env.get('TARGET', 'http://engine-a')
    engine = env.get('ENGINE') or re.sub(r'[:/].*$', '', re.sub(r'^https?://', '', target))
    workload = env.get('WORKLOAD') or default
    run_id = env.get('RUN_ID', 'norunid')
    out = Path(results) / f'{engine}-{scenario}-{workload}-{run_id}.json'
    # STUB_K6_LATENCY="engine-a=2.0,engine-d=1.5": a median per engine, for every rate of a constant load.
    latency = dict(pair.split('=') for pair in filter(None, os.environ.get('STUB_K6_LATENCY', '').split(',')))
    metrics = {}
    if engine in latency:
        med = float(latency[engine])
        for rate in env.get('RATES', '50').split(','):
            metrics[f'http_req_duration{{scenario:rate_{rate}}}'] = {
                'values': {'med': med, 'p(95)': 2 * med, 'p(99)': 3 * med, 'p(99.9)': 4 * med}}
    out.write_text(json.dumps({'bench': {'engine': engine, 'scenario': scenario, 'workload': workload,
                                         'run_id': run_id, 'target': target, 'env': env,
                                         'host_header': env.get('HOST_HEADER')},
                               'metrics': metrics}))
    sys.exit(int(os.environ.get('STUB_K6_EXIT', '0')))

if argv[:1] == ['compose']:
    files = [argv[i + 1] for i, a in enumerate(argv) if a == '-f']
    results = str(Path(files[0]).parent / 'results')
    rest = argv[argv.index(files[-1]) + 1:]
    verb = rest[0]
    if verb == 'ps':
        print('cid123')
    elif verb == 'exec':
        if 'psql' in rest:
            sys.stdin.read()
    elif verb == 'run':
        k6_summary(rest, results)
    sys.exit(0)
if argv[:1] == ['run']:
    mounts = [argv[i + 1] for i, a in enumerate(argv) if a == '-v']
    results = next(m.split(':')[0] for m in mounts if m.endswith(':/results'))
    k6_summary(argv, results)
if argv[:1] == ['info']:
    print(json.dumps({'ServerVersion': 'stub', 'NCPU': 4, 'MemTotal': 8 * 1024 ** 3, 'CgroupVersion': '2'}))
    sys.exit(0)
if argv[:1] == ['inspect']:
    print(json.dumps([{'Name': '/engine-a', 'Image': 'sha256:feed', 'Config': {
        'Image': 'waffle-bench-engine-a', 'Env': ['APP_ENV=prod', 'MAX_REQUESTS=1000000', 'APP_SECRET=fixture']},
        'HostConfig': {'NanoCpus': 2000000000, 'Memory': 1073741824, 'CpusetCpus': ''},
        'State': {'StartedAt': '2026-12-05T00:00:00Z'}}]))
    sys.exit(0)
if argv[:1] == ['stats']:
    print('10MiB / 1GiB|0.98%')
    sys.exit(0)
sys.exit(0)
'''

# ssh <target> <command words...>: runs the words locally, as the remote shell would.
SSH_STUB = r'''#!/bin/sh
shift
exec sh -c "$*"
'''

# rsync -a <target:path>... <dest>: copies the paths locally.
RSYNC_STUB = r'''#!/usr/bin/env python3
import shutil, sys
args = [a for a in sys.argv[1:] if not a.startswith('-')]
dest = args[-1]
for src in args[:-1]:
    shutil.copy(src.split(':', 1)[1], dest)
'''


def write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if executable:
        path.chmod(0o755)


class Sandbox:
    """A temporary umbrella holding a copy of bench/ (scripts, k6, compose, sql) and a stub bin/ on PATH."""

    def __init__(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix='bench-test-'))
        self.bin = self.root / '_bin'
        self.log = self.root / '_stub.log'
        for stub, text in (('docker', DOCKER_STUB), ('ssh', SSH_STUB), ('rsync', RSYNC_STUB)):
            write(self.bin / stub, text, executable=True)

    def umbrella(self, name: str) -> Path:
        """A copy of the umbrella's bench/ under <root>/<name>/bench."""
        dest = self.root / name / 'bench'
        for sub in ('scripts', 'k6', 'soak', 'sql'):
            if (BENCH / sub).exists():
                shutil.copytree(BENCH / sub, dest / sub, ignore=shutil.ignore_patterns('__pycache__', 'results'))
        shutil.copy(BENCH / 'docker-compose.bench.yml', dest / 'docker-compose.bench.yml')
        return dest.parent

    def env(self, **extra: str) -> dict[str, str]:
        env = {k: v for k, v in os.environ.items() if k not in ('WORKLOAD', 'RUN_ID') and not k.startswith('GIT_')}
        env.update({'PATH': f'{self.bin}:{env.get("PATH", "")}', 'STUB_LOG': str(self.log),
                    'STUB_K6_SCRIPTS': str(BENCH / 'k6' / 'scenarios'),
                    'GIT_CEILING_DIRECTORIES': str(self.root)})
        env.update(extra)
        return env

    def calls(self) -> list[list[str]]:
        if not self.log.exists():
            return []
        return [json.loads(line)['argv'] for line in self.log.read_text().splitlines()]

    def cleanup(self) -> None:
        shutil.rmtree(self.root, ignore_errors=True)


def run(args: list[str], env: dict[str, str], timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                          timeout=timeout)


def stop_during(script: str, args: list[str], box: Sandbox, **env: str) -> tuple[int, str]:
    """Runs `args` and sends it SIGTERM while k6 runs `script`, which takes two seconds: (exit code, output)."""
    process = subprocess.Popen(args, env=box.env(STUB_SLOW=script, **env), stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True)
    started = time.monotonic()
    while time.monotonic() - started < 30 and not any(a.endswith('/' + script) for c in box.calls() for a in c):
        time.sleep(0.05)
    process.terminate()
    output, _ = process.communicate(timeout=60)
    return process.returncode, output


def scenario_defaults() -> dict[str, tuple[str, str]]:
    """{scenario file: (scenario name, default workload)} read from bench/k6/scenarios/*.js."""
    found = {}
    for path in sorted((BENCH / 'k6' / 'scenarios').glob('*.js')):
        text = path.read_text()
        m = re.search(r"makeHandleSummary\('([a-z]+)',\s*(?:'([a-z]+)'|WORKLOAD)\)", text)
        if not m:
            continue
        default = m.group(2) or re.search(r"__ENV\.WORKLOAD \|\| '([a-z]+)'", text).group(1)
        found[path.name] = (m.group(1), default)
    return found
