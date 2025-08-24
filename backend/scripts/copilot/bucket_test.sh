#!/usr/bin/env bash
# Copilot-friendly bucket test helper
# Usage: cat bucket.json | ./bucket_test.sh submit
#        ./bucket_test.sh submit --file bucket.json --id my-bucket --output result.json

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
require_curl

usage() {
  cat <<EOF
Usage: $0 submit [--file FILE|-] [--id BUCKET_ID] [--output FILE] [--async] [--timeout SECS] [--evaluate-only]

If no input is provided, a small demo bucket payload will be created and used unless --evaluate-only is passed.
When --evaluate-only is used the script will skip create/upsert and only trigger evaluation for the given --id.
EOF
}

CMD="${1:-}"; shift || true
if [ "$CMD" != "submit" ]; then
  usage; exit 1
fi

FILE=""
BUCKET_ID="demo-copilot-bucket"
OUTPUT_FILE=""
ASYNC=0
EVALUATE_ONLY=0
TIMEOUT_SECS="${JOB_WAIT_TIMEOUT}"

while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE="$2"; shift 2;;
    -) FILE="-"; shift;;
    --id) BUCKET_ID="$2"; shift 2;;
    --output) OUTPUT_FILE="$2"; shift 2;;
    --async|--no-wait) ASYNC=1; shift;;
    --evaluate-only) EVALUATE_ONLY=1; shift;;
    --timeout) TIMEOUT_SECS="$2"; shift 2;;
    --help|-h) usage; exit 0;;
    *) echo "Unknown arg: $1" >&2; usage; exit 1;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

# Create/Upsert unless user explicitly requested evaluate-only
if [ "$EVALUATE_ONLY" -eq 0 ]; then
  if [ -n "$FILE" ]; then
    # Create/Upsert from provided file
    "$SCRIPT_DIR/create_bucket.sh" --file "$FILE" --id "$BUCKET_ID"
  else
    # No file -> create demo bucket using supplied id (if any)
    "$SCRIPT_DIR/create_bucket.sh" --id "$BUCKET_ID"
  fi
else
  echo "Skipping create/upsert due to --evaluate-only; will evaluate bucket id=$BUCKET_ID"
fi

# Evaluate (may use stored strategy or allow override via stdin)
if [ "$FILE" = "-" ]; then
  # If user piped data in as eval payload, pass it along
  "$SCRIPT_DIR/evaluate_bucket.sh" "$BUCKET_ID" --file - --output "$OUTPUT_FILE"
else
  "$SCRIPT_DIR/evaluate_bucket.sh" "$BUCKET_ID" --output "$OUTPUT_FILE"
fi
