#!/usr/bin/env bash
# Reload a single strategy file
# Usage: ./reload_file.sh my_strategy.py

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common

# Accept only a strategy filename (basename). The API will resolve it under
# app/strategies/dynamic_staging (or fail).
FILE_NAME="${1:?Strategy filename required (basename only, e.g. my_strategy.py)}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

# Minimal behavior: do not attempt local resolution or validation. Send only
# the filename to the backend and let the API handle (or fail).
FILEPATH="$FILE_NAME"

# Call backend reload endpoint. The backend resolves relative paths under
# dynamic_staging; for convenience send only the filename (basename). This
# keeps the API call simple for copilot users and relies on the server to
# resolve the file inside app/strategies/dynamic_staging.
SEND_FILEPATH="$(basename "$FILEPATH")"
resp=$(curl -s -X POST --get --data-urlencode "filepath=${SEND_FILEPATH}" "${BASE_URL}/api/v1/backtest/strategies/reload-file") || true
pretty_print_json "$resp"
