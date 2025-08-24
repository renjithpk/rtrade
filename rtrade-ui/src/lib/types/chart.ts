import type { OHLCVRow } from "../../features/market/types";

// Unified types for chart components to avoid duplication

export type Candle = OHLCVRow;

export type IndicatorResult = {
  id: string;
  params?: Record<string, unknown>;
  kind?: "overlay" | "oscillator";
  yAxis?: "price" | "separate" | "percent";
  short?: string;
  seriesId?: string;
  x: string[];
  lines: Array<{ name: string; y: Array<number | null>; color?: string; dash?: string; width?: number }>;
};

export type YAxisMeta = { id: string; scaleMargins?: { top?: number; bottom?: number }; priceFormat?: Record<string, unknown> };