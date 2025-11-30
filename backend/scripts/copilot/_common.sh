#!/usr/bin/env bash
# Shared helpers for scripts/copilot/*
set -euo pipefail

init_common() {
  BASE_URL="${RTRADE_API_URL:-${BASE_URL:-http://localhost:8000}}"
  JOB_WAIT_TIMEOUT="${JOB_WAIT_TIMEOUT:-300}"
  JOB_POLL_INTERVAL_START="${JOB_POLL_INTERVAL:-0.5}"
  JOB_POLL_INTERVAL_MAX="${JOB_POLL_INTERVAL_MAX:-5}"
}

require_curl() {
  if ! command -v curl >/dev/null 2>&1; then
    echo "curl is required but not found in PATH" >&2
    exit 1
  fi
}

has_jq() {
  if command -v jq >/dev/null 2>&1; then
    return 0
  else
    return 1
  fi
}

pretty_print_json() {
  local json="$1"
  if has_jq; then
    echo "$json" | jq .
  else
    echo "$json"
  fi
}

data_arg_from_file_or_stdin() {
  # arg: FILE (may be empty or '-')
  local file="$1"
  if [ -n "$file" ] && [ "$file" != "-" ]; then
    if [ ! -f "$file" ]; then
      echo "File not found: $file" >&2
      return 1
    fi
    printf '@%s' "$file"
  elif [ "$file" = "-" ] || [ ! -t 0 ]; then
    printf '@-'
  else
    return 2
  fi
}

poll_json_status_url() {
  # args: URL timeout_secs
  local url="$1"; local timeout_secs="${2:-$JOB_WAIT_TIMEOUT}"
  local start_time now elapsed interval
  start_time=$(date +%s)
  interval=${JOB_POLL_INTERVAL_START}
  while true; do
    now=$(date +%s)
    elapsed=$((now - start_time))
    if [ "$elapsed" -ge "$timeout_secs" ]; then
      echo "Timeout waiting for ${url} after ${timeout_secs}s" >&2
      return 124
    fi
    resp=$(curl -sS "$url" ) || true
    status=$(echo "$resp" | (jq -r '.status' 2>/dev/null || awk 'END{print ""}'))
    ts=$(date --iso-8601=seconds 2>/dev/null || date)
    echo "[$ts] url=${url} status=${status:-unknown} elapsed=${elapsed}s" >&2
    if [ "$status" = "completed" ]; then
      printf '%s' "$resp"
      return 0
    elif [ "$status" = "failed" ]; then
      printf '%s' "$resp"
      return 2
    fi
    sleep_time=$(awk -v i="$interval" 'BEGIN{s=i*(1+rand()*0.3); print (s<0?0:s)}')
    sleep "$sleep_time"
    interval=$(awk -v i="$interval" -v max="$JOB_POLL_INTERVAL_MAX" 'BEGIN{n=i*2; print (n>max?max:n)}')
  done
}

stream_sse_url() {
  local url="$1"
  curl --no-buffer -sS "$url"
}

exit_with_message() {
  local code=${1:-1}
  local msg="${2:-}"
  if [ -n "$msg" ]; then
    echo "$msg" >&2
  fi
  exit "$code"
}

# end of _common.sh
