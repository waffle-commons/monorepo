#!/usr/bin/env bash
# bench/scripts/run-remote.sh — one tri-engine run with the load generator on THIS machine (G) and the
# engine on another (the client VM), as D4 requires for any throughput figure (bench/VM-SETUP.md, run b).
#
#   usage: run-remote.sh <ssh-target> <bind-address> <remote-umbrella> <engine> <scenario> [workload]
#
#   ssh-target       how the generator reaches the client VM over SSH, e.g. bench@10.0.0.2 (key authentication)
#   bind-address     the client VM's PRIVATE address: the engine publishes there (BENCH_BIND) and k6 targets it
#   remote-umbrella  absolute path of the clean export on the client VM (bench/scripts/clean-export.py)
#   engine, scenario, workload   as bench/scripts/run-bench.sh
#
# Steps: `run-bench.sh --serve-start` on the client VM (database, engine, warm-up, host record, memory sampler),
# k6 here by digest against http://<bind-address>:<engine port> with the engine's own Host header, then
# `run-bench.sh --serve-stop` on the client VM, always, then the measured host's files are copied next to the k6
# summary. G's own environment is recorded as <stem>-generator.json: the report names both machines.
#
# Env: RUN_ID (default: the UTC start), and RATES, STEP_DURATION, RATE, DURATION, VUS_STEPS for k6;
# MAX_REQUESTS, DB_POOL_SIZE, DB_PING_FRESHNESS_MS are passed to the client VM, and BENCH_DB_HOST and BENCH_DB_PORT when
# PostgreSQL runs on a machine of its own (docker-compose.db.yml): the address the client VM reaches it at. K6_IMAGE
# defaults to the digest pinned in docker-compose.bench.yml.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BENCH_DIR="$(dirname "$SCRIPT_DIR")"
RESULTS_DIR="$BENCH_DIR/results"

usage() {
  echo "usage: $0 <ssh-target> <bind-address> <remote-umbrella> <engine> <scenario> [workload]" >&2
  exit 2
}
# A lost terminal must not stop the clean-up: a line that cannot be written is left out.
log() { echo "[run-remote $(date -u '+%H:%M:%S')] $*" || true; }

[[ $# -ge 5 && $# -le 6 ]] || usage
SSH_TARGET="$1"
BIND="$2"
REMOTE_ROOT="$3"
ENGINE="$4"
SCENARIO="$5"
WORKLOAD_ARG="${6:-}"

# Everything below is interpolated into a remote command line: accept only plain values.
[[ "$SSH_TARGET" =~ ^[A-Za-z0-9._@-]+$ ]] || { echo "error: ssh-target '$SSH_TARGET' must match [A-Za-z0-9._@-]+" >&2; exit 2; }
[[ "$BIND" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "error: bind-address must be an IPv4 address, got '$BIND'" >&2; exit 2; }
[[ "$BIND" != 0.0.0.0 && "$BIND" != 127.0.0.1 ]] || { echo "error: bind-address must be the client VM's private address, not $BIND" >&2; exit 2; }
[[ "$REMOTE_ROOT" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "error: remote-umbrella must be an absolute path of [A-Za-z0-9._/-]" >&2; exit 2; }

case "$ENGINE" in
  engine-a) PORT=8081 ;; engine-b) PORT=8082 ;; engine-c) PORT=8083 ;; engine-a-mem) PORT=8084 ;;
  engine-b-dyn) PORT=8085 ;; engine-c-mem) PORT=8086 ;; engine-d) PORT=8087 ;; engine-d-mem) PORT=8088 ;;
  *) echo "error: unknown engine '$ENGINE'" >&2; usage ;;
esac
case "$SCENARIO" in
  smoke) SCENARIO_FILE=smoke.js; RESULT_WORKLOAD=all ;;
  constant) SCENARIO_FILE=constant-load.js; RESULT_WORKLOAD="${WORKLOAD_ARG:-json}" ;;
  soak) SCENARIO_FILE=soak.js; RESULT_WORKLOAD=all ;;
  starve) SCENARIO_FILE=pool-starvation.js; RESULT_WORKLOAD=db ;;
  memscale) SCENARIO_FILE=memory-scaling.js; RESULT_WORKLOAD=dbread ;;
  *) echo "error: unknown scenario '$SCENARIO'" >&2; usage ;;
esac
if [[ "$SCENARIO" == constant ]]; then
  case "$RESULT_WORKLOAD" in json|hello|greet|dbread|dbwrite) ;; *) echo "error: unknown workload '$RESULT_WORKLOAD'" >&2; usage ;; esac
elif [[ -n "$WORKLOAD_ARG" ]]; then
  echo "error: a workload applies to the constant scenario only" >&2
  usage
fi

RUN_ID="${RUN_ID:-$(date -u '+%Y%m%dT%H%M%SZ')}"
[[ "$RUN_ID" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "error: RUN_ID '$RUN_ID' must match [A-Za-z0-9._-]+" >&2; exit 2; }
STEM="${ENGINE}-${SCENARIO}-${RESULT_WORKLOAD}-${RUN_ID}"
mkdir -p "$RESULTS_DIR"
for existing in "$RESULTS_DIR/$STEM.json" "$RESULTS_DIR/$STEM-generator.json"; do
  [[ ! -e "$existing" ]] || { echo "error: $existing exists: a run never overwrites a series" >&2; exit 1; }
done

if [[ -z "${K6_IMAGE:-}" ]]; then
  K6_IMAGE="$(sed -n 's/^[[:space:]]*image:[[:space:]]*\(grafana\/k6:[^[:space:]]*@sha256:[0-9a-f]*\).*/\1/p' "$BENCH_DIR/docker-compose.bench.yml" | head -n 1)"
fi
[[ "$K6_IMAGE" == *@sha256:* ]] || { echo "error: K6_IMAGE must be pinned by digest (got '${K6_IMAGE:-}')" >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { echo "error: python3 is required (the generator's record)" >&2; exit 1; }

# The knobs the client VM reads, passed as plain NAME=value words (validated: digits or a simple list).
REMOTE_ENV=("RUN_ID=$RUN_ID" "BENCH_BIND=$BIND")
if [[ -n "${BENCH_DB_HOST:-}" ]]; then
  [[ "$BENCH_DB_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || { echo "error: BENCH_DB_HOST must be an address or a host name, got '$BENCH_DB_HOST'" >&2; exit 2; }
  REMOTE_ENV+=("BENCH_DB_HOST=$BENCH_DB_HOST")
fi
for v in MAX_REQUESTS DB_POOL_SIZE DB_PING_FRESHNESS_MS BENCH_DB_PORT; do
  if [[ -n "${!v:-}" ]]; then
    [[ "${!v}" =~ ^[0-9]+$ ]] || { echo "error: $v must be a whole number" >&2; exit 2; }
    REMOTE_ENV+=("$v=${!v}")
  fi
done
REMOTE_ARGS=("$ENGINE" "$SCENARIO")
[[ -n "$WORKLOAD_ARG" ]] && REMOTE_ARGS+=("$WORKLOAD_ARG")
REMOTE_RUN="$REMOTE_ROOT/bench/scripts/run-bench.sh"

STARTED=0
stop_remote() {
  [[ "$STARTED" -eq 1 ]] || return 0
  STARTED=0
  log "client VM: --serve-stop"
  ssh "$SSH_TARGET" env "RUN_ID=$RUN_ID" "$REMOTE_RUN" --serve-stop "${REMOTE_ARGS[@]}" || log "WARNING: --serve-stop failed on the client VM: stop the engine there by hand"
}
# Still started on the way out, the run was cut short: the client VM is stopped, and nothing was copied from it.
leave() {
  [[ "$STARTED" -eq 1 ]] || return 0
  stop_remote
  log "this run was cut short: its files stay on the client VM, $REMOTE_ROOT/bench/results/$STEM-*"
}
# EXIT also runs when a stop signal ends the run; INT is sent again (see run-bench.sh).
trap leave EXIT
trap 'trap - INT; kill -s INT "$$"' INT

log "client VM: --serve-start $ENGINE $SCENARIO ${WORKLOAD_ARG} (RUN_ID=$RUN_ID, BENCH_BIND=$BIND)"
STARTED=1
ssh "$SSH_TARGET" env "${REMOTE_ENV[@]}" "$REMOTE_RUN" --serve-start "${REMOTE_ARGS[@]}"

log "recording the generator -> $RESULTS_DIR/$STEM-generator.json"
python3 -I "$SCRIPT_DIR/host-record.py" --out "$RESULTS_DIR/$STEM-generator.json" --run-id "$RUN_ID" \
  --umbrella "$(dirname "$BENCH_DIR")" --knob "ROLE=generator" --knob "TARGET=http://$BIND:$PORT" \
  --knob "K6_IMAGE=$K6_IMAGE" --knob "MEASURED_HOST=$SSH_TARGET" --knob "STEM=$STEM"

K6_ENV=(-e "TARGET=http://$BIND:$PORT" -e "HOST_HEADER=$ENGINE" -e "ENGINE=$ENGINE" -e "RUN_ID=$RUN_ID")
[[ "$SCENARIO" == constant ]] && K6_ENV+=(-e "WORKLOAD=$RESULT_WORKLOAD")
for v in RATES STEP_DURATION RATE DURATION VUS_STEPS; do
  if [[ -n "${!v:-}" ]]; then K6_ENV+=(-e "$v=${!v}"); log "k6 env passthrough: $v=${!v}"; fi
done

log "k6 on G -> http://$BIND:$PORT (Host: $ENGINE), scenario $SCENARIO_FILE"
K6_EXIT=0
docker run --rm --network host --user "$(id -u):$(id -g)" \
  -v "$BENCH_DIR/k6:/scripts:ro" -v "$RESULTS_DIR:/results" \
  "$K6_IMAGE" run "${K6_ENV[@]}" "/scripts/scenarios/$SCENARIO_FILE" || K6_EXIT=$?
[[ "$K6_EXIT" -eq 0 ]] || log "WARNING: k6 exited $K6_EXIT (threshold breach or abort) — the summary is still written"

stop_remote

log "copying the client VM's files for $STEM"
COPY_EXIT=0
rsync -a "$SSH_TARGET:$REMOTE_ROOT/bench/results/$STEM-host.json" \
  "$SSH_TARGET:$REMOTE_ROOT/bench/results/$STEM-mem.csv" \
  "$SSH_TARGET:$REMOTE_ROOT/bench/results/$STEM-end.json" "$RESULTS_DIR/" || COPY_EXIT=$?
if [[ "$COPY_EXIT" -ne 0 ]]; then
  log "WARNING: the copy failed ($COPY_EXIT): fetch $REMOTE_ROOT/bench/results/$STEM-* from the client VM before deleting it"
  exit 1
fi
log "done: $RESULTS_DIR/$STEM.json, -generator.json, -host.json, -mem.csv, -end.json (k6 exit $K6_EXIT)"
exit "$K6_EXIT"
