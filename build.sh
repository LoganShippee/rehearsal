#!/bin/zsh
# Builds "Rehearsal.app" into ./build. Usage: ./build.sh [--install | --test [--scan-prototype]] [--dev-tools]
# ./build.sh --test builds and installs "Rehearsal Test.app" instead: an orange copy made from the files
# on this Mac right now, for trying changes before a release. It runs next to the real app with its own
# data folder, its own port, no auto-updates (they would swap in the live version) and the staging
# homework server (fake data only), so it can never touch real classes or students.
set -e
cd "$(dirname "$0")"
TEST=""; [[ " $* " == *" --test "* ]] && TEST=1
SCAN_PROTOTYPE=""; [[ " $* " == *" --scan-prototype "* ]] && SCAN_PROTOTYPE=1
DEV_TOOLS=""; [[ " $* " == *" --dev-tools "* ]] && DEV_TOOLS=1
if [[ -n "$SCAN_PROTOTYPE" && -z "$TEST" ]]; then
  echo "--scan-prototype requires --test." >&2
  exit 1
fi
if [[ -n "$DEV_TOOLS" && -n "$TEST" ]]; then
  echo "--dev-tools is for the purple app; the Test app already has the Dev menu." >&2
  exit 1
fi
NAME="Rehearsal"; BUNDLE_ID="local.rehearsal.app"; ICON="icon/AppIcon.icns"; EXTRA=""
if [[ -n "$TEST" ]]; then
  NAME="Rehearsal Test"; BUNDLE_ID="local.rehearsal.test"; ICON="icon/AppIcon-Test.icns"
  COMMIT=$(git rev-parse --short HEAD)$(git diff --quiet HEAD -- web native || echo "+edits")
  EXTRA="<key>RehearsalDataFolder</key><string>Rehearsal Test</string>
  <key>RehearsalPort</key><string>47831</string>
  <key>RehearsalApiBase</key><string>https://rehearsal-hw-staging.logan-shippee.workers.dev</string>
  <key>RehearsalSiteBase</key><string>https://rehearsal-staging.pages.dev/</string>
  <key>NSHumanReadableCopyright</key><string>Test build of $COMMIT, $(date '+%b %-d %-I:%M %p')</string>"
fi
# This Mac only: --dev-tools turns on the Dev menu's Scan & Fix server controls in the purple app (see native/main.swift).
# release.sh builds without it, so teachers never get the key, the menu, or the 8789 default below.
[[ -n "$DEV_TOOLS" ]] && EXTRA="<key>RehearsalDevTools</key><true/>"
APP="build/$NAME.app"
# version and update settings (release.sh raises the version; release/config names the GitHub repo)
VERSION=$(cat release/VERSION)
NATIVE=$(cat release/NATIVE)
NATIVE_WIN=$(cat release/NATIVE_WIN 2>/dev/null || echo 1)
REPO=""; source release/config
PUBKEY=$(cat release/public-key.txt 2>/dev/null || true)
[[ -n "$TEST" ]] && REPO=""   # no repository means the updater stays off

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

echo "Compiling $NAME $VERSION (native $NATIVE)…"
swiftc -parse-as-library -O -target arm64-apple-macos13.0 native/*.swift -o build/Rehearsal-arm64
swiftc -parse-as-library -O -target x86_64-apple-macos13.0 native/*.swift -o build/Rehearsal-x86_64
lipo -create build/Rehearsal-arm64 build/Rehearsal-x86_64 -output "$APP/Contents/MacOS/Rehearsal"
rm build/Rehearsal-arm64 build/Rehearsal-x86_64

cp -R web/. "$APP/Contents/Resources/web/"
find "$APP/Contents/Resources/web" -name .DS_Store -delete
printf '{"version":"%s","native":%s,"nativeWin":%s}\n' "$VERSION" "$NATIVE" "$NATIVE_WIN" > "$APP/Contents/Resources/web/version.json"
/usr/bin/python3 -c 'import pathlib, sys; p = pathlib.Path(sys.argv[1]); s = p.read_text(); assert "CACHE_VER = '\''dev'\''" in s; p.write_text(s.replace("CACHE_VER = '\''dev'\''", "CACHE_VER = '\''" + sys.argv[2] + "'\''", 1))' "$APP/Contents/Resources/web/sw.js" "$VERSION"
SCAN_PROTOTYPE_JSON="false"; SCAN_SERVER_BASE=""; SCAN_READER_LOCAL="false"
if [[ -n "$SCAN_PROTOTYPE" ]]; then
  SCAN_PROTOTYPE_JSON="true"
  SCAN_SERVER_BASE="http://127.0.0.1:8789"
  /usr/bin/python3 -c 'import pathlib, sys; p = pathlib.Path(sys.argv[1]); s = p.read_text(); old = "CACHE_VER = '\''" + sys.argv[2] + "'\''"; assert old in s; p.write_text(s.replace(old, "CACHE_VER = '\''" + sys.argv[2] + "-scan-prototype'\''", 1))' "$APP/Contents/Resources/web/sw.js" "$VERSION"
fi
if [[ -n "$TEST" && -z "$SCAN_PROTOTYPE" ]]; then
  # Bundle the local browser music reader (scan-runtime/) into the orange Test app only so
  # reader/OCR changes can be tried locally; the real Rehearsal.app stays lean and uses the live site.
  if tools/browser-scan/add-runtime.sh "$APP/Contents/Resources/web"; then
    SCAN_READER_LOCAL="true"
    echo "Bundled local scan-runtime/ into $NAME.app"
  else
    echo "Warning: local scan-runtime/ was not bundled; $NAME.app will load the live reader." >&2
  fi
fi
[[ -f "$ICON" ]] && cp "$ICON" "$APP/Contents/Resources/AppIcon.icns"
if [[ -n "$DEV_TOOLS" ]]; then
  # Point this Mac's purple Scan & Fix at the running prototype server (8789, started via the Dev menu);
  # the source default stays 8788 for released apps.
  SCAN_SERVER_BASE="http://127.0.0.1:8789"
fi
cat > "$APP/Contents/Resources/web/runtime-config.js" <<EOF
'use strict';
window.REHEARSAL_RUNTIME = Object.freeze({
  scanPrototype: $SCAN_PROTOTYPE_JSON,
  scanServerBase: '$SCAN_SERVER_BASE',
  scanReaderLocal: $SCAN_READER_LOCAL
});
EOF
# the Test app's dev menu lists recent changes (web/dev-menu.js); the real app never gets this file
[[ -n "$TEST" ]] && { /usr/bin/python3 tools/dev-changes.py "$APP/Contents/Resources/web/dev-changes.json" || echo "Could not write the dev menu's change list"; }

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>local.rehearsal.app</string>
  <key>CFBundleExecutable</key><string>Rehearsal</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$NATIVE</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>RehearsalUpdateRepo</key><string>$REPO</string>
  <key>RehearsalUpdateKey</key><string>$PUBKEY</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Rehearsal uses the microphone for the noise meter, the tuner and grading sight reading. Audio is never sent anywhere.</string>
  $EXTRA
  <key>NSAppTransportSecurity</key><dict>
    <key>NSAllowsLocalNetworking</key><true/>
    <key>NSAllowsArbitraryLoadsInWebContent</key><true/>
  </dict>
</dict></plist>
PLIST
# the test copy gets its own ID so macOS treats it as a separate app (settings, permissions, website data)
[[ -n "$TEST" ]] && plutil -replace CFBundleIdentifier -string "$BUNDLE_ID" "$APP/Contents/Info.plist"

# Ad-hoc sign with a requirement based on the bundle ID (not the build's hash), so macOS
# Screen Recording / Accessibility permissions survive future rebuilds.
codesign --force --deep -s - -r="designated => identifier \"$BUNDLE_ID\"" "$APP" >/dev/null 2>&1 \
  || codesign --force --deep -s - "$APP" >/dev/null 2>&1 || true
# With an Apple "Developer ID Application" certificate in the Keychain, sign for real instead
# (hardened runtime + timestamp) so Macs open it without a warning once release.sh notarizes it.
# Set MAC_SIGN_ID to pick a certificate, or MAC_SIGN_ID=- to keep the ad-hoc signature.
MAC_SIGN_ID=${MAC_SIGN_ID:-$(security find-identity -v -p codesigning 2>/dev/null | awk -F'"' '/Developer ID Application/ {print $2; exit}')}
if [[ -n "$MAC_SIGN_ID" && "$MAC_SIGN_ID" != "-" ]]; then
  codesign --force --options runtime --timestamp --entitlements native/Rehearsal.entitlements -s "$MAC_SIGN_ID" "$APP"
  echo "Signed with: $MAC_SIGN_ID"
fi
echo "Built: $APP"

if [[ " $* " == *" --install "* || -n "$TEST" ]]; then
  [[ -n "$TEST" ]] && osascript -e 'quit app "Rehearsal Test"' >/dev/null 2>&1 || true
  rm -rf "/Applications/$NAME.app"
  cp -R "$APP" /Applications/
  echo "Installed to /Applications/$NAME.app"
fi
