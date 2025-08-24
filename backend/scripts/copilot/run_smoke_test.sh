#!/usr/bin/env bash
set -e
set -o pipefail

# --- Config ---
VENV_DIR="venv"
BASE_MODULE="app.strategies.dynamic_staging"
TEST_FILE="tests/strategies/test_smoke_template.py"

# --- Check argument ---
if [ -z "$1" ]; then
  echo "Usage: $0 <strategy_name>"
  echo "Example: $0 sma_crossover_v2"
  exit 1
fi

STRATEGY_NAME="$1"
MODULE_PATH="${BASE_MODULE}.${STRATEGY_NAME}"

if ! command -v poetry >/dev/null 2>&1 || [ ! -f "pyproject.toml" ]; then
  echo "Error: this project expects Poetry."
  echo "Install Poetry and ensure you're in the project root where pyproject.toml lives."
  echo "Visit https://python-poetry.org/ for install instructions."
  exit 1
fi

# --- Run smoke test via Poetry ---
echo "Running smoke test for strategy: ${STRATEGY_NAME} using Poetry"
PYTHONPATH=. SMOKE_STRATEGY_MODULE="${MODULE_PATH}" poetry run pytest "${TEST_FILE}" -q
