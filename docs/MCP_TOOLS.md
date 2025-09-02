## MCP tools for RTrade backend

This page lists the MCP stdio server tools exposed by `mcp/rtrade_mcp.py` and how to call them. These tools are designed to be agent-friendly with clear, typed parameters and predictable outputs.

Server config
- Entry: `mcp/rtrade_mcp.py` (runs with Python in the Poetry venv)
- Example VS Code config: `.vscode/mcp.json`
- Env vars affecting data access:
  - `RTRADE_PROVIDER`: `yahoo` (default) or `csv`
  - `RTRADE_DATA_DIR`: CSV data directory (for csv provider)
  - `RTRADE_SYMBOLS_CSV`: optional symbols index CSV for search

Common value enums
- interval: `1m`, `5m`, `15m`, `1h`, `1d`, `1wk`
- adjust: `none`, `split`, `div`, `all` (default `split`)
- response_tz: IANA TZ names like `UTC`, `Asia/Kolkata`

Available tools

1) market_search(q, exchange?, instrument?, exact=false, limit=50, offset=0, include_inactive=false, sort="relevance", locale?)
- Purpose: DuckDB-backed symbol search
- Returns: `{ matches: [...], total: number, ... }`

2) market_ohlcv(symbol, interval="1d", start?, end?, adjust="split", response_tz="UTC")
- Purpose: Fetch OHLCV series for a symbol
- Returns: `{ rows: [{ ts, o, h, l, c, v }...], meta: {...} }`

3) backtest_strategies(view?)
- Purpose: List strategies registered in `app/strategies`
- view: when set to `full`, includes JSON Schemas and UI splits
- Returns: `{ strategies: [...] }`

4) backtest_sma_crossover(symbol, fast=10, slow=30, interval="1d", startDate?, endDate?, initialCapital=100000, commission_bps=0.0, stake=1, adjust="split", response_tz="Asia/Kolkata")
- Strategy template: `sma-crossover`
- Returns: BacktestResult `{ trades, equitySeries, metrics, summaryCsv?, errors? }`

5) backtest_rsi_pullback(symbol, period=14, oversold=30, overbought=70, interval="1d", startDate?, endDate?, initialCapital=100000, commission_bps=0.0, stake=1, adjust="split", response_tz="Asia/Kolkata")
- Strategy template: `rsi-pullback`
- Returns: BacktestResult

6) backtest_bollinger_breakout(symbol, period=20, mult=2.0, interval="1d", startDate?, endDate?, initialCapital=100000, commission_bps=0.0, stake=1, adjust="split", response_tz="Asia/Kolkata")
- Strategy template: `bollinger-breakout`
- Returns: BacktestResult

7) backtest_run(request: dict)
- Generic entrypoint accepting a BacktestRequest JSON payload. Prefer the per-strategy tools for simpler calling.

Notes
- Per strategy, top-level fields map into the strategy params as follows: `cash=initialCapital`, `symbol`, `startDate→start`, `endDate→end`, `interval`.
- Common strategy params: `commission_bps` (round-trip commission in bps), `stake` (units per trade).
- CSV provider looks in the configured `RTRADE_DATA_DIR` for files like `SYMBOL_interval.csv` or `SYMBOL.csv` (daily).

Examples

Minimal SMA Crossover backtest (daily):
```
call backtest_sma_crossover {
  symbol: "INFY.NS",
  fast: 5,
  slow: 10,
  interval: "1d",
  startDate: "2024-08-22T00:00:00+05:30",
  endDate: "2024-10-01T00:00:00+05:30",
  initialCapital: 100000,
  response_tz: "Asia/Kolkata"
}
```

Pull raw candles:
```
call market_ohlcv { symbol: "INFY.NS", interval: "1d", response_tz: "UTC" }
```
