// Re-export types from features for backward compatibility
export type {
  IndicatorDefinition,
  IndicatorInstance,
  UIIndicatorInstance,
  IndicatorResult as ChartIndicatorResult,
  IndicatorProvider
} from "../features/indicators/types";

// Re-export IndicatorResult with original name for backward compatibility
export type { IndicatorResult } from "../features/indicators/types";

// Re-export functions from features for backward compatibility
export { normalizeIndicatorMeta, mergeInstances, uniqueInstances } from "../features/indicators/merge";
export { formatInstanceLabel } from "../features/indicators/utils";
export type { SimpleInstance } from "../features/indicators/utils";
