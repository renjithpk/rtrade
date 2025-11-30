#!/usr/bin/env bash
# Copilot-friendly sweep helper
# - STDIN-first input (use '-' or pipe). Fallback to --file FILE or positional FILE.
# - Default mode: wait for result (sync-wait). Use --async to return immediately.
# - --follow will stream SSE events when available. --output FILE to save final JSON.
# - Environment: BASE_URL (default http://localhost:8000), JOB_WAIT_TIMEOUT (secs, default 300)

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common

usage() {
  cat <<EOF
Usage: $0 submit [--file FILE|-] [--output FILE] [--async] [--follow] [--timeout SECS]

Submit a batch (sweep) backtest request. By default waits for completion and prints final JSON.
Input precedence: --file FILE > stdin (pipe or '-')
EOF
}

require_curl


MODE=""
FILE=""
ASYNC=0
FOLLOW=0
OUTPUT_FILE=""
TIMEOUT_SECS="${JOB_WAIT_TIMEOUT}"

# Simple arg parsing (only handles submit subcommand currently)
if [ $# -lt 1 ]; then
  usage
  exit 1
fi

SUBCMD="$1"; shift
if [ "$SUBCMD" != "submit" ]; then
  echo "Unsupported subcommand: $SUBCMD" >&2
  usage
  exit 1
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --file)
      FILE="$2"; shift 2;;
    -)
      FILE="-"; shift;;
    --async|--no-wait)
      ASYNC=1; shift;;
    --follow)
      FOLLOW=1; shift;;
    --output)
      OUTPUT_FILE="$2"; shift 2;;
    --timeout)
      TIMEOUT_SECS="$2"; shift 2;;
    --help|-h)
      usage; exit 0;;
    *)
      # positional as file
      if [ -z "$FILE" ]; then
        FILE="$1"
        shift
      else
        echo "Unknown arg: $1" >&2; exit 1
      fi
      ;;
  esac
done

# Determine data source
DATA_ARG=$(data_arg_from_file_or_stdin "$FILE") || exit_with_message 1 "No input provided or file missing. Use --file FILE, pass '-' for stdin, or pipe JSON to stdin."

post_sync() { if [ "$DATA_ARG" = "@-" ]; then curl -sS -X POST "${BASE_URL}/api/v1/backtest/sweeps_sync" -H "Content-Type: application/json" --data-binary @-; else curl -sS -X POST "${BASE_URL}/api/v1/backtest/sweeps_sync" -H "Content-Type: application/json" --data-binary "$DATA_ARG"; fi }

post_async() { if [ "$DATA_ARG" = "@-" ]; then curl -sS -X POST "${BASE_URL}/api/v1/backtest/sweeps" -H "Content-Type: application/json" --data-binary @-; else curl -sS -X POST "${BASE_URL}/api/v1/backtest/sweeps" -H "Content-Type: application/json" --data-binary "$DATA_ARG"; fi }

poll_job() { poll_json_status_url "${BASE_URL}/api/v1/backtest/sweeps/${1}" "$TIMEOUT_SECS"; }

stream_sse() { stream_sse_url "${BASE_URL}/api/v1/backtest/sweeps/${1}/stream"; }

save_and_print() { local json="$1"; if [ -n "$OUTPUT_FILE" ]; then printf '%s' "$json" > "$OUTPUT_FILE"; echo "Saved final JSON to $OUTPUT_FILE"; fi; pretty_print_json "$json"; }

# Main submit flow
if [ "$ASYNC" -eq 0 ]; then
  # Default: wait behavior. Prefer sync endpoint (sweeps_sync) which returns final JSON
  resp=$(if [ "$DATA_ARG" = "@-" ]; then post_sync <&0; else post_sync; fi)
  # If server returned a job-like response (contains jobId), try to detect and wait
  jobid=$(echo "$resp" | (jq -r '.jobId // .job_id // empty' 2>/dev/null || awk 'END{print ""}'))
  if [ -n "$jobid" ]; then
    echo "Submitted jobId=$jobid"
    if [ "$FOLLOW" -eq 1 ]; then
      stream_sse "$jobid"
      save_and_print "$(curl -sS "${BASE_URL}/api/v1/backtest/sweeps/${jobid}")"
      exit 0
    else
      final=$(poll_job "$jobid")
      code=$?
      if [ "$code" -eq 0 ]; then
        save_and_print "$final"
        exit 0
      elif [ "$code" -eq 2 ]; then
        save_and_print "$final"
        exit 2
      else
        echo "Timeout waiting for job" >&2
        echo "You can monitor the job with: curl ${BASE_URL}/api/v1/backtest/sweeps/${jobid}" >&2
        exit 124
      fi
    fi
  else
    # No job id: assume resp is final JSON (sync endpoint)
    save_and_print "$resp"
    exit 0
  fi
else
  # Async: post to async endpoint and print job id/url
  resp=$(if [ "$DATA_ARG" = "@-" ]; then post_async <&0; else post_async; fi)
  if [ "$USE_JQ" -eq 1 ]; then
    echo "$resp" | jq .
  else
    echo "$resp"
  fi
  jobid=$(echo "$resp" | (jq -r '.jobId // .job_id // empty' 2>/dev/null || awk 'END{print ""}'))
  if [ -n "$jobid" ]; then
    echo "Submitted jobId=$jobid"
    echo "Status URL: ${BASE_URL}/api/v1/backtest/sweeps/${jobid}"
  fi
  exit 0
fi
