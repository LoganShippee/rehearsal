#!/bin/zsh
# Publishes a new version of Rehearsal on GitHub. Everyone's copy picks it up by itself.
#
#   ./release.sh "What changed"            1.0.3 → 1.0.4
#   ./release.sh --minor "What changed"    1.0.3 → 1.1.0
#   ./release.sh --major "What changed"    1.0.3 → 2.0.0
#   ./release.sh --rollback                put the previous release back on the web and make it "Latest"
#
# What it does: refuses to start with uncommitted changes, runs the tests, raises the version, commits
# only the version files, builds, zips the app and
# the web/ folder, writes latest.json (signed with your release key) and uploads them as a GitHub
# release. If anything in native/, build.sh or the Mac icon changed since the last release, the "native" number goes
# up too, and users get "Install and reopen" instead of a quiet web update.
set -e
cd "$(dirname "$0")"
die() { print -u2 "release: $1"; exit 1; }
export PATH="$HOME/.local/bin:$PATH"            # where the GitHub CLI and node (for wrangler) are installed
WRANGLER=tools/hw-worker/node_modules/wrangler/bin/wrangler.js
LIVE_WEB=https://app.rehearsalmusic.com

KEY="$HOME/.rehearsal/release-key"
REPO=""; source release/config
[[ -n "$REPO" ]] || die "set REPO=\"owner/name\" in release/config first"
command -v gh >/dev/null || die "the GitHub CLI (gh) isn't installed"
gh auth status >/dev/null 2>&1 || die "sign in to GitHub first: gh auth login"
if [[ ! -f "$KEY" ]]; then                         # restore it from the Keychain backup if the file is gone
  K=$(security find-generic-password -s "Rehearsal release key" -w 2>/dev/null || true)
  [[ -n "$K" ]] || die "no release key at $KEY or in the Keychain (restore it from your backup; without it, updates can't be signed)"
  mkdir -p "${KEY:h}" && (umask 077; print -r -- "$K" > "$KEY") && echo "Restored the release key from the Keychain."
fi
git rev-parse --git-dir >/dev/null 2>&1 || die "not a git repository"
# The web version is served from Cloudflare Pages, so a release that can't reach it would leave the
# website behind the apps. Check before anything is tagged or pushed.
[[ -f "$WRANGLER" ]] || die "wrangler isn't installed (cd tools/hw-worker && npm install)"
command -v node >/dev/null || die "node isn't on PATH (expected in ~/.local/bin)"
mkdir -p build
[[ -x build/rehearsal-sign && build/rehearsal-sign -nt tools/rehearsal-sign.swift ]] || swiftc -O tools/rehearsal-sign.swift -o build/rehearsal-sign 2>/dev/null

# Publish a folder as the web version: GitHub Pages (branch gh-pages) and Cloudflare Pages
# (app.rehearsalmusic.com). Then wait until the live site really reports that version.
publish_web() {   # folder version
  local dir=$1 ver=$2
  touch "$dir/.nojekyll"
  ( cd "$dir" && rm -rf .git && git init -q -b gh-pages && git add -A \
    && git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" commit -q -m "Rehearsal $ver (web)" \
    && git push -q -f "https://github.com/$REPO.git" gh-pages ) || WEB_PROBLEMS+=("GitHub Pages push failed")
  gh api "repos/$REPO/pages" >/dev/null 2>&1 || gh api -X POST "repos/$REPO/pages" -f "source[branch]=gh-pages" -f "source[path]=/" >/dev/null 2>&1 || true   # 409 = already on
  local log=build/pages-deploy.log ok=""
  for try in 1 2; do
    node "$WRANGLER" pages deploy "$dir" --project-name=rehearsal-app --branch=main >"$log" 2>&1 && { ok=1; break; }
    sleep 5
  done
  if [[ -z "$ok" ]]; then
    WEB_PROBLEMS+=("Cloudflare Pages deploy failed (see $log; retry: node $WRANGLER pages deploy $dir --project-name=rehearsal-app --branch=main)")
    return
  fi
  local live=""
  echo "Checking $LIVE_WEB/version.json…"
  for _ in {1..24}; do
    live=$(curl -fsS "$LIVE_WEB/version.json?t=$RANDOM$RANDOM" 2>/dev/null | /usr/bin/python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])' 2>/dev/null || true)
    [[ "$live" == "$ver" ]] && { echo "Live web version is $ver."; return; }
    sleep 5
  done
  WEB_PROBLEMS+=("$LIVE_WEB still reports version '${live:-unreachable}' instead of $ver after 2 minutes")
}
WEB_PROBLEMS=()
report_web_problems() {
  (( ${#WEB_PROBLEMS} )) || return 0
  print -u2 ""; print -u2 "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  print -u2 "!! The web version did NOT publish cleanly:"
  for p in "${WEB_PROBLEMS[@]}"; do print -u2 "!!  - $p"; done
  print -u2 "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  exit 1
}

# --rollback: no build. Takes the release before the current "Latest" one, checks its signed
# latest.json and web.zip, publishes that web folder again and marks that release "Latest" so new
# downloads and not-yet-updated apps get it. Apps that already installed the bad version stay on it
# (they never move to a lower version): ship a fixed release to reach them.
if [[ "$1" == "--rollback" ]]; then
  CUR=$(gh release list --repo "$REPO" --limit 20 --json tagName,isLatest --jq '.[] | select(.isLatest) | .tagName')
  PREV=$(gh release list --repo "$REPO" --limit 20 --json tagName,isLatest,isDraft,isPrerelease \
    --jq '[.[] | select((.isDraft or .isPrerelease) | not)] | map(.tagName) | .[]' | awk -v cur="$CUR" 'seen { print; exit } $0 == cur { seen = 1 }')
  # (the newest release older than the current Latest, so a second rollback steps back again instead of
  # picking the bad release that is now just "newer")
  [[ -n "$CUR" && -n "$PREV" ]] || die "couldn't find the current and previous releases"
  if [[ "$2" != "--yes" ]]; then
    read -q "?Roll back from $CUR to $PREV? [y/N] " || { echo; die "cancelled"; }; echo
  fi
  RB=build/rollback; rm -rf "$RB"; mkdir -p "$RB/web"
  gh release download "$PREV" --repo "$REPO" -p latest.json -p latest.json.sig -p web.zip -D "$RB"
  build/rehearsal-sign verify "$(cat release/public-key.txt)" "$RB/latest.json" "$RB/latest.json.sig" || die "$PREV's latest.json signature doesn't check out"
  WANT=$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["web"]["sha256"])' "$RB/latest.json")
  [[ "$(shasum -a 256 "$RB/web.zip" | cut -d' ' -f1)" == "$WANT" ]] || die "$PREV's web.zip doesn't match its signed checksum"
  ditto -x -k "$RB/web.zip" "$RB/unzipped"
  cp -R "$RB/unzipped/web/." "$RB/web/"
  publish_web "$RB/web" "${PREV#v}"
  gh release edit "$PREV" --repo "$REPO" --latest >/dev/null || die "couldn't mark $PREV as Latest"
  echo "Rolled back: $PREV is Latest again and its web folder is live. $CUR is still on GitHub (not deleted)."
  echo "Apps that already updated to $CUR stay on it until a newer release ships."
  report_web_problems
  exit 0
fi

# Everything in the release commit must be something you meant to ship: a half-finished file
# (yours or another assistant's) would otherwise go out to every teacher.
[[ -z "$(git status --porcelain)" ]] || die "there are uncommitted changes (commit or set them aside first):
$(git status --short)"

bump=patch
case "$1" in --minor) bump=minor; shift;; --major) bump=major; shift;; esac
NOTES="$1"

tests/run.sh >/dev/null || die "the grader tests failed (run tests/run.sh to see why)"

OLD=$(cat release/VERSION); NATIVE=$(cat release/NATIVE); NATIVE_WIN=$(cat release/NATIVE_WIN 2>/dev/null || echo 1)
if git rev-parse -q --verify "refs/tags/v$OLD" >/dev/null; then
  IFS=. read -r MA MI PA <<< "$OLD"
  case $bump in major) NEW="$((MA + 1)).0.0";; minor) NEW="$MA.$((MI + 1)).0";; *) NEW="$MA.$MI.$((PA + 1))";; esac
  # the app shell changed since the last release → users need the whole app, not just web files
  # (the Mac icon lives inside the app too)
  git diff --quiet "v$OLD" -- native build.sh icon/AppIcon.icns || NATIVE=$((NATIVE + 1))
  git diff --quiet "v$OLD" -- windows web/favicon.ico || NATIVE_WIN=$((NATIVE_WIN + 1))
  [[ -n "$NOTES" ]] || NOTES=$(git log --format='- %s' "v$OLD"..HEAD | grep -v '^- Release v' || true)
else
  NEW="$OLD"                                     # the very first release
fi
[[ -n "$NOTES" ]] || NOTES="Rehearsal $NEW"
echo "Releasing Rehearsal $NEW (native $NATIVE, win $NATIVE_WIN) to $REPO"

echo "$NEW" > release/VERSION; echo "$NATIVE" > release/NATIVE; echo "$NATIVE_WIN" > release/NATIVE_WIN
git add release/VERSION release/NATIVE release/NATIVE_WIN
git commit -q -m "Release v$NEW" -m "$NOTES" || true
git tag "v$NEW"
git push -q origin HEAD --tags

./build.sh
OUT=build/release; rm -rf "$OUT"; mkdir -p "$OUT"
ditto -c -k --keepParent "build/Rehearsal.app" "$OUT/Rehearsal.zip"
ditto -c -k --keepParent "build/Rehearsal.app/Contents/Resources/web" "$OUT/web.zip"

HEAD_SHA=$(git rev-parse HEAD)
RUN_ID=""
echo "Waiting for Windows build (commit ${HEAD_SHA:0:7})…"
for _ in {1..30}; do
  RUN_ID=$(gh run list --repo "$REPO" --workflow build-windows.yml --commit "$HEAD_SHA" --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)
  [[ -n "$RUN_ID" ]] && break
  sleep 2
done
[[ -n "$RUN_ID" ]] || die "Windows build workflow run not found for commit $HEAD_SHA"
gh run watch "$RUN_ID" --repo "$REPO" --exit-status || die "Windows build failed (see GitHub Actions)"
rm -rf "$OUT/win"
gh run download "$RUN_ID" --repo "$REPO" -n "Rehearsal-Windows-$NEW" -D "$OUT/win"
mv "$OUT/win/Rehearsal-Windows.zip" "$OUT/Rehearsal-Windows.zip"
mv "$OUT/win/Rehearsal-Setup.exe" "$OUT/Rehearsal-Setup.exe"
rm -rf "$OUT/win"

URL="https://github.com/$REPO/releases/download/v$NEW"
APPSHA=$(shasum -a 256 "$OUT/Rehearsal.zip" | cut -d' ' -f1)
WINSHA=$(shasum -a 256 "$OUT/Rehearsal-Windows.zip" | cut -d' ' -f1)
WEBSHA=$(shasum -a 256 "$OUT/web.zip" | cut -d' ' -f1)
VERSION="$NEW" NATIVE="$NATIVE" NATIVE_WIN="$NATIVE_WIN" NOTES="$NOTES" URL="$URL" APPSHA="$APPSHA" WINSHA="$WINSHA" WEBSHA="$WEBSHA" /usr/bin/python3 -c '
import json, os, datetime
e = os.environ
print(json.dumps({"version": e["VERSION"], "native": int(e["NATIVE"]), "nativeWin": int(e["NATIVE_WIN"]), "notes": e["NOTES"],
  "date": datetime.date.today().isoformat(),
  "app": {"url": e["URL"] + "/Rehearsal.zip", "sha256": e["APPSHA"]},
  "appWin": {"url": e["URL"] + "/Rehearsal-Windows.zip", "sha256": e["WINSHA"]},
  "web": {"url": e["URL"] + "/web.zip", "sha256": e["WEBSHA"]}}, indent=1))' > "$OUT/latest.json"

build/rehearsal-sign sign "$KEY" "$OUT/latest.json" > "$OUT/latest.json.sig"
build/rehearsal-sign verify "$(cat release/public-key.txt)" "$OUT/latest.json" "$OUT/latest.json.sig" || die "signature check failed"

# The web version (any browser): the same web folder, published on GitHub Pages (branch gh-pages).
PAGES=build/pages; rm -rf "$PAGES"; mkdir -p "$PAGES"
cp -R "build/Rehearsal.app/Contents/Resources/web/." "$PAGES/"
publish_web "$PAGES" "$NEW"
gh release create "v$NEW" "$OUT/Rehearsal.zip" "$OUT/Rehearsal-Windows.zip" "$OUT/Rehearsal-Setup.exe" "$OUT/web.zip" "$OUT/latest.json" "$OUT/latest.json.sig" \
  --repo "$REPO" --title "Rehearsal $NEW" --notes "$NOTES" --latest
echo "Published: https://github.com/$REPO/releases/tag/v$NEW"
echo "New users download: https://github.com/$REPO/releases/latest/download/Rehearsal.zip"
echo "Windows download: https://github.com/$REPO/releases/latest/download/Rehearsal-Setup.exe"
echo "Web version (custom domain): https://app.rehearsalmusic.com/"
OWNER=${REPO%%/*}; echo "Web version (GitHub Pages mirror): https://${OWNER:l}.github.io/${REPO#*/}/"
report_web_problems
