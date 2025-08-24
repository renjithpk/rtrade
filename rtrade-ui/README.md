# rtrade UI

React + TypeScript application for the rtrade backtesting and trading console.

## Getting started

```bash
npm install
npm run dev
```

Production build + type-check:

```bash
npm run build
```

## App shell

The navigation shell is the default experience. Key routes:

- `/backtests` – current backtest workspace (multi-symbol tabs + KPI grid).
- `/sweeps` – parameter sweep wizard and results explorer.
- `/jobs` – placeholder for the upcoming unified job hub views.
- `/settings` – placeholder for workspace preferences.

## Phase B enhancements

- **Symbol tabs & KPI grid** – Manage multiple symbols per session. Each tab tracks status, latest job ID, and key metrics displayed via the KPI grid above the workspace.
- **Sequential runner** – Use the _Run all_ button next to the add-symbol form to queue every tab. The runner switches symbols, triggers a backtest, and waits for completion before moving on, tallying successes and failures.
- **Job timeline** – The sidebar now features an aggregated timeline grouping jobs by batch/group/symbol with quick filters (All, Active, Completed, Failed) for rapid triage.
- **Live status propagation** – `BacktestPage` emits snapshot events so tab badges and KPI rows stay in sync with SSE-driven job updates and metrics.

## Job hub streaming

The application establishes a single Server-Sent Events connection to `/api/v1/jobs/stream` via the `JobHubProvider`. The new backtest workspace exposes the status in the sidebar and tracks the number of jobs recognised in the session.

## Folder structure (highlights)

- `src/components/shell` – navigation shell components added in Phase A.
- `src/pages/BacktestWorkspace.tsx` – shell-aware backtest wrapper with sidebar.
- `src/features/jobs/JobHubProvider.tsx` – SSE client with shared context.

## Next phases

- Break down the backtest workspace into modular panes (controls, chart deck, job inspector).
- Populate `/jobs` with aggregated job activity.
- Extend `/settings` with layout and feature flag controls.
