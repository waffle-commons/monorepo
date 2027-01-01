#!/usr/bin/env bash
# =============================================================================
# scripts/sync-contracts.sh — the vendor skew fix for the foundation packages.
#
# A component can be mago-green yet PHPUnit-red because its vendored copy of
# waffle-commons/contracts or waffle-commons/utils (under
# <comp>/vendor/waffle-commons/<package>) lags the fresh <package>/src in the
# monorepo: during a release train a component's lock pins the released
# `dev-main` of both, which lacks what the pre-release branches added. This
# mirrors contracts/src/ and utils/src/ into each consumer's vendored copy so the
# runtime sees the same classes the analyzer does. A package a component does
# not vendor is skipped (run 'composer update waffle-commons/<package>' after
# adding the requirement first).
#
# The 'workspace' app vendors both via SYMLINKS (always fresh) and is skipped;
# any symlinked copy is. A package is never mirrored into itself.
#
# Usage:   scripts/sync-contracts.sh [component|--all]
#          (no arg ⇒ --all)
# Exit:    0 on success, 1 on error.
# =============================================================================
set -uo pipefail

REPO_ROOT="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -t 1 ]; then
  C_RED=$'\033[0;31m'; C_GRN=$'\033[0;32m'; C_YEL=$'\033[0;33m'
  C_CYA=$'\033[0;36m'; C_DIM=$'\033[2m'; C_RST=$'\033[0m'
else
  C_RED=""; C_GRN=""; C_YEL=""; C_CYA=""; C_DIM=""; C_RST=""
fi
info() { printf '%s→ %s%s\n' "$C_CYA" "$*" "$C_RST"; }
ok()   { printf '%s✓ %s%s\n' "$C_GRN" "$*" "$C_RST"; }
warn() { printf '%s! %s%s\n' "$C_YEL" "$*" "$C_RST" >&2; }
die()  { printf '%s✗ %s%s\n' "$C_RED" "$*" "$C_RST" >&2; exit 1; }

# The foundation packages, mirrored in this order.
PACKAGES="contracts utils"
for pkg in $PACKAGES; do
  [ -d "$REPO_ROOT/$pkg/src" ] || die "$pkg/src not found (is the '$pkg' submodule checked out?)"
done

TARGET="${1:---all}"

# Mirror one package's src into one component's vendored copy.
_sync_package() {
  local comp="$1" pkg="$2"
  [ "$comp" = "$pkg" ] && return 0     # the source itself

  local dest_parent="$REPO_ROOT/$comp/vendor/waffle-commons/$pkg"
  if [ -L "$dest_parent" ]; then
    info "skip $comp: $pkg is symlinked (already fresh)"; return 0
  fi
  if [ ! -d "$dest_parent" ]; then
    printf '%s  %s: no vendored %s (not a dependency, or run composer install)%s\n' "$C_DIM" "$comp" "$pkg" "$C_RST"
    return 0
  fi

  mkdir -p "$dest_parent/src"
  rsync -a --delete "$REPO_ROOT/$pkg/src/" "$dest_parent/src/"
  ok "synced $pkg/src → $comp/vendor/waffle-commons/$pkg/src"
}

_sync_one() {
  local comp="$1"
  if [ ! -d "$REPO_ROOT/$comp" ]; then
    warn "skip $comp (directory missing)"; return 0
  fi
  local pkg
  for pkg in $PACKAGES; do
    _sync_package "$comp" "$pkg"
  done
}

command -v rsync >/dev/null 2>&1 || die "rsync not found on host"

if [ "$TARGET" = "--all" ]; then
  info "syncing fresh contracts/src and utils/src into every consumer's vendored copy…"
  while IFS= read -r comp; do
    _sync_one "$comp"
  done < <("$REPO_ROOT/scripts/list-components.sh")
  ok "sync-contracts complete (--all)"
else
  if ! "$REPO_ROOT/scripts/list-components.sh" | grep -qx "$TARGET"; then
    die "unknown component: '$TARGET' (see: scripts/list-components.sh, or use --all)"
  fi
  _sync_one "$TARGET"
fi
exit 0
