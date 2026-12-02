#!/bin/zsh
# Weekly snapshot of the live homework database (run by the LaunchAgent that tools/scheduled/install.sh sets up).
# Runs tools/hw-worker/backup-d1.sh into ~/Rehearsal-Backups/d1/weekly/, then deletes weekly snapshots older
# than 8 weeks, always keeping the newest 8 whatever their age. The snapshots taken by hand before a
# migration stay in ~/Rehearsal-Backups/d1/ itself and are never pruned. Snapshots hold student names and
# teacher emails, so they stay outside the git repository. A failed backup shows a Mac notification.
cd "$(dirname "$0")/../.."
export PATH="$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:$PATH"
DIR="${REHEARSAL_D1_BACKUP_DIR:-$HOME/Rehearsal-Backups/d1}/weekly"
KEEP_DAYS=56
KEEP_NEWEST=8

notify() { /usr/bin/osascript -e "display notification \"$1\" with title \"Rehearsal backup\" sound name \"Basso\"" >/dev/null 2>&1; }

echo "== $(date '+%Y-%m-%d %H:%M') weekly D1 backup"
if ! REHEARSAL_D1_BACKUP_DIR="$DIR" tools/hw-worker/backup-d1.sh; then
  notify "The weekly homework database backup failed. Run tools/hw-worker/backup-d1.sh to see why."
  exit 1
fi

# Newest first; anything past the newest 8 and older than 8 weeks goes.
i=0
for f in "$DIR"/rehearsal-hw-*.sql(N.om); do
  i=$((i + 1))
  (( i <= KEEP_NEWEST )) && continue
  if [[ -n $(find "$f" -mtime +$KEEP_DAYS -print) ]]; then
    echo "Pruning old snapshot: $f"
    rm -f -- "$f"
  fi
done
