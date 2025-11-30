## Backtesting architecture

_Last updated: 2025-10-01_

This document describes the backtesting system architecture: what the system is, how requests flow
through it, the key features it provides, API contracts and endpoints, data providers, timezone
behaviour, position sizing rules, and the contract for strategy-registered indicators. It is an
architecture and API reference rather than an implementation or migration plan.

### System overview

- Purpose: run deterministic, reproducible backtests against OHLCV market data and expose
  results as either immediate responses or asynchronous jobs consumable by UIs, MCP tools,
  and automation agents.
- Core flow: API → Job Manager (async) → Backtest Service → Strategy → Market Data → Provider → Cache
  - API receives a BacktestRequest and enqueues a job (default) or executes synchronously on demand
  - The Backtest Service orchestrates strategy execution and market data retrieval
  - Strategies operate on ordered OHLCV rows and may register indicators to be captured

### Key features

- Deterministic strategy execution with reproducible trades and equity series
- Asynchronous job orchestration with progress polling to keep HTTP handlers responsive
- Optional synchronous endpoint for legacy clients and debug workflows
- Unified job event log streamable via `GET /api/v1/jobs/{jobId}/events` or SSE to surface
  `backtest.*` events (progress, trades, equity points, summary)
- Position sizing handled at the engine level (mandatory policy) for consistent reports
- Multiple data providers (CSV fixtures for testing, Yahoo for live fetches)
- Response timezone control for timestamps returned to clients
- Strategy-registered indicator capture and metadata returned for UI plotting
- MCP (stdio) utilities available for automation and batch runs

### API contracts

The default `/api/v1/backtest` endpoint is asynchronous. Clients POST a `BacktestRequest`, receive
an immediate `BacktestJobStatus`, and poll `GET /api/v1/backtest/jobs/{jobId}` until the job reaches
`completed` or `failed`. For legacy or debugging use-cases, `/api/v1/backtest/sync` accepts the same
payload and returns the full `BacktestResultOut` body synchronously.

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

BacktestResultOut (synchronous response or job result payload)
- trades: [{ id, entryTs, exitTs?, entryPrice, exitPrice?, size, pnl?, side, status }]
- equitySeries: [{ ts, equity }]
- metrics: { netProfit, maxDrawdown?, winRate?, totalTrades, avgTrade?, winTrades?, lossTrades?, largestWin?, largestLoss?, CAGR? }
- summaryCsv?: string
- ohlcvRows?: [{ ts, o, h, l, c, v }]  // canonical OHLCV used for the run (timestamps in response_tz)
- indicatorMeta?: { [key]: { id, params, kind, yAxis, length } }
- errors?: string[]

BatchBacktestRequest (body)
- symbol, interval, adjust, startDate, endDate, initialCapital, positionSizing, response_tz: same semantics as `BacktestRequest`
- includeDetails?: boolean (default `false`) — return full per-run payloads even when all runs succeed
- topN?: integer >= 1 — limit ranked summary to the top entries (server still executes the full sweep)
- strategy
  - template: string — registered strategy template
  - defaults?: object — shared params merged into every entry in `params`/`paramsList` (list values win on conflict)
  - params: object | paramsList: array<object> — Callers may supply either a compact `params` mapping (typed expressions) or an explicit `paramsList` array. `params` is the canonical typed form; `paramsList` is accepted for compatibility.

BatchBacktestResponse (response)
- summary: [{ rank: number, params: object, metrics?: Metrics }] — ordered best-first (netProfit desc, maxDrawdown asc, winRate desc)
- results?: [{ params: object, metrics?: Metrics, trades?: Trade[], equitySeries?: EquityPoint[], errors?: string[] }]
  - Returned when `includeDetails=true` or any run fails validation/runtime (failed runs will contain `errors`)

BacktestJobStatus (async response + poll payload)
- jobId: string (hex uuid)
- status: "pending" | "running" | "completed" | "failed"
- createdAt, startedAt?, finishedAt?: ISO-8601 timestamps (UTC)
- result?: BacktestResultOut (present when status = completed)
- error?: string (present when status = failed)

Notes
- The schema returned by the service is intended to map to a type like `BacktestResultOut` in
  server code. `ohlcvRows` and `indicatorMeta` are optional but recommended for UIs that want to
  reproduce or plot exact series used by a strategy.

### Endpoints

#### Job resources (shared across domains)
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/jobs` | GET | Lists persisted jobs (reverse chronological) with optional `kind` filter to scope by domain (`backtest`, `sweep`, `bucket`, ...). |
| `/api/v1/jobs/{jobId}` | GET | Current job snapshot including status, timestamps, payload, result, and error fields. |
| `/api/v1/jobs/{jobId}/events` | GET | Replay window over the append-only event log. Pass `since=<seq>` to resume from the last seen event. |
| `/api/v1/jobs/stream` | GET | Server-sent events (SSE) bus that fan-outs `job.*` lifecycle events plus domain-specific frames (`backtest.*`, `bucket.*`, ...). |

#### Backtest entrypoints
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/backtest` | POST | Asynchronous backtest submission. Returns `202 Accepted` with `BacktestJobStatus` and `jobId`. |
| `/api/v1/backtest/jobs/{jobId}` | GET | Convenience wrapper over `/api/v1/jobs/{jobId}` returning the same snapshot but typed for backtests. |
| `/api/v1/backtest/sync` | POST | Synchronous execution for short runs or debugging. Returns `BacktestResultOut` directly. |
| `/api/v1/backtest/sweeps_sync` | POST | Parameter sweep over a single strategy template executed synchronously. Returns ranked `summary` plus optional per-run `results`. |
| `/api/v1/backtest/strategies` | GET | Lists registered strategies; `view=full` returns parameter schemas. |
| `/api/v1/backtest/strategies/templates` | GET | Returns request templates (template id, params, ordering). `view=full` enriches with schema metadata. |

#### Sweep-specific endpoints
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/backtest/sweeps` | POST | Asynchronous sweep job leveraging the same worker pool as single backtests; returns `jobId`. |
| `/api/v1/backtest/sweeps/{jobId}` | GET | Sweep job snapshot including leaderboard metadata. |
| `/api/v1/backtest/sweeps/{jobId}/stream` | GET | SSE stream of `sweep.*` events (`run_completed`, `leaderboard`, etc.) for UI leaderboards. |

#### Bucket management & evaluation
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/buckets` | GET | List stored bucket definitions (id, name, symbols, strategy, allocation config). |
| `/api/v1/buckets` | POST | Create or upsert a bucket definition. |
| `/api/v1/buckets/{bucketId}` | GET | Fetch a single bucket with timestamps. |
| `/api/v1/buckets/{bucketId}` | PUT | Replace bucket metadata, symbol roster, or allocation config. |
| `/api/v1/buckets/{bucketId}` | DELETE | Remove a bucket definition. |
| `/api/v1/buckets/{bucketId}/evaluate` | POST | Trigger an evaluation job that backtests every symbol in the bucket and emits ranked recommendations. Accepts optional BucketEvaluationRequest to override parameters. |

Bucket schemas

Bucket (GET responses)
- name: string
- symbols: string[] — List of symbols in the bucket
- strategy?: BucketStrategySpec — Optional strategy template used during evaluation
- allocation: BucketAllocationConfig
- notes?: string
- id: string
- createdAt: date-time
- updatedAt: date-time

Required: name, id, createdAt, updatedAt

BucketCreate (POST request)
- name: string
- symbols?: string[] — List of symbols in the bucket
- strategy?: BucketStrategySpec — Optional strategy template used during evaluation
- allocation?: BucketAllocationConfig
- notes?: string
- id: string

Required: name, id

BucketUpdate (PUT request)
- name?: string
- symbols?: string[]
- strategy?: BucketStrategySpec
- allocation?: BucketAllocationConfig
- notes?: string

BucketEvaluationRequest (optional POST /evaluate request)
- startDate?: date-time
- endDate?: date-time
- interval?: "1m"|"5m"|"15m"|"1h"|"1d"|"1wk" (default "1d")
- adjust?: "none"|"split"|"div"|"all" (default "split")
- initialCapital?: number (default 100000)
- positionSizing?: PositionSizing
- includeDetails?: boolean (default false)
- topN?: integer >=1
- response_tz?: string (default "Asia/Kolkata")
- strategyOverride?: BucketStrategySpec

This allows overriding evaluation parameters and strategy at runtime.

#### Market data endpoints
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/market/search` | GET | Symbol search with optional filters (`exchange`, `instrument`, `limit`, `offset`, `include_inactive`, `sort`, `locale`). |
| `/api/v1/market/quote` | GET | Lightweight quote snapshot for ad-hoc validation or UI dashboards. |
| `/api/v1/market/ohlcv` | GET | Historical OHLCV retrieval with interval, date range, adjustment, and `response_tz` controls. |

#### Indicator utilities
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/indicators/compute` | POST | Stateless indicator computation over supplied OHLCV rows and indicator descriptors. |
| `/api/v1/indicators/catalog` | GET | Returns indicator metadata (id, name, params schema) for building selector UIs. |

#### Example requests (curl)

Async single backtest (submit + poll):

```bash
# Submit job (returns 202 with {jobId, status})
curl -X POST 'http://localhost:8000/api/v1/backtest' \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "symbol": "INFY.NS",
    "interval": "1d",
    "startDate": "2024-08-22T00:00:00+05:30",
    "endDate": "2024-10-01T00:00:00+05:30",
    "strategy": { "template": "ema-crossover", "params": { "fast": 5, "slow": 13 } },
    "initialCapital": 100000,
    "positionSizing": { "type": "use_all_capital" },
    "response_tz": "Asia/Kolkata"
  }'

# Poll for completion
curl 'http://localhost:8000/api/v1/backtest/jobs/<jobId>'
```

Synchronous backtest (legacy / short runs):

```bash
curl -X POST 'http://localhost:8000/api/v1/backtest/sync' \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "symbol": "INFY.NS",
    "interval": "1d",
    "startDate": "2024-08-22T00:00:00+05:30",
    "endDate": "2024-10-01T00:00:00+05:30",
    "strategy": { "template": "ema-crossover", "params": { "fast": 5, "slow": 13 } },
    "initialCapital": 100000,
    "positionSizing": { "type": "use_all_capital" },
    "response_tz": "Asia/Kolkata"
  }'
```

Batch parameter sweep:

```bash
curl 'http://localhost:8000/api/v1/backtest/sweeps_sync' \
  -H 'Content-Type: application/json' \
  --data-raw '{
    "symbol": "INFY.NS",
    "interval": "1d",
    "initialCapital": 100000,
    "positionSizing": { "type": "use_all_capital" },
    "strategy": {
      "template": "ema-crossover",
      "defaults": { "commission_bps": 5 },
      "paramsList": [
        { "fast": 5, "slow": 10 },
        { "fast": 10, "slow": 30 },
        { "fast": 20, "slow": 50 }
      ]
    },
  "includeDetails": true,
    "response_tz": "Asia/Kolkata"
  }'
```

### Job orchestration & streaming backbone

#### Job orchestrator
- All long-running workloads (single backtests, sweeps, bucket evaluations) are tracked as jobs in
  a persistent store (SQLite/DuckDB in the single-user deployment). Each job records `type`,
  payload, status transitions, timestamps, result payload, and errors. Metadata such as strategy
  template or sweep configuration can be attached via an `extra` field for richer UI context.
- Jobs survive process restarts. Retention policies can prune historical rows while maintaining the
  append-only integrity required for replaying events.

#### Event gateway
- `GET /api/v1/jobs/stream` exposes a shared Server-Sent Events (SSE) channel that fan-outs
  lifecycle updates (`job.created`, `job.started`, `job.completed`, `job.failed`) plus domain
  events (`backtest.*`, `bucket.*`, `sweep.*`).
- `GET /api/v1/jobs/{jobId}/events` provides pagination-friendly replay. Clients pass
  `since=<seq>` to resume from the last processed event; the same payloads populate the SSE frames.
- Each SSE frame uses the canonical structure from the re-architecture: `id` (monotonic integer),
  `event` (string name), and `data` (JSON payload). Clients should send `Last-Event-ID` on reconnect
  to avoid gaps.

#### Domain engines
- **Backtest engine** — orchestrates strategy execution, emits progress, trade, equity, summary,
  and error events. Shares execution stack with synchronous runs for determinism.
- **Sweep runner** — iterates parameter grids, reuses the backtest engine, and emits incremental
  leaderboard updates so UIs can surface best-so-far metrics while the job runs.
- **Bucket evaluator** — iterates bucket symbols, runs strategy templates per symbol, captures
  metrics, and emits ranked recommendations persisted to `data/bucket_recommendations.json`.

#### Client integration patterns
- **UI**: establish one SSE connection at bootstrap; on each `job.*` event fetch the job snapshot
  (and optionally the replay endpoint) to hydrate detail panels. A shared “job hub” module should
  own the SSE lifecycle, apply `Last-Event-ID`, and expose reactive stores keyed by `jobId`.
- **MCP / automation**: stdio tools keep the synchronous request/response contract by waiting for
  completion server-side, but they return the originating `jobId` so the UI can attach to the same
  event stream if needed.
- **Error handling**: `job.failed` is always emitted; domain-specific failures (e.g.
  `backtest.error`) carry rich diagnostics. UIs should surface the domain detail when present and
  fall back to the generic job error otherwise.

### MCP server tools (automation)

The MCP (stdio) server exposes scripted access to core functionality useful for automation and
batch runs. Typical tools exposed:
- backtest_run(request): generic backtest using BacktestRequest-like dict
- backtest_{strategy_name}(...): convenience wrappers for individual strategies
- batch_backtest_{strategy_name}(...): run parameter sweeps and return ranked summaries. The MCP entrypoint is the source of truth for sweep orchestration; keep client callers thin.

### Parameter sweep approach (UI guidance)

- Sweeps are orchestrated server-side so ranking, validation, throttling, and failure handling remain consistent across clients (API, UI, MCP).
- UI clients should **not** attempt to brute-force sweeps by firing many single backtest requests; doing so duplicates logic, increases latency, and bypasses engine-level sorting.
- Recommended flow:
  1. Collect parameter grids in the UI.
  2. Post the grid to the batch backtest endpoint/tool (HTTP: `POST /api/v1/backtest/sweeps_sync`, MCP: `batch_backtest_{template}`).
  3. Stream or display the ranked summary returned by the backend.
- The HTTP batch endpoint mirrors the MCP contract so behaviour remains aligned across clients.
- market_search(q, ...): symbol search helper
- market_ohlcv(symbol, interval, ...): fetch OHLCV programmatically

Batch responses typically return a `summary` array of ranked results and, optionally, the full
`results` when detailed per-run outputs are requested.

### Symbol buckets & recommendations

- Buckets capture curated universes of symbols plus a strategy template and optional allocation
  policy. Definitions are persisted in `data/buckets.json` so evaluations can be replayed and
  adjusted without redefining the set each time.
- Evaluations invoke the same job/orchestrator stack as single-symbol backtests. Each symbol in the
  bucket is run with the configured strategy, producing per-symbol metrics and (optionally)
  detailed trades/equity series when `includeDetails=true`.
- Event flow:
  - `bucket.progress` — number of completed symbols vs total.
  - `bucket.symbol_completed` — metrics for the just-finished symbol (and any errors).
  - `bucket.summary` — ranked leaderboard (default ordering: net profit ↓, drawdown ↑, win rate ↓).
  - `bucket.recommendation` — finalized shortlist and allocation-ready payload, also persisted to
    `data/bucket_recommendations.json` for downstream consumers (e.g., trading loop).
- Clients consume bucket events via the shared `/api/v1/jobs/stream` SSE feed or the replay
  endpoint. There is no bucket-specific SSE path; the unified stream keeps UI wiring consistent.
    - A reusable curl harness lives in `scripts/bucket_test.sh`. Note: as of recent refactors this
  harness no longer creates or upserts buckets; it triggers an evaluation for an existing bucket,
  polls the associated job, and renders a jq-based textual summary. Use `scripts/copilot/create_bucket.sh`
  to create or upsert bucket definitions when needed.

### Position sizing

Position sizing is a mandatory, engine-level policy. The engine requires an explicit
`positionSizing` field in the BacktestRequest. This ensures consistent handling of capital and
commission across all strategies.

Supported type (initial)
- use_all_capital: uses available cash to calculate shares = floor(available_cash / entry_price).
  Commission should be accounted for when determining purchasable shares.

Behaviour and constraints
- `positionSizing` is required for all backtests. Legacy `stake` semantics are not supported.
- Insufficient funds should be handled gracefully (skip order or open partial position per policy).
- Commission and slippage modelling are primarily strategy-level concerns; engine must still
  calculate the executed position size and apply money accounting consistently.

### Data providers & request headers

The backtest service supports pluggable data providers. Per-request headers allow callers to
select provider behavior and test fixtures:
- X-Provider: csv | yahoo (default: yahoo)
- X-Data-Dir: path to CSV folder when using CSV provider (useful in CI or local fixtures)
- X-Symbols-CSV: custom symbols CSV for market search endpoints

CSV resolution behaviour (common rules)
- Try filename patterns such as SYMBOL_interval.csv, SYMBOL.interval.csv, SYMBOL/interval.csv.
- For daily intervals a plain SYMBOL.csv may also be accepted.

Providers should return OHLCV rows in the requested `response_tz` or the service should convert
timestamps before returning them to clients.

### Timezone handling

- All timestamps exposed by the API (OHLCV, trades, equity series) are returned in the requested
  `response_tz` (default: Asia/Kolkata). Clients may pass IANA names (e.g., "UTC", "Asia/Kolkata")
  or offsets like "+05:30".
- Market data retrieval may happen in provider-local time, but the service normalizes timestamps
  in responses so downstream consumers see a consistent timezone.

### Strategy-registered indicators — contract

Goal
- When a strategy creates and registers indicator objects during initialization, the backtest
  service captures those indicator series and returns metadata so UIs can plot the exact series
  the strategy used to generate signals.

Contract details
- When a strategy registers indicators, the engine captures each indicator's output aligned to
  the canonical OHLCV timestamps for the run. Warm-up values are represented as `null`.
- Each captured indicator is represented in `indicatorMeta` keyed by either the strategy's
  attribute name (when available) or a deterministic fallback key like
  `{strategy_template}:{IndicatorClass}:{index}`.
- `indicatorMeta` contains minimal metadata: `{ id, params, kind, yAxis, length }` where
  `length` is the number of numeric lines the indicator exposes.
- The full captured series may be emitted alongside the result as `lines` per indicator, or the
  service may return only metadata and the canonical `ohlcvRows` and let clients compute lines as
  needed. The API includes `ohlcvRows` to allow clients to reproduce exact series client-side.

Error handling
- If indicator capture fails (misaligned lengths, runtime error), the service should surface a
  clear error in the `errors` field and mark the request as failed with an appropriate HTTP
  status code (5xx for runtime errors, 4xx for bad input).


### Stateless compute endpoint (recommended)

- Rationale: to avoid large backtest payloads and keep the server stateless for indicator lines,
  the backtest response should include `ohlcvRows` + `indicatorMeta` and the UI should call a
  compute endpoint to retrieve full numeric series when needed.

- Endpoint: POST /api/v1/indicators/compute
  - Payload: `{ version?: number, rows: ohlcvRows, indicators: [{ key, id, params }] }`
  - Response: `{ indicators: [{ key, id, params, x: [ts], lines: [{ name, y: [number|null], color?, dash?, width? }], seriesId? }] }`
- Catalog: GET /api/v1/indicators/catalog
  - Returns `{ catalogVersion, indicators: IndicatorEntryModel[] }` so UIs can render selector UI,
    show indicator descriptions, and build request templates without hard-coding strategy metadata.

- Behaviour notes:
  - `x` MUST match `ohlcvRows[*].ts` exactly (same timezone and ordering).
  - Warm-up values MUST be `null` in `y` arrays.
  - Server should deterministically assign a `color`, `dash`, and `width` for each returned line.
  - `seriesId` is optional but recommended (e.g., hash(rows+params)) to help clients dedupe cached series.

- UI guidance: treat server-captured indicators as read-only by default. If users edit a server series,
  create a client-side duplicate with a new key.

(For a complete spec of indicator compute payloads and the full indicator subsystem requirements,
see `project-docs/indicator_requirements.md`.


### Indicator compute contract — authoritative (small additions)

- Mandate: by default, the backtest response should NOT include full numeric `lines` for captured
  indicators. Instead, backtests MUST include `ohlcvRows` and `indicatorMeta` and clients should
  call the compute endpoint to obtain full numeric series. Servers may optionally allow a
  `includeLines=true` query param to return full lines for debugging, but the canonical flow is
  metadata + compute.

- `indicatorMeta` schema (per key):
  - `key: string` (stable key used by clients; attribute name or deterministic fallback)
  - `id: string` (indicator id/name)
  - `params: object` (serializable params used to compute the indicator)
  - `kind: string` (e.g., `overlay`|`panel`)
  - `yAxis?: string` (e.g., `price`|`volume`)
  - `length: number` (number of numeric lines the indicator exposes)
  - `seriesId?: string` (optional deterministic id/hash for dedupe; recommended)

- `seriesId` recommendation: compute a stable hash over canonical inputs (e.g., ordered timestamps
  or a short fingerprint of `rows` combined with `id` and sorted `params`). Expose it so clients
  can cache/dedupe identical computed series.

- Style assignment rules (server-side deterministic):
  - Server SHOULD deterministically generate `color`, `dash`, and `width` per returned line.
  - Color format: CSS string (hex or `hsl()`); dash ∈ {`solid`,`dash`,`dot`}; width integer px.
  - Determinism example: choose palette index = hash(key+lineName) % palette.length.

- Capture strictness and errors:
  - Capture is runtime: engine must capture indicator values after updating indicators for a
    bar. If capture fails (misalignment, runtime error), the engine SHOULD fail the backtest and
    return a 5xx-style error and an `errors` array describing the capture failure (this surfaces
    issues early). Optionally a lax mode could return `indicatorErrors` and zero/partial data but
    this should be explicit and documented.

- Unit / integration testing guidance (short):
  - Unit tests: compare indicator outputs to a trusted reference (pandas, numpy) for SMA, EMA,
    RSI, ATR, MACD, Bollinger. Test indexing semantics and multi-line outputs.
  - Integration test: run a backtest → call `/api/v1/indicators/compute` with returned `rows` +
    `indicatorMeta` → assert `x` equals `rows[*].ts` and `null` warm-ups are present; optionally
    assert `seriesId` stability for identical inputs.

### Indicator line-style (for charting)

- When the server returns computed indicator lines the UI should expect per-line style metadata.
- Per-line fields the UI will receive and should use:
  - `name: string`
  - `y: number[] | null[]`
  - `color: string` (CSS color)
  - `dash: string` (stroke style, e.g., 'solid'|'dash'|'dot')
  - `width: number` (px)

- The UI may override styles locally for interactivity, but prefer server-assigned styles for
  consistency between runs.


### Errors and status codes

- 200: success
- 400 / 422: invalid request or validation errors
- 404: missing data (e.g., provider couldn't find symbol data)
- 500: runtime/strategy error

Responses may include an `errors` array with human-readable strings. When errors are present the
other result fields may be empty.

### Example (minimal)

JSON example running a daily SMA crossover backtest using CSV fixtures and full-capital sizing:

```json
{
  "symbol": "INFY.NS",
  "interval": "1d",
  "startDate": "2024-08-22T00:00:00+05:30",
  "endDate": "2024-10-01T00:00:00+05:30",
  "strategy": { "template": "sma-crossover", "params": { "fast": 5, "slow": 10 } },
  "initialCapital": 100000,
  "positionSizing": { "type": "use_all_capital" },
  "response_tz": "Asia/Kolkata"
}
```

### Notes and guidance for integrators

- Prefer using the `ohlcvRows` timestamps for plotting and aligning captured indicator lines.
- UIs that compute additional indicators client-side should avoid double-plotting series that are
  already captured and returned in `indicatorMeta`.
- If full captured indicator lines are not returned, clients can compute them using the canonical
  `ohlcvRows` and the indicator definitions provided in `indicatorMeta`.
- For indicator subsystem design details (array access, multi-line behavior, auto-attach,
  warm-up/null conventions, unit test recommendations), consult `project-docs/indicator_requirements.md`.

## Future plan (tracked items)

- **Trading session control**: expose `/api/v1/trading/session*` endpoints, implement the day-session
  engine, and emit `trading.*` events for orders, fills, and live PnL once the core policies are
  finalized.
- **Bucket-to-trading handoff**: wire `bucket.recommendation` events into the trading session so
  shortlisted symbols can auto-populate watchlists or staged orders when the session is active.
- **Job lifecycle polish**: add pagination/retention policies to `/api/v1/jobs`, implement
  cancellation via `DELETE /api/v1/jobs/{jobId}`, and surface richer progress metadata for long
  sweeps.
- **Streaming transport options**: evaluate optional WebSocket fan-out (alongside SSE) to better
  support multi-channel dashboards or high-frequency telemetry.
- **UI hardening**: ship the “job hub” client module, SSE reconnect logic with `Last-Event-ID`, and
  dashboards for sweeps, buckets, and eventual trading sessions.

---

This document is intended as the authoritative architecture and API reference for the
backtesting backend. For implementation, testing, and migration details consult the codebase and
developer docs kept alongside the implementation.

