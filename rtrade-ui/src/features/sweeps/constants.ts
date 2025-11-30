import type { MetricKey } from "./types";

export const METRIC_OPTIONS: { value: MetricKey; label: string }[] = [
  { value: "netProfit", label: "Net Profit" },
  { value: "CAGR", label: "CAGR" },
  { value: "maxDrawdown", label: "Max Drawdown" },
  { value: "winRate", label: "Win Rate" },
  { value: "avgTrade", label: "Avg Trade" },
  { value: "totalTrades", label: "Total Trades" },
  { value: "profitFactor", label: "Profit Factor" },
];
