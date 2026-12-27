#!/bin/bash
# Put the browser music reader (scan-runtime/, about 220 MB) into a copy of the website. Only the website gets it:
# the Mac and Windows apps never download it. It is built once for each version of this folder and kept outside Git.
#   add-runtime.sh SITE_DIRECTORY   add it to that copy
#   add-runtime.sh --build          only make sure it is built (release.sh does this before anything is published)
# SCAN_READER_PARTS: the folder with the pinned reader (vendor/) and its model files (models/).
set -euo pipefail
recipe=$(cd "$(dirname "$0")" && pwd)
parts=${SCAN_READER_PARTS:-$HOME/Rehearsal-Backups/browser-scan-test}
kept=${SCAN_READER_BUILDS:-$HOME/Rehearsal-Backups/scan-runtime}
[[ $# == 1 ]] || { echo "Usage: $0 SITE_DIRECTORY | --build" >&2; exit 2; }

version=$({ cd "$recipe" && shasum -a 256 build-runtime.sh build-homr.sh package.json package-lock.json *.js homr/*; [[ -d "$parts/models/ocr" ]] && shasum -a 256 "$parts"/models/ocr/*; } | shasum -a 256 | cut -c1-16)
built="$kept/$version"
if [[ ! -d "$built" ]]; then
  [[ -d "$parts/vendor/homr-web" && -d "$parts/models" ]] || { echo "The music reader's parts are missing from $parts" >&2; exit 1; }
  mkdir -p "$kept"
  half=$(mktemp -d "$kept/unfinished.XXXXXX")
  trap 'find "$half" -depth -delete 2>/dev/null || true' EXIT
  "$recipe/build-runtime.sh" "$parts" "$half/reader" >&2
  mv "$half/reader" "$built"
fi
[[ "$1" == --build ]] && { echo "Browser music reader ready: $built"; exit 0; }

site=$(cd "$1" && pwd)
[[ -f "$site/_headers" && ! -e "$site/scan-runtime" ]] || { echo "$site is not a fresh copy of the website" >&2; exit 1; }
cp -R "$built/scan-runtime" "$site/"
