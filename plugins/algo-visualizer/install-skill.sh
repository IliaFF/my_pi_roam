#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
target=${1:-"$HOME/.config/pi/skills/algo-visualizer"}
if [[ -L $target || -e $target ]]; then
  echo "Already exists: $target. Move the old skill aside before reinstalling." >&2
  exit 1
fi
mkdir -p "$(dirname "$target")"
stage=$(mktemp -d "$(dirname "$target")/.algo.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cp -R "$here/../../skills/algo-visualizer/." "$stage/"
cp "$here/pack.mjs" "$here/analysis.mjs" "$here/snapshot.mjs" "$stage/"
node "$stage/pack.mjs" "$stage/example" analysis.json > /dev/null
mv -T -- "$stage" "$target"
printf 'Installed: %s\n' "$target"
