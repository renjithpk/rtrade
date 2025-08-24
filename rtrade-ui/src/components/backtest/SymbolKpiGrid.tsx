import { memo, useMemo } from "react";
import styles from "./SymbolKpiGrid.module.css";
import type { SymbolTabStatus } from "./SymbolTabs";

export interface SymbolKpiRow {
  symbol: string;
  status: SymbolTabStatus;
  netProfit?: number | null;
  cagr?: number | null;
  winRate?: number | null;
  totalTrades?: number | null;
  avgTrade?: number | null;
  jobId?: string | null;
  lastRunAt?: string;
}

interface SymbolKpiGridProps {
  rows: SymbolKpiRow[];
}

const numberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const percentFormatter = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const decimalFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function SymbolKpiGridComponent({ rows }: SymbolKpiGridProps) {
  const data = useMemo(() => rows, [rows]);

  if (data.length === 0) {
    return (
      <div className={styles.empty}>Add a symbol to populate metrics.</div>
    );
  }

  return (
    <div className={styles.wrapper}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Status</th>
            <th>Net Profit</th>
            <th>CAGR</th>
            <th>Win&nbsp;Rate</th>
            <th>Total Trades</th>
            <th>Avg Trade</th>
            <th>Last Run</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.symbol}>
              <td>{row.symbol}</td>
              <td>
                <span className={`${styles.statusBadge} ${styles[row.status]}`}>
                  {formatStatus(row.status)}
                </span>
              </td>
              <td>{formatNumber(row.netProfit)}</td>
              <td>{formatPercent(row.cagr)}</td>
              <td>{formatPercent(row.winRate)}</td>
              <td>{formatNumber(row.totalTrades)}</td>
              <td>{formatDecimal(row.avgTrade)}</td>
              <td>{formatDate(row.lastRunAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default memo(SymbolKpiGridComponent);

function formatNumber(value?: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  return numberFormatter.format(value);
}

function formatDecimal(value?: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  return decimalFormatter.format(value);
}

function formatPercent(value?: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  return percentFormatter.format(value);
}

function formatDate(value?: string): string {
  if (!value) return "—";
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString();
  } catch {
    return "—";
  }
}

function formatStatus(status: SymbolTabStatus): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "error":
      return "Error";
    default:
      return "Idle";
  }
}
