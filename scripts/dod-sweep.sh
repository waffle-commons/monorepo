#!/usr/bin/env bash
# =============================================================================
# scripts/dod-sweep.sh — the Definition of Done over several components, one
# after another (one waffle-dev container, so never in parallel).
#
# Each component runs scripts/dod.sh. Its full output goes to
# tmp/dod-sweep/<run>/<component>.log (git-ignored); stdout gets one verdict
# line per component, then the count and the log folder. With no component,
# every gateable one: the check:all rule (a composer "mago" script,
# component-template excluded). academy has no gate at its root: its
# repositories take the sweep by their path (academy/sandbox), as dod.sh names
# them, except the labs, which their answer key gates (see dod.sh).
#
# Use it before a push or after a change that touches several components; the
# DoD of one component stays `wfl dod <comp>`.
#
# Usage:   scripts/dod-sweep.sh [<component>...] [--compare-audit]
# Exit:    0 if every component passes, 1 otherwise.
# =============================================================================
set -uo pipefail

REPO_ROOT="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -t 1 ]; then
  C_RED=$'\033[0;31m'; C_GRN=$'\033[0;32m'; C_RST=$'\033[0m'
else
  C_RED=""; C_GRN=""; C_RST=""
fi
ESC=$(printf '\033')

comps=()
audit=""
for a in "$@"; do
  case "$a" in
    --compare-audit) audit="--compare-audit" ;;
    -*) printf '✗ unknown option: %s (use --compare-audit)\n' "$a" >&2; exit 1 ;;
    *) comps+=("$a") ;;
  esac
done

if [ "${#comps[@]}" -eq 0 ]; then
  gateable() { [ -f "$REPO_ROOT/$1/composer.json" ] && grep -q '"mago"' "$REPO_ROOT/$1/composer.json"; }
  while IFS= read -r p; do
    case "$p" in component-template) continue ;; esac
    if [ "$p" = academy ]; then
      for d in "$REPO_ROOT"/academy/*/; do
        n="academy/$(basename -- "$d")"
        [ "$n" != academy/labs ] && gateable "$n" && comps+=("$n")
      done
      continue
    fi
    gateable "$p" && comps+=("$p")
  done < <("$REPO_ROOT/scripts/list-components.sh")
fi
[ "${#comps[@]}" -gt 0 ] || { printf '✗ no gateable component found\n' >&2; exit 1; }

run_dir="$REPO_ROOT/tmp/dod-sweep/$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$run_dir"

passed=0
failed=""
for c in "${comps[@]}"; do
  log="$run_dir/$c.log"
  mkdir -p "$(dirname -- "$log")"
  t0=$(date +%s)
  if [ -n "$audit" ]; then
    "$REPO_ROOT/scripts/dod.sh" "$c" "$audit" > "$log" 2>&1
  else
    "$REPO_ROOT/scripts/dod.sh" "$c" > "$log" 2>&1
  fi
  ec=$?
  verdict=$(sed "s/${ESC}\[[0-9;]*m//g" "$log" | grep -v '^[[:space:]]*$' | tail -n 1 | cut -c1-140)
  if [ "$ec" -eq 0 ]; then
    passed=$((passed + 1)); mark="${C_GRN}PASS${C_RST}"
  else
    failed="$failed $c"; mark="${C_RED}FAIL${C_RST}"
  fi
  printf '%-18s %s %4ss  %s\n' "$c" "$mark" "$(( $(date +%s) - t0 ))" "$verdict"
done

printf '%d/%d PASS · logs: %s\n' "$passed" "${#comps[@]}" "${run_dir#"$REPO_ROOT"/}"
if [ -n "$failed" ]; then
  printf 'failed:%s\n' "$failed"
  exit 1
fi
