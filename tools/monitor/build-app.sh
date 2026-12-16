#!/bin/zsh
# Builds "Rehearsal Monitor.app" into ./build. Usage: tools/monitor/build-app.sh [--install]
set -e
cd "$(dirname "$0")/../.."
REPO_ROOT=$(pwd)
APP="build/Rehearsal Monitor.app"
VERSION=$(cat release/VERSION)

mkdir -p build
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "Compiling Rehearsal Monitor $VERSION…"
swiftc -parse-as-library -O -target arm64-apple-macos13.0 tools/monitor/MonitorApp.swift -o build/RehearsalMonitor-arm64
swiftc -parse-as-library -O -target x86_64-apple-macos13.0 tools/monitor/MonitorApp.swift -o build/RehearsalMonitor-x86_64
lipo -create build/RehearsalMonitor-arm64 build/RehearsalMonitor-x86_64 -output "$APP/Contents/MacOS/Rehearsal Monitor"
rm build/RehearsalMonitor-arm64 build/RehearsalMonitor-x86_64

# green copy of the Rehearsal icon (icon/fromimage.swift, hue -120) so it stands apart in the Dock
cp icon/AppIcon-Monitor.icns "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Rehearsal Monitor</string>
  <key>CFBundleDisplayName</key><string>Rehearsal Monitor</string>
  <key>CFBundleIdentifier</key><string>local.rehearsal.monitor</string>
  <key>CFBundleExecutable</key><string>Rehearsal Monitor</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>RehearsalMonitorRepo</key><string>$REPO_ROOT</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict>
    <key>NSAllowsLocalNetworking</key><true/>
  </dict>
</dict></plist>
PLIST

codesign --force --deep -s - -r='designated => identifier "local.rehearsal.monitor"' "$APP" >/dev/null 2>&1 \
  || codesign --force --deep -s - "$APP" >/dev/null 2>&1 || true
echo "Built: $APP"

if [[ "$1" == "--install" ]]; then
  rm -rf "/Applications/Rehearsal Monitor.app"
  cp -R "$APP" /Applications/
  echo "Installed to /Applications/Rehearsal Monitor.app"
fi
