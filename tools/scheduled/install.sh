#!/bin/zsh
# Sets up (or removes) the background jobs on this Mac. They run as you, from this repository folder.
#
#   tools/scheduled/install.sh alerts         health alerts every 15 min, Mon–Fri 7am–4pm (alert-check.sh)
#   tools/scheduled/install.sh backup         weekly live-database snapshot, Mondays 7:30am (d1-weekly-backup.sh)
#   tools/scheduled/install.sh all            both
#   tools/scheduled/install.sh --uninstall all
#   tools/scheduled/install.sh status
#
# Logs: ~/Library/Logs/Rehearsal/. If the Mac is asleep at backup time, it runs when it wakes.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
AGENTS="$HOME/Library/LaunchAgents"; LOGS="$HOME/Library/Logs/Rehearsal"
DOMAIN="gui/$(id -u)"

uninstall=""; [[ "$1" == "--uninstall" ]] && { uninstall=1; shift; }
which="${1:-}"

plist() {   # label script schedule-xml
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$1</string>
  <key>ProgramArguments</key><array><string>/bin/zsh</string><string>$HERE/$2</string></array>
  $3
  <key>StandardOutPath</key><string>$LOGS/$1.log</string>
  <key>StandardErrorPath</key><string>$LOGS/$1.log</string>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
EOF
}

job() {   # label script schedule-xml
  local label=$1 file="$AGENTS/$1.plist"
  launchctl bootout "$DOMAIN/$label" 2>/dev/null || true
  if [[ -n "$uninstall" ]]; then
    rm -f "$file"; echo "Removed $label"; return
  fi
  mkdir -p "$AGENTS" "$LOGS"
  plist "$label" "$2" "$3" > "$file"
  plutil -lint -s "$file"
  launchctl bootstrap "$DOMAIN" "$file"
  echo "Installed $label ($file)"
}

alerts() { job local.rehearsal.alerts alert-check.sh '<key>StartInterval</key><integer>900</integer>'; }
backup() {
  job local.rehearsal.d1-backup d1-weekly-backup.sh \
    '<key>StartCalendarInterval</key><dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>30</integer></dict>'
}

case "$which" in
  alerts) alerts ;;
  backup) backup ;;
  all)    alerts; backup ;;
  status) launchctl list | grep -E "local\.rehearsal\.(alerts|d1-backup)" || echo "No Rehearsal jobs loaded." ;;
  *)      sed -n 2,11p "$0"; exit 1 ;;
esac
