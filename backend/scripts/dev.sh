#!/usr/bin/env bash
set -e
# backend
(cd backend && poetry run uvicorn app.main:app --reload --port 8000) &
B1=$!
# ui
(cd ui && npm run dev) &
B2=$!
wait $B1 $B2
