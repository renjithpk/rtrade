#!/bin/bash

# Test script to validate backend SSE completion events
# This submits a backtest and monitors SSE stream for completion

set -e

BASE_URL="http://localhost:8000"
COLOR_GREEN='\033[0;32m'
COLOR_RED='\033[0;31m'
COLOR_YELLOW='\033[1;33m'
COLOR_BLUE='\033[0;34m'
COLOR_NC='\033[0m' # No Color

echo -e "${COLOR_BLUE}========================================${COLOR_NC}"
echo -e "${COLOR_BLUE}Backtest Completion Event Test${COLOR_NC}"
echo -e "${COLOR_BLUE}========================================${COLOR_NC}"

# Step 1: Start SSE stream FIRST (before submitting backtest)
echo -e "\n${COLOR_YELLOW}[1/4] Starting SSE stream...${COLOR_NC}"

SSE_OUTPUT=$(mktemp)
SSE_FOUND=$(mktemp)
echo "0" > "$SSE_FOUND"

# Start SSE stream in background BEFORE submitting backtest
curl -N -s "${BASE_URL}/api/v1/jobs/stream" > "$SSE_OUTPUT" &
SSE_PID=$!

# Give SSE connection time to establish
sleep 1

echo -e "${COLOR_GREEN}✓ SSE stream connected${COLOR_NC}"

# Step 2: Submit backtest
echo -e "\n${COLOR_YELLOW}[2/4] Submitting backtest...${COLOR_NC}"

BACKTEST_RESPONSE=$(curl -s "${BASE_URL}/api/v1/backtest" \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "symbol":"HDFCBANK.BO",
    "interval":"1d",
    "adjust":"split",
    "startDate":"2025-04-14T00:00:00.000Z",
    "endDate":"2025-10-14T00:00:00.000Z",
    "strategy":{
      "template":"ema-crossover",
      "params":{"commission_bps":0,"fast":5,"slow":13}
    },
    "initialCapital":100000,
    "positionSizing":{"type":"use_all_capital"},
    "response_tz":"Asia/Kolkata"
  }')

JOB_ID=$(echo "$BACKTEST_RESPONSE" | jq -r '.jobId')
JOB_STATUS=$(echo "$BACKTEST_RESPONSE" | jq -r '.status')

if [ -z "$JOB_ID" ] || [ "$JOB_ID" = "null" ]; then
  echo -e "${COLOR_RED}❌ Failed to submit backtest${COLOR_NC}"
  echo "$BACKTEST_RESPONSE" | jq .
  exit 1
fi

echo -e "${COLOR_GREEN}✓ Backtest submitted${COLOR_NC}"
echo -e "  Job ID: ${COLOR_BLUE}${JOB_ID}${COLOR_NC}"
echo -e "  Status: ${JOB_STATUS}"

# Step 3: Monitor SSE output for completion event
echo -e "\n${COLOR_YELLOW}[3/4] Monitoring SSE stream for completion event...${COLOR_NC}"

# Check if our job ID appears in the SSE output
TIMEOUT=10
ELAPSED=0
FOUND=0

while [ $ELAPSED -lt $TIMEOUT ]; do
  # Check if SSE file contains our job ID and completed event
  # SSE format has 'event: job.completed' on one line and 'data: {"jobId":"..."}' on another
  if [ -f "$SSE_OUTPUT" ]; then
    # Look for event type and data containing our job ID
    if grep -q "event: job.completed" "$SSE_OUTPUT" && grep -q "\"jobId\":\"$JOB_ID\"" "$SSE_OUTPUT"; then
      FOUND=1
      echo -e "\n${COLOR_GREEN}✓ Found completion event in SSE stream${COLOR_NC}"
      break
    fi
  fi
  
  # Show progress
  printf "\r  Elapsed: %ds / %ds" $ELAPSED $TIMEOUT
  
  sleep 1
  ELAPSED=$((ELAPSED + 1))
done

echo "" # New line after progress

# Kill SSE stream
kill $SSE_PID 2>/dev/null || true
wait $SSE_PID 2>/dev/null || true

# Step 4: Results
echo -e "\n${COLOR_BLUE}========================================${COLOR_NC}"
echo -e "${COLOR_BLUE}Results${COLOR_NC}"
echo -e "${COLOR_BLUE}========================================${COLOR_NC}"

if [ $FOUND -eq 1 ]; then
  echo -e "\n${COLOR_GREEN}✅ SUCCESS: Completion event received!${COLOR_NC}"
  echo -e "\nSSE Events for job ${JOB_ID}:"
  echo -e "${COLOR_BLUE}$(grep "$JOB_ID" "$SSE_OUTPUT" | head -20)${COLOR_NC}"
  
  # Extract timing info if available
  if grep "$JOB_ID" "$SSE_OUTPUT" | grep -q "job.started"; then
    echo -e "\n${COLOR_GREEN}✓ job.started event received${COLOR_NC}"
  fi
  if grep "$JOB_ID" "$SSE_OUTPUT" | grep -q "job.completed"; then
    echo -e "${COLOR_GREEN}✓ job.completed event received${COLOR_NC}"
  fi
  
  EXIT_CODE=0
else
  echo -e "\n${COLOR_RED}❌ FAILURE: No completion event received within ${TIMEOUT}s${COLOR_NC}"
  echo -e "\nDebugging info:"
  echo -e "  Job ID: ${JOB_ID}"
  echo -e "  Expected event: job.completed with jobId=${JOB_ID}"
  echo -e "\nTry manually checking the stream:"
  echo -e "  ${COLOR_YELLOW}curl -N ${BASE_URL}/api/v1/jobs/stream | grep ${JOB_ID}${COLOR_NC}"
  
  EXIT_CODE=1
fi

# Cleanup
rm -f "$SSE_OUTPUT" "$SSE_FOUND"

echo -e "\n${COLOR_BLUE}========================================${COLOR_NC}"
exit $EXIT_CODE
