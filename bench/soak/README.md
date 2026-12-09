# bench/soak — the 72 h soak harness (beta8 `[STAB-01]`, RC1 `[RC-04]`)

`soak.py` runs the workspace production stack under k6 for 72 hours, samples it, analyses it as it goes and
alerts the maintainer's phone. The method is the `soak-endurance` skill's; this page is how to run it. It runs on
host 1 (`bench/VM-SETUP.md`), never on a laptop: a laptop cannot hold 72 h, and its figures are not published.

## The stack

`docker-compose.workspace.yml`, from the production image built from a clean export
(`workspace/docker/prod/Dockerfile`, `bench/scripts/clean-export.py`):

| Service | Role | CPU set |
|---|---|---|
| `app-1`, `app-2` | the subject: two replicas, `APP_ENV=bench`, AOT, preload, read-only root | `--app-cpus` |
| `worker` | the subject's queue worker (`queue:work`), the only service Docker restarts (below) | `--app-cpus` |
| `producer` | `bench:enqueue`: e-mails at `--queue-rate` per second, so the worker never idles | `--lb-cpus` |
| `downstream` | the fan-out route's upstream (`waffle-downstream`); stopping it is the upstream fault | `--lb-cpus` |
| `lb` | FrankenPHP as a load balancer: `/readyz` checks every second, `Host: localhost` | `--lb-cpus` |
| `postgres`, `redis` | pinned images, Redis with its append-only file | `--data-cpus` |

k6 runs natively on the host (`--k6-cpus`, through `taskset`), never on the subject's CPUs. The mix is in
`bench/k6/scenarios/soak-workspace.js`: home 30, db 20, dto 15, auth 10, defer 10, fanout 10, trace 5 (per 100
requests), deterministic, at a fixed arrival rate. Nothing restarts on its own (`restart: "no"`), but the queue
worker: `queue:work` exits 1 when the queue fails (a Redis restart) and counts on its supervisor to start it
again, its documented fail mode. Docker plays that supervisor (`restart: on-failure`); `soak.py` counts each
restart and alerts on one outside a Redis fault window.

## Before the run

- **The image**, built on host 1 from a clean export of the recorded commits, never from the working tree, then
  checked. Archive the check's record with the run:

  ```sh
  X=~/exports/$(git rev-parse --short HEAD)    # a new folder: the export refuses an existing one
  bench/scripts/clean-export.py export --out $X
  docker build -f $X/workspace/docker/prod/Dockerfile -t waffle-workspace:prod $X
  bench/scripts/clean-export.py check-image waffle-workspace:prod --record $X.image-check.json
  ```
- **Alerts**, in `~/.config/waffle-soak/alert.env` (mode 0600, outside the checkout; `soak.py` refuses anything else):

  ```sh
  SOAK_ALERT_KIND=ntfy                          # or pushover, or json (a webhook taking {title, message, priority})
  SOAK_ALERT_URL=https://ntfy.sh/<a long random topic>
  # SOAK_ALERT_TOKEN=<ntfy access token, or the Pushover application token>
  # SOAK_ALERT_USER=<the Pushover user key>
  # SOAK_HEARTBEAT_URL=<a dead-man ping URL: its service alerts when the pings stop, e.g. if host 1 dies>
  ```

  An ntfy topic is readable by anyone who knows its name: make it long and random, or use a token. Alerts carry
  service names, counts and times, never a secret or a request body.

## The run

```sh
S=bench/soak/soak.py
# One directory per run, never reused. prepare refuses one inside the checkout: env/ holds the run's secrets.
RUN=~/soak-runs/stab01-<date>
$S prepare --run-dir $RUN --image waffle-workspace:prod --app-cpus 0-5 --data-cpus 6-7 --lb-cpus 8-9 --k6-cpus 10-11
$S up --run-dir $RUN                       # PostgreSQL and Redis, db:migrate, the stack, until /readyz
$S alert-test --run-dir $RUN               # the phone must ring now, before anything long starts
tmux new -s soak "$S run --run-dir $RUN"   # record, warm-up 10 min, rest 2 min, sampling, then 72 h of load
$S chaos --run-dir $RUN --fault upstream   # one fault at a time, at the times below
$S analyze --run-dir $RUN                  # any time: a new analysis file, never an overwritten one
$S down --run-dir $RUN                     # every container's log into the run, then the stack removed
```

The CPU sets above are an example: take them from `lscpu -e` on host 1, SMT siblings in the same set. The gateway's
stack runs on host 1 too, on the other CPUs. `prepare` sets `MAX_REQUESTS` to 2 × (rate + 2) × (warm-up + duration),
above every request one replica could serve: no worker recycles during the run, and the value is in `run.json`.

**Faults** (`chaos`), one at a time, after 48 h of clean load so that the leak window stays long:

| Around | Fault | Expected reaction |
|---|---|---|
| h 50 | `upstream` (downstream stopped `--hold` seconds) | the fan-out's breaker opens, fails fast, half-opens and closes |
| h 56 | `redis` | the limiter fails open and reconnects; the queue worker exits 1, is restarted, and drains the backlog |
| h 62 | `db` | heal-on-lease, no leaked connection |
| h 68 | `rolling` (app-1, then app-2, with the 5 s drain) | no lost request; it is the last fault, and the analysis window ends at its start |

`run` holds the alerts on the faulted services' state, and on every 5xx, error line and failed request, from the
window's start to the end of its recovery tail (15 min): those are the reactions the `chaos-runner` agent checks.
They are recorded in `alerts.jsonl` all the same.

## What it watches, and when the phone rings

Every minute: each container's state, restart count, memory, CPU and PIDs; in each replica, `/waffle-metrics`
(heap, GC roots, request counters), FrankenPHP's metrics (ready workers, restarts, crashes, OPcache restarts), RSS,
threads and descriptors of the FrankenPHP process; the queue worker's RSS and descriptors; PostgreSQL's client
count; Redis's clients, memory and queue length. The probes run as root inside the containers, read only: the
FrankenPHP binary carries a file capability, so its descriptors are root's to list. Then the containers' logs since
the last pass, and k6's own log, where every failed request is a line with its time.

| Alert | When |
|---|---|
| critical | a container is not running; no sample for 5× the cadence (the host may be failing) |
| high | a container is restarted by its policy, a worker restarts or crashes, workers not ready for two samples, a 5xx, an error line, an orphaned connection, a failed request outside a fault window, a subject's RSS or heap envelope growing (lower 95 % bound above `--leak-alert` MB/h, once the settled fit spans `--leak-window`: 6 h, 20 min in a shakedown), the instrument failing, the run's end |
| info | the start, then a heartbeat every 6 h with the elapsed time, RSS and findings |

The same alert is sent at most every 30 minutes. `run` never restarts anything: a stopped container stays
stopped, and its logs stay in Docker until `down` collects them.

## The run's files

| File | What |
|---|---|
| `run.json`, `host.json`, `environment-extra.json` | the parameters, the host and container record (`host-record.py`), k6, PHP and FrankenPHP versions |
| `events.jsonl` | the timeline: prepared, up, warm-up, load start and end, interruptions, sampler failures, gaps |
| `samples.csv` | one row per service and sample |
| `logs.csv`, `log-events.jsonl` | log lines per class and window; every error, warning and orphan line |
| `k6/` | the warm-up and the load: k6's JSON summary, its log, its failure lines |
| `k6-failures.csv` | every failed request with its time, status and the fault window it fell in |
| `chaos.jsonl` | each fault's window |
| `alerts.jsonl` | every alert, sent or held, and every failure to send one |
| `analysis/` | one file per analysis: slopes ± 1.96·SE per series and service, counters, failures outside the windows, sampling gaps |
| `logs/` | the containers' logs, collected by `down` |
| `env/` | the run's secrets (mode 0700): **never archived** |

Archive the run directory without `env/` (`project_system/Audits/Beta8/soak/`), whatever the outcome: an
invalidated run is kept too. The verdict is the `soak-analyst` agent's, in `SOAK-STAB-01.md`; `analyze` gives it
the numbers. Its bound assumes independent residuals, which a memory series is not: the analyst checks it.

## The shakedown (Tue 22 Dec)

`prepare --shakedown` sets 45 minutes of load, a 15 s cadence and 2-minute recovery tails. Run it end to end on
host 1, with the real alert file: one `alert-test`, each fault once (the rolling restart last), `analyze`, `down`.
Run it twice, `--tracker on` then `--tracker off`, and compare the k6 latency and the subject's CPU: the connection
tracker stays on for the soak unless its cost shows.

## Known lines and counters

- Each worker logs at boot that it loaded the AOT container and normalizers without validating them, and Caddy
  warns that HTTP/2 and HTTP/3 need TLS. Those lines are counted as benign, never alerted on.
- FrankenPHP exports `frankenphp_worker_restarts` and `frankenphp_worker_crashes` only once they have counted:
  absent is zero.
- The pool gauges (`waffle_db_pool_*`) read 0: no beta8 pool feeds them yet (D-162). They are sampled, not
  analysed; connection leaks show in PostgreSQL's client count and in the tracker's "Orphaned connection" lines.
- `waffle_memory_usage_bytes` comes from the worker that served the scrape: the analysis regresses its 15-minute
  maxima (the envelope), not the raw series.
- Tests: `python3 -m unittest discover -s bench/tests` (no Docker, no network).
