#!/usr/bin/env bash
# bench/scripts/workspace-image.sh — the workspace production image, from the committed code only (plan 4.2).
#
#   workspace-image.sh <new folder> [tag]
#
#   1. exports the workspace and the framework packages its committed composer.json names as path repositories, at
#      the commits the umbrella's HEAD records (clean-export.py): never the working tree, never academy, which is
#      private and no image needs;
#   2. builds workspace/docker/prod/Dockerfile from that export, with both commits as labels;
#   3. refuses an image that carries a forbidden path, and records its id and digests in <folder>/image-check.json.
#
# <folder> must not exist and lives outside the umbrella. Keep its umbrella/EXPORT-MANIFEST.json and
# image-check.json with the results of the run. Commit first: a change that is not committed is not in the image.
# On a VM, check the submodules out before (bench/VM-SETUP.md): the export reads their commits.
set -euo pipefail

UMBRELLA="${WAFFLE_UMBRELLA:-$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)}"
OUT="${1:?usage: workspace-image.sh <new folder> [tag]}"
TAG="${2:-waffle-workspace:prod}"
TOOL="$UMBRELLA/bench/scripts/clean-export.py"

umbrella_sha="$(git -C "$UMBRELLA" rev-parse HEAD)"
workspace_sha="$(git -C "$UMBRELLA" rev-parse HEAD:workspace)"
if [ "$(git -C "$UMBRELLA/workspace" rev-parse HEAD)" != "$workspace_sha" ]; then
  echo "warning: the workspace is not at the commit the umbrella records; the image takes the recorded one" >&2
fi

names="$(git -C "$UMBRELLA/workspace" show "$workspace_sha:composer.json" | python3 -I -c '
import json, sys
repositories = json.load(sys.stdin).get("repositories", [])
print(" ".join(sorted(r["url"].rstrip("/").rsplit("/", 1)[-1] for r in repositories if r.get("type") == "path")))
')"
packages=(--only workspace)
for name in $names; do
  packages+=(--only "$name")
done

mkdir "$OUT"
OUT="$(cd -P -- "$OUT" && pwd)"
"$TOOL" export --out "$OUT/umbrella" --umbrella "$UMBRELLA" "${packages[@]}"

docker build -f "$OUT/umbrella/workspace/docker/prod/Dockerfile" \
  --label "io.waffle-commons.umbrella=$umbrella_sha" --label "org.opencontainers.image.revision=$workspace_sha" \
  -t "$TAG" "$OUT/umbrella"
"$TOOL" check-image "$TAG" --record "$OUT/image-check.json"
