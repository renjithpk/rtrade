#!/usr/bin/env bash
# Evaluate a bucket (optionally with an override payload)
# Usage: ./evaluate_bucket.sh BUCKET_ID [--file eval_payload.json] [--output out.json] [--async]

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
require_curl

BUCKET_ID="${1:?Bucket id required}"; shift || true
EVAL_FILE=""
OUTPUT_FILE=""
ASYNC=0
while [ $# -gt 0 ]; do
  case "$1" in
    --file) EVAL_FILE="$2"; shift 2;;
    --output) OUTPUT_FILE="$2"; shift 2;;
    --async) ASYNC=1; shift;;
    --help|-h) echo "Usage: $0 BUCKET_ID [--file eval.json] [--output out.json] [--async]"; exit 0;;
    *) echo "Unknown arg: $1" >&2; exit 1;;
  esac
done

if [ -n "$EVAL_FILE" ]; then
  DATA_ARG=$(data_arg_from_file_or_stdin "$EVAL_FILE") || exit_with_message 1 "Eval file missing"
  EVAL_RESP=$(curl -s -X POST "${BASE_URL}/api/v1/buckets/${BUCKET_ID}/evaluate" -H 'Content-Type: application/json' --data-binary "$DATA_ARG")
else
  EVAL_RESP=$(curl -s -X POST "${BASE_URL}/api/v1/buckets/${BUCKET_ID}/evaluate")
fi

pretty_print_json "$EVAL_RESP"
JOB_ID=$(echo "$EVAL_RESP" | (jq -r '.jobId // .job_id // empty' 2>/dev/null || awk 'END{print ""}'))
if [ -z "$JOB_ID" ]; then
  echo "Failed to get jobId from evaluate response" >&2
  exit 1
fi

echo "Triggered evaluation jobId=$JOB_ID"
if [ "$ASYNC" -eq 1 ]; then
  echo "Status URL: ${BASE_URL}/api/v1/jobs/${JOB_ID}"
  exit 0
fi

FINAL=$(poll_json_status_url "${BASE_URL}/api/v1/jobs/${JOB_ID}")
pretty_print_json "$FINAL"
if [ -n "$OUTPUT_FILE" ]; then
  printf '%s' "$FINAL" > "$OUTPUT_FILE"
  echo "Saved final job JSON to $OUTPUT_FILE"
fi
