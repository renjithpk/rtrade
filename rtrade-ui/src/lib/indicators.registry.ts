import type { IndicatorDefinition, IndicatorInstance, IndicatorProvider, IndicatorResult } from "./indicators.types";
import { LocalIndicatorProvider } from "./indicators.localProvider";
import type { OHLCVRow } from "../features/market/types";

let provider: IndicatorProvider = LocalIndicatorProvider;

export function setIndicatorProvider(p: IndicatorProvider) {
  provider = p;
}

export async function getIndicatorsCatalog(): Promise<IndicatorDefinition[]> {
  return provider.getCatalog();
}

export async function computeIndicators(rows: OHLCVRow[], instances: IndicatorInstance[]): Promise<Record<string, IndicatorResult>> {
  return provider.compute(rows, instances);
}
