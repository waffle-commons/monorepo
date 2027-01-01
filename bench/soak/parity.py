#!/usr/bin/env python3
"""bench/soak/parity.py — does the compiled application answer like the normal one ([STAB-01])?

    soak.py prepare --run-dir DIR --image REF --set WAFFLE_AOT_APP_2=0 ...    a stack whose second replica runs
    soak.py up --run-dir DIR                                                  without the compiled code
    parity.py --run-dir DIR [--requests FILE]

Sends each request of a list (parity.workspace.json by default) to both replicas, from inside their containers, and
compares the answers: status, headers, body, a JSON body field by field. The list goes out twice, two seconds apart:
what changes between two identical calls to one replica (a date, a trace id) is not compared with the other one, only
its presence and its type.

Comparing two replicas that run the same code would prove nothing. The tool first checks that one has the flag and
says in its log that it loaded the compiled code, and that the other does neither. Each request also names the status
it expects, so that two replicas failing alike do not pass for parity.

Writes DIR/parity-<UTC time>.json. Exit codes: 0 the same answers everywhere, 1 a difference or an unexpected status,
2 usage error.
"""
from __future__ import annotations

import argparse
import json
import re
import shlex
import sys
from dataclasses import dataclass, field
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import soak  # noqa: E402

DEFAULT_REQUESTS = HERE / 'parity.workspace.json'
PASSES = 2


@dataclass(frozen=True)
class Request:
    name: str
    path: str
    status: int
    method: str = 'GET'
    headers: dict[str, str] = field(default_factory=dict)
    body: str | None = None

    @classmethod
    def of(cls, item: dict) -> 'Request':
        body = item.get('body')
        return cls(**{**item, 'body': body if body is None or isinstance(body, str) else json.dumps(body)})

    def curl(self) -> str:
        # `-X HEAD` would wait for a body that never comes.
        command = ['curl', '-s', '-m', '10', *(['-I'] if self.method == 'HEAD' else ['-i', '-X', self.method])]
        for name, value in self.headers.items():
            command += ['-H', f'{name}: {value}']
        if self.body is not None:
            command += ['--data-binary', self.body]
        return shlex.join([*command, f'http://localhost{self.path}'])


@dataclass(frozen=True)
class Changing:
    """A value that differs between two identical calls to one replica: only its type is compared."""

    type: str

    def __str__(self) -> str:
        return f'({self.type}, another one at each call)'


def load(path: Path) -> tuple[str, str, list[Request]]:
    """The flag, the log line that proves the compiled code is loaded, and the requests."""
    try:
        data = json.loads(path.read_text())
        requests = [Request.of(item) for item in data['requests']]
        names = [request.name for request in requests]
        if not requests or len(names) != len(set(names)):
            raise ValueError('at least one request, each with its own name')
        return data['flag'], data['proof'], requests
    except (OSError, ValueError, KeyError, TypeError) as wrong:
        raise soak.UsageError(f'{path}: not a list of parity requests ({wrong})') from wrong


def script(requests: list[Request]) -> str:
    """Every request, twice. The pause puts the two passes in different seconds, so that a date always changes."""
    calls = [f"printf '\\n@@{number}\\n'; {request.curl()}" for number, request in enumerate(requests)]
    return '\n'.join((*calls, 'sleep 2', *calls))


def answers(out: str) -> list[str]:
    """What each call printed, in order."""
    return [part.split('\n', 1)[1] for part in re.split(r'\n@@(?=\d+\n)', out)[1:]]


def leaves(value: object, name: str) -> dict[str, object]:
    if isinstance(value, dict) and value:
        return {key: leaf for item, inner in value.items() for key, leaf in leaves(inner, f'{name}.{item}').items()}
    if isinstance(value, list) and value:
        return {key: leaf for index, inner in enumerate(value)
                for key, leaf in leaves(inner, f'{name}[{index}]').items()}
    return {name: value}


def flatten(answer: str) -> dict[str, object]:
    """One HTTP answer as `curl -i` prints it: {'status': 200, 'header content-type': …, 'body.name': …}."""
    head, _, body = answer.replace('\r\n', '\n').partition('\n\n')
    status, *lines = head.split('\n')
    match = re.match(r'HTTP/\S+ (\d{3})', status)
    if not match:
        return {'status': None}
    flat: dict[str, object] = {'status': int(match.group(1))}
    for line in lines:
        name, _, value = line.partition(':')
        key = f'header {name.strip().lower()}'
        while key in flat:
            key += '+'
        flat[key] = value.strip()
    try:
        return {**flat, **leaves(json.loads(body), 'body')}
    except json.JSONDecodeError:
        return {**flat, 'body': body.rstrip('\n')}


def steady(first: dict[str, object], second: dict[str, object]) -> dict[str, object]:
    """One replica's answer, without the values that change from one identical call to the next."""
    kept = {key: value if key in second and second[key] == value else Changing(type(value).__name__)
            for key, value in {**second, **first}.items()}
    if any(isinstance(value, Changing) for key, value in kept.items() if key.startswith('body')):
        # A duration of one digit less makes a shorter body: two calls may still happen to have the same length.
        kept['header content-length'] = Changing('str')
    return kept


def differences(compiled: dict[str, object], runtime: dict[str, object]) -> list[str]:
    found = []
    for key in sorted({*compiled, *runtime}):
        if key not in runtime or key not in compiled:
            found.append(f'{key}: only {"compiled" if key in compiled else "normal"}')
            continue
        one, other = compiled[key], runtime[key]
        if isinstance(one, Changing) or isinstance(other, Changing):
            types = [value.type if isinstance(value, Changing) else type(value).__name__ for value in (one, other)]
            if types[0] != types[1]:
                found.append(f'{key}: {types[0]} compiled, {types[1]} normal')
        elif type(one) is not type(other) or one != other:
            found.append(f'{key}: {one!r} compiled, {other!r} normal')
    return found


def modes(stack: soak.Stack, flag: str, proof: str) -> tuple[str, str]:
    """The compiled replica, then the normal one; anything else has nothing to compare."""
    found: dict[bool, str] = {}
    for replica in stack.subject.replicas:
        code, out, err = stack.exec(replica, 'printenv', flag)
        if code != 0:
            raise soak.UsageError(f'{replica} does not run, or has no {flag}: {soak.tail(err, 2)}')
        code, log, err = stack.run(['docker', 'logs', stack.container(replica)], 60)
        if code != 0:
            raise OSError(f'docker logs {replica}: {soak.tail(err, 2)}')
        compiled = out.strip() == '1'
        if compiled != (proof in log + err):
            says = 'it loaded' if proof in log + err else 'it never loaded'
            raise soak.UsageError(f'{replica} has {flag}={out.strip()}, but its log says {says} the compiled code')
        found[compiled] = replica
    if len(found) != 2:
        raise soak.UsageError(f'every replica runs the same way: prepare the run with a different {flag} for one of them '
                              '(--set WAFFLE_AOT_APP_2=0)')
    return found[True], found[False]


def compare(stack: soak.Stack, requests_file: Path) -> dict:
    flag, proof, requests = load(requests_file)
    compiled, runtime = modes(stack, flag, proof)
    sides = []
    for replica in (compiled, runtime):
        code, out, err = stack.exec(replica, 'sh', '-c', script(requests), timeout=60 + 20 * len(requests))
        calls = [flatten(answer) for answer in answers(out)]
        if len(calls) != PASSES * len(requests):
            raise OSError(f'{replica}: {len(calls)} answers for {PASSES * len(requests)} calls (exit {code}): '
                          f'{soak.tail(err, 2)}')
        sides.append([steady(calls[i], calls[i + len(requests)]) for i in range(len(requests))])
    rows = []
    for request, one, other in zip(requests, *sides):
        problems = differences(one, other)
        problems += [f'status: {side["status"]} {name}, {request.status} expected'
                     for name, side in (('compiled', one), ('normal', other)) if side['status'] != request.status]
        rows.append({'request': request.name, 'method': request.method, 'path': request.path, 'status': request.status,
                     'compared': sum(not isinstance(value, Changing) for value in one.values()),
                     'changing': sorted(key for key, value in one.items() if isinstance(value, Changing)),
                     'differences': problems})
    return {'flag': flag, 'compiled': compiled, 'normal': runtime,
            'images': stack.cfg['images'], 'requests': rows,
            'same': all(not row['differences'] for row in rows)}


def main(argv: list[str] | None = None, runner: soak.Runner = soak.run_command) -> int:
    parser = argparse.ArgumentParser(prog='parity.py', description=__doc__.split('\n\n')[0])
    parser.add_argument('--run-dir', required=True)
    parser.add_argument('--requests', default=str(DEFAULT_REQUESTS))
    args = parser.parse_args(argv)
    run_dir = Path(args.run_dir).expanduser().resolve()
    try:
        started = soak.utc_now()
        stack = soak.Stack(run_dir, soak.load_run(run_dir), runner)
        result = compare(stack, Path(args.requests).expanduser())
    except soak.UsageError as error:
        print(f'parity: {error}', file=sys.stderr)
        return soak.EXIT_USAGE
    except OSError as error:
        print(f'parity: {error}', file=sys.stderr)
        return soak.EXIT_FINDINGS
    record = run_dir / f'parity-{started:%Y%m%dT%H%M%SZ}.json'
    soak.write_new_json(record, {'compared_at': soak.iso(started), **result})
    for row in result['requests']:
        print(f'{"DIFF" if row["differences"] else "same"}  {row["status"]}  {row["request"]}'
              f'  ({row["compared"]} values compared)')
        for difference in row['differences']:
            print(f'        {difference}')
    different = sum(bool(row['differences']) for row in result['requests'])
    print(f'parity: {len(result["requests"])} requests, {different} different; {record}')
    return soak.EXIT_OK if result['same'] else soak.EXIT_FINDINGS


if __name__ == '__main__':
    sys.exit(main())
