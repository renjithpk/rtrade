#!/usr/bin/env bash
# Run a backtest synchronously
# Usage: ./run_backtest.sh [--create-job] [--file FILE|-] 

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
init_common
CREATE_JOB=false
FILE=""

while [[ $# -gt 0 ]]; do
  case $1 in
    --create-job)
      CREATE_JOB=true
      shift
      ;;
    --file)
      if [[ $# -lt 2 ]]; then
        echo "Error: --file requires a FILE argument" >&2
        exit 1
      fi
      FILE="$2"
      shift 2
      ;;
    -)
      FILE="-"
      shift
      ;;
    *)
      echo "Unknown option: $1"
      echo "Usage: $0 [--create-job] [--file FILE | -]"
      exit 1
      ;;
  esac
done

DATA_ARG=$(data_arg_from_file_or_stdin "$FILE") || exit_with_message 1 "No input provided. Use --file FILE, pass '-' for stdin, or pipe JSON to stdin."

URL="${BASE_URL}/api/v1/backtest/sync"
if [ "$CREATE_JOB" = true ]; then
  URL="${URL}?create_job=true"
fi

if [ "$DATA_ARG" = "@-" ]; then
  resp=$(curl -s -X POST "$URL" -H "Content-Type: application/json" --data-binary @- <&0)
else
  resp=$(curl -s -X POST "$URL" -H "Content-Type: application/json" --data-binary "$DATA_ARG")
fi
pretty_print_json "$resp"
