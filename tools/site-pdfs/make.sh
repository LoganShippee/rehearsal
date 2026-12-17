#!/usr/bin/env bash
# Remakes the website's free worksheet PDFs (site/downloads/*-worksheet.pdf) and their preview pictures
# (site/img/resources/) from the app's starter worksheets, printed exactly as the app prints them.
# Run it after changing a starter worksheet, a lesson or the worksheet printer, then check the PDFs and commit.
# Usage: tools/site-pdfs/make.sh [port]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${1:-8797}"
BUILD="$(mktemp -d)"
trap 'kill "${SERVER:-0}" 2>/dev/null || true; rm -rf "$BUILD"' EXIT

swiftc -O "$ROOT/tools/site-pdfs/make.swift" -o "$BUILD/make" -framework AppKit -framework WebKit -framework PDFKit

# Serve the repo on this computer only, so page.html can load the app's files from /web/.
python3 -m http.server "$PORT" --bind 127.0.0.1 -d "$ROOT" >/dev/null 2>&1 &
SERVER=$!
for _ in $(seq 1 50); do curl -sf "http://127.0.0.1:$PORT/tools/site-pdfs/page.html" >/dev/null && break; sleep 0.1; done

# OUT=<folder> puts everything there instead (to look them over before they replace the website's copies).
PDFS="${OUT:-$ROOT/site}/downloads" IMGS="${OUT:-$ROOT/site}/img/resources"
mkdir -p "$PDFS" "$IMGS"
# ONLY=key1,key2 makes just those starters (for checking a change).
"$BUILD/make" "http://127.0.0.1:$PORT/tools/site-pdfs/page.html${ONLY:+?only=$ONLY}" "$PDFS" "$IMGS"
# The list of what was made (titles, groups, pages, questions), for writing the website's cards.
cp "$BUILD/make.json" "${SITE_PDFS_LIST:-$BUILD/list.json}" 2>/dev/null || true
