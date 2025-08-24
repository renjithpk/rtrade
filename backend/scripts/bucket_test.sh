#!/bin/bash
# Reusable curl script for testing bucket evaluation with recommendations
# Assumes server running on http://127.0.0.1:8000
#
# NOTE: This script no longer creates or upserts buckets. Use
# `scripts/copilot/create_bucket.sh` (or the HTTP POST /api/v1/buckets endpoint)
# to create or update a bucket definition. This harness triggers an evaluation
# for an existing bucket and polls the resulting job until completion.

set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:8000}"
BUCKET_ID="${BUCKET_ID:-}"

usage() {
  cat <<EOF
Usage: $0 --id BUCKET_ID

This script triggers an evaluation job for an existing bucket and polls until completion.
It does not create or upsert buckets. To create a bucket, use `scripts/copilot/create_bucket.sh`.
EOF
}

# parse a minimal set of args (only --id is supported)
if [[ $# -gt 0 ]]; then
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --id) BUCKET_ID="$2"; shift 2;;
      --help|-h) usage; exit 0;;
      *) echo "Unknown arg: $1" >&2; usage; exit 1;;
    esac
  done
fi

if [[ -z "$BUCKET_ID" ]]; then
  echo "Error: bucket id is required." >&2
  usage
  exit 2
fi

echo "# 1. Existing buckets"
curl -s "$BASE_URL/api/v1/buckets" | jq .

echo "# Note: this script will NOT create a bucket."
echo "# If you need to create or upsert a bucket, run: scripts/copilot/create_bucket.sh --file <file> --id <bucket_id>"

echo "# 2. Trigger evaluation job for bucket id=$BUCKET_ID"
echo
echo
echo
JOB_RESPONSE=$(curl -s -X POST "$BASE_URL/api/v1/buckets/$BUCKET_ID/evaluate")
JOB_RESPONSE=$(curl -s -X POST "$BASE_URL/api/v1/buckets/$BUCKET_ID/evaluate")
JOB_ID=$(echo "$JOB_RESPONSE" | jq -r '.jobId // empty')
if [[ -z "$JOB_ID" ]]; then
  echo "Failed to retrieve jobId from response:" >&2
  echo "$JOB_RESPONSE" | jq . >&2 || echo "$JOB_RESPONSE" >&2
  exit 1
fi
echo "Job ID: $JOB_ID"

echo "# 5. Poll job status"
while true; do
  STATUS=$(curl -s "$BASE_URL/api/v1/jobs/$JOB_ID" | jq -r '.status // empty')
  [[ -z "$STATUS" ]] && { echo "Unable to fetch job status" >&2; exit 1; }
  echo "Status: $STATUS"
  if [[ "$STATUS" == "completed" || "$STATUS" == "failed" || "$STATUS" == "cancelled" ]]; then
    break
  fi
  sleep 0.5
done

echo "# 6. Final job result"
curl -s "$BASE_URL/api/v1/jobs/$JOB_ID" | jq .

echo "# 7. Job events"
curl -s "$BASE_URL/api/v1/jobs/$JOB_ID/events" | jq .

echo "# 8. Persisted recommendations"
if [[ -f data/bucket_recommendations.json ]]; then
  cat data/bucket_recommendations.json | jq .
else
  echo "No recommendation file found"
fi

echo "# 9. Summary"
if [[ -f data/bucket_recommendations.json ]]; then
  cat data/bucket_recommendations.json | jq -r '
    .[] | 
    "Total Symbols Evaluated: \(.totalSymbols)\n" +
    "Top 5 Selected:\n" +
    (.selected | map("- \(.symbol): Net Profit: $\(.metrics.netProfit), Trades: \(.metrics.totalTrades), Win Rate: \(.metrics.winRate * 100)%") | join("\n")) +
    "\nOverall Stats:\n" +
    "Total Net Profit: $\(.selected | map(.metrics.netProfit) | add)\n" +
    "Total Trades: \(.selected | map(.metrics.totalTrades) | add)\n" +
    "Average Win Rate: \(.selected | map(.metrics.winRate) | add / length * 100)%"
  '
else
  echo "No data available for summary"
fi