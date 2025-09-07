import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchOHLCV, downloadYahoo, runBacktest, fetchStrategies, fetchStrategyTemplates } from "./api";
import type { Adjust, BacktestRequest, Interval, OHLCVResponse, Trade, StrategyDescriptor, StrategyTemplateInfo } from "./types";
import { getErrorMessage } from "../../lib/http";
import logger from "../../lib/logger";

export function useOHLCV(
  symbol: string,
  opts?: { interval?: Interval; adjust?: Adjust; start?: string; end?: string; response_tz?: string }
) {
  const { interval, adjust, start, end, response_tz } = opts || {};
  const params = useMemo(() => ({ 
    symbol, 
    interval, 
    adjust, 
    start, 
    end, 
    response_tz 
  }), [symbol, interval, adjust, start, end, response_tz]);
  const log = useMemo(() => logger.ns("useOHLCV"), []);

  const [data, setData] = useState<OHLCVResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!symbol) return;
    setError(null);
    setIsLoading(true);
    try {
      log.debug("load", params);
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const r = await fetchOHLCV(params);
      const t1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      log.info("loaded", { rows: r?.rows?.length ?? 0, ms: Math.round(t1 - t0) });
      setData(r);
    } catch (e: unknown) {
      const msg = getErrorMessage(e);
      log.error("error", msg);
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [params, log]);

  useEffect(() => {
    log.debug("effect:params", params);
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
      } catch (e: unknown) {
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

// Backtest runner hook with cancel support and basic state
export function useBacktest() {
  const log = useMemo(() => logger.ns("useBacktest"), []);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [equitySeries, setEquitySeries] = useState<{ ts: string; equity: number }[]>([]);
  const [metrics, setMetrics] = useState<Record<string, any> | null>(null);
  const ctrlRef = useMemo(() => ({ current: null as AbortController | null }), []);

  const run = useCallback(async (req: BacktestRequest) => {
    setIsRunning(true);
    setError(null);
    const ctrl = new AbortController();
    ctrlRef.current?.abort();
    ctrlRef.current = ctrl;
    try {
      log.debug("run", req);
      const res = await runBacktest(req, { signal: ctrl.signal });
      setTrades(res.trades || []);
      setEquitySeries(res.equitySeries || []);
      setMetrics(res.metrics || null);
      return res;
    } catch (e: any) {
      if (e?.name === 'CanceledError' || e?.name === 'AbortError') {
        log.info("backtest canceled");
        return null;
      }
      const msg = getErrorMessage(e);
      log.error("error", msg);
      setError(msg);
      throw e;
    } finally {
      setIsRunning(false);
    }
  }, []);

  const cancel = useCallback(() => {
    ctrlRef.current?.abort();
  }, []);

  // quick CSV export for trades
  const exportTradesCsv = useCallback(() => {
    const headers = ['id','entryTs','exitTs','entryPrice','exitPrice','size','pnl','side','status'];
    const lines = [headers.join(',')].concat(trades.map(t => [
      t.id,
      t.entryTs,
      t.exitTs ?? '',
      t.entryPrice,
      t.exitPrice ?? '',
      t.size,
      t.pnl ?? '',
      t.side,
      t.status
    ].join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backtest_trades_${new Date().toISOString().replace(/[:.]/g,'-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [trades]);

  return { run, cancel, isRunning, error, trades, equitySeries, metrics, exportTradesCsv };
}

// Strategy discovery hook
export function useStrategies() {
  const log = useMemo(() => logger.ns("useStrategies"), []);
  const [strategies, setStrategies] = useState<StrategyDescriptor[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Load both rich strategies (with schema) and simple templates (defaults)
      const [rich, temps] = await Promise.allSettled([
        fetchStrategies(),
        fetchStrategyTemplates()
      ]);
      const richStrats = rich.status === 'fulfilled' ? (rich.value?.strategies ?? []) : [];
      const tmplList: StrategyTemplateInfo[] = temps.status === 'fulfilled' ? (temps.value?.templates ?? []) : [];

      // Build a map of defaults from templates
      const defaultsMap = new Map<string, Record<string, unknown>>();
      for (const t of tmplList) defaultsMap.set(t.template, t.params);

      // For any strategy without schema/defaultParams, backfill defaults and infer minimal schema
      const merged: StrategyDescriptor[] = richStrats.map(s => {
        const def = defaultsMap.get(s.name);
        const hasSchema = !!s.paramsSchema;
        const paramsSchema = hasSchema ? s.paramsSchema : (def ? inferSchemaFromDefaults(def) : undefined);
        return {
          ...s,
          defaultParams: s.defaultParams ?? def,
          paramsSchema
        } as StrategyDescriptor;
      });

      // If no rich strategies available, fallback to templates-only as descriptors
      const result = merged.length > 0 ? merged : tmplList.map(t => ({
        name: t.template,
        description: undefined,
        defaultParams: t.params,
        paramsSchema: inferSchemaFromDefaults(t.params)
      }));

      setStrategies(result);
      log.debug("loaded", { count: result.length });
    } catch (e: unknown) {
      const msg = getErrorMessage(e);
      setError(msg);
      log.error("error", msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return { strategies, isLoading, error, refetch: load };
}

// Very small inference: numbers -> number, integers -> integer, strings -> string
function inferSchemaFromDefaults(obj: Record<string, unknown>) {
  const properties: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    let schema: Record<string, unknown> = {};
    if (typeof v === 'number') {
      schema = Number.isInteger(v) ? { type: 'integer', default: v } : { type: 'number', default: v };
    } else if (typeof v === 'string') {
      schema = { type: 'string', default: v };
    } else if (typeof v === 'boolean') {
      schema = { type: 'boolean', default: v };
    } else if (v === null) {
      schema = { anyOf: [{ type: 'null' }], default: null };
    } else {
      schema = { }; // fallback
    }
    properties[k] = { title: k[0].toUpperCase() + k.slice(1), ...schema };
  }
  return { type: 'object', properties };
}
