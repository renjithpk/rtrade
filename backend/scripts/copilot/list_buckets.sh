#!/usr/bin/env bash
# List buckets via the backend API

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
require_curl

# Optional: accept an ID to fetch a single bucket
if [ "${1:-}" != "" ]; then
  resp=$(curl -s "${BASE_URL}/api/v1/buckets/${1}") || true
else
  resp=$(curl -s "${BASE_URL}/api/v1/buckets") || true
fi
pretty_print_json "$resp"
