import type { OHLCVRow } from "../features/market/types";
import type { IndicatorInstance } from "./indicators.types";

export type IndicatorKind = "none" | "sma20" | "ema20" | "bb20_2";

const getField = (rows: OHLCVRow[], field: keyof OHLCVRow = "c") => rows.map(r => r[field] as number);

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i] ?? 0;
    if (i >= period) sum -= values[i - period] ?? 0;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0) return out;
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0;
    if (i === 0) {
      prev = v; // seed
      out[i] = null; // hide initial noise
    } else if (prev === null) {
      prev = v;
      out[i] = null;
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = i < period ? null : prev;
    }
  }
  return out;
}

export function bollinger(values: number[], period: number, mult: number): {
  middle: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
} {
  const middle = sma(values, period);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  // rolling stddev
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0;
    sum += v;
    sumSq += v * v;
    if (i >= period) {
      const old = values[i - period] ?? 0;
      sum -= old;
      sumSq -= old * old;
    }
    if (i >= period - 1) {
      const mean = sum / period;
      const variance = Math.max(0, sumSq / period - mean * mean);
      const sd = Math.sqrt(variance);
      const m = middle[i] as number;
      upper[i] = m + mult * sd;
      lower[i] = m - mult * sd;
    }
  }
  return { middle, upper, lower };
}

export function computeIndicator(
  rows: OHLCVRow[],
  kind: IndicatorKind,
  priceField: keyof OHLCVRow = "c"
): { x: string[]; lines: { name: string; y: (number | null)[]; color: string; dash?: string; width?: number; }[] } {
  const x = rows.map(r => r.ts);
  const prices = getField(rows, priceField);
  switch (kind) {
    case "sma20": {
      const y = sma(prices, 20);
      return { x, lines: [{ name: "SMA 20", y, color: "#ffab00", width: 2 }] };
    }
    case "ema20": {
      const y = ema(prices, 20);
      return { x, lines: [{ name: "EMA 20", y, color: "#42a5f5", width: 2 }] };
    }
    case "bb20_2": {
      const { middle, upper, lower } = bollinger(prices, 20, 2);
      return {
        x,
        lines: [
          { name: "BB Upper", y: upper, color: "#f06292", dash: "dot", width: 1.5 },
          { name: "BB Middle", y: middle, color: "#9e9e9e", dash: "dash", width: 1.5 },
          { name: "BB Lower", y: lower, color: "#81c784", dash: "dot", width: 1.5 },
        ]
      };
    }
    case "none":
    default:
      return { x, lines: [] };
  }
}

// Helper: map legacy single-select to provider instances (defaults only)
export function legacyIndicatorToInstances(kind: IndicatorKind): IndicatorInstance[] {
  switch (kind) {
    case "sma20":
      return [{ key: "sma-20", id: "sma", params: { period: 20 } }];
    case "ema20":
      return [{ key: "ema-20", id: "ema", params: { period: 20 } }];
    case "bb20_2":
      return [{ key: "bb-20-2", id: "bb", params: { period: 20, mult: 2 } }];
    case "none":
    default:
      return [];
  }
}
