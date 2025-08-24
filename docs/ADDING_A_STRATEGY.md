## Add a Strategy (2‑minute guide)

Goal: Drop one file into `app/strategies/` and it’s auto‑discovered. No service edits.

What you implement
1) Params model (Pydantic) — extend `StrategyCommonParams` for shared knobs.
2) Adapter function — `run(params, rows) -> { equity: [...], trades: [...] }`.
3) Register it — `@register("your-template", params_model=YourParams, description="...")`.

Minimal template (copy/paste)
```python
from datetime import datetime
from typing import Any, List, Dict
import pandas as pd
from pydantic import BaseModel, Field
from app.schemas.market import Interval
from app.schemas.backtest import StrategyCommonParams
from app.strategies.registry import register


class RSIPullbackParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0, description="Starting capital")
    period: int = Field(14, ge=2, description="RSI lookback")
    oversold: int = Field(30, ge=1, le=50)
    overbought: int = Field(70, ge=50, le=99)
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1


@register("rsi-pullback", params_model=RSIPullbackParams, description="RSI oversold bounce")
def run(params: RSIPullbackParams, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    df = pd.DataFrame(rows)
    if df.empty:
        return {"params": params.model_dump(), "equity": [], "trades": []}
    df["ts"], df["c"] = pd.to_datetime(df["ts"]), df["c"].astype(float)
    df.sort_values("ts", inplace=True)
    # TODO: signals + simulation → build equity/trades
    return {"params": params.model_dump(), "equity": [], "trades": []}
```

Drop this file under `app/strategies/`. Autodiscovery makes the template `rsi-pullback` available.

Adapter contract
- Signature: `def run(params: ParamsModel, rows: list[dict]) -> dict`
- Return keys:
  - `equity`: list of `{ ts, equity }`
  - `trades`: list with `{ id, entryTs, exitTs?, entryPrice, exitPrice?, size, pnl?, side, status }`

API contract (cheatsheet)
- Run backtest (POST `/api/v1/backtest`)
  - Top‑level: `symbol`, `interval`, `startDate`, `endDate`, `initialCapital`, `response_tz`
  - Strategy: `{ "template": "your-template", "params": { ... } }`
    - Common params (inherit via `StrategyCommonParams`): `commission_bps`, `stake`
    - Strategy params: your fields (e.g., `fast`, `slow`)

Example request
```
{
  "symbol": "INFY.NS",
  "interval": "1d",
  "startDate": null,
  "endDate": null,
  "strategy": {
    "template": "sma-crossover",
    "params": {"commission_bps": 5, "stake": 1, "fast": 5, "slow": 10}
  },
  "initialCapital": 100000,
  "response_tz": "Asia/Kolkata"
}
```

Parameter rules
- Don’t include `symbol`, `cash`, `start`, `end`, `interval` inside `strategy.params` — they’re injected from the top‑level (`cash` = `initialCapital`).
- If duplicated, top‑level wins. Params are validated by your Pydantic model.

Discovery for UI
- Minimal listing (default): `GET /api/v1/backtest/strategies` → `{ strategies: [{ name, description, requestTemplate }] }`
- Templates (UI‑ready): `GET /api/v1/backtest/strategies/templates` → `{ templates: [{ template, version, params, paramOrder }] }`
- Full (on demand): `GET /api/v1/backtest/strategies?view=full` (includes schemas for advanced tooling).

Response shape
- `trades`: list of trades (see fields above)
- `equitySeries`: list of `{ ts, equity }`
- `metrics`: `{ netProfit, maxDrawdown?, winRate, totalTrades, avgTrade, winTrades, lossTrades, largestWin, largestLoss, CAGR? }`

Dev tips
- Offline runs: add headers `X-Provider: csv` and optionally `X-Data-Dir: app/data/datasets`.
- Keep param Field descriptions — they show up in JSON schema (useful when `view=full`).

