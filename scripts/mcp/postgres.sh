#!/usr/bin/env bash
# =============================================================================
# scripts/mcp/postgres.sh — stdio launcher for the PostgreSQL MCP server.
#
# Target: the workspace dev database (waffle-postgres, host port 5432).
# Override the DSN with WAFFLE_PG_DSN.
#
# The code that runs is pinned, not only its version: scripts/mcp/postgres/
# holds a package.json and the package-lock.json of the whole tree (114
# packages, each with its sha512 integrity), installed with
# `npm ci --ignore-scripts`. npm refuses a tarball whose hash differs, nothing
# re-resolves a caret range, and no install script runs on the host. The tree
# is installed once per lockfile (a stamp holds its hash) into a launcher-owned
# folder; a changed lockfile reinstalls it.
#
# To update: in a scratch folder, `npm install --package-lock-only
# --ignore-scripts @henkey/postgres-mcp-server@<version>`, review the diff of
# the lockfile, copy it here and set the version in package.json.
#
# stdout is the MCP channel — nothing but the server may write to it.
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIN="$HERE/postgres"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/waffle-commons"

# A launcher-owned npm cache: ~/.npm can hold root-owned files after a
# `sudo npm …`, and then every npm call dies with EACCES before the MCP handshake.
export npm_config_cache="${WAFFLE_MCP_NPM_CACHE:-$CACHE_ROOT/mcp-npm}"
export npm_config_update_notifier=false

TREE="$CACHE_ROOT/mcp-postgres"
LOCK_HASH="$(shasum -a 256 "$PIN/package-lock.json" | cut -d' ' -f1)"
ENTRY="$TREE/node_modules/@henkey/postgres-mcp-server/build/index.js"

if [[ ! -f "$ENTRY" || "$(cat "$TREE/.lock-sha256" 2>/dev/null || true)" != "$LOCK_HASH" ]]; then
  mkdir -p "$TREE"
  cp "$PIN/package.json" "$PIN/package-lock.json" "$TREE/"
  # npm ci: exactly the lockfile, every integrity checked; its output goes to stderr, never the MCP channel.
  npm ci --ignore-scripts --no-audit --no-fund --prefix "$TREE" >&2
  printf '%s\n' "$LOCK_HASH" > "$TREE/.lock-sha256"
fi

exec node "$ENTRY" \
  --connection-string "${WAFFLE_PG_DSN:-postgresql://waffle:waffle@localhost:5432/waffle}"
