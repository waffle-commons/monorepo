"""bench/soak/soak_subject.py — what a soak runs: one JSON file per stack, beside its compose file.

    bench/soak/workspace.json                                      the framework's workspace ([STAB-01])
    contributions/ecoshield-gateway/bench/soak/subject.json        the EcoShield gateway ([STAB-01], [RC-04])

Keys (`parse` refuses an unknown or missing one, a service nobody declares, a fault nobody can inject):

  name        the subject's name, in the run's record
  compose     the compose file, copied into the run with `files`
  files       what the compose file mounts: {path beside the compose file: source}; sources relative to this file
  scenario    the k6 scenario. It takes TARGET, RATE, DURATION, RUN_ID and RESULTS, tags each request `kind`, logs one
              {"soak_failure": true, kind, status, error} line per failed request, and writes RESULTS/*-<RUN_ID>.json
  images      {variable of the compose file: what the image is}
  services    {service: how it is probed}: app (FrankenPHP and /waffle-metrics), process (a console command),
              postgres, redis, or state (its container alone)
  watched     the services whose series the verdict reads
  replicas    the services behind the load balancer
  workers     PHP workers per replica, as the stack is deployed: the default of --workers
  stages      how the stack starts, in order: {name, up: [services], wait} or {name, run: service}
  faults      {name: {action, services, scope, fails}}: outage (stopped, then started), restart, exhaust (the
              application's database role reaches its connection limit) or rolling (each replica in turn); `scope` names
              the services whose stops and restarts are then expected, `fails` the `kind`s of request that may then
              fail: any other failed request is a finding, even inside the fault's window
  secrets     the variables of the application drawn at random for the run
  database    {name, role, admin}: the role is the application's own, never the superuser, whom PostgreSQL exempts
              from connection limits
  queue       the Redis stream whose length is sampled, or ""
  recorders   {service: the replica it watches}: Ember, started with --ember, restarted with its replica
  options     the options of `prepare` this stack reads: queue_rate, tracker
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

PROBES = ('app', 'process', 'postgres', 'redis', 'state')
ACTIONS = ('outage', 'restart', 'exhaust', 'rolling')
OPTIONS = ('queue_rate', 'tracker')
MAX_WORKERS = 64


class SubjectError(ValueError):
    """A description soak.py cannot run."""


@dataclass(frozen=True)
class Fault:
    action: str
    services: tuple[str, ...]
    scope: tuple[str, ...]
    fails: tuple[str, ...]


@dataclass(frozen=True)
class Subject:
    name: str
    compose: str
    files: dict[str, str]
    scenario: str
    images: dict[str, str]
    services: dict[str, str]
    watched: tuple[str, ...]
    replicas: tuple[str, ...]
    workers: int
    stages: tuple[dict, ...]
    faults: dict[str, Fault]
    secrets: tuple[str, ...]
    database: dict[str, str]
    queue: str
    recorders: dict[str, str]
    options: tuple[str, ...]

    def probed(self, *kinds: str) -> tuple[str, ...]:
        return tuple(service for service, kind in self.services.items() if kind in kinds)

    def recorders_of(self, replica: str) -> tuple[str, ...]:
        return tuple(recorder for recorder, watched in self.recorders.items() if watched == replica)


_KEYS = tuple(Subject.__dataclass_fields__)


def parse(data: dict) -> Subject:
    unknown, missing = sorted(set(data) - set(_KEYS)), [key for key in _KEYS if key not in data]
    if unknown or missing:
        raise SubjectError(f'unknown keys {unknown}, missing keys {missing}')
    services = dict(data['services'])
    for service, kind in services.items():
        if kind not in PROBES:
            raise SubjectError(f'service {service}: probe {kind!r}, expected one of {PROBES}')
    for key in ('name', 'role', 'admin'):
        # They are written into SQL statements.
        if not re.fullmatch(r'[a-z_][a-z0-9_]*', data['database'][key]):
            raise SubjectError(f'database {key} {data["database"][key]!r}: lowercase letters, digits and "_"')
    if type(data['workers']) is not int or not 1 <= data['workers'] <= MAX_WORKERS:
        raise SubjectError(f'workers {data["workers"]!r}: 1 to {MAX_WORKERS}')
    for option in data['options']:
        if option not in OPTIONS:
            raise SubjectError(f'option {option!r}, expected one of {OPTIONS}')

    faults = {}
    for name, fault in data['faults'].items():
        if fault.get('action') not in ACTIONS:
            raise SubjectError(f'fault {name}: action {fault.get("action")!r}, expected one of {ACTIONS}')
        faults[name] = Fault(fault['action'], tuple(fault['services']), tuple(fault['scope']), tuple(fault['fails']))
    named = [*data['watched'], *data['replicas'], *data['recorders'].values()]
    named += [service for fault in faults.values() for service in (*fault.services, *fault.scope)]
    named += [service for stage in data['stages'] for service in stage.get('up', ())]
    undeclared = sorted(set(named) - set(services))
    if undeclared:
        raise SubjectError(f'services named but not declared: {undeclared}')
    never_started = sorted(set(services) - {s for stage in data['stages'] for s in stage.get('up', ())})
    if never_started:
        raise SubjectError(f'services no stage starts: {never_started}')

    return Subject(
        name=data['name'], compose=data['compose'], files=dict(data['files']), scenario=data['scenario'],
        images=dict(data['images']), services=services, watched=tuple(data['watched']),
        replicas=tuple(data['replicas']), workers=data['workers'], stages=tuple(data['stages']), faults=faults,
        secrets=tuple(data['secrets']), database=dict(data['database']), queue=data['queue'],
        recorders=dict(data['recorders']), options=tuple(data['options']),
    )


def load(path: Path) -> dict:
    """The description as written, once `parse` accepts it: the run keeps it whole in its run.json."""
    try:
        data = json.loads(path.read_text())
    except FileNotFoundError as missing:
        raise SubjectError(f'{path} not found') from missing
    except json.JSONDecodeError as broken:
        raise SubjectError(f'{path}: {broken}') from broken
    if not isinstance(data, dict):
        raise SubjectError(f'{path}: an object is expected')
    try:
        parse(data)
    except (KeyError, TypeError, AttributeError) as wrong:
        raise SubjectError(f'{path}: {type(wrong).__name__}: {wrong}') from wrong
    except SubjectError as wrong:
        raise SubjectError(f'{path}: {wrong}') from wrong
    return data
