#!/bin/bash
# Build the pinned homr-web with Rehearsal's clean-up steps (homr/) added. The original copy is left alone.
set -euo pipefail
if [[ $# != 2 ]]; then
  echo "Usage: $0 HOMR_WEB_CHECKOUT NEW_OUTPUT_DIRECTORY" >&2
  exit 2
fi

vendor=$(cd "$1" && pwd)
changes=$(cd "$(dirname "$0")/homr" && pwd)
revision=ff4ab9e3b1d415a702f7ec1aa6c81ac9ef2805ea
mkdir "$2"
output=$(cd "$2" && pwd)
git -C "$vendor" archive "$revision" | tar -x -C "$output"
patch -d "$output" -p1 --no-backup-if-mismatch < "$changes/homr-web.patch"
cp "$changes"/*.ts "$output/src/homr/"
ln -s "$vendor/node_modules" "$output/node_modules"
(cd "$output" && node --experimental-strip-types --no-warnings scripts/build.ts)
