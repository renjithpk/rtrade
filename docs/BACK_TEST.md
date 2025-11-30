# Backtesting Guide

Backtesting evaluates a strategy on historical data for a single symbol/configuration. Use this for quick tests before bucket evaluation.

## Overview
- **Purpose**: Simulate trades on past data to measure performance metrics.
- **Tools**: `./scripts/copilot/run_backtest.sh` for single runs.
- **Prerequisites**: Backend server running, strategy loaded (see `project-docs/ADD_A_STRATEGY.md`).

## Quick Start
1. **Create a Backtest Request JSON** (e.g., `backtest_request.json`):
   ```json
   {
     "symbol": "AAPL",
     "interval": "1d",
     "strategy": {
       "template": "sma-crossover-simple",
       "params": {"fast": 10, "slow": 20}
     },
     "initialCapital": 10000,
     "positionSizing": {"type": "use_all_capital"}
   }
   ```

2. **Run the Backtest**:
   ```bash
   ./scripts/copilot/run_backtest.sh < backtest_request.json > backtest_result.json
   ```

3. **Analyze Results**:
   - Use `jq`:
     ```bash
     jq '.metrics' backtest_result.json
     ```
   - Check `netProfit`, `maxDrawdown`, `winRate`, etc.

## Best Practices
- Test on out-of-sample data.
- Vary params for optimization.
- Use realistic capital and position sizing.

## Troubleshooting
- Invalid JSON? Check syntax.
- Strategy not found? Use `./scripts/copilot/list_strategies.sh`.
