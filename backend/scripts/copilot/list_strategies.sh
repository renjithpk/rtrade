#!/usr/bin/env bash
# List available strategy templates
# Usage: ./list_strategies.sh [minimal|full]

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
VIEW="${1:-minimal}"

URL="${BASE_URL}/api/v1/backtest/strategies"
if [ "$VIEW" = "full" ]; then
  URL="${URL}?view=full"
fi

resp=$(curl -s "$URL") || true
pretty_print_json "$resp"
