# Dynamic Strategy Staging

This directory is used for experimental strategy files created by Copilot or during development.

**Note:** For full strategy development docs, see `project-docs/copilot/copilot-instructions.md` and `docs/adding-a-strategy.md`.

## Quick usage

1. **Write your strategy file here** with a descriptive name:
   ```
   app/strategies/dynamic_staging/my_experiment_strategy.py
   ```

2. **Call reload endpoint** to pick it up:
   ```bash
   curl -X POST http://localhost:8000/api/v1/backtest/strategies/reload?force=true
   ```
   
   Or use the helper script:
   ```bash
   ../../scripts/copilot/reload_strategies.sh
   ```

3. **Verify it's loaded**:
   ```bash
   curl http://localhost:8000/api/v1/backtest/strategies | jq '.strategies[] | select(.name=="your-template-name")'
   ```

4. **Run experiments**:
   ```bash
   cat request.json | ../../scripts/copilot/run_backtest.sh
   ```

5. **After testing, promote to production**:
   - Move file to `app/strategies/` (parent directory)
   - Add unit tests in `tests/`
   - Commit via PR

## Strategy File Requirements

Your strategy file must follow the class-based contract (see `project-docs/ADDING_A_STRATEGY.md`):

```python
from datetime import datetime
from pydantic import Field
from app.schemas.backtest import StrategyCommonParams
from app.strategies.base import Strategy, StrategyAction, Bar


class MyStrategyParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0)
    # Add your custom params here
    period: int = Field(14, ge=2)


class MyStrategy(Strategy):
    # Required metadata
    template = "my-strategy"  # unique identifier
    params_model = MyStrategyParams
    description = "Brief description for UI"

    def __init__(self, symbol: str, period: int = 14):
        super().__init__(symbol)
        self.period = period

    def on_bar(self, bar: Bar) -> None:
        # Your strategy logic here
        ts = bar.ts
        if isinstance(ts, str):
            ts = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        price = float(bar.c)
        
        # Example: emit buy signal on first bar
        if not self.signals:
            self.emit_signal(ts, StrategyAction.BUY, price, reason="example")
```

## Notes

- Files in this directory are **not automatically committed** to the repository
- Always reload after creating/editing files
- This is a staging area for experiments; promote successful strategies to parent directory
- Discovery ignores files starting with `_` or `.` (use for drafts/templates)
