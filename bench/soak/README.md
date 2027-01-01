# bench/soak — the endurance harness (beta8 `[STAB-01]`, RC1 `[RC-04]`)

`soak.py` runs a production stack under k6 for three days, plays its faults, samples it, analyses it as it goes and
alerts the maintainer's phone. It drives two subjects: the framework's workspace, and the EcoShield gateway. The method
is the `soak-endurance` skill's; this page is how to run it.

It runs on a **generator** and keeps the stack on a **client VM**, alone, as a client's server would be
([`../VM-SETUP.md`](../VM-SETUP.md)). Without `--client`, everything runs on one machine: enough to try the tool on a
laptop, never to publish a figure.

## The subject

A subject file says what runs: the compose file, the images, the services to watch, the faults and which requests each
fault may fail. The default is [`workspace.json`](./workspace.json); the gateway keeps its own in its repository
(`bench/soak/subject.json`) and is given with `--subject`.

The workspace's stack, `docker-compose.workspace.yml`:

| Service | Role |
|---|---|
| `app-1`, `app-2` | the subject: two replicas of 4 workers, `APP_ENV=bench`, AOT, preload, read-only root |
| `worker` | the subject's queue worker (`queue:work`), the only service Docker restarts (below) |
| `producer` | `bench:enqueue`: e-mails at `--queue-rate` per second, so the worker never idles |
| `downstream` | the fan-out route's upstream, at a fixed address; stopping it is the upstream fault |
| `lb` | FrankenPHP as a load balancer: `/readyz` checks every second, no retry on the other replica |
| `postgres`, `redis` | pinned images, Redis with its append-only file |
| `ember-1`, `ember-2` | Ember, one per replica, recording FrankenPHP's threads; only with `--ember` |

Its load, `bench/k6/scenarios/soak-workspace.js`: home 30, db 20, dto 15, auth 10, defer 10, fanout 10, trace 5 (per
100 requests), deterministic, at a fixed arrival rate.

Nothing restarts on its own (`restart: "no"`), but the queue worker: `queue:work` exits 1 when the queue fails (a Redis
restart) and counts on its supervisor to start it again, its documented fail mode. Docker plays that supervisor
(`restart: on-failure`); `soak.py` counts each restart and alerts on one outside a Redis fault window.

Two stacks on one machine each need a network and a port of their own: `--set SOAK_NET=172.16.213 --port 18095`.

## Before the run

- **The images**, built from committed code, never from the working tree ([`../VM-SETUP.md`](../VM-SETUP.md) §5).
  `prepare` refuses an image that is not on the client.
- **Alerts**, in `~/.config/waffle-soak/alert.env` on the generator (mode 0600, outside the checkout; `soak.py` refuses
  anything else):

  ```sh
  SOAK_ALERT_KIND=ntfy                          # or pushover, or json (a webhook taking {title, message, priority})
  SOAK_ALERT_URL=https://ntfy.sh/<a long random topic>
  # SOAK_ALERT_TOKEN=<ntfy access token, or the Pushover application token>
  # SOAK_ALERT_USER=<the Pushover user key>
  # SOAK_HEARTBEAT_URL=<a dead-man ping URL: its service alerts when the pings stop, e.g. if the generator dies>
  ```

  An ntfy topic is readable by anyone who knows its name: make it long and random, or use a token. Alerts carry
  service names, counts and times, never a secret or a request body.

## The run

One directory per run, never reused, and never inside the checkout: `env/` holds the run's secrets.

```sh
S=bench/soak/soak.py
WHERE="--client ubuntu@10.0.0.10 --bind 10.0.0.10 --client-dir /home/ubuntu/runs/stab01"

$S prepare --run-dir ~/runs/stab01 --image waffle-workspace:prod --half-of ~/runs/ladder/breaking-point.json $WHERE
$S up --run-dir ~/runs/stab01                       # stage by stage, db:migrate included, until /readyz answers
$S alert-test --run-dir ~/runs/stab01               # the phone must ring now, before anything long starts
tmux new -s soak "$S run --run-dir ~/runs/stab01"   # record, warm-up 10 min, rest 2 min, sampling, then 72 h of load
$S analyze --run-dir ~/runs/stab01                  # any time: a new analysis file, never an overwritten one
$S down --run-dir ~/runs/stab01                     # every container's log into the run, then the stack removed
```

`prepare` sets `MAX_REQUESTS` to 2 × (rate + 2) × (warm-up + duration), above every request one replica could serve: no
worker recycles during the run, and the value is in `run.json`. `--set NAME=VALUE` changes one variable of the compose
file, and the record says so. On a shared machine only, `--app-cpus`, `--data-cpus`, `--lb-cpus` and `--k6-cpus` keep
the load off the subject's cores.

A dropped SSH connection costs the samples of that time, nothing else: the load comes over the network, and the stack
lives on the client VM.

### The breaking point

The soak runs at half of the highest rate the stack holds. `ladder` finds it, on a run prepared for it:

```sh
$S prepare --ladder --rate 3000 --run-dir ~/runs/ladder --image waffle-workspace:prod \
  --client ubuntu@10.0.0.10 --bind 10.0.0.10 --client-dir /home/ubuntu/runs/ladder    # --rate is the ceiling
$S up --run-dir ~/runs/ladder && $S ladder --run-dir ~/runs/ladder                    # → breaking-point.json
```

It climbs by half from 100 requests per second, one minute per step, narrows the gap once a step fails, and holds the
last rate for three minutes. A rate is held when no request failed, none stayed unsent, and no queue grew in front of
the workers. A step during which the generator used 80 % of its CPU says nothing about the stack: the result is then a
lower bound, and says so.

### The faults

`run` plays them on its own, one at a time, after 48 h of clean load so that the leak window stays long. `--faults
NAME@TIME,…` changes the plan, `--faults none` empties it, `--hold` sets how long an outage lasts (120 s), and `chaos
--fault NAME` adds one by hand.

| Fault | Soak | Rehearsal | What must happen | Requests it may fail |
|---|---|---|---|---|
| `upstream`: `downstream` stopped, its address silent | h 50 | min 12 | the circuit opens, fails fast, half-opens and closes; the other pages never notice | fanout |
| `redis`: restarted | h 56 | min 18 | the limiter fails open and reconnects; the queue worker exits 1, is restarted, and drains the backlog | none |
| `db`: PostgreSQL restarted | h 62 | min 24 | the pools heal on lease, no leaked connection | db, dto |
| `pool`: PostgreSQL refuses the application every connection but one | — | min 30 | the requests that need one fail fast; the pools recover | db, dto |
| `rolling`: app-1, then app-2, with the 5 s drain | h 68 | min 36 | no lost request; always last, since the analysis window ends at its start | none |

A failed request of any other kind is counted as unexpected, and fails the run. During a fault and its recovery tail (15
min), the alerts on the faulted services' state, and on every 5xx, error line and failed request, are recorded and not
sent: those are the reactions the `chaos-runner` agent checks.

### The rehearsal

`prepare --shakedown`: 45 minutes of load, a 15-second cadence, 2-minute recovery tails, every fault once. Run it end to
end on the machines of the soak, at its rate, with the real alert file. It also answers two questions: does the stack
fit in the client VM's memory, and do 72 hours of records fit on its disk. Run it twice, `--tracker on` then `--tracker
off`, and compare the latency and the CPU: the connection tracker stays on for the soak unless its cost shows.

### The compiled code against the normal one

`[STAB-01]` also asks whether the compiled application answers like the normal one: with `WAFFLE_AOT=1`, the DTOs go
through the normalizers compiled in the image instead of the interpreted ones. `parity.py` compares the two
replicas of a stack whose second one runs without the compiled code. It needs no load and no VM:

```sh
$S prepare --shakedown --faults none --rate 10 --ember off --run-dir ~/runs/parity --image waffle-workspace:prod \
  --set WAFFLE_AOT_APP_2=0
$S up --run-dir ~/runs/parity && bench/soak/parity.py --run-dir ~/runs/parity
```

It sends the requests of [`parity.workspace.json`](./parity.workspace.json) to both, twice, and compares status, headers
and body, field by field; what changes between two identical calls to one replica (a date, a duration) is left out. It
first checks, in each replica's log, that one loaded the compiled code and the other did not.

## What it watches, and when the phone rings

Every minute: each container's state, restart count, memory, CPU and PIDs; in each replica, `/waffle-metrics`
(heap, GC roots, request counters), FrankenPHP's metrics (ready workers, restarts, crashes, OPcache restarts), RSS,
threads and descriptors of the FrankenPHP process; the queue worker's RSS and descriptors; PostgreSQL's client
count; Redis's clients, memory and queue length. The probes run as root inside the containers, read only: the
FrankenPHP binary carries a file capability, so its descriptors are root's to list. Then the containers' logs since
the last pass, and k6's own log, where every failed request is a line with its time.

| Alert | When |
|---|---|
| critical | a container is not running; no sample for 5× the cadence (the machine may be failing) |
| high | a container is restarted by its policy, a worker restarts or crashes, workers not ready for two samples, a 5xx, an error line, an orphaned connection, a failed request outside a fault window or of a kind the fault may not fail, a subject's RSS or heap envelope growing (lower 95 % bound above `--leak-alert` MB/h, once the settled fit spans `--leak-window`: 6 h, 20 min in a rehearsal), the instrument failing, the run's end |
| info | the start, then a heartbeat every 6 h with the elapsed time, RSS and findings |

The same alert is sent at most every 30 minutes. `run` never restarts anything: a stopped container stays
stopped, and its logs stay in Docker until `down` collects them.

**Ember** (`--ember 60s` by default, `off`) records each replica's threads next to our own samples, for the analyst; the
verdict stays with `analyze`. Never open its live screen on a running soak without `--stdin-logs` (pipe `docker logs -f`
into it): by default it turns on Caddy's access logs, which reloads the server, restarts every worker and voids the run.

## The run's files

| File | What |
|---|---|
| `run.json`, `host.json`, `environment-extra.json` | the parameters, the machines and containers (`host-record.py`), k6, PHP and FrankenPHP versions |
| `breaking-point.json`, `ladder.jsonl` | `ladder` only: the result, and every step |
| `events.jsonl` | the timeline: prepared, up, warm-up, load start and end, interruptions, sampler failures, gaps |
| `samples.csv` | one row per service and sample |
| `logs.csv`, `log-events.jsonl` | log lines per class and window; every error, warning and orphan line |
| `k6/` | the warm-up and the load: k6's JSON summary, its log, its failure lines |
| `parity-<UTC time>.json` | `parity.py` only: each request, what was compared, what differed |
| `k6-failures.csv` | every failed request with its time, kind, status and the fault window it fell in |
| `chaos.jsonl` | each fault's window |
| `alerts.jsonl` | every alert, sent or held, and every failure to send one |
| `analysis/` | one file per analysis: slopes ± 1.96·SE per series and service, counters, failures outside the windows, sampling gaps |
| `logs/` | the containers' logs, Ember's records included, collected by `down` |
| `env/` | the run's secrets (mode 0700): **never archived** |

`run` exits 0 when nothing is unexplained, 1 with findings. Archive the run directory without `env/`
(`project_system/Audits/Beta8/soak/`), whatever the outcome: an invalidated run is kept too. The verdict is the
`soak-analyst` agent's, in `SOAK-STAB-01.md`; `analyze` gives it the numbers. Its bound assumes independent residuals,
which a memory series is not: the analyst checks it.

## Known lines and counters

- Each worker logs at boot that it loaded the AOT container and normalizers without validating them, and Caddy
  warns that HTTP/2 and HTTP/3 need TLS. Those lines are counted as benign, never alerted on.
- FrankenPHP exports `frankenphp_worker_restarts` and `frankenphp_worker_crashes` only once they have counted:
  absent is zero.
- The pool gauges (`waffle_db_pool_*`) read 0: no beta8 pool feeds them yet (D-162). They are sampled, not
  analysed; connection leaks show in PostgreSQL's client count and in the tracker's "Orphaned connection" lines.
- `waffle_memory_usage_bytes` comes from the worker that served the scrape: the analysis regresses its 15-minute
  maxima (the envelope), not the raw series.
- Tests: `wfl bench:test soak soak_ladder parity` (no Docker, no network).
