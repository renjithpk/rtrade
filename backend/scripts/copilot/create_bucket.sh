#!/usr/bin/env bash
# Create or upsert a bucket
# Usage: ./create_bucket.sh --file bucket.json --id my-bucket
#        cat bucket.json | ./create_bucket.sh - --id my-bucket

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
require_curl

FILE=""
BUCKET_ID=""
while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE="$2"; shift 2;;
    -) FILE="-"; shift;;
    --id) BUCKET_ID="$2"; shift 2;;
    --help|-h) echo "Usage: $0 [--file FILE|-] [--id BUCKET_ID]"; exit 0;;
    *) echo "Unknown arg: $1" >&2; exit 1;;
  esac
done

if [ -n "$FILE" ]; then
  DATA_ARG=$(data_arg_from_file_or_stdin "$FILE") || exit_with_message 1 "File not found or stdin missing"
  # POST provided payload
  CREATE_RESP=$(curl -s -X POST "${BASE_URL}/api/v1/buckets" -H 'Content-Type: application/json' --data-binary "$DATA_ARG")
else
  # no file: create a small demo payload; if --id provided, use it
  DEMO_ID="${BUCKET_ID:-demo-copilot-bucket}"
  read -r -d '' DEMO_PAYLOAD <<JSON || true
{
  "id": "${DEMO_ID}",
  "name": "Demo Copilot Bucket",
  "symbols": ["AAPL", "MSFT", "GOOG"],
  "strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 13}},
  "allocation": {"method": "equal_weight", "topN": 2}
}
JSON
  CREATE_RESP=$(printf '%s' "$DEMO_PAYLOAD" | curl -s -X POST "${BASE_URL}/api/v1/buckets" -H 'Content-Type: application/json' --data-binary @-)
fi

pretty_print_json "$CREATE_RESP"

# Return created id if present
if command -v jq >/dev/null 2>&1; then
  echo "$CREATE_RESP" | jq -r '.id // empty'
else
  # best effort parse
  echo "(no jq available)"
fi
