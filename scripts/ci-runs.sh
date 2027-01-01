#!/usr/bin/env bash
# =============================================================================
# scripts/ci-runs.sh — read-only: the GitHub Actions runs of each repository's
# current branch, matched against the local HEAD, so a run of an older push is
# never read as this one's. Run it after a push.
#
# Repositories: the umbrella, every submodule, and the submodules nested in a
# submodule (academy's labs, sandbox and docs); or the ones named, as paths from
# the umbrella ("." or "umbrella" for the umbrella itself). The GitHub
# repository comes from each one's `origin` URL. Needs an authenticated `gh`.
#
# --pushed reads the last pushed commit instead, for when newer local commits
# wait. --failures adds, for each failed run, its failed jobs and the most
# frequent error lines of their logs (class not found, undefined constant,
# ERRORS!, a Mago error, a failed Python test...).
#
# Usage:   scripts/ci-runs.sh [--pushed] [--failures] [<repo>...]
# Output:  repo, short head, PASS / FAIL / RUNNING / NONE (no run on this head
#          yet), then each workflow[event]=conclusion; a count at the end.
# Exit:    1 if a run on a head it read failed, 0 otherwise (RUNNING and NONE
#          included: read the count).
# =============================================================================
set -uo pipefail

REPO_ROOT="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
ESC=$(printf '\033')
ERROR_LINES='not found|Undefined (constant|method|function|property|variable)|does not exist|ERRORS!|FAILURES!|^Tests: [0-9]+|error\[[a-z-]+\]|Fatal error|Error: |^(FAIL|ERROR): |^##\[error\]'

command -v gh > /dev/null 2>&1 || { printf '✗ gh is not installed\n' >&2; exit 1; }
command -v jq > /dev/null 2>&1 || { printf '✗ jq is not installed\n' >&2; exit 1; }

failures=0
pushed=0
repos=()
for a in "$@"; do
  case "$a" in
    --failures) failures=1 ;;
    --pushed) pushed=1 ;;
    -*) printf '✗ unknown option: %s (use --pushed, --failures)\n' "$a" >&2; exit 1 ;;
    umbrella) repos+=(".") ;;
    *) repos+=("${a%/}") ;;
  esac
done

if [ "${#repos[@]}" -eq 0 ]; then
  repos+=(".")
  while IFS= read -r p; do
    repos+=("$p")
    [ -f "$REPO_ROOT/$p/.gitmodules" ] || continue
    while IFS= read -r nested; do
      repos+=("$p/$nested")
    done < <(git -C "$REPO_ROOT/$p" config --file .gitmodules --get-regexp '^submodule\..*\.path$' | awk '{print $2}')
  done < <("$REPO_ROOT/scripts/list-components.sh")
fi

slug_of() { # repository directory → owner/name, from its origin URL
  local url
  url=$(git -C "$1" remote get-url origin 2> /dev/null) || return 1
  url=${url%.git}
  case "$url" in
    git@github.com:*) printf '%s\n' "${url#git@github.com:}" ;;
    https://github.com/*) printf '%s\n' "${url#https://github.com/}" ;;
    ssh://git@github.com/*) printf '%s\n' "${url#ssh://git@github.com/}" ;;
    *) return 1 ;;
  esac
}

umbrella_branch=$(git -C "$REPO_ROOT" branch --show-current)
n_pass=0; n_fail=0; n_running=0; n_none=0
for r in "${repos[@]}"; do
  dir="$REPO_ROOT/$r"
  label=$r; [ "$r" = "." ] && label=umbrella
  if ! git -C "$dir" rev-parse --git-dir > /dev/null 2>&1; then
    printf '%-18s %s\n' "$label" "not a git repository"; n_none=$((n_none + 1)); continue
  fi
  slug=$(slug_of "$dir") || { printf '%-18s %s\n' "$label" "origin is not on GitHub"; n_none=$((n_none + 1)); continue; }
  head=$(git -C "$dir" rev-parse HEAD)
  branch=$(git -C "$dir" branch --show-current)
  [ -n "$branch" ] || { printf '%-18s %s  %s\n' "$label" "${head:0:7}" "detached HEAD"; n_none=$((n_none + 1)); continue; }
  note=""; [ "$branch" = "$umbrella_branch" ] || note=" (on $branch)"
  waiting=$(git -C "$dir" rev-list --count "refs/remotes/origin/$branch..HEAD" 2> /dev/null) || waiting=0
  if [ "$pushed" -eq 1 ]; then
    head=$(git -C "$dir" rev-parse --verify --quiet "refs/remotes/origin/$branch") \
      || { printf '%-18s %s%s\n' "$label" "never pushed" "$note"; n_none=$((n_none + 1)); continue; }
  fi

  if ! runs=$(gh run list -R "$slug" -b "$branch" -L 30 --json databaseId,headSha,status,conclusion,workflowName,event 2>&1); then
    printf '%-18s %s  %-7s gh: %s\n' "$label" "${head:0:7}" NONE "$(printf '%s' "$runs" | head -n 1 | cut -c1-120)"
    n_none=$((n_none + 1)); continue
  fi
  line=$(printf '%s' "$runs" | jq -r --arg h "$head" '
    [ .[] | select(.headSha == $h) ] as $m
    | if ($m | length) == 0 then "NONE\tno run on this head"
      else
        ($m | map(if .status != "completed" then "RUNNING"
                  elif (.conclusion | IN("success", "skipped", "neutral")) then "PASS"
                  else "FAIL" end)) as $v
        | (if ($v | index("FAIL")) then "FAIL" elif ($v | index("RUNNING")) then "RUNNING" else "PASS" end)
          + "\t"
          + ($m | map("\(.workflowName)[\(.event)]=\(if .status == "completed" then .conclusion else .status end)")
                | unique | join(" "))
      end')
  verdict=${line%%$'\t'*}
  detail=${line#*$'\t'}
  if [ "$verdict" = NONE ] && [ "$pushed" -eq 0 ] && [ "$waiting" -gt 0 ]; then
    detail="$waiting commit(s) not pushed: --pushed reads the last push"
  fi
  case "$verdict" in
    PASS) n_pass=$((n_pass + 1)) ;;
    FAIL) n_fail=$((n_fail + 1)) ;;
    RUNNING) n_running=$((n_running + 1)) ;;
    *) n_none=$((n_none + 1)) ;;
  esac
  printf '%-18s %s  %-7s %s%s\n' "$label" "${head:0:7}" "$verdict" "$detail" "$note"

  [ "$failures" -eq 1 ] && [ "$verdict" = FAIL ] || continue
  for id in $(printf '%s' "$runs" | jq -r --arg h "$head" '.[] | select(.headSha == $h and .status == "completed"
      and (.conclusion | IN("success", "skipped", "neutral") | not)) | .databaseId'); do
    jobs=$(gh run view "$id" -R "$slug" --json jobs -q '[.jobs[] | select(.conclusion == "failure") | .name] | join(", ")' 2> /dev/null)
    printf '    run %s, failed jobs: %s\n' "$id" "${jobs:-?}"
    gh run view "$id" -R "$slug" --log-failed 2> /dev/null \
      | sed "s/${ESC}\[[0-9;]*m//g" \
      | awk -F'\t' '{ m = $3; sub(/^[0-9T:.Z-]+ /, "", m); print m }' \
      | grep -E -- "$ERROR_LINES" | grep -v 'Process completed with exit code' | sort | uniq -c | sort -rn | head -n 6 | cut -c1-200 | sed 's/^/    /'
  done
done

printf '%d pass · %d fail · %d running · %d no run\n' "$n_pass" "$n_fail" "$n_running" "$n_none"
[ "$n_fail" -eq 0 ]
