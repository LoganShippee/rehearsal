#!/bin/bash
# Make a trial copy of the website with browser scanning switched on.
set -euo pipefail
if [[ $# != 2 ]]; then
  echo "Usage: $0 WEB_DIRECTORY NEW_OUTPUT_DIRECTORY" >&2
  exit 2
fi
mkdir "$2"
output=$(cd "$2" && pwd)
cp -R "$1/." "$output/"
python3 - "$output/dock.js" <<'PY'
import pathlib
import sys

dock = pathlib.Path(sys.argv[1])
source = dock.read_text()
off = 'const BROWSER_SCAN_ENABLED = false;'
on = 'const BROWSER_SCAN_ENABLED = true;'
if source.count(off) + source.count(on) != 1:
    raise SystemExit('Browser Scan & Fix switch missing from dock.js')
dock.write_text(source.replace(off, on))
PY
"$(dirname "$0")/add-runtime.sh" "$output"
printf 'Trial copy with browser scanning on: %s\n' "$output"
