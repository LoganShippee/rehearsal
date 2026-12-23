#!/bin/zsh
# Publishes a new version of Rehearsal on GitHub. Everyone's copy picks it up by itself.
#
#   ./release.sh "What changed"            1.0.3 → 1.0.4
#   ./release.sh --minor "What changed"    1.0.3 → 1.1.0
#   ./release.sh --major "What changed"    1.0.3 → 2.0.0
#   ./release.sh --dry-run                 run tests, build, zip & sign locally without pushing
#   ./release.sh --pending                 list what's waiting to ship and when the last release was
#   ./release.sh --hotfix "why" "Notes"    release within 20h of the last one (only for something broken now)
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

# Releases go out in batches, at most about once a day (see "Release cadence" in CLAUDE.md): every
# release makes teachers' apps update and every browser re-download its offline copy.
MIN_HOURS=20

# What's waiting since the last release, and how long ago that was.
pending_report() {
  local last=$(cat release/VERSION)
  git rev-parse -q --verify "refs/tags/v$last" >/dev/null || { echo "No release tagged yet."; return; }
  local age=$(( ($(date +%s) - $(git log -1 --format=%ct "v$last")) / 3600 ))
  echo "Last release: v$last, ${age}h ago ($(git log -1 --format=%cd --date=format:'%a %b %-d, %-I:%M %p' "v$last"))."
  local list=$(git log --format='  - %s' "v$last"..HEAD | grep -v '^  - Release v' || true)
  if [[ -z "$list" ]]; then echo "Nothing waiting."; return; fi
  local n=$(print -r -- "$list" | wc -l | tr -d ' ')
  echo "Waiting to ship ($n commit$( (( n == 1 )) || echo s)):"; print -r -- "$list"
  git diff --quiet "v$last" -- native build.sh icon/AppIcon.icns || echo "  (Mac app changed: Mac teachers will be asked to install and reopen)"
  git diff --quiet "v$last" -- windows web/favicon.ico || echo "  (Windows app changed: Windows teachers will be asked to install and reopen)"
  [[ -z "$(git status --porcelain)" ]] || echo "Also uncommitted changes in the working folder (not counted above)."
}
if [[ "$1" == "--pending" ]]; then pending_report; exit 0; fi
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
# Check before anything is tagged or pushed. build.sh signs with the Developer ID whenever the
# certificate is here, and such a build must then be notarized, so check notarytool in that case too.
if security find-identity -v -p codesigning 2>/dev/null | grep -q "Developer ID Application"; then
  xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1 \
    || die "notarytool can't sign in with profile \"$NOTARY_PROFILE\" (xcrun notarytool store-credentials $NOTARY_PROFILE)"
fi
if grep -qF 'const BROWSER_SCAN_ENABLED = true;' web/dock.js; then
  tools/browser-scan/add-runtime.sh --build || die "the browser music reader could not be built (tools/browser-scan/add-runtime.sh --build)"
fi

# Send a Developer ID-signed build/Rehearsal.app to Apple to be checked, then staple the result
# to the app so Macs open it without a warning even offline. An ad-hoc build is left alone
# (and refused when MAC_SIGNED=1).
notarize_app() {
  local app=build/Rehearsal.app zip=build/notarize.zip result
  if ! codesign -dvv "$app" 2>&1 | grep -q "Authority=Developer ID Application"; then
    [[ "$MAC_SIGNED" == "1" ]] && die "the Mac app isn't signed with the Developer ID certificate"
    echo "Mac app is ad-hoc signed: skipping notarization."
    return 0
  fi
  echo "Notarizing the Mac app with Apple (a few minutes)…"
  rm -f "$zip"; ditto -c -k --keepParent "$app" "$zip"
  result=$(xcrun notarytool submit "$zip" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json) \
    || die "notarization didn't finish: $result"
  rm -f "$zip"
  /usr/bin/python3 -c 'import json,sys; sys.exit(json.loads(sys.argv[1]).get("status") != "Accepted")' "$result" \
    || die "Apple rejected the Mac app: $result (see: xcrun notarytool log <id> --keychain-profile $NOTARY_PROFILE)"
  xcrun stapler staple "$app" >/dev/null || die "couldn't staple the notarization ticket"
  spctl -a -t exec "$app" 2>/dev/null || die "Gatekeeper still doesn't accept the notarized app"
  echo "Mac app notarized."
}

# Publish a folder as the web version: GitHub Pages (branch gh-pages) and Cloudflare Pages
# (app.rehearsalmusic.com). Then wait until the live site really reports that version.
SCAN_ON='const BROWSER_SCAN_ENABLED = true;'; SCAN_OFF='const BROWSER_SCAN_ENABLED = false;'
publish_web() {   # folder version
  local dir=$1 ver=$2 scan=""
  touch "$dir/.nojekyll"
  # Scanning in the browser needs the music reader (220 MB) and Cloudflare's headers, so the GitHub Pages mirror
  # goes without it, and so does the live site if the reader can't be added: better hidden than broken.
  if grep -qF "$SCAN_ON" "$dir/dock.js"; then
    scan=1; sed -i '' "s/$SCAN_ON/$SCAN_OFF/" "$dir/dock.js"
  fi
  ( cd "$dir" && rm -rf .git && git init -q -b gh-pages && git add -A \
    && git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" commit -q -m "Rehearsal $ver (web)" \
    && git push -q -f "https://github.com/$REPO.git" gh-pages ) || WEB_PROBLEMS+=("GitHub Pages push failed")
  gh api "repos/$REPO/pages" >/dev/null 2>&1 || gh api -X POST "repos/$REPO/pages" -f "source[branch]=gh-pages" -f "source[path]=/" >/dev/null 2>&1 || true   # 409 = already on
  if [[ -n "$scan" ]]; then
    if tools/browser-scan/add-runtime.sh "$dir"; then sed -i '' "s/$SCAN_OFF/$SCAN_ON/" "$dir/dock.js"
    else WEB_PROBLEMS+=("the browser music reader could not be added, so Scan & Fix is hidden on the website"); fi
  fi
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

# Build and verify latest.json + latest.json.sig for a directory holding Rehearsal.zip, web.zip,
# and (unless dry-run) Rehearsal-Windows.zip.
write_and_sign_manifest() {
  local dir=$1 ver=$2 native=$3 native_win=$4 notes=$5 url=$6 dry=${7:-0}
  local appsha websha winsha=""
  appsha=$(shasum -a 256 "$dir/Rehearsal.zip" | cut -d' ' -f1)
  websha=$(shasum -a 256 "$dir/web.zip" | cut -d' ' -f1)
  [[ "$dry" == "1" ]] || winsha=$(shasum -a 256 "$dir/Rehearsal-Windows.zip" | cut -d' ' -f1)
  VERSION="$ver" NATIVE="$native" NATIVE_WIN="$native_win" NOTES="$notes" URL="$url" APPSHA="$appsha" WINSHA="$winsha" WEBSHA="$websha" /usr/bin/python3 -c '
import json, os, datetime
e = os.environ
d = {"version": e["VERSION"], "native": int(e["NATIVE"]), "nativeWin": int(e["NATIVE_WIN"]), "notes": e["NOTES"],
  "date": datetime.date.today().isoformat(),
  "app": {"url": e["URL"] + "/Rehearsal.zip", "sha256": e["APPSHA"]},
  "web": {"url": e["URL"] + "/web.zip", "sha256": e["WEBSHA"]}}
if e["WINSHA"]:
  d["appWin"] = {"url": e["URL"] + "/Rehearsal-Windows.zip", "sha256": e["WINSHA"]}
print(json.dumps(d, indent=1))' > "$dir/latest.json"
  build/rehearsal-sign sign "$KEY" "$dir/latest.json" > "$dir/latest.json.sig"
  build/rehearsal-sign verify "$(cat release/public-key.txt)" "$dir/latest.json" "$dir/latest.json.sig" || die "signature check failed"
}

# Fetch the live manifest, signature and web.zip back from GitHub Releases at the tag-pinned URL
# (before updating the web version) and verify them the same way native/updater.swift does.
# Also check /releases/latest/download/ softly so CDN redirect lag warns instead of triggering a rollback.
verify_live_release() {
  local want_ver=$1 vdir=build/verify-live
  rm -rf "$vdir"; mkdir -p "$vdir"
  local tag_base="https://github.com/$REPO/releases/download/v$want_ver"
  echo "Verifying live GitHub release ($tag_base)…"
  local ok=""
  for _ in {1..6}; do
    if curl -fsSL "$tag_base/latest.json?t=$RANDOM$RANDOM" -o "$vdir/latest.json" \
      && curl -fsSL "$tag_base/latest.json.sig?t=$RANDOM$RANDOM" -o "$vdir/latest.json.sig" \
      && curl -fsSL "$tag_base/web.zip?t=$RANDOM$RANDOM" -o "$vdir/web.zip"; then
      local live_ver
      live_ver=$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$vdir/latest.json" 2>/dev/null || true)
      if [[ "$live_ver" == "$want_ver" ]]; then ok=1; break; fi
    fi
    sleep 2
  done
  if [[ -z "$ok" ]] \
    || ! build/rehearsal-sign verify "$(cat release/public-key.txt)" "$vdir/latest.json" "$vdir/latest.json.sig" \
    || ! /usr/bin/python3 -c 'import hashlib,json,sys; m=json.load(open(sys.argv[1])); want=m["web"]["sha256"].lower(); got=hashlib.sha256(open(sys.argv[2],"rb").read()).hexdigest(); assert len(want)==64 and want==got, (want, got)' "$vdir/latest.json" "$vdir/web.zip"; then
    rm -rf "$vdir"
    print -u2 ""; print -u2 "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    print -u2 "!! Live GitHub release v$want_ver failed updater verification!"
    print -u2 "!! Fix and re-upload v$want_ver (web was NOT published yet). If v$want_ver is already Latest, run ./release.sh --rollback."
    print -u2 "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    exit 1
  fi
  local latest_ver=""
  for _ in {1..4}; do
    latest_ver=$(curl -fsSL "https://github.com/$REPO/releases/latest/download/latest.json?t=$RANDOM$RANDOM" 2>/dev/null | /usr/bin/python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])' 2>/dev/null || true)
    [[ "$latest_ver" == "$want_ver" ]] && break
    sleep 3
  done
  if [[ "$latest_ver" != "$want_ver" ]]; then
    print -u2 "Note: releases/latest redirect hasn't caught up to v$want_ver yet (reports '${latest_ver:-unreachable}'); v$want_ver assets verified OK."
  fi
  rm -rf "$vdir"
  echo "Live release v$want_ver verified (signature + web.zip checksum OK)."
}

run_ui_smoke() {
  [[ -d tools/ui-tests/node_modules/playwright ]] || die "UI smoke tests aren't installed (run: npm --prefix tools/ui-tests ci && npx --prefix tools/ui-tests playwright install webkit)"
  npm --prefix tools/ui-tests test >/dev/null || die "the WebKit UI smoke tests failed (run: npm --prefix tools/ui-tests test)"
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

dry_run=0
bump=patch
hotfix=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) dry_run=1; shift ;;
    --hotfix) [[ -n "$2" && "$2" != --* ]] || die '--hotfix needs a reason, e.g. --hotfix "Text windows lose their words"'
      hotfix="$2"; shift 2 ;;
    --minor) bump=minor; shift ;;
    --major) bump=major; shift ;;
    *) break ;;
  esac
done
NOTES="$1"

if (( dry_run )); then
  [[ -z "$(git status --porcelain)" ]] || echo "Dry run: uncommitted changes present (leaving git untouched)."
  tests/run.sh >/dev/null || die "the grader tests failed (run tests/run.sh to see why)"
  run_ui_smoke
  tests/check-diff.sh >/dev/null || die "protected-zone diff check failed (run tests/check-diff.sh to see why)"
  OLD=$(cat release/VERSION); NATIVE=$(cat release/NATIVE); NATIVE_WIN=$(cat release/NATIVE_WIN 2>/dev/null || echo 1)
  ./build.sh
  notarize_app
  DRY=build/dry-run; rm -rf "$DRY"; mkdir -p "$DRY"
  ditto -c -k --keepParent "build/Rehearsal.app" "$DRY/Rehearsal.zip"
  ditto -c -k --keepParent "build/Rehearsal.app/Contents/Resources/web" "$DRY/web.zip"
  grep -q "CACHE_VER = '$OLD'" "build/Rehearsal.app/Contents/Resources/web/sw.js" || die "sw.js cache version was not stamped during build"
  write_and_sign_manifest "$DRY" "$OLD" "$NATIVE" "$NATIVE_WIN" "${NOTES:-Dry run $OLD}" "https://github.com/$REPO/releases/download/v$OLD" 1
  rm -rf "$DRY"
  echo "Dry run OK: tests, ui-smoke, check-diff, build.sh, sw.js stamp, zips and manifest signing succeeded for $OLD."
  exit 0
fi

# Everything in the release commit must be something you meant to ship: a half-finished file
# (yours or another assistant's) would otherwise go out to every teacher.
[[ -z "$(git status --porcelain)" ]] || die "there are uncommitted changes (commit or set them aside first):
$(git status --short)"

# Batch releases: refuse a second one within MIN_HOURS unless it's a hotfix. A release that stopped
# partway (HEAD already carries the latest tag) is finishing, not new, so it's never held back.
LAST=$(cat release/VERSION)
if [[ "$(git describe --exact-match --tags HEAD 2>/dev/null || true)" == "v$LAST" ]]; then
  # Nothing new since the last tag: only finishing an unpublished release makes sense here.
  ! gh release view "v$LAST" --repo "$REPO" >/dev/null 2>&1 || die "nothing new since v$LAST (it's already published)"
elif git rev-parse -q --verify "refs/tags/v$LAST" >/dev/null; then
  AGE_H=$(( ($(date +%s) - $(git log -1 --format=%ct "v$LAST")) / 3600 ))
  if (( AGE_H < MIN_HOURS )); then
    [[ -n "$hotfix" ]] || { pending_report; die "the last release was ${AGE_H}h ago; releases are batched (at most one per ${MIN_HOURS}h).
Wait, or if teachers are blocked right now: ./release.sh --hotfix \"what's broken\" \"notes\""; }
    echo "Hotfix release ${AGE_H}h after v$LAST: $hotfix"
  fi
fi

tests/run.sh >/dev/null || die "the grader tests failed (run tests/run.sh to see why)"
run_ui_smoke

OLD=$(cat release/VERSION); NATIVE=$(cat release/NATIVE); NATIVE_WIN=$(cat release/NATIVE_WIN 2>/dev/null || echo 1)
HEAD_TAG=$(git describe --exact-match --tags HEAD 2>/dev/null || true)
RESUMING=0
if [[ "$HEAD_TAG" == "v$OLD" ]] && ! gh release view "v$OLD" --repo "$REPO" >/dev/null 2>&1; then
  RESUMING=1
  NEW="$OLD"
  [[ -n "$NOTES" ]] || NOTES=$(git log -1 --format=%b HEAD | sed '/^[[:space:]]*$/d' || true)
  echo "Resuming unfinished release v$NEW (native $NATIVE, win $NATIVE_WIN) on $REPO"
elif git rev-parse -q --verify "refs/tags/v$OLD" >/dev/null; then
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

if (( ! RESUMING )); then
  echo "Releasing Rehearsal $NEW (native $NATIVE, win $NATIVE_WIN) to $REPO"
  echo "$NEW" > release/VERSION; echo "$NATIVE" > release/NATIVE; echo "$NATIVE_WIN" > release/NATIVE_WIN
  git add release/VERSION release/NATIVE release/NATIVE_WIN
  git commit -q -m "Release v$NEW" -m "$NOTES" || true
  git tag "v$NEW"
fi
git push -q origin HEAD --tags

OUT=build/release
(( RESUMING )) || rm -rf "$OUT"
mkdir -p "$OUT"
BUILT_VER=""
if [[ -f "build/Rehearsal.app/Contents/Resources/web/version.json" ]]; then
  BUILT_VER=$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "build/Rehearsal.app/Contents/Resources/web/version.json" 2>/dev/null || true)
fi
if (( RESUMING )) && [[ "$BUILT_VER" == "$NEW" && -f "$OUT/Rehearsal.zip" && -f "$OUT/web.zip" ]]; then
  echo "Reusing existing Mac build for $NEW."
else
  ./build.sh
  notarize_app
  ditto -c -k --keepParent "build/Rehearsal.app" "$OUT/Rehearsal.zip"
  ditto -c -k --keepParent "build/Rehearsal.app/Contents/Resources/web" "$OUT/web.zip"
fi

if (( RESUMING )) && [[ "$(cat "$OUT/.win-version" 2>/dev/null)" == "$NEW" && -f "$OUT/Rehearsal-Windows.zip" && -f "$OUT/Rehearsal-Setup.exe" ]]; then
  echo "Reusing already-downloaded Windows artifacts for $NEW."
else
  HEAD_SHA=$(git rev-parse HEAD)
  RUN_ID=""
  echo "Waiting for Windows build (commit ${HEAD_SHA:0:7})…"
  for i in {1..90}; do
    RUN_ID=$(gh run list --repo "$REPO" --workflow build-windows.yml --commit "$HEAD_SHA" --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)
    [[ -n "$RUN_ID" ]] && break
    (( i % 10 == 0 )) && echo "  still waiting for Windows workflow run to appear (${i}×3s)…"
    sleep 3
  done
  [[ -n "$RUN_ID" ]] || die "Windows build workflow run not found for commit $HEAD_SHA"
  gh run watch "$RUN_ID" --repo "$REPO" --exit-status || die "Windows build failed (see GitHub Actions)"
  rm -rf "$OUT/win"
  gh run download "$RUN_ID" --repo "$REPO" -n "Rehearsal-Windows-$NEW" -D "$OUT/win"
  mv "$OUT/win/Rehearsal-Windows.zip" "$OUT/Rehearsal-Windows.zip"
  mv "$OUT/win/Rehearsal-Setup.exe" "$OUT/Rehearsal-Setup.exe"
  rm -rf "$OUT/win"
  echo "$NEW" > "$OUT/.win-version"
fi

URL="https://github.com/$REPO/releases/download/v$NEW"
write_and_sign_manifest "$OUT" "$NEW" "$NATIVE" "$NATIVE_WIN" "$NOTES" "$URL" 0

# Publish and verify the GitHub release BEFORE the web version so installed apps never miss latest.json
# and a bad release upload is caught before the website moves forward.
if gh release view "v$NEW" --repo "$REPO" >/dev/null 2>&1; then
  gh release upload "v$NEW" "$OUT/Rehearsal.zip" "$OUT/Rehearsal-Windows.zip" "$OUT/Rehearsal-Setup.exe" "$OUT/web.zip" "$OUT/latest.json" "$OUT/latest.json.sig" \
    --repo "$REPO" --clobber
  gh release edit "v$NEW" --repo "$REPO" --title "Rehearsal $NEW" --notes "$NOTES" --latest >/dev/null
else
  gh release create "v$NEW" "$OUT/Rehearsal.zip" "$OUT/Rehearsal-Windows.zip" "$OUT/Rehearsal-Setup.exe" "$OUT/web.zip" "$OUT/latest.json" "$OUT/latest.json.sig" \
    --repo "$REPO" --title "Rehearsal $NEW" --notes "$NOTES" --latest
fi
verify_live_release "$NEW"

# The web version (any browser): unpacked from the signed web.zip so it always matches the release
# (even if --dry-run ran between a paused release and --resume).
PAGES=build/pages; rm -rf "$PAGES"; mkdir -p "$PAGES/site"
ditto -x -k "$OUT/web.zip" "$PAGES/unzipped"
cp -R "$PAGES/unzipped/web/." "$PAGES/site/"
publish_web "$PAGES/site" "$NEW"

echo "Published: https://github.com/$REPO/releases/tag/v$NEW"
echo "New users download: https://github.com/$REPO/releases/latest/download/Rehearsal.zip"
echo "Windows download: https://github.com/$REPO/releases/latest/download/Rehearsal-Setup.exe"
echo "Web version (custom domain): https://app.rehearsalmusic.com/"
OWNER=${REPO%%/*}; echo "Web version (GitHub Pages mirror): https://${OWNER:l}.github.io/${REPO#*/}/"
report_web_problems
