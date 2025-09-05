import type { OHLCVRow } from "../features/market/types";

export type IndicatorKind = "none" | "sma20" | "ema20" | "bb20_2"; // legacy single-select ids

export type IndicatorDefinition = {
  id: string; // "sma", "ema", "bb"
  name: string;
  kind: "overlay" | "oscillator";
  yAxis: "price" | "separate" | "percent";
  lines: number;
  defaults: Record<string, unknown>;
  paramsSchema?: Record<string, unknown>;
  uiSchema?: Record<string, unknown>;
};

export type IndicatorInstance = {
  key: string; // client-chosen instance key (unique in request)
  id: string;  // ref to definition.id
  params: Record<string, unknown>;
  style?: { color?: string; dash?: string; width?: number };
  panel?: "price" | `separate:${string}`;
};

export type IndicatorResult = {
  id: string;
  params: Record<string, unknown>;
  kind: "overlay" | "oscillator";
  yAxis: "price" | "separate" | "percent";
  x: string[];
  lines: Array<{ name: string; y: Array<number | null>; color?: string; dash?: string; width?: number }>;
};

export interface IndicatorProvider {
  getCatalog(): Promise<IndicatorDefinition[]>;
  compute(rows: OHLCVRow[], instances: IndicatorInstance[]): Promise<Record<string, IndicatorResult>>;
}
