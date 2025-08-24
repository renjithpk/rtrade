import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchOHLCV, downloadYahoo } from "./api";
import type { Adjust, Interval, OHLCVResponse } from "./types";

function getErrorMessage(err: any): string {
  return err?.response?.data?.detail || err?.message || "Request failed";
}

export function useOHLCV(
  symbol: string,
  opts?: { interval?: Interval; adjust?: Adjust; start?: string; end?: string }
) {
  const params = useMemo(
    () => ({ symbol, ...opts }),
    [symbol, opts?.interval, opts?.adjust, opts?.start, opts?.end]
  );

  const [data, setData] = useState<OHLCVResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!symbol) return;
    setError(null);
    setIsLoading(true);
    try {
      const r = await fetchOHLCV(params);
      setData(r);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }, [symbol, params]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, isLoading, error, refetch: load };
}

export function useDownloadYahoo() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (vars: { symbol: string; period?: string; interval?: Interval }) => {
      setError(null);
      setIsLoading(true);
      try {
        await downloadYahoo(vars.symbol, vars.period, vars.interval);
      } catch (e) {
        setError(getErrorMessage(e));
        throw e;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  return { run, isLoading, error };
}
