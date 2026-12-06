#!/bin/zsh
# Builds "Rehearsal.app" into ./build. Usage: ./build.sh [--install]
set -e
cd "$(dirname "$0")"
APP="build/Rehearsal.app"
# version and update settings (release.sh raises the version; release/config names the GitHub repo)
VERSION=$(cat release/VERSION)
NATIVE=$(cat release/NATIVE)
NATIVE_WIN=$(cat release/NATIVE_WIN 2>/dev/null || echo 1)
REPO=""; source release/config
PUBKEY=$(cat release/public-key.txt 2>/dev/null || true)

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

echo "Compiling Rehearsal $VERSION (native $NATIVE)…"
swiftc -parse-as-library -O -target arm64-apple-macos13.0 native/*.swift -o build/Rehearsal-arm64
swiftc -parse-as-library -O -target x86_64-apple-macos13.0 native/*.swift -o build/Rehearsal-x86_64
lipo -create build/Rehearsal-arm64 build/Rehearsal-x86_64 -output "$APP/Contents/MacOS/Rehearsal"
rm build/Rehearsal-arm64 build/Rehearsal-x86_64

cp -R web/. "$APP/Contents/Resources/web/"
find "$APP/Contents/Resources/web" -name .DS_Store -delete
printf '{"version":"%s","native":%s,"nativeWin":%s}\n' "$VERSION" "$NATIVE" "$NATIVE_WIN" > "$APP/Contents/Resources/web/version.json"
/usr/bin/python3 -c 'import pathlib, sys; p = pathlib.Path(sys.argv[1]); s = p.read_text(); assert "CACHE_VER = '\''dev'\''" in s; p.write_text(s.replace("CACHE_VER = '\''dev'\''", "CACHE_VER = '\''" + sys.argv[2] + "'\''", 1))' "$APP/Contents/Resources/web/sw.js" "$VERSION"
[[ -f icon/AppIcon.icns ]] && cp icon/AppIcon.icns "$APP/Contents/Resources/"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Rehearsal</string>
  <key>CFBundleDisplayName</key><string>Rehearsal</string>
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
  <key>NSAppTransportSecurity</key><dict>
    <key>NSAllowsLocalNetworking</key><true/>
    <key>NSAllowsArbitraryLoadsInWebContent</key><true/>
  </dict>
</dict></plist>
PLIST

# Ad-hoc sign with a requirement based on the bundle ID (not the build's hash), so macOS
# Screen Recording / Accessibility permissions survive future rebuilds.
codesign --force --deep -s - -r='designated => identifier "local.rehearsal.app"' "$APP" >/dev/null 2>&1 \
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

if [[ "$1" == "--install" ]]; then
  rm -rf "/Applications/Rehearsal.app"
  cp -R "$APP" /Applications/
  echo "Installed to /Applications/Rehearsal.app"
fi
