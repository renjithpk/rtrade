#!/usr/bin/env bash
# Get OHLCV market data
# Usage: ./get_ohlcv.sh SYMBOL [INTERVAL] [START] [END]

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
if [ $# -lt 1 ]; then
	echo "Usage: $0 SYMBOL [INTERVAL] [START] [END]" >&2
	exit 1
fi
SYMBOL="$1"
INTERVAL="${2:-1d}"
START="${3:-}"
END="${4:-}"

URL="${BASE_URL}/api/v1/market/ohlcv?symbol=${SYMBOL}&interval=${INTERVAL}"
[ -n "$START" ] && URL="${URL}&start=${START}"
[ -n "$END" ] && URL="${URL}&end=${END}"

resp=$(curl -s "$URL")
pretty_print_json "$resp"
