#!/usr/bin/env bash
# bench/scripts/run-bench.sh — one measured bench run, end to end (BENCH-01).
#
#   usage: run-bench.sh [--serve-start|--serve-stop] <engine> <scenario> [workload]
#
#   engine    engine-a = waffle skeleton (FrankenPHP worker)
#             engine-b = Symfony (php-fpm + nginx, pm.static)
#             engine-c = Symfony (FrankenPHP worker)
#             engine-d = the same Symfony app doing Engine A's per-request work
#                        (equivalent-features control, CARRY-02)
#             engine-a-mem / engine-b-dyn / engine-c-mem / engine-d-mem = BENCH-05 only (memory
#             free to grow, FPM pool dynamic) — never mix their numbers with BENCH-02
#   scenario  smoke    -> k6/scenarios/smoke.js
#             constant -> k6/scenarios/constant-load.js   (BENCH-02)
#             soak     -> k6/scenarios/soak.js            (BENCH-03)
#             starve   -> k6/scenarios/pool-starvation.js (BENCH-04)
#             memscale -> k6/scenarios/memory-scaling.js   (BENCH-05)
#   workload  json|hello|greet|dbread|dbwrite — `constant` only (default json). The other scenarios fix
#             their own mix, so a workload given to them is refused, and an inherited WORKLOAD is dropped:
#             k6 names its summary after WORKLOAD, and a name that differs from the run's stem separates
#             the summary from its host record and memory series (plan 4.7).
#
# Modes. Without a flag the run is local: k6 runs in its container on the compose network. With a
# generator on another machine (D4: a throughput figure never comes from the measured host), the measured
# host runs `--serve-start` (database, engine, warm-up, host record, memory sampler, then it returns and
# leaves them running), the generator runs k6 against BENCH_BIND (scripts/run-remote.sh drives the three
# steps over SSH), then the measured host runs `--serve-stop` (sampler stopped, teardown, re-seed). Both
# serve steps need the same RUN_ID.
#
# Env passthrough to k6 (all optional): RATES, STEP_DURATION, RATE, DURATION, VUS_STEPS (BENCH-05
# concurrency steps).
# Compose-interpolated knobs: DB_POOL_SIZE (BENCH-04 sweep), DB_PING_FRESHNESS_MS (CARRY-01 gate: the
# pool's ping freshness window, ms), MAX_REQUESTS (pinned to 1000000 here unless the caller overrides —
# Trap 3: worker recycle at the 500 default would mask leaks in the soak), BENCH_BIND (the address the
# engines publish on: 127.0.0.1 unless a remote generator must reach them; never 0.0.0.0), BENCH_DB_HOST and
# BENCH_DB_PORT (PostgreSQL on another machine, started there with docker-compose.db.yml: this script then
# starts none, and seeds that one).
#
# Engines run ONE AT A TIME — this script starts exactly one engine plus bench-postgres, never two engines
# (fairness pinning, see bench/README.md).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BENCH_DIR="$(dirname "$SCRIPT_DIR")"
COMPOSE_FILE="$BENCH_DIR/docker-compose.bench.yml"
INIT_SQL="$BENCH_DIR/sql/init.sql"
# Fixed: the k6 service mounts ./results, so the summary and the host files must share this folder.
RESULTS_DIR="$BENCH_DIR/results"

usage() {
  echo "usage: $0 [--serve-start|--serve-stop] <engine-a|engine-b|engine-c|engine-d|engine-a-mem|engine-b-dyn|engine-c-mem|engine-d-mem> <smoke|constant|soak|starve|memscale> [workload]" >&2
  echo "       workload: json|hello|greet|dbread|dbwrite (constant only, default json)" >&2
  exit 2
}

log() { echo "[run-bench $(date '+%H:%M:%S')] $*"; }

MODE=local
case "${1:-}" in
  --serve-start) MODE=serve-start; shift ;;
  --serve-stop) MODE=serve-stop; shift ;;
esac

[[ $# -ge 2 && $# -le 3 ]] || usage
ENGINE="$1"
SCENARIO="$2"
WORKLOAD_ARG="${3:-}"

case "$ENGINE" in
  engine-a|engine-b|engine-c|engine-d|engine-a-mem|engine-b-dyn|engine-c-mem|engine-d-mem) ;;
  *) echo "error: unknown engine '$ENGINE'" >&2; usage ;;
esac

case "$SCENARIO" in
  smoke)    SCENARIO_FILE="smoke.js";           RESULT_WORKLOAD="all" ;;
  constant) SCENARIO_FILE="constant-load.js";   RESULT_WORKLOAD="${WORKLOAD_ARG:-json}" ;;
  soak)     SCENARIO_FILE="soak.js";            RESULT_WORKLOAD="all" ;;
  starve)   SCENARIO_FILE="pool-starvation.js"; RESULT_WORKLOAD="db" ;;
  memscale) SCENARIO_FILE="memory-scaling.js";  RESULT_WORKLOAD="dbread" ;;
  *) echo "error: unknown scenario '$SCENARIO'" >&2; usage ;;
esac

# The run owns WORKLOAD: k6 names its summary `<engine>-<scenario>-<WORKLOAD or the scenario's default>`,
# so the value k6 sees must be the one in the stem below, whatever the caller's environment holds.
if [[ "$SCENARIO" == constant ]]; then
  case "$RESULT_WORKLOAD" in
    json|hello|greet|dbread|dbwrite) ;;
    *) echo "error: unknown workload '$RESULT_WORKLOAD'" >&2; usage ;;
  esac
  export WORKLOAD="$RESULT_WORKLOAD"
else
  if [[ -n "$WORKLOAD_ARG" ]]; then
    echo "error: a workload applies to the constant scenario only; '$SCENARIO' fixes its own mix" >&2
    usage
  fi
  unset WORKLOAD
fi

[[ -f "$COMPOSE_FILE" ]] || { echo "error: $COMPOSE_FILE not found" >&2; exit 1; }
[[ -f "$INIT_SQL" ]] || { echo "error: $INIT_SQL not found (DB seed contract — see k6/lib/common.js)" >&2; exit 1; }
# The host record is written by python3: refuse to start without it rather than lose the record later.
command -v python3 >/dev/null 2>&1 || { echo "error: python3 is required (the host record, bench/scripts/host-record.py)" >&2; exit 1; }

# The database's machine: empty = bench-postgres here. The engines read both names (docker-compose.bench.yml).
export BENCH_DB_HOST="${BENCH_DB_HOST:-}" BENCH_DB_PORT="${BENCH_DB_PORT:-5432}"
[[ "$BENCH_DB_HOST" =~ ^([A-Za-z0-9][A-Za-z0-9.-]*)?$ ]] || { echo "error: BENCH_DB_HOST must be an address or a host name, got '$BENCH_DB_HOST'" >&2; exit 2; }
[[ "$BENCH_DB_PORT" =~ ^[0-9]+$ ]] || { echo "error: BENCH_DB_PORT must be a whole number, got '$BENCH_DB_PORT'" >&2; exit 2; }

COMPOSE=(docker compose -f "$COMPOSE_FILE")
# k6 writes its summary into the bind-mounted results/ folder. On Linux the image's own user (uid 12345)
# cannot write into a folder the invoking user owns, and the summary would be lost: run it as that user.
K6_RUN=("${COMPOSE[@]}" run --rm --user "$(id -u):$(id -g)")

# Trap 3: never let the soak be rescued by worker recycling.
export MAX_REQUESTS="${MAX_REQUESTS:-1000000}"

mkdir -p "$RESULTS_DIR"

# CARRY-02: a re-run never overwrites a series. Every file of a run carries its id (its UTC start unless
# RUN_ID is given), and a run refuses to start over one that exists. The serve steps share one id.
if [[ "$MODE" != local && -z "${RUN_ID:-}" ]]; then
  echo "error: --$MODE needs RUN_ID, the same for --serve-start and --serve-stop" >&2
  exit 2
fi
RUN_ID="${RUN_ID:-$(date -u '+%Y%m%dT%H%M%SZ')}"
[[ "$RUN_ID" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "error: RUN_ID '$RUN_ID' must match [A-Za-z0-9._-]+" >&2; exit 2; }
export RUN_ID
STEM="${ENGINE}-${SCENARIO}-${RESULT_WORKLOAD}-${RUN_ID}"
SUMMARY_JSON="$RESULTS_DIR/${STEM}.json"
MEM_CSV="$RESULTS_DIR/${STEM}-mem.csv"
HOST_JSON="$RESULTS_DIR/${STEM}-host.json"
END_JSON="$RESULTS_DIR/${STEM}-end.json"
STATE_FILE="$RESULTS_DIR/${STEM}.serving"

# on_database <psql|pg_isready> [args]: against bench-postgres here, or against the machine BENCH_DB_HOST names,
# with the same image's client (its own name: bench-postgres may exist here too).
on_database() {
  local tool="$1"
  shift
  if [[ -n "$BENCH_DB_HOST" ]]; then
    "${COMPOSE[@]}" run --rm --no-deps -T --name bench-db-client -e PGPASSWORD=waffle bench-postgres \
      "$tool" -h "$BENCH_DB_HOST" -p "$BENCH_DB_PORT" -U waffle -d waffle "$@"
  else
    "${COMPOSE[@]}" exec -T bench-postgres "$tool" -U waffle -d waffle "$@"
  fi
}

seed_db() {
  log "(re)seeding bench database from sql/init.sql (TRUNCATE + 10000 rows)"
  on_database psql -q -v ON_ERROR_STOP=1 < "$INIT_SQL"
}

reseed_if_db_touching() {
  case "$SCENARIO:${WORKLOAD:-}" in
    smoke:*|soak:*|starve:*|constant:dbread|constant:dbwrite)
      log "db-touching scenario -> re-seeding so the next run is independent"
      seed_db
      ;;
    *)
      log "workload did not write to the db — seed left as-is"
      ;;
  esac
}

# end_record <k6 exit code or empty>: when and how the run ended, next to its host record.
end_record() {
  local lines=0
  [[ -f "$MEM_CSV" ]] && lines="$(wc -l < "$MEM_CSV" | tr -d ' ')"
  python3 -I - "$END_JSON" "$RUN_ID" "$MODE" "${1:-}" "$lines" <<'PY'
import json, sys
from datetime import datetime, timezone
path, run_id, mode, k6_exit, lines = sys.argv[1:6]
record = {'run_id': run_id, 'mode': mode, 'ended_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
          'k6_exit': int(k6_exit) if k6_exit else None, 'memory_samples': max(int(lines) - 1, 0)}
with open(path, 'x') as fh:
    json.dump(record, fh, indent=2)
    fh.write('\n')
PY
}

teardown_engine() {
  log "tearing down $ENGINE"
  "${COMPOSE[@]}" stop -t 20 "$ENGINE" >/dev/null 2>&1 || true
  "${COMPOSE[@]}" rm -f "$ENGINE" >/dev/null 2>&1 || true
}

# --- serve-stop: the measured host's last step of a remote-generator run -------------------------
if [[ "$MODE" == serve-stop ]]; then
  [[ -f "$STATE_FILE" ]] || { echo "error: $STATE_FILE not found: no --serve-start with RUN_ID=$RUN_ID is serving" >&2; exit 1; }
  # The database is the one --serve-start used, whatever this call's environment says.
  SERVED="$(python3 -I -c 'import json, sys
state = json.load(open(sys.argv[1]))
print(state["sampler_pid"], state.get("database_port") or "5432", state.get("database_host") or "")' "$STATE_FILE")"
  read -r SAMPLER_PID BENCH_DB_PORT BENCH_DB_HOST <<< "$SERVED"
  if [[ "$SAMPLER_PID" =~ ^[0-9]+$ ]] && kill -0 "$SAMPLER_PID" 2>/dev/null; then
    log "stopping RSS sampler (pid $SAMPLER_PID)"
    kill "$SAMPLER_PID" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$SAMPLER_PID" 2>/dev/null || break; sleep 0.5; done
  fi
  teardown_engine
  reseed_if_db_touching
  end_record ""
  rm -f "$STATE_FILE"
  log "results: $MEM_CSV + $HOST_JSON + $END_JSON (the k6 summary is on the generator)"
  exit 0
fi

for existing in "$SUMMARY_JSON" "$MEM_CSV" "$HOST_JSON" "$END_JSON" "$STATE_FILE"; do
  [[ ! -e "$existing" ]] || { echo "error: $existing exists: a run never overwrites a series (pick another RUN_ID)" >&2; exit 1; }
done

SAMPLER_PID=""
CLEANED=0
SERVING=0
cleanup() {
  [[ "$CLEANED" -eq 1 ]] && return 0
  CLEANED=1
  # A serve-start that reached its end leaves the engine and the sampler to --serve-stop.
  [[ "$SERVING" -eq 1 ]] && return 0
  if [[ -n "$SAMPLER_PID" ]] && kill -0 "$SAMPLER_PID" 2>/dev/null; then
    log "stopping RSS sampler (pid $SAMPLER_PID)"
    kill "$SAMPLER_PID" 2>/dev/null || true
    wait "$SAMPLER_PID" 2>/dev/null || true
  fi
  teardown_engine
}
# bash runs EXIT when a stop signal ends the run, and the caller sees the signal. A trap on the signals that only
# cleaned up would go on: a start would announce the engine it had just torn down, a run would exit 0. INT is sent
# again, or bash goes on when the program it ran handled the Ctrl-C itself.
trap cleanup EXIT
trap 'trap - INT; kill -s INT "$$"' INT

# --- 1. database -------------------------------------------------------------
ENGINE_UP=(up -d --force-recreate)
# Measured from another machine, the engine is the image that was sent: one that is missing stops the run.
[[ "$MODE" == serve-start ]] && ENGINE_UP+=(--no-build)
if [[ -n "$BENCH_DB_HOST" ]]; then
  DATABASE="PostgreSQL on $BENCH_DB_HOST:$BENCH_DB_PORT"
  ENGINE_UP+=(--no-deps)
else
  DATABASE=bench-postgres
  log "starting bench-postgres"
  "${COMPOSE[@]}" up -d bench-postgres
fi

log "waiting for $DATABASE to accept connections"
PG_OK=0
for _ in $(seq 1 30); do
  if on_database pg_isready -q 2>/dev/null; then
    PG_OK=1; break
  fi
  sleep 2
done
[[ "$PG_OK" -eq 1 ]] || { echo "error: $DATABASE not ready after 60s" >&2; exit 1; }
log "$DATABASE is ready"

seed_db

# --- 2. engine (exactly ONE) -------------------------------------------------
log "starting $ENGINE (and only $ENGINE — engines are benched sequentially)"
# --force-recreate, always. Two reasons, one of which already cost a run:
#   1. Bind-mounted config (app.bench.yaml, ini files) is read ONCE at worker
#      boot. Editing it does not change compose's config hash, so a plain
#      `up -d` happily reuses a container still holding the OLD config in
#      memory — the run then measures a configuration that no longer exists on
#      disk, or fails for a reason already fixed.
#   2. Measurement hygiene: every run should start from a cold worker set, with
#      no opcache/JIT/pool state carried over from the previous engine's run.
"${COMPOSE[@]}" "${ENGINE_UP[@]}" "$ENGINE"

log "waiting for $ENGINE to answer GET / (in-network k6 probe, timeout 180s)"
ENGINE_OK=0
for _ in $(seq 1 36); do
  if "${K6_RUN[@]}" --quiet-pull k6 run --quiet --no-color \
       -e "TARGET=http://$ENGINE" /scripts/lib/probe.js >/dev/null 2>&1; then
    ENGINE_OK=1; break
  fi
  sleep 5
done
[[ "$ENGINE_OK" -eq 1 ]] || { echo "error: $ENGINE never answered GET / with 200 within 180s" >&2; exit 1; }
log "$ENGINE is up"

# --- 3. host record, before anything else can fail ------------------------------
ENGINE_CID="$("${COMPOSE[@]}" ps -q "$ENGINE")"
[[ -n "$ENGINE_CID" ]] || { echo "error: cannot resolve container id for $ENGINE" >&2; exit 1; }

# CARRY-02: the hardware travels with every run — the host, the Docker VM (on Docker Desktop its CPUs and
# memory are what the engines share), the engine's own limits and the umbrella's commit (from the clean
# export's manifest when the tree has no .git). Written before the warm-up, so an aborted run keeps it.
log "recording the host -> $HOST_JSON"
KNOBS=(--knob "MODE=$MODE" --knob "STEM=$STEM")
for v in WORKLOAD RATES STEP_DURATION RATE DURATION VUS_STEPS MAX_REQUESTS DB_POOL_SIZE DB_PING_FRESHNESS_MS BENCH_BIND; do
  if [[ -n "${!v:-}" ]]; then KNOBS+=(--knob "$v=${!v}"); fi
done
if [[ -n "$BENCH_DB_HOST" ]]; then
  KNOBS+=(--knob "BENCH_DB_HOST=$BENCH_DB_HOST" --knob "BENCH_DB_PORT=$BENCH_DB_PORT")
fi
python3 -I "$SCRIPT_DIR/host-record.py" --out "$HOST_JSON" --run-id "$RUN_ID" --container "$ENGINE_CID" \
  --umbrella "$(dirname "$BENCH_DIR")" "${KNOBS[@]}" \
  --env-keep APP_ENV --env-keep APP_RUNTIME --env-keep FRANKENPHP_CONFIG --env-keep FRANKENPHP_LOOP_MAX \
  --env-keep MAX_REQUESTS --env-keep DB_POOL_SIZE --env-keep DB_PING_FRESHNESS_MS

# --- 4. warmup ---------------------------------------------------------------
log "warmup: 30s over all 5 workloads (opcache/JIT/pool heat — not measured)"
"${K6_RUN[@]}" k6 run --quiet --no-color \
  -e "TARGET=http://$ENGINE" /scripts/lib/warmup.js

# --- 5. RSS sampler ------------------------------------------------------------
log "starting RSS sampler -> $MEM_CSV (docker stats, 5s ticks)"
if [[ "$MODE" == serve-start ]]; then
  # Detached: it outlives this script and the SSH session that started it; --serve-stop ends it.
  nohup bash "$SCRIPT_DIR/sample-memory.sh" "$ENGINE_CID" "$MEM_CSV" 5 >/dev/null 2>&1 &
  SAMPLER_PID=$!
  disown "$SAMPLER_PID" 2>/dev/null || true
  python3 -I - "$STATE_FILE" "$SAMPLER_PID" "$ENGINE" "$ENGINE_CID" "$BENCH_DB_HOST" "$BENCH_DB_PORT" <<'PY'
import json, sys
from datetime import datetime, timezone
path, pid, engine, cid, database_host, database_port = sys.argv[1:7]
with open(path, 'x') as fh:
    json.dump({'sampler_pid': int(pid), 'engine': engine, 'container': cid,
               'database_host': database_host, 'database_port': database_port,
               'serving_since': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}, fh)
    fh.write('\n')
PY
  SERVING=1
  log "serving $ENGINE for a remote generator (RUN_ID=$RUN_ID); end with: RUN_ID=$RUN_ID $0 --serve-stop $ENGINE $SCENARIO${WORKLOAD_ARG:+ $WORKLOAD_ARG}"
  exit 0
fi
bash "$SCRIPT_DIR/sample-memory.sh" "$ENGINE_CID" "$MEM_CSV" 5 &
SAMPLER_PID=$!

# --- 6. measured k6 run ------------------------------------------------------
K6_ENV=(-e "TARGET=http://$ENGINE" -e "RUN_ID=$RUN_ID")
for v in WORKLOAD RATES STEP_DURATION RATE DURATION VUS_STEPS; do
  if [[ -n "${!v:-}" ]]; then
    K6_ENV+=(-e "$v=${!v}")
    log "k6 env passthrough: $v=${!v}"
  fi
done

log "running k6 scenario $SCENARIO_FILE against http://$ENGINE"
K6_EXIT=0
"${K6_RUN[@]}" k6 run "${K6_ENV[@]}" \
  "/scripts/scenarios/$SCENARIO_FILE" || K6_EXIT=$?
if [[ "$K6_EXIT" -ne 0 ]]; then
  log "WARNING: k6 exited $K6_EXIT (threshold breach or abort) — summary JSON still written"
fi

# --- 7. teardown + DB reset --------------------------------------------------
cleanup
reseed_if_db_touching
end_record "$K6_EXIT"

log "$DATABASE left running for the next run (docker compose -f $COMPOSE_FILE down to stop, on its machine)"
log "results: $SUMMARY_JSON + $MEM_CSV + $HOST_JSON + $END_JSON"
log "done (k6 exit code: $K6_EXIT)"
exit "$K6_EXIT"
