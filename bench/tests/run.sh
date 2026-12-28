#!/usr/bin/env bash
# bench/tests/run.sh — the measurement tools' own tests (`wfl bench:test`; umbrella-ci runs it on every change).
#
#   run.sh [module…]      every test_*.py by default, or the named ones: soak, spk01, run_bench…
#   JOBS=n run.sh         n test classes at a time (default 4)
#
# One process per test class, one line each; a failed one prints its output. Standard-library Python, git, bash and
# rsync; no Docker, no network. The skeleton must be checked out: the rig's configuration is compared with its own.
set -uo pipefail

TESTS="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [ "${1:-}" = '--one' ]; then
  module="${2%%.*}" class="${2#*.}"
  if output="$(python3 "$TESTS/$module.py" "$class" 2>&1)"; then
    printf 'ok    %-46s %s\n' "$2" "$(grep -E '^Ran [0-9]+ test' <<< "$output")"
    exit 0
  fi
  printf 'FAIL  %s\n%s\n' "$2" "$output"
  exit 1
fi

files=()
for name in "$@"; do
  file="$TESTS/test_${name#test_}.py"
  [ -f "$file" ] || { echo "run.sh: no bench/tests/${file##*/}" >&2; exit 64; }
  files+=("$file")
done
[ "$#" -gt 0 ] || files=("$TESTS"/test_*.py)

# test_soak.py:class AlertsTest(unittest.TestCase) → test_soak.AlertsTest
grep -HoE '^class [A-Za-z0-9_]+\([^)]*TestCase\)' "${files[@]}" \
  | sed -E 's#^.*/(test_[a-z0-9_]+)\.py:class ([A-Za-z0-9_]+).*$#\1.\2#' \
  | xargs -n 1 -P "${JOBS:-4}" "$TESTS/run.sh" --one || { echo 'bench/tests: failed' >&2; exit 1; }
