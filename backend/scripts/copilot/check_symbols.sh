#!/usr/bin/env bash
# Check and resolve raw symbol names to known tickers using backend /api/v1/market/search
# Usage: ./check_symbols.sh names.txt
#        echo "RELIANCE" | ./check_symbols.sh -

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
require_curl

INPUT="$1"
NAMES=()
if [ "$INPUT" = "-" ]; then
  while IFS= read -r line; do
    [ -n "$line" ] && NAMES+=("$line")
  done
else
  if [ -f "$INPUT" ]; then
    while IFS= read -r line; do
      [ -n "$line" ] && NAMES+=("$line")
    done < "$INPUT"
  else
    # treat all args as names
    shift || true
    NAMES=("$INPUT" "$@")
  fi
fi

printf '%s
' "# Resolving ${#NAMES[@]} names via ${BASE_URL}/api/v1/market/search"
for name in "${NAMES[@]}"; do
  resp=$(curl -s --get --data-urlencode "q=${name}" "${BASE_URL}/api/v1/market/search?limit=5") || true
  printf '%s\n' "--- ${name} ---"
  if [ -z "$resp" ]; then
    echo "(no response)"; continue
  fi
  if command -v jq >/dev/null 2>&1; then
    echo "$resp" | jq '.results[0:5] | .[] | {symbol: .symbol, display_name: .display_name, exchange: .exchange, score: .score}'
  else
    echo "$resp"
  fi
done
