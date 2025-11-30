import { Fragment, useEffect, useMemo, useState } from "react";
import styles from "./SweepResultsExplorer.module.css";
import { METRIC_OPTIONS } from "./constants";
import { useSweepJob } from "./hooks";
import type { MetricConfig, MetricKey, SweepSummaryEntry, SweepVariable } from "./types";

interface SweepResultsExplorerProps {
  jobId: string;
  expectedRuns: number;
  variables: SweepVariable[];
  metrics: MetricConfig;
  symbols: string[];
  template?: string;
}

interface AxisOption {
  id: string;
  label: string;
  path: string;
}

interface AxisValue {
  key: string;
  label: string;
  raw: unknown;
  sortKey: number | string;
}

interface HeatmapCell {
  value: number | null;
  entry?: SweepSummaryEntry;
}

interface HeatmapData {
  rows: AxisValue[];
  columns: AxisValue[];
  matrix: HeatmapCell[][];
}

export default function SweepResultsExplorer({
  jobId,
  expectedRuns,
  variables,
  metrics,
  symbols,
  template,
}: SweepResultsExplorerProps) {
  const { status, summary, progress, lastUpdated, error, isLoading } = useSweepJob(jobId);

  const sortedSummary = useMemo(() => [...summary].sort((a, b) => a.rank - b.rank), [summary]);

  const preferredMetric = metrics.primary ?? "netProfit";
  const defaultMetric = METRIC_OPTIONS.find((option) => option.value === preferredMetric)?.value ?? "netProfit";
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>(defaultMetric);

  useEffect(() => {
    if (metrics.primary && metrics.primary !== selectedMetric) {
      setSelectedMetric(metrics.primary);
    }
  }, [metrics.primary, selectedMetric]);

  const metricOptions = useMemo(() => METRIC_OPTIONS, []);

  const axisOptions = useMemo<AxisOption[]>(
    () =>
      variables.map((variable) => ({
        id: variable.id,
        label: variable.label || variable.path,
        path: variable.path,
      })),
    [variables]
  );

  const [xAxisId, setXAxisId] = useState<string | null>(axisOptions[0]?.id ?? null);
  const [yAxisId, setYAxisId] = useState<string | null>(axisOptions[1]?.id ?? null);

  useEffect(() => {
    if (axisOptions.length === 0) {
      setXAxisId(null);
      setYAxisId(null);
      return;
    }
    if (xAxisId && !axisOptions.some((axis) => axis.id === xAxisId)) {
      setXAxisId(axisOptions[0]?.id ?? null);
    }
    if (yAxisId && !axisOptions.some((axis) => axis.id === yAxisId)) {
      const fallback = axisOptions.find((axis) => axis.id !== xAxisId);
      setYAxisId(fallback?.id ?? null);
    }
    if (!yAxisId && axisOptions.length > 1) {
      const next = axisOptions.find((axis) => axis.id !== xAxisId);
      setYAxisId(next?.id ?? null);
    }
  }, [axisOptions, xAxisId, yAxisId]);

  useEffect(() => {
    if (xAxisId && yAxisId && xAxisId === yAxisId) {
      const next = axisOptions.find((axis) => axis.id !== xAxisId);
      setYAxisId(next?.id ?? null);
    }
  }, [axisOptions, xAxisId, yAxisId]);

  const xVariable = useMemo(() => variables.find((variable) => variable.id === xAxisId), [variables, xAxisId]);
  const yVariable = useMemo(() => variables.find((variable) => variable.id === yAxisId), [variables, yAxisId]);

  const heatmapData = useMemo<HeatmapData | null>(
    () => buildHeatmapData(sortedSummary, xVariable, yVariable, selectedMetric),
    [sortedSummary, xVariable, yVariable, selectedMetric]
  );

  const colorScale = useMemo(() => createColorScale(heatmapData?.matrix ?? []), [heatmapData?.matrix]);

  const leaderboardMetrics = useMemo(
    () => pickLeaderboardMetrics(selectedMetric, metrics),
    [selectedMetric, metrics]
  );

  const totalRuns = progress.total ?? (expectedRuns > 0 ? expectedRuns : null);
  const completedRuns = progress.completed ?? (sortedSummary.length > 0 ? sortedSummary.length : null);
  const percentComplete = totalRuns && completedRuns != null && totalRuns > 0
    ? Math.min(100, Math.round((completedRuns / totalRuns) * 100))
    : null;

  const statusLabel = status ? toTitleCase(status) : "Unknown";
  const lastUpdatedLabel = lastUpdated ? formatDateTime(lastUpdated) : "—";

  const topSummary = useMemo(() => sortedSummary.slice(0, 10), [sortedSummary]);

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Sweep results explorer</h2>
          <p className={styles.subtitle}>
            Monitoring job <span className={styles.jobId}>{jobId}</span>
            {template && ` · ${template}`}
            {symbols.length > 0 && ` · ${symbols.length} symbol${symbols.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className={styles.meta}>
          <span className={`${styles.statusBadge} ${styles[`status-${status ?? "pending"}`]}`}>{statusLabel}</span>
          <span className={styles.metaItem}>
            {completedRuns != null ? `${completedRuns.toLocaleString()} runs` : "—"}
            {totalRuns ? ` of ${totalRuns.toLocaleString()}` : ""}
            {percentComplete != null ? ` (${percentComplete}%)` : ""}
          </span>
          <span className={styles.metaItem}>Updated {lastUpdatedLabel}</span>
        </div>
      </header>

      {error && <div className={styles.errorBanner}>{error}</div>}
      {isLoading && sortedSummary.length === 0 && (
        <div className={styles.loadingBanner}>Loading latest results…</div>
      )}

      <div className={styles.controls}>
        <label className={styles.controlLabel}>
          Metric
          <select
            className={styles.select}
            value={selectedMetric}
            onChange={(event) => setSelectedMetric(event.target.value as MetricKey)}
          >
            {metricOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.controlLabel}>
          X-axis
          <select
            className={styles.select}
            value={xAxisId ?? ""}
            onChange={(event) => setXAxisId(event.target.value || null)}
            disabled={axisOptions.length === 0}
          >
            {axisOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.controlLabel}>
          Y-axis
          <select
            className={styles.select}
            value={yAxisId ?? ""}
            onChange={(event) => setYAxisId(event.target.value || null)}
            disabled={axisOptions.length < 2}
          >
            <option value="" disabled>
              Select parameter
            </option>
            {axisOptions
              .filter((option) => option.id !== xAxisId)
              .map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
          </select>
        </label>
      </div>

      <div className={styles.content}>
        <section className={`${styles.card} ${styles.leaderboard}`}>
          <div className={styles.cardHeader}>
            <h3>Leaderboard</h3>
            <span className={styles.cardHint}>Top 10 ranked combinations</span>
          </div>
          {topSummary.length === 0 ? (
            <p className={styles.muted}>No summary entries received yet.</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Parameters</th>
                  {leaderboardMetrics.map((metric) => (
                    <th key={metric}>{getMetricLabel(metric)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {topSummary.map((entry) => (
                  <tr key={entry.rank}>
                    <td>{entry.rank}</td>
                    <td>
                      <div className={styles.paramList}>
                        {variables.map((variable) => {
                          const value = readParamValue(entry.params, variable.path);
                          const label = formatParamValue(value);
                          return (
                            <span key={`${entry.rank}-${variable.id}`} className={styles.paramPill}>
                              <span className={styles.paramName}>{variable.label || variable.path}:</span> {label}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    {leaderboardMetrics.map((metric) => (
                      <td key={`${entry.rank}-${metric}`}>{formatMetricValue(metric, getMetricValue(entry.metrics, metric))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={`${styles.card} ${styles.heatmap}`}>
          <div className={styles.cardHeader}>
            <h3>Heatmap</h3>
            <span className={styles.cardHint}>Colour reflects {getMetricLabel(selectedMetric)} intensity</span>
          </div>
          {!heatmapData || !xVariable || !yVariable ? (
            <p className={styles.muted}>Select two distinct parameter dimensions to render a heatmap.</p>
          ) : heatmapData.columns.length === 0 || heatmapData.rows.length === 0 ? (
            <p className={styles.muted}>Waiting for results to populate the grid.</p>
          ) : (
            <div
              className={styles.heatmapGrid}
              style={{ gridTemplateColumns: `12rem repeat(${heatmapData.columns.length}, minmax(0, 1fr))` }}
            >
              <div className={styles.cornerCell}></div>
              {heatmapData.columns.map((column) => (
                <div key={column.key} className={`${styles.axisLabel} ${styles.axisLabelX}`}>
                  {column.label}
                </div>
              ))}
              {heatmapData.rows.map((row, rowIndex) => (
                <Fragment key={row.key}>
                  <div className={`${styles.axisLabel} ${styles.axisLabelY}`}>{row.label}</div>
                  {heatmapData.columns.map((column, columnIndex) => {
                    const cell = heatmapData.matrix[rowIndex][columnIndex];
                    const bg = colorScale(cell.value);
                    return (
                      <div key={`${row.key}-${column.key}`} className={styles.heatmapCell} style={bg ? { background: bg } : undefined}>
                        {formatMetricValue(selectedMetric, cell.value)}
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function pickLeaderboardMetrics(selected: MetricKey, config: MetricConfig): MetricKey[] {
  const defaults: MetricKey[] = ["netProfit", "maxDrawdown", "winRate", "totalTrades"];
  const merged = new Set<MetricKey>([selected, ...(config.primary ? [config.primary] : []), ...config.tieBreakers, ...defaults]);
  return Array.from(merged).slice(0, 4);
}

function getMetricLabel(metric: MetricKey) {
  return METRIC_OPTIONS.find((option) => option.value === metric)?.label ?? metric;
}

function getMetricValue(metrics: Record<string, unknown> | null | undefined, key: MetricKey): number | null {
  if (!metrics) return null;
  const value = metrics[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatMetricValue(metric: MetricKey, value: number | null): string {
  if (value == null) return "—";
  if (metric === "winRate" || metric === "CAGR") {
    const ratio = value <= 1 ? value * 100 : value;
    return `${ratio.toFixed(1)}%`;
  }
  if (metric === "profitFactor") {
    return value.toFixed(2);
  }
  if (metric === "totalTrades") {
    return Math.round(value).toLocaleString();
  }
  return formatNumber(value);
}

function formatNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(2)}k`;
  }
  return value.toFixed(2);
}

function readParamValue(params: Record<string, unknown>, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let current: unknown = params;
  for (const segment of segments) {
    if (!isPlainObject(current) || !(segment in current)) {
      current = undefined;
      break;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  if (current !== undefined) return current;
  if (path in params) return params[path];
  const last = segments[segments.length - 1];
  if (last && last in params) return params[last];
  return undefined;
}

function formatParamValue(value: unknown): string {
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toString() : value.toFixed(2);
  }
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return "—";
  }
  return JSON.stringify(value);
}

function buildHeatmapData(
  summary: SweepSummaryEntry[],
  xVariable: SweepVariable | undefined,
  yVariable: SweepVariable | undefined,
  metric: MetricKey
): HeatmapData | null {
  if (!xVariable || !yVariable || xVariable.id === yVariable.id) {
    return null;
  }

  const rowMap = new Map<string, AxisValue>();
  const columnMap = new Map<string, AxisValue>();
  const cellMap = new Map<string, Map<string, HeatmapCell>>();

  for (const entry of summary) {
    const xValueRaw = readParamValue(entry.params, xVariable.path);
    const yValueRaw = readParamValue(entry.params, yVariable.path);
  const xValue = normalizeAxisValue(xValueRaw);
  const yValue = normalizeAxisValue(yValueRaw);
    const metricValue = getMetricValue(entry.metrics ?? null, metric);

    if (!columnMap.has(xValue.key)) {
      columnMap.set(xValue.key, xValue);
    }
    if (!rowMap.has(yValue.key)) {
      rowMap.set(yValue.key, yValue);
    }

    if (!cellMap.has(yValue.key)) {
      cellMap.set(yValue.key, new Map());
    }
    cellMap.get(yValue.key)!.set(xValue.key, { value: metricValue, entry });
  }

  const rows = Array.from(rowMap.values()).sort(compareAxisValue);
  const columns = Array.from(columnMap.values()).sort(compareAxisValue);
  const matrix = rows.map((row) =>
    columns.map((column) => cellMap.get(row.key)?.get(column.key) ?? { value: null })
  );

  return { rows, columns, matrix };
}

function normalizeAxisValue(value: unknown): AxisValue {
  const key = JSON.stringify(value ?? null);
  let label = formatParamValue(value);
  let sortKey: number | string = label;
  if (typeof value === "number") {
    sortKey = value;
    label = Number.isInteger(value) ? value.toString() : value.toFixed(2);
  } else if (typeof value === "string") {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      sortKey = numeric;
    }
  }
  return { key, label, raw: value, sortKey };
}

function compareAxisValue(a: AxisValue, b: AxisValue): number {
  if (typeof a.sortKey === "number" && typeof b.sortKey === "number") {
    return a.sortKey - b.sortKey;
  }
  const aKey = String(a.sortKey);
  const bKey = String(b.sortKey);
  return aKey.localeCompare(bKey, undefined, { numeric: true });
}

function createColorScale(matrix: HeatmapCell[][]) {
  const values = matrix.flatMap((row) => row.map((cell) => cell.value).filter((value): value is number => value != null && Number.isFinite(value)));
  if (values.length === 0) {
    return () => undefined;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (value: number | null) => {
    if (value == null || !Number.isFinite(value)) return undefined;
    const range = max - min;
    const normalized = range === 0 ? 0.6 : clamp((value - min) / range, 0, 1);
    const alpha = 0.15 + normalized * 0.65;
    return `rgba(84, 190, 255, ${alpha.toFixed(3)})`;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toTitleCase(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}
