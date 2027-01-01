#!/usr/bin/env bash
# bench/scripts/run-pairs.sh — two engines measured in turn from another machine, unattended (run b, D14).
#
#   usage: run-pairs.sh <ssh-target> <bind-address> <remote-umbrella> [<engine> <engine>]     default: engine-a engine-d
#
# The first three arguments are run-remote.sh's. A smoke run of each engine comes first and stops everything when it
# fails. Then each round measures both engines on every workload, in one order, and the next round in the other: what
# drifts on the machine weighs on both. A constant-load series takes 12 minutes with the default rates and steps, so
# three rounds of three workloads take about 3 h 40.
#
# Env: RUN_ID    names the whole sequence (default: its UTC start). Its series are <RUN_ID>-r1, -r2…
#      ROUNDS    default 3; WORKLOADS default "dbread dbwrite json"
#      RATES, STEP_DURATION, MAX_REQUESTS, DB_POOL_SIZE, BENCH_DB_HOST and BENCH_DB_PORT go to run-remote.sh as they are.
#
# To resume after a break, run the same command with the same RUN_ID: a series that ended is left alone, one that broke
# keeps its files and is measured again as -try2. One failed series never stops the others; the exit code says so. At
# the end, results/REPORT.md (report.sh) compares the two engines round by round.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RESULTS_DIR="$(dirname "$SCRIPT_DIR")/results"

[[ $# -eq 3 || $# -eq 5 ]] || { echo "usage: $0 <ssh-target> <bind-address> <remote-umbrella> [<engine> <engine>]" >&2; exit 2; }
TARGET=("$1" "$2" "$3")
FIRST="${4:-engine-a}"
SECOND="${5:-engine-d}"
RUN_ID="${RUN_ID:-$(date -u '+%Y%m%dT%H%M%SZ')}"
ROUNDS="${ROUNDS:-3}"
WORKLOADS="${WORKLOADS:-dbread dbwrite json}"
[[ "$ROUNDS" =~ ^[1-9][0-9]*$ ]] || { echo "error: ROUNDS must be a whole number, got '$ROUNDS'" >&2; exit 2; }

mkdir -p "$RESULTS_DIR"
LOG="$RESULTS_DIR/pairs-$RUN_ID.log"
SUMMARY="$RESULTS_DIR/pairs-$RUN_ID.summary"
FAILED=0
say() { echo "$*" | tee -a "$SUMMARY"; }

# measure <engine> <scenario> <workload or ''> <the workload in the series' name> <series>: 0 when the series ended.
measure() {
  local engine="$1" scenario="$2" workload="$3" named="$4" series="$5" name="$5" attempt=1 start code=0
  while [[ -e "$RESULTS_DIR/$engine-$scenario-$named-$name-generator.json" ]]; do
    if [[ -s "$RESULTS_DIR/$engine-$scenario-$named-$name.json" && -s "$RESULTS_DIR/$engine-$scenario-$named-$name-end.json" ]]; then
      say "$(printf '%-10s %-8s %-28s already measured' "$engine" "$named" "$name")"
      return 0
    fi
    attempt=$((attempt + 1))
    name="$series-try$attempt"
  done
  start="$(date -u '+%H:%M:%S')"
  echo "===== $engine $named $name, $start UTC" >>"$LOG"
  RUN_ID="$name" "$SCRIPT_DIR/run-remote.sh" "${TARGET[@]}" "$engine" "$scenario" ${workload:+"$workload"} >>"$LOG" 2>&1 || code=$?
  say "$(printf '%-10s %-8s %-28s %s → %s UTC  exit %d' "$engine" "$named" "$name" "$start" "$(date -u '+%H:%M:%S')" "$code")"
  # 99: k6 crossed a threshold; the series is complete, and its figures say how.
  [[ "$code" -eq 0 || "$code" -eq 99 ]]
}

say "pairs $RUN_ID: $FIRST and $SECOND, $ROUNDS round(s) of: $WORKLOADS${BENCH_DB_HOST:+; PostgreSQL on its own machine}; log $LOG"
for engine in "$FIRST" "$SECOND"; do
  measure "$engine" smoke '' all "$RUN_ID-smoke" || { say "stopped: $engine fails its smoke run, see $LOG"; exit 1; }
done
for ((round = 1; round <= ROUNDS; round++)); do
  order=("$FIRST" "$SECOND")
  ((round % 2)) || order=("$SECOND" "$FIRST")
  for workload in $WORKLOADS; do
    for engine in "${order[@]}"; do
      measure "$engine" constant "$workload" "$workload" "$RUN_ID-r$round" || FAILED=1
    done
  done
done
"$SCRIPT_DIR/report.sh" "$RESULTS_DIR" >/dev/null
say "done: $RESULTS_DIR/REPORT.md$([[ "$FAILED" -eq 0 ]] || echo '; at least one series failed, run the same command again')"
exit "$FAILED"
