#!/bin/zsh
# Runs tests/hw-billing-test.mjs. It needs Node (for its SQLite), which release.sh requires too.
export PATH="$HOME/.local/bin:$PATH"
command -v node >/dev/null || { echo "FAIL: hw-billing-test needs node"; exit 1; }
exec node --disable-warning=ExperimentalWarning "$(dirname "$0")/hw-billing-test.mjs"
