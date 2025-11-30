# COPILOT INSTRUCTIONS

Purpose
- Read this file first when generating or improving strategies with Copilot in this repo.
- Primary objective: implement, test, and iteratively improve strategies to increase robust out-of-sample profit while respecting safety and reproducibility constraints.

Read order (strict)
1. `project-docs/ADD_A_STRATEGY.md` — canonical contract (params model, metadata, discovery rules).
2. `app/strategies/dynamic_staging/sma_crossover_v2.py` — concrete example to mimic (or see dynamic_staging/README.md).
3. `./scripts/copilot/run_smoke_test.sh <strategy_name>` - smoke test strategy
4. `project-docs/BACK_TEST.md` - backtesting individual strategies
5. `project-docs/BUCKET_TEST.md` - bucket testing for robustness

## Workflow for Copilot
1. Read all docs in order.
2. Add/modify strategy in `app/strategies/dynamic_staging/`.
3. Reload with `./scripts/copilot/reload_file.sh`.
4. Smoke test with pytest.
5. Backtest single configs; review results (netProfit, winRate, etc.).
6. Improve strategy based on backtest feedback.
7. Bucket test for robustness; review aggregated results.
8. If bucket underperforms, select top/low-performing symbol, backtest individually, improve strategy.
9. Re-bucket test and iterate until satisfactory.

