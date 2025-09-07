# 📊 Indicator Subsystem — Requirements (MUST-HAVE Features)

## 🎯 Goal
Provide **Backtrader-like indicators** inside the backtest framework with:
- Array-style access (`[0]`, `[-1]`)
- Multi-line outputs (MACD, BollingerBands, etc.)
- Auto-attach to data
- Plotting metadata
- Engine integration
- Unit-tested correctness

---

## ✅ MUST-HAVE FEATURES

### 1. Array-like Time Access
- Indicators behave like time-series.
- Indexing semantics:
  - `indicator[0]` → current bar
  - `indicator[-1]` → previous bar
  - `indicator[-N]` → N bars ago

### 2. Multi-Line Support
- Some indicators output multiple series:
  - MACD → `macd`, `signal`, `histo`
  - Bollinger → `top`, `mid`, `bot`
- Each line must be accessible via `.get_line(name)` or attribute.

### 3. Auto-Attach / Explicit Data
- If no data passed → attach to strategy’s primary feed.
- If data passed explicitly → use that series.
  ```python
  SMA(period=20)                  # auto-attach
  SMA(self.data.close, period=20) # explicit
  ```

### 4. Lightweight API for Strategies
- Strategy authors define indicators in `initialize()` and use them in `on_bar()`.
- Example:
  ```python
  self.sma10 = SMA(period=10)
  if self.sma10[0] > self.sma30[0]:
      self.emit_signal(...)
  ```

### 5. Plot Metadata
- Each indicator exposes:
  - `subplot: bool` (overlay or separate panel)
  - `plot_name: str`
- Engine plotting module consumes metadata for auto-plotting.

### 6. Engine Integration
- Engine must:
  - Register indicators during `initialize()`
  - Update indicators on each bar before `on_bar()`
  - Ensure indicators are warmed up before use (`is_ready()`)

### 8. Backtest capture contract (finalized)

- Scope: Backtests MUST capture and return indicator series for indicators that are registered by
  a Strategy instance during initialization (via `register_indicator`). This lets UIs plot the
  exact series the strategy used to decide trades.
- Keying: The returned indicator key will be the attribute name used on the strategy instance
  (e.g. `_sma_fast`). If no attribute maps to the instance, the engine will generate a fallback
  key `{strategy_template}:{IndicatorClass}:{index}`.
- Capture method: Runtime capture — read the indicator `Line` values from indicator objects
  after they have been updated by the engine (guarantees parity with what strategy code used).
- Output shape: Each captured indicator should be returned using the existing `IndicatorResult`
  schema (`id`, `params`, `kind`, `yAxis`, `x`, `lines[]`) so the UI can reuse the same charting
  pipeline for both server-provided and client-computed indicators.
- Time alignment & warm-up: `x` timestamps must match the OHLCV rows used by the backtest (same
  timezone). Warm-up values must be represented as `null`.
- Error handling: Fail the backtest on capture errors (strict) so strategy/indicator bugs are
  discovered early. Optionally include `indicatorErrors` in non-fatal flows if we later relax
  this behavior.

### 9. UI workflow guidance

- The UI may still allow adding independent indicators for interactive charts; however, those UI
  indicators are not used to influence strategy signals during backtests. If users wish the same
  indicators to be available in backtests, strategies should register the same indicator objects in
  `__init__` (or the engine will capture only strategy-registered indicators).


### 7. Unit Tests
- Compare outputs against a trusted reference (e.g., pandas).
- Verify:
  - Indexing semantics (`[0]`, `[-1]`)
  - Multi-line outputs
  - Auto-attach vs explicit data
- Cover core indicators: SMA, EMA, RSI, ATR, MACD, Bollinger.

---

## 🔌 Backtest API: stateless indicator delivery — concise

Problem: UI can add indicators interactively while backtests return captured indicator series. That creates identity and authority collisions (client edits diverge from engine-captured series).

Exact backend changes required (minimal, implementer-ready):
- 1) Include OHLCV rows in backtest response:
  - Field: `ohlcvRows: Array<{ ts:string, o:number, h:number, l:number, c:number, v?:number }>`
- 2) Include lightweight indicator metadata for each captured indicator:
  - Field: `indicatorMeta: Record<key, { id:string, params:object, kind:string, yAxis?:string, length:number }>`
- 3) Provide a stateless compute endpoint:
  - POST /api/v1/indicators/compute
  - Payload: `{ version:number, rows: ohlcvRows, indicators: [{ key, id, params }] }`
  - Response: `{ indicators: [{ key, id, params, x:[ts], lines:[{ name, values:[number|null], color? }] }] }`
  
  Note: the UI already calls `/api/v1/indicators/compute` (see `src/lib/indicators.remoteProvider.ts`). If your backend already implements that endpoint with the expected payload/response shape, no new endpoint is required.

- 4) Remove the embedded `indicators` arrays from the main backtest response. Instead, the backtest should include `indicatorMeta` (lightweight metadata) and `ohlcvRows`; the UI will call the compute endpoint to retrieve full series. This avoids duplication and keeps the backtest payload small.
- 5) Ensure time alignment & warm-up handling:
  - `x` timestamps must exactly match `ohlcvRows[*].ts` and use the same timezone; warm-up entries are `null`.
- 6) Stable keys / dedupe:
  - Captured indicators must expose a stable `key` (strategy attribute name or deterministic fallback). Optionally include `seriesId` (hash(rows+params)).

UI guidance (short):
- Treat server-captured indicators as read-only by default. Display them with a `bt:` prefix or badge in legends.
- If the user wants to edit a server series, provide a "Duplicate into editable" action that creates a new client-side indicator with a distinct key.

Why this minimal set?
- Keeps server stateless (server needn't persist series), minimizes bandwith for large runs (lazy compute), and gives the UI everything needed to reproduce or recompute exact series.

Testing note (one-liner):
- Integration test: run backtest → call compute endpoint with returned rows+meta → expect identical `x` arrays and `null` warm-ups.
