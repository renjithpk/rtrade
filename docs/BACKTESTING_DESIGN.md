## Backtesting backend (concise design)

This page summarizes how backtests run in the backend today. It covers the API, request/response shapes, providers, timezone behavior, strategies, and a tiny example. All routes use the prefix /api/v1.

## How it works

- Route → Service → Strategy → MarketData → Provider → Cache
  - POST /backtest calls BacktestService.run_generic
  - Strategies are registered via a small registry and run on OHLCV rows
  - MarketDataService fetches and caches OHLCV, converting timestamps to the requested timezone
  - Providers: Yahoo (default) or CSV (for fixtures/tests)

## API contracts

BacktestRequest (body)
- symbol: string (e.g., "INFY.NS")
- interval: "1m" | "5m" | "15m" | "1h" | "1d" | "1wk"
- adjust: "none" | "split" | "div" | "all" (default: "split")
- startDate, endDate: ISO-8601 strings or datetimes (interpreted in response_tz)
- strategy: { template: string; params: object }
- initialCapital: number
- slippagePct?, commissionPerTrade?: not used by engine (use strategy params instead)
- response_tz?: IANA TZ name or offset (default: "Asia/Kolkata")

BacktestResult (response)
- trades: [{ id, entryTs, exitTs?, entryPrice, exitPrice?, size, pnl?, side, status }]
- equitySeries: [{ ts, equity }]
- metrics: { netProfit, maxDrawdown?, winRate?, totalTrades, avgTrade?, winTrades?, lossTrades?, largestWin?, largestLoss?, CAGR? }
- summaryCsv?: string
- errors?: string[]

## Endpoints

- POST /api/v1/backtest → run a backtest (response: BacktestResult)
- GET  /api/v1/backtest/strategies → list available strategies
  - Query: view=full to include JSON schemas and parameter splits
- GET  /api/v1/backtest/strategies/templates → minimal templates with param order

## Strategies (built-in)

- sma-crossover: params { fast, slow, commission_bps=0, stake=1 }
- rsi-pullback: params { period=14, oversold=30, overbought=70, commission_bps, stake }
- bollinger-breakout: params { period=20, mult=2.0, commission_bps, stake }

Notes
- Common fields exist across strategies: commission_bps (round-trip bps) and stake (units per trade)
- Top-level slippage/commission in BacktestRequest are currently ignored

## Providers and headers

Per-request headers let you pick a data source and fixtures:
- X-Provider: csv | yahoo (default: yahoo)
- X-Data-Dir: CSV folder for csv provider (default from settings)
- X-Symbols-CSV: optional custom symbols CSV for /market/search

CSV file resolution (CsvProvider)
- Tries: SYMBOL_interval.csv, SYMBOL.interval.csv, SYMBOL/interval.csv
- For daily, also tries: SYMBOL.csv

## Timezone

- response_tz controls the timezone for OHLCV, trades, and equity timestamps
- Default: Asia/Kolkata; values like "UTC", "Asia/Kolkata", or "+05:30" are accepted
- MarketDataService converts timestamps before returning

## Market session metadata (for UI filtering)

Every OHLCV response includes optional `marketMeta` with session details to help UIs hide non‑working hours and holidays without a separate calendar call.

Contract (additive)
- `OHLCVResponse` now has:
  - `marketMeta?: {
      exchange?: string;              // e.g., "NSE", "BSE", "NYSE"
      timezone: string;               // IANA, matches response_tz (e.g., "Asia/Kolkata")
      tradingWeekdays: number[];      // ISO 1..7 (Mon..Sun), default [1,2,3,4,5]
      sessionLocal: { start: string; end: string }; // HH:MM in local time (e.g., 09:15–15:30)
      holidays?: string[];            // YYYY-MM-DD; may be empty
      nonTradingDates?: string[];     // YYYY-MM-DD, best-effort
    }`

Example
```
{
  "symbol": "INFY.NS",
  "interval": "1d",
  "adjust": "split",
  "rows": [ /* ... */ ],
  "marketMeta": {
    "exchange": "NSE",
    "timezone": "Asia/Kolkata",
    "tradingWeekdays": [1,2,3,4,5],
    "sessionLocal": { "start": "09:15", "end": "15:30" },
    "holidays": [],
    "nonTradingDates": ["2025-09-07"]
  }
}
```

Usage (UI)
- Daily: exclude any date not in `tradingWeekdays`, and dates in `holidays`/`nonTradingDates`.
- Intraday: filter bars to the `sessionLocal` window in `timezone` on the indicated weekdays.
- Fallbacks: if `holidays` is empty, rely on gaps in data; if `exchange` is missing, still use `tradingWeekdays` and `sessionLocal`.

## Errors

- 200: success; 400/422: invalid input; 404: missing data; 500: strategy/runtime error
- Response may include errors: string[]; when present, result fields can be empty

## Minimal example

Run a daily SMA crossover backtest using CSV fixtures:

```
curl -X POST http://127.0.0.1:8000/api/v1/backtest \
  -H 'Content-Type: application/json' \
  -H 'X-Provider: csv' \
  -d '{
    "symbol": "INFY.NS",
    "interval": "1d",
    "startDate": "2024-08-22T00:00:00+05:30",
    "endDate": "2024-10-01T00:00:00+05:30",
    "strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
    "initialCapital": 100000,
    "response_tz": "Asia/Kolkata"
  }'
```

## Implementation pointers (for maintainers)

- Routes: `app/api/v1/routes_backtest.py`
- Service: `app/services/backtest.py` (registry-driven `run_generic`)
- Strategies: `app/strategies/*.py` (registered via `registry.register`)
- Market data: `app/services/market_data.py` (DuckDB-backed search, parquet cache)
- Providers: `app/providers/yahoo_provider.py`, `app/providers/csv_provider.py`
- Timezone helpers: `app/core/timezone.py`

This page is the single source of truth for the current backtesting backend.
