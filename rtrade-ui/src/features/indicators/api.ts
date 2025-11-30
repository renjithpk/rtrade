import { http } from "../../lib/http";
import logger from "../../lib/logger";
import type {
  IndicatorsCatalogResponse,
  IndicatorsComputeRequest,
  IndicatorsComputeResponse,
  IndicatorDefinition,
  IndicatorInstance,
  IndicatorResult
} from "./types";
import type { OHLCVRow } from "../market/types";

export async function fetchIndicatorsCatalog(): Promise<IndicatorDefinition[]> {
  logger.debug("API fetchIndicatorsCatalog");
  const res = await http.get<IndicatorsCatalogResponse>("/api/v1/indicators/catalog");
  const data = res.data as IndicatorsCatalogResponse | IndicatorDefinition[];
  // Accept both wrapped and raw arrays for forward compatibility
  const indicators = Array.isArray(data) ? data : data?.indicators ?? [];
  logger.debug("API fetchIndicatorsCatalog result", { count: indicators.length });
  return indicators;
}

export async function computeIndicators(
  rows: OHLCVRow[],
  instances: IndicatorInstance[],
  response_tz?: string
): Promise<Record<string, IndicatorResult>> {
  logger.debug("API computeIndicators", { rows: rows.length, instances: instances.length });
  const payload: IndicatorsComputeRequest = {
    version: 1,
    rows,
    indicators: instances,
    response_tz
  };
  const res = await http.post<IndicatorsComputeResponse>("/api/v1/indicators/compute", payload);
  logger.debug("API computeIndicators result", { keys: Object.keys(res.data?.indicators ?? {}) });
  return res.data?.indicators ?? {};
}