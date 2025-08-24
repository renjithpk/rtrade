// Indicator catalog and computation types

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
  // Optional stable identifier provided by the engine for captured series (used for dedupe)
  seriesId?: string;
  params: Record<string, unknown>;
  style?: { color?: string; dash?: string; width?: number };
  panel?: "price" | `separate:${string}`;
};

// UI-specific extension of IndicatorInstance with display properties
export type UIIndicatorInstance = IndicatorInstance & {
  enabled?: boolean;
  shortLabel?: string;
  color?: string;
  readOnly?: boolean;
  source?: string;
};

// Chart result types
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

// API request/response types
export interface IndicatorsCatalogResponse {
  catalogVersion?: string;
  indicators: IndicatorDefinition[];
}

export interface IndicatorsComputeRequest {
  version?: number;
  rows: import("../market/types").OHLCVRow[];
  indicators: IndicatorInstance[];
  response_tz?: string;
}

export interface IndicatorsComputeResponse {
  version?: number;
  indicators: Record<string, IndicatorResult>;
  errors?: Array<{ key?: string; code: string; message: string }>;
}

// Provider interface
export interface IndicatorProvider {
  getCatalog(): Promise<IndicatorDefinition[]>;
  compute(rows: import("../market/types").OHLCVRow[], instances: IndicatorInstance[]): Promise<Record<string, IndicatorResult>>;
}