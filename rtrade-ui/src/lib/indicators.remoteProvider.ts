import type { IndicatorDefinition, IndicatorInstance, IndicatorProvider, IndicatorResult } from "./indicators.types";
import type { OHLCVRow } from "../features/market/types";
import { http } from "./http";

type CatalogResponse = { catalogVersion?: string; indicators: IndicatorDefinition[] };
type ComputeRequest = { version?: number; rows: OHLCVRow[]; indicators: IndicatorInstance[] };
type ComputeResponse = { version?: number; indicators: Record<string, IndicatorResult>; errors?: Array<{ key?: string; code: string; message: string }>; };

export const RemoteIndicatorProvider: IndicatorProvider = {
  async getCatalog(): Promise<IndicatorDefinition[]> {
    const res = await http.get<CatalogResponse>("/api/v1/indicators/catalog");
    const data = res.data as CatalogResponse | IndicatorDefinition[];
    // Accept both wrapped and raw arrays for forward compatibility
    const indicators = Array.isArray(data) ? data : data?.indicators ?? [];
    return indicators;
  },

  async compute(rows: OHLCVRow[], instances: IndicatorInstance[]): Promise<Record<string, IndicatorResult>> {
    const payload: ComputeRequest = { version: 1, rows, indicators: instances };
    const res = await http.post<ComputeResponse>("/api/v1/indicators/compute", payload);
    // Return indicators map as-is; charts already render generically
    return res.data?.indicators ?? {};
  },
};
