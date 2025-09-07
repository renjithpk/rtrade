## Backtesting backend (concise design)

This page summarizes how backtests run in the backend today. It covers the API, request/response shapes, providers, timezone behavior, strategies, and a tiny example. All routes use the prefix /api/v1.

## How it works

- Route → Service → Strategy → MarketData → Provider → Cache
  - POST /backtest calls BacktestService.run_generic
  - Strategies are registered via a small registry and run on OHLCV rows
  - MarketDataService fetches and caches OHLCV, converting timestamps to the requested timezone
  - Providers: Yahoo (default) or CSV (for fixtures/tests)

  ## Old (current design and layout)

  The sections below describe the current, deployed design and layout. Keep this section as the "old" reference while the migration proceeds.

### Old directory layout

```
app/
  api/
    v1/
      routes_backtest.py
      routes_market.py
  engine/
    backtest_engine.py
    executor.py
    portfolio.py
  providers/
    csv_provider.py
    yahoo_provider.py
  strategies/
    sma_cross.py
    registry.py
  services/
    backtest.py
    market_data.py
  schemas/
    backtest.py
  data/
    cache/
    loaders/
    csv_provider/ 
  mcp/
    rtrade_mcp.py
project-docs/
tests/
```

## New (proposed directory layout, phase-based)

The section below describes the proposed new layout and migration plan. This is intentionally separate from the "Old" section above.

### High level goals

- Introduce clear API surfaces for market data, strategies, and backtest runner.
- Migrate conservatively: copy first, add shims, then swap imports.
- Keep the service and API stable throughout.

## Proposed directory layout (phase-based, conservative)

When we migrate to a clearer API surface we should do it incrementally. The plan below is conservative: copy files into the new layout first, run tests, then replace originals with thin shims that re-export from the new locations.

```
app/
  api/
  core/
  data/                # existing data cache and duckdb files
  market/              # NEW: providers + loaders + market adapters
    providers/
      csv_provider.py
      yahoo_provider.py
    loaders/
      yf_loader.py
  strategy/            # NEW: strategy API surface (registry, base classes, adapters)
    base.py
    registry.py
    builtin/            # optional: eventual home for internal builtin strategies
  backtest/            # NEW: backtest engine and executor (eventual replacement for app/engine)
    executor.py
    runner.py
  strategies/          # existing concrete strategies (kept during migration)
  services/
  schemas/
```

Migration notes
- Phase 1: Copy-only. Create `app/market`, `app/strategy`, `app/backtest` and copy providers/loaders/engine files there. Do not change imports. Run tests.
- Phase 2: Add lightweight shims at original paths that re-export from new paths to preserve import compatibility.
- Phase 3: Switch internal imports to the new layout, run tests, then remove old files. (Completed — `app/backtest` is now the canonical implementation; `app/engine` is a compatibility shim and previous backups removed.)
- Always prefer copy-first so CI and live API remain runnable during work.

## API contracts

BacktestRequest (body)
- symbol: string (e.g., "INFY.NS")
- interval: "1m" | "5m" | "15m" | "1h" | "1d" | "1wk"
- adjust: "none" | "split" | "div" | "all" (default: "split")
- startDate, endDate: ISO-8601 strings or datetimes (interpreted in response_tz)
- strategy: { template: string; params: object }
- initialCapital: number
- positionSizing: { type: "use_all_capital" }  // REQUIRED
- slippagePct?, commissionPerTrade?: not used by engine (use strategy params instead)
- response_tz?: IANA TZ name or offset (default: "Asia/Kolkata")

BacktestResult (response)
- trades: [{ id, entryTs, exitTs?, entryPrice, exitPrice?, size, pnl?, side, status }]
- equitySeries: [{ ts, equity }]
- metrics: { netProfit, maxDrawdown?, winRate?, totalTrades, avgTrade?, winTrades?, lossTrades?, largestWin?, largestLoss?, CAGR? }
- summaryCsv?: string
- errors?: string[]

Note: The actual response model in code is `BacktestResultOut` which maps to this contract.

## Endpoints

- POST /api/v1/backtest → run a backtest (response: BacktestResult)
- GET  /api/v1/backtest/strategies → list available strategies
  - Query: view=full to include JSON schemas and parameter splits
- GET  /api/v1/backtest/strategies/templates → minimal templates with param order
  - Query: view=full to include enriched parameter metadata

## MCP Server Tools

The MCP server (`mcp/rtrade_mcp.py`) exposes additional backtest functionality:

**Individual Backtests**
- Strategy-specific functions: `backtest_{strategy_name}(symbol, strategy_params, ...)` → BacktestResult JSON
- `backtest_run(request)` → generic backtest using BacktestRequest dict

**Batch Backtests** (parameter optimization)
- Strategy-specific batch functions: `batch_backtest_{strategy_name}(symbol, paramsList, ...)` → ranked summary

**Market Data Tools**
- `market_search(q, exchange?, ...)` → symbol search results
- `market_ohlcv(symbol, interval, start?, end?, ...)` → OHLCV data

Batch backtest response format:
- `summary`: list of ranked results with params and metrics
- `results`: (optional, when includeDetails=true) full trades and equity series per run
- Ranking: primary by netProfit (desc), tiebreak by maxDrawdown (asc) then winRate (desc)

## Position Sizing

The backtest engine requires explicit position sizing through the mandatory `positionSizing` field in BacktestRequest:

**Position Sizing Type:**
- `use_all_capital` (required): Uses all available capital for each trade
  - Calculates shares = floor(available_cash / entry_price) after accounting for commission
  - Maximizes capital utilization and provides realistic CAGR calculations

**Breaking Change from `stake`:**
- The legacy `stake` parameter (fixed units per trade) is no longer supported
- Requests containing `stake` parameter will be rejected with validation error
- `positionSizing` field is now mandatory for all backtest requests

**Example:**
```json
// Use all available capital (required)
{ "positionSizing": { "type": "use_all_capital" } }
```

## Strategies

Strategies are dynamically registered via the strategy registry. Use the API endpoints to discover available strategies and their parameters:
- GET /api/v1/backtest/strategies → list all available strategies
- GET /api/v1/backtest/strategies/templates → get strategy templates with parameter details

Notes
- All strategies inherit common fields: commission_bps (round-trip bps)
- The legacy stake parameter has been removed; positionSizing is now required
- Strategy-specific parameters are defined in their respective param models
- Position sizing is handled at the backtest engine level, not within individual strategies
- Top-level slippage/commission in BacktestRequest are currently ignored

## Providers and headers

Per-request headers let you pick a data source and fixtures:
- X-Provider: csv | yahoo (default: yahoo)
- X-Data-Dir: CSV folder for csv provider (default: <repo-root>/data/csv_provider — can be overridden via Settings.data_dir or DATA_DIR env)
- X-Symbols-CSV: optional custom symbols CSV for /market/search

CSV file resolution (CsvProvider)
- Tries: SYMBOL_interval.csv, SYMBOL.interval.csv, SYMBOL/interval.csv
- For daily, also tries: SYMBOL.csv

## Timezone

- response_tz controls the timezone for OHLCV, trades, and equity timestamps
- Default: Asia/Kolkata; values like "UTC", "Asia/Kolkata", or "+05:30" are accepted
- MarketDataService converts timestamps before returning

## Market session metadata (removed)

The `marketMeta` payload was removed from OHLCV responses to simplify the API and avoid expensive calendar/holiday lookups.

UIs should infer session boundaries and holidays from the OHLCV data itself (gaps in timestamps, missing bars during local sessions) or use a separate calendar service if needed.

## Errors

- 200: success; 400/422: invalid input; 404: missing data; 500: strategy/runtime error
- Response may include errors: string[]; when present, result fields can be empty

## Minimal example

Run a daily SMA crossover backtest using CSV fixtures with full capital utilization:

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
    "positionSizing": {"type": "use_all_capital"},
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
- MCP Server: `mcp/rtrade_mcp.py` (stdio server with backtest and market data tools)
- Schemas: `app/schemas/backtest.py` (BacktestRequest, BacktestResultOut, Trade, Metrics)

### Position Sizing Implementation

**Migration Strategy:**
1. Add mandatory `positionSizing` field to `BacktestRequest` schema
2. Remove `stake` parameter from all strategy schemas (breaking change)
3. Add validation to reject requests containing legacy `stake` parameter
4. Update backtest engine to process position sizing logic before calling strategies
5. Update all MCP tools to require `positionSizing` field
6. Initially implement only `use_all_capital` type; additional types to be added later

**Engine Changes:**
- Position sizing logic should be implemented in the backtest service layer, not in individual strategies
- Strategies should receive the calculated number of shares/units rather than doing the calculation themselves
- The engine should handle insufficient funds scenarios gracefully
- Commission calculations should account for the actual position size

**Backward Compatibility:**
- BREAKING CHANGE: No backward compatibility for `stake` parameter
- Requests with `stake` parameter will return 400 Bad Request with validation error
- All clients must migrate to use mandatory `positionSizing` field

This page is the single source of truth for the current backtesting backend.

## Strategy-registered indicators — contract for backtests (finalized)

Goal: When a Strategy creates and registers indicator objects in its `__init__` (for example
`self._sma_fast = SMA(period=10)` followed by `self.register_indicator(self._sma_fast)`), the
backtest service will capture those indicator series and return them in the backtest response so
the UI can plot the exact series the strategy used to generate signals.

Design decisions (finalized):
  captured and returned by backtest. UI-added, independent indicators remain separate and are
  handled by the UI compute flow.
  indicator instance cannot be matched to a named attribute, the engine will generate a
  deterministic fallback key of the form `{strategy_template}:{IndicatorClass}:{index}`.
  (runtime-capture). This guarantees bit-for-bit parity between what the strategy read when it
  emitted signals and what is returned for inspection.
  mismatch in lengths, etc.) the backtest should fail and return a 5xx-like error visible in the
  `errors` field so issues are surfaced immediately.
  shape simple for the UI to consume.
  the run (same timezone and ordering). Warm-up values are represented as `null`.
  for now the engine will return the full series after the run completes.

Response shape (addition to BacktestResultOut)

The backtest response now returns lightweight metadata for captured indicators and the canonical
OHLCV rows used for the run. The UI should call the compute endpoint to obtain full series when
needed. Fields added:

- `ohlcvRows`: an array of OHLCV row objects (timestamps preserved and in the requested timezone)
- `indicatorMeta`: mapping keyed by stable indicator keys (attribute name or fallback) containing
  `{ id, params, kind, yAxis, length }` where `length` is the number of lines the indicator
  exposes.

Example (snippet)

```json
{
  "trades": [...],
  "equitySeries": [...],
  "metrics": {...},
  "ohlcvRows": [
    { "ts": "2024-09-16T05:30:00+05:30", "o": 100, "h": 105, "l": 99, "c": 103, "v": 120000 }
  ],
  "indicatorMeta": {
    "_sma_fast": { "id": "sma", "params": { "period": 10 }, "kind": "overlay", "yAxis": "price", "length": 1 },
    "_sma_slow": { "id": "sma", "params": { "period": 30 }, "kind": "overlay", "yAxis": "price", "length": 1 }
  },
  "errors": null
}
```

For UI implementers: prefer using the `x` timestamps as the x-axis for all indicator lines. Each
`lines[].y` array aligns 1:1 with `x` and uses `null` for warm-up periods. The top-level `indicators`
object keys match the strategy attribute names, making it straightforward to map indicators to
controls in the strategy UI.

Implementation notes (where to change code)
  `run_strategy`) and convert each indicator's `lines` to `IndicatorResult` using OHLCV timestamps
  for `x` and `Line.as_list()` for `y` values.
  `app/schemas/backtest.py` (`BacktestResultOut`).
  asserts `_sma_fast` and `_sma_slow` are present, aligned, and include warm-up nulls.

Security and performance
  limit to a reasonable default if needed). Caching of indicator series is deferred (not enabled
  now per requirements).

