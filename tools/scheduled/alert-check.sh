#!/bin/zsh
# Rehearsal health alerts: a Mac notification when something is wrong (run every 15 minutes by the
# LaunchAgent that tools/scheduled/install.sh sets up; it only checks Mon–Fri, 7am–4pm).
#   1. https://api.rehearsalmusic.com/api/health answers {"ok": true}
#   2. https://app.rehearsalmusic.com/version.json matches the latest GitHub release
# A problem must show on two checks in a row (so a release in progress or a Wi-Fi blip doesn't alert),
# each problem is announced once, and you get a "fixed" note when it clears. --now skips the time window.
cd "$(dirname "$0")/../.."
export PATH="$HOME/.local/bin:/usr/bin:/bin:$PATH"
REPO=""; source release/config
STATE_DIR="$HOME/.rehearsal"; STATE="$STATE_DIR/alert-state"
mkdir -p "$STATE_DIR"

if [[ "$1" != "--now" ]]; then
  dow=$(date +%u); hm=$((10#$(date +%H%M)))
  (( dow <= 5 && hm >= 700 && hm <= 1600 )) || exit 0
fi

# REHEARSAL_ALERT_DRY_RUN=1 prints instead of notifying; REHEARSAL_HEALTH_URL points the check elsewhere (testing).
HEALTH_URL="${REHEARSAL_HEALTH_URL:-https://api.rehearsalmusic.com/api/health}"
notify() {
  if [[ -n "$REHEARSAL_ALERT_DRY_RUN" ]]; then print "NOTIFY: $1: $2"; return; fi
  /usr/bin/osascript -e "display notification \"$2\" with title \"$1\" sound name \"Basso\"" >/dev/null 2>&1
}
json() { /usr/bin/python3 -c "import json,sys
try: print(json.load(sys.stdin)$1)
except Exception: print('')"; }

# No internet on this Mac: say nothing (that's not Rehearsal's problem).
curl -fsS --max-time 10 -o /dev/null https://www.apple.com/library/test/success.html || exit 0

problems=()
health=$(curl -fsS --max-time 15 "$HEALTH_URL" 2>/dev/null | json "['ok']")
[[ "$health" == "True" ]] || problems+=("Homework server health check failed")

latest=$(curl -fsS --max-time 15 "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null | json "['tag_name']")
live=$(curl -fsS --max-time 15 "https://app.rehearsalmusic.com/version.json?t=$RANDOM" 2>/dev/null | json "['version']")
if [[ -n "$latest" && "v$live" != "$latest" ]]; then
  problems+=("Website is on ${live:-nothing} but the latest release is $latest")
fi

now_key="${(j:|:)problems}"
prev_key=""; announced=""
[[ -f "$STATE" ]] && { prev_key=$(sed -n 1p "$STATE"); announced=$(sed -n 2p "$STATE"); }

if [[ -z "$now_key" ]]; then
  [[ -n "$announced" ]] && notify "Rehearsal: fixed" "Everything checks out again."
  print -l "" "" > "$STATE"
  exit 0
fi

# Seen twice in a row and not yet announced: announce it.
if [[ "$now_key" == "$prev_key" && "$now_key" != "$announced" ]]; then
  notify "Rehearsal alert" "${(j:. :)problems}."
  announced="$now_key"
fi
print -l "$now_key" "$announced" > "$STATE"
echo "$(date '+%Y-%m-%d %H:%M') ${(j:; :)problems}"
