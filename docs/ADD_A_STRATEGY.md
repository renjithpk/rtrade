# Add a Strategy (Class-Based Discovery)

**Goal:** Add a new trading strategy by dropping one file into `app/strategies/`. No service edits needed.

---

## Quick Start

1. **Create a new file** in `app/strategies/dynamic_staging/`  (e.g. `rsi_pullback.py`).
2. **Define a params model** extending `StrategyCommonParams`.
3. **Subclass `Strategy`** and implement `on_bar(self, bar)`.
4. **Emit trading signals** with `self.emit_signal(ts, action, price, **metadata)`.
5. **Add metadata**: `template`, `params_model`, `description`, and optional `version`.

---

## Instantiation & Metadata

* The runner instantiates strategy classes via `StrategyClass(**params)` where params come from your Pydantic model.
* Accept `**kwargs` or match your model’s field names to avoid errors.
* Optional `data` argument can be provided for indicator auto-attach.
* You can include an optional `version = "x.y.z"` field to track changes to template behavior.
* Avoid heavy imports at module top-level; prefer lazy imports inside `__init__`.

Example:

```python
def __init__(self, symbol: str, fast: int = 10, slow: int = 30, data: object | None = None, **params):
    super().__init__(symbol)
    from app.indicators.sma import SMA  # lazy import
    self.data = data
    self._sma_fast = SMA(period=fast)
    self._sma_slow = SMA(period=slow)
    self.register_indicator(self._sma_fast)
    self.register_indicator(self._sma_slow)
```

---

## Minimal Example

```python
from datetime import datetime
from pydantic import Field
from app.schemas.backtest import StrategyCommonParams
from app.strategies.base import Strategy, StrategyAction, Bar

class RSIPullbackParams(StrategyCommonParams):
    period: int = Field(14, ge=2, description="RSI lookback period")
    oversold: int = Field(30, ge=1, le=50)
    overbought: int = Field(70, ge=50, le=99)

class RSIPullbackStrategy(Strategy):
    template = "rsi-pullback"
    params_model = RSIPullbackParams
    description = "RSI oversold bounce"
    version = "1.0.0"

    def on_bar(self, bar: Bar):
        ts = bar.ts if not isinstance(bar.ts, str) else datetime.fromisoformat(bar.ts.replace("Z", "+00:00"))
        if not self.signals:
            self.emit_signal(ts, StrategyAction.BUY, float(bar.c), reason="first_bar")
```

---

## Required Contract

* **Params Model:** extends `StrategyCommonParams`.
* **Strategy Class:** subclass `Strategy` and implement `on_bar()`.
* **Emit Signals:** `self.emit_signal(ts, action, price, **metadata)` — metadata must be JSON-serializable (floats, ints, strings, small dicts/lists).
* **Metadata:**

  ```python
  template = "your-strategy-name"
  version = "1.0.0"  # optional
  params_model = YourParamsClass
  description = "short summary"
  ```

---

## Backtest API Integration

* Strategies are **auto-discovered** by class type.
* Appears in `/api/v1/backtest/strategies` and `/api/v1/backtest/strategies/templates`.
* Request example:

```json
{
  "symbol": "INFY.NS",
  "interval": "1d",
  "strategy": {
    "template": "rsi-pullback",
    "params": {"commission_bps": 5, "period": 14}
  },
  "initialCapital": 100000,
  "positionSizing": {"type": "use_all_capital"}
}
```


---

## Developer Notes

* Keep `Field(..., description="...")` for UI display.
* Use `deque(maxlen=...)` if storing bar history to prevent memory growth.
* Use a logger: `self._logger = logging.getLogger(f"app.strategies.{self.__class__.__name__}")`.
* `Bar` is a Pydantic model; access fields as attributes (`bar.ts`, `bar.o`, `bar.c`, etc.).
* For indicators: use `self.register_indicator(ind)`; indicators update before `on_bar()`.

## Logging & where to find logs

Strategies should use the provided logger (recommended pattern shown above). At runtime the
application also configures file-based logging so you can inspect strategy output and
per-run debug traces.

- Shared strategy log (all strategies): `logs/strategies.log`
- Per-run logs (one file per backtest/run): `logs/strategies/runs/<template>__<jobId>.log`

Example commands:

```
# Tail the shared strategy logfile (live)
tail -n 200 -f logs/strategies.log

# Tail a particular run file (replace with actual template/job id)
tail -n 200 -f logs/strategies/runs/sma-crossover__29f207e5babb4dcb987a2b05b18dc8df.log

# Grep messages from a particular strategy class
grep "app.strategies.MyStrategy" logs/strategies.log | less
```

strategy logs are written to files and rotated.

---

## Params injection & API contract (brief)

- Top-level backtest fields (`symbol`, `initialCapital`, `startDate`, `endDate`, `interval`) come from the backtest request and are injected by the runner; avoid repeating them in `strategy.params`.
- Control allocation with top-level `positionSizing`; strategy params should only contain strategy-specific knobs.

## Discovery & UI (brief)

- Discovered strategies are exposed via the existing endpoints:
  - `GET /api/v1/backtest/strategies` — minimal listing
  - `GET /api/v1/backtest/strategies/templates` — templates and params metadata (use `view=full` to get JSON schema)

## Signals & response shape (brief)

- Emit signals with `self.emit_signal(ts, action, price, **metadata)`. The engine normalises emitted signals into the canonical `trades`, `equitySeries`, and `metrics` in backtest responses.

## Indicators & auto-attach (brief)

- Register indicators with `self.register_indicator(indicator)` so the backtest runner updates them before `on_bar()`.
- If an indicator exposes a `data` attribute and the strategy exposes `self.data`, register will attempt to auto-attach the series to the indicator.


## Dynamic Reload

You can dynamically reload a modified or new strategy file without restarting the service using the tool. Place strategy files in `app/strategies/dynamic_staging/` for dynamic loading. This folder is a soft link to `backend/app/strategies/dynamic_staging`.

```bash
./scripts/copilot/reload_file.sh sma_crossover_v2.py
```

Example response:

```json
{
  "success": true,
  "file": "sma_crossover_v2.py",
  "strategies_removed": ["sma_crossover_v2"],
  "strategies_added": ["sma_crossover_v2"],
  "errors": []
}
```

This refreshes the strategy registry live — ideal for testing or iterative development. After reloading, use `./scripts/copilot/list_strategies.sh` to verify the strategy appears in the available templates.
