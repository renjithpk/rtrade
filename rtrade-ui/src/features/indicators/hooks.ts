import { useCallback, useEffect, useState } from "react";
import { fetchIndicatorsCatalog, computeIndicators } from "./api";
import type { IndicatorDefinition, IndicatorInstance, IndicatorResult } from "./types";
import type { OHLCVRow } from "../market/types";
import { getErrorMessage } from "../../lib/http";
import logger from "../../lib/logger";

export function useIndicatorsCatalog() {
  const [data, setData] = useState<IndicatorDefinition[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      logger.debug("useIndicatorsCatalog: loading");
      const catalog = await fetchIndicatorsCatalog();
      setData(catalog);
      logger.debug("useIndicatorsCatalog: loaded", { count: catalog.length });
    } catch (e: unknown) {
      const msg = getErrorMessage(e);
      logger.error("useIndicatorsCatalog: error", msg);
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { data, isLoading, error, refetch: load };
}

export function useIndicatorsCompute() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const compute = useCallback(async (
    rows: OHLCVRow[],
    instances: IndicatorInstance[],
    response_tz?: string
  ): Promise<Record<string, IndicatorResult> | null> => {
    setError(null);
    setIsLoading(true);
    try {
      logger.debug("useIndicatorsCompute: computing", { rows: rows.length, instances: instances.length });
      const t0 = performance.now();
      const results = await computeIndicators(rows, instances, response_tz);
      const t1 = performance.now();
      logger.info("useIndicatorsCompute: computed", {
        keys: Object.keys(results),
        ms: Math.round(t1 - t0)
      });
      return results;
    } catch (e: unknown) {
      const msg = getErrorMessage(e);
      logger.error("useIndicatorsCompute: error", msg);
      setError(msg);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { compute, isLoading, error };
}