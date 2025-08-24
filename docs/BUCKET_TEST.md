# Bucket Testing Guide

Bucket testing evaluates an existing strategy across multiple symbols or configurations for robustness. Reuse existing buckets to avoid recreation.

## Overview
- **Purpose**: Assess strategy performance on diverse data without new setups.
- **Tools**: `./scripts/copilot/list_buckets.sh` to list, `./scripts/copilot/bucket_test.sh` to evaluate.
- **Prerequisites**: Backend server running, buckets exist.

## Quick Start
1. **List Available Buckets**:
   ```bash
   ./scripts/copilot/list_buckets.sh
   ```
   - Shows buckets with IDs, symbols, and strategies.

2. **Select a Bucket**: If multiple, choose one by ID (e.g., `custom-india-bucket-nse`).

3. **Run Evaluation**:
   ```bash
   ./scripts/copilot/bucket_test.sh submit --id <selected-bucket-id> --evaluate-only --output bucket_results.json
   ```
   - Evaluates the bucket's strategy on its symbols and saves results.

4. **Analyze Results**:
   - Use `jq`:
     ```bash
     jq '.result.summary' bucket_results.json
     ```
   - Check metrics like `netProfit`, `winRate`, and rankings.
