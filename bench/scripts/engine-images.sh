#!/usr/bin/env bash
# bench/scripts/engine-images.sh — the tri-engine rig's images for a measured run, from committed code (run b, D14).
#
#   engine-images.sh <new folder> [engine-a|engine-b|engine-c|engine-d]...      default: engine-a engine-d, run b's pair
#
#   1. exports the skeleton and the framework packages its committed composer.json requires, at the commits the
#      umbrella's HEAD records (clean-export.py): never the working tree, never a released package;
#   2. for a Symfony engine, adds the app scripts/bootstrap-symfony.sh generated (gitignored: run it first, it needs
#      waffle-dev, which is why these images are built at home and sent to the measured machine);
#   3. builds each image under the name docker-compose.bench.yml gives it, with both commits as labels;
#   4. refuses an image that carries a forbidden path, and records it in <folder>/<engine>-image.json. A Symfony app
#      reads its .env files at boot: those three, which hold the rig's public fixtures, are accepted by name.
#
# <folder> must not exist and lives outside the umbrella. <folder>/umbrella is what scripts/run-remote.sh takes as its
# remote umbrella: send it, and the images, to the measured machine (bench/VM-SETUP.md). Commit first: a change that is
# not committed is not in the images.
set -euo pipefail

UMBRELLA="${WAFFLE_UMBRELLA:-$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)}"
OUT="${1:?usage: engine-images.sh <new folder> [engine-a|engine-b|engine-c|engine-d]...}"
shift
TOOL="$UMBRELLA/bench/scripts/clean-export.py"
[ $# -gt 0 ] || set -- engine-a engine-d

for engine in "$@"; do
  case "$engine" in
    engine-a) app='' ;;
    engine-b|engine-c) app=symfony-app ;;
    engine-d) app=symfony-app-secured ;;
    *) echo "error: unknown engine '$engine' (engine-a, engine-b, engine-c or engine-d)" >&2; exit 2 ;;
  esac
  if [ -n "$app" ] && [ ! -f "$UMBRELLA/bench/engines/$app/composer.lock" ]; then
    echo "error: $engine needs bench/engines/$app: run bench/scripts/bootstrap-symfony.sh first" >&2
    exit 1
  fi
done

umbrella_sha="$(git -C "$UMBRELLA" rev-parse HEAD)"
skeleton_sha="$(git -C "$UMBRELLA" rev-parse HEAD:skeleton)"
if [ "$(git -C "$UMBRELLA/skeleton" rev-parse HEAD)" != "$skeleton_sha" ]; then
  echo "warning: the skeleton is not at the commit the umbrella records; the image takes the recorded one" >&2
fi

names="$(git -C "$UMBRELLA/skeleton" show "$skeleton_sha:composer.json" | python3 -I -c '
import json, sys
print(" ".join(sorted(n.split("/", 1)[1] for n in json.load(sys.stdin)["require"] if n.startswith("waffle-commons/"))))
')"
packages=(--only skeleton)
for name in $names; do
  packages+=(--only "$name")
done

mkdir "$OUT"
OUT="$(cd -P -- "$OUT" && pwd)"
"$TOOL" export --out "$OUT/umbrella" --umbrella "$UMBRELLA" "${packages[@]}"
BENCH="$OUT/umbrella/bench"

build() { # build <engine> <docker build arguments>...
  local engine="$1"
  shift
  docker build --label "io.waffle-commons.umbrella=$umbrella_sha" -t "waffle-bench-$engine" "$@"
}

check() { # check <engine> [check-image arguments]...
  local engine="$1"
  shift
  "$TOOL" check-image "waffle-bench-$engine" --record "$OUT/$engine-image.json" "$@"
}

symfony() { # symfony <engine> <generated app> <Dockerfile>: the app travels without what its image makes again
  mkdir -p "$BENCH/engines/$2"
  rsync -a --exclude /var/ --exclude /.git/ "$UMBRELLA/bench/engines/$2/" "$BENCH/engines/$2/"
  build "$1" --build-arg "APP_DIR=engines/$2" -f "$BENCH/engines/$3/Dockerfile" "$BENCH"
  check "$1" --allow /app/.env --allow /app/.env.dev --allow /app/.env.prod
}

for engine in "$@"; do
  case "$engine" in
    engine-a)
      build engine-a --label "org.opencontainers.image.revision=$skeleton_sha" --target engine \
        -f "$BENCH/engines/waffle/Dockerfile" "$OUT/umbrella"
      check engine-a ;;
    engine-b) symfony engine-b symfony-app symfony-fpm ;;
    engine-c) symfony engine-c symfony-app symfony-worker ;;
    engine-d) symfony engine-d symfony-app-secured symfony-worker ;;
  esac
done
