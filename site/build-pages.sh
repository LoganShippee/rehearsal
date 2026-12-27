#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SITE="$ROOT/site"
OUT="$SITE/dist"

rm -rf "$OUT"
mkdir -p "$OUT"

# Copy marketing site static files (exclude build scripts, docs, and existing dist/)
for item in "$SITE"/*; do
  base="$(basename "$item")"
  case "$base" in
    dist|build-pages.sh|DEPLOY.md) continue ;;
    *) cp -R "$item" "$OUT/$base" ;;
  esac
done

# Local previews use file paths. Publish links directly to the canonical Pages URLs.
for page in "$OUT"/*.html; do
  sed -E 's|href="/?index\.html([#"?])|href="/\1|g; s|href="/?([a-z0-9-]+)\.html([#"?])|href="/\1\2|g' "$page" > "$page.tmp"
  mv "$page.tmp" "$page"
done

VERSION="$(tr -d '[:space:]' < "$ROOT/release/VERSION")"
echo "Built Cloudflare Pages bundle in site/dist (Rehearsal v$VERSION)"
