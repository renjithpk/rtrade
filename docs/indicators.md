# Indicators Design

## Summary

Add configurable technical indicators to Market and Backtest charts with a UI-first implementation that can seamlessly switch to server-side computation later. The design is catalog-driven and provider-based so charts and controls remain stable while the computation source changes.

Goals:
- Multi-indicator selection with parameters and styles
- Overlays on price axis now; oscillators supported in backend (UI can render in separate panels when ready)
- UI-local compute today; drop-in backend compute later (no UI rewiring)
- Align indicator series with OHLCV timestamps and handle warm-up nulls

Non-goals (for now):
- Strategy execution using indicators in frontend
- Persisting indicator results server-side

## Architecture overview

- Catalog-driven UI: the list of available indicators, their defaults, and parameter schemas are defined in a catalog.
- Provider pattern: a single `IndicatorProvider` interface abstracts where indicator series come from.
  - LocalProvider: uses in-repo implementations (SMA/EMA/BB) for instant UI overlays.
  - RemoteProvider: calls backend to compute indicators (for parity, heavy compute, caching).
  - SmartProvider (optional): prefers remote, falls back to local.
- Charts render generic `IndicatorResult` lines alongside candles/volume.

```
[Controls: IndicatorsPicker] --(instances[])--> [Provider.compute(rows, instances)] --(results)--> [Charts: traces]
```

## Data model (UI-agnostic)

Types used by both providers and charts:

- IndicatorDefinition
  - id: string ("sma", "ema", "bb"...)
  - name: string
  - kind: "overlay" | "oscillator"
  - yAxis: "price" | "separate" | "percent" (hint)
  - lines: number (1 for SMA/EMA, 3 for BB, etc.)
  - defaults: Record<string, unknown>
  - paramsSchema?: JSON Schema (for RJSF)
  - uiSchema?: RJSF UI schema

- IndicatorInstance
  - key: string (unique per selection instance, stable across renders)
  - id: string (links to definition)
  - params: Record<string, unknown>
  - style?: { color?: string; dash?: string; width?: number }
  - panel?: "price" | `separate:${string}` (optional custom panel name later)

- IndicatorResult
  - id: string
  - params: Record<string, unknown>
  - kind: "overlay" | "oscillator"
  - yAxis: "price" | "separate" | "percent"
  - x: string[] (timestamps; align with OHLCV rows.ts)
  - lines: Array<{ name: string; y: (number|null)[]; color?: string; dash?: string; width?: number }>

- IndicatorProvider
  - getCatalog(): Promise<IndicatorDefinition[]>
  - compute(rows: OHLCVRow[], instances: IndicatorInstance[]): Promise<Record<string, IndicatorResult>>

## Current local implementation

- File `src/lib/indicators.ts` implements: `sma`, `ema`, `bollinger`, and `computeIndicator(rows, kind)` used by charts.
- This will be refactored into a LocalProvider wrapper without breaking existing usage.

Minimal LocalProvider structure:
- `src/lib/indicators/localProvider.ts`
  - `getCatalog()` returns static list for SMA/EMA/BB with JSON Schemas.
  - `compute()` maps instances to existing SMA/EMA/BB functions and returns `IndicatorResult`s keyed by `instance.key`.

## UI: IndicatorsPicker

- New component: `src/components/IndicatorsPicker.tsx`
  - Multi-select (react-select) from catalog
  - Each selected item has an “Edit params” button opening an RJSF modal (reusing Backtest params pattern)
  - Optional style editor (color, line width, dash)
  - Emits `IndicatorInstance[]`
  - Persists to localStorage and/or URL query

Integration points:
- MarketPage and BacktestPage hold `instances: IndicatorInstance[]` in state
- Pass `instances` to Candle/Backtest charts
- Charts call Provider.compute(rows, instances) and render results as chart series/lines

## Rendering

- Overlays (kind=overlay | yAxis=price): render on main price axis `y`
- Volume remains on `y2`
- Oscillators (future): assign additional domains `y3`, `y4` per panel (shared or per-indicator)
- Traces use provided line styles, with hover templates: `Date %{x} | %{y}`

## Backend API (compute-only selected)

Compute-only endpoint that matches the UI/provider contract.

Option A — Compute only (UI keeps fetching OHLCV) — SELECTED NOW
- POST /api/v1/indicators/compute
- Request
  - version?: number = 1
  - rows: OHLCVRow[] (timestamps must align with client chart; ISO-8601 UTC)
  - indicators: IndicatorInstance[] (key, id, params[, style])
- Response
  - version: number = 1
  - indicators: Record<key, IndicatorResult>
  - errors?: Array<{ key?: string; code: string; message: string }>

Example (trimmed)
```json
{
  "version": 1,
  "rows": [{ "ts": "2024-01-02T00:00:00Z", "o": 100, "h": 105, "l": 99, "c": 103, "ac": 103, "v": 1200000 }],
  "indicators": [
    { "key": "sma-20", "id": "sma", "params": { "period": 20 } },
    { "key": "bb-20-2", "id": "bb", "params": { "period": 20, "mult": 2 } }
  ]
}
```
Response (compute endpoint)
```json
{
  "version": 1,
  "indicators": {
    "sma-20": { "id": "sma", "params": { "period": 20 }, "kind": "overlay", "yAxis": "price", "x": ["2024-01-02T00:00:00Z"], "lines": [{ "name": "SMA 20", "y": [null] }] }
  }
}
```

Note: Backtest responses will no longer embed full `indicators` series. Instead, backtests include
`ohlcvRows` and `indicatorMeta` and clients should call `/api/v1/indicators/compute` with those
rows and the metadata to obtain the full `IndicatorResult` objects for plotting.

Contract notes
- IndicatorResult must match `src/lib/indicators.types.ts` (id, params, kind, yAxis, x, lines[])
- Length invariant: `x.length === lines[i].y.length` for every line
- Warm-up: return leading nulls for periods that aren’t computable
- Unknown id/invalid params: include an `errors[]` entry; omit or return empty series for that key
- Timezone: backend does not transform timezones. It echoes `rows[].ts` as-is. `response_tz` is accepted for parity but currently ignored.
- Versioning (optional): add `{ version: 1, catalogVersion?: string }`
 - Price source: defaults to `c` unless params specify otherwise (e.g., `priceField: "ac"`)

### Catalog endpoint (for UI-driven configuration)

- GET /api/v1/indicators/catalog
- Response
  - `{ catalogVersion: string, indicators: IndicatorDefinition[] }`
- Notes
  - Each `IndicatorDefinition` includes: `id`, `name`, `kind`, `yAxis`, `lines`, `defaults`, and `paramsSchema` (JSON Schema) used by the UI.
  - The catalog is the source of truth for supported indicators and parameter constraints.

Example (trimmed)
```json
{
  "catalogVersion": "2",
  "indicators": [
    { "id": "sma", "name": "Simple Moving Average", "kind": "overlay", "yAxis": "price", "lines": 1, "defaults": { "period": 20, "priceField": "c" } },
    { "id": "bb",  "name": "Bollinger Bands", "kind": "overlay", "yAxis": "price", "lines": 3, "defaults": { "period": 20, "mult": 2, "priceField": "c" } }
  ]
}
```

Currently supported ids (see catalog for the authoritative list):
- Overlays: sma, ema, bb, atr, kc, supertrend, vwap, wma, hma, tema, vwma
- Oscillators: rsi, macd, adx, stoch, cci, willr, mfi, obv, roc

Recommendation
- Selected now: Option A (compute-only). UI only swaps provider to POST rows + instances and render results.

## Caching & performance

- Cache key: hash of (symbol, interval, adjust, start, end, response_tz, instances payload)
- UI-side memoization keyed by rows length + instance keys/params
- For large intraday datasets or heavy indicators, move local compute into a Web Worker (same provider API)
- Remote: batch multiple indicators per request; enable server-side caching

## Error handling

- Unknown indicator id or invalid params → entry in `errors[]` with `key`
- Missing or mismatched lengths → fill with `null` and log
- Charts skip traces with empty/undefined `y`

## Versioning

- Response: `version: 1`
- Per-indicator: optional `schemaVersion`
- Catalog: `catalogVersion` to invalidate client cache

## Security & limits

- Validate and clamp indicator params (e.g., 1 ≤ period ≤ 10000)
- Rate-limit compute endpoint
- Consider payload size limits; support gzip

## Migration plan

Phase 1 (now):
- Implement LocalProvider + static catalog for SMA/EMA/BB
- Add IndicatorsPicker and wire `IndicatorInstance[]` through Market/Backtest pages to charts

Phase 2 (later):
- Implement RemoteProvider; switch getCatalog/compute to backend
- Keep LocalProvider as fallback

Phase 3 (optional):
- Enhance oscillator rendering (grouping/shared panels) in UI
- Persist indicator selections per page in URL and user profile

## Open questions

- Do we allow duplicate indicators with different params? (Yes; instances are keyed)
- How to group oscillators into shared panels vs separate panels? (Start with one shared oscillator panel)
- Should the OHLCV endpoint embed indicators or keep a separate `/indicators/compute`? (Either; combined request reduces round-trips)

## Appendix: trace styling

- Colors (suggested defaults):
  - SMA: #ffab00
  - EMA: #42a5f5
  - BB: upper #f06292 (dot), middle #9e9e9e (dash), lower #81c784 (dot)
- Hover template: `<b>${name}</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
- Axis mapping: overlays on `y`; volume on `y2`; oscillators on `y3+` with fixed domains