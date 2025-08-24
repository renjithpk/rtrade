export type Interval = "1m" | "5m" | "15m" | "1h" | "1d" | "1wk";

export type Adjust = "split" | "none";

export interface OHLCVRow {
  ts: string;   // ISO timestamp
  o: number;    // Open
  h: number;    // High
  l: number;    // Low
  c: number;    // Close
  ac: number;   // Adjusted Close
  v: number;    // Volume
}

export interface OHLCVResponse {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  rows: OHLCVRow[];
}
