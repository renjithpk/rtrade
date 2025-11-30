import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchOHLCV, downloadYahoo, fetchStrategies, fetchStrategyTemplates, submitBacktestJob } from "./api";
import { getJob } from "../jobs/api";
import type {
  Adjust,
  BacktestRequest,
  BacktestResult,
  BacktestMetrics,
  EquityPoint,
  Interval,
  OHLCVResponse,
  StrategyDescriptor,
  StrategyTemplateInfo,
  Trade,
} from "./types";
import { getErrorMessage } from "../../lib/http";
import logger from "../../lib/logger";
import { useJob, useJobHub } from "../jobs/JobHubProvider";
import type { JobSummary } from "../jobs/types";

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
    if (!symbol) {
      // Skip fetching when no symbol is provided; clear any previous data to avoid stale visuals
      try {
        log.debug("skip: no symbol provided, not fetching OHLCV");
      } catch { /* no-op */ }
      setData(null);
      setError(null);
      setIsLoading(false);
      return;
    }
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
export function useBacktest(jobId?: string | null) {
  const log = useMemo(() => logger.ns("useBacktest"), []);
  const { registerJob } = useJobHub();
  const [activeJobId, setActiveJobId] = useState<string | null>(jobId || null);
  // Track the source of the current activeJobId to avoid overriding a newly
  // started run with a stale bt.job value from the URL.
  // 'run'   => set by submitBacktestJob
  // 'prop'  => set by jobId prop (e.g., deep-linking / Jobs view)
  // null    => unknown/not yet set
  const activeJobSourceRef = useRef<"run" | "prop" | null>(jobId ? "prop" : null);
  const { job, events } = useJob(activeJobId);

  // Update activeJobId when jobId prop becomes a different id
  useEffect(() => {
    if (!jobId) return;
    // Only adopt the prop-based jobId when there is no active job yet, or
    // when the current active job also came from the prop (navigating between jobs).
    if (!activeJobId || activeJobSourceRef.current === "prop") {
      if (jobId !== activeJobId) {
        log.debug("Setting active job from prop", { jobId, previousActiveJobId: activeJobId });
        activeJobSourceRef.current = "prop";
        setActiveJobId(jobId);
      }
    } else {
      // When a run has just been started (source === 'run'), ignore late/stale
      // prop updates that could revert the active job back to an old bt.job.
      log.debug("Ignoring jobId prop override; active job set by run", { jobId, activeJobId });
    }
  }, [jobId, activeJobId, log]);

  // Fetch job data if activeJobId is set but job is not loaded
  useEffect(() => {
    if (activeJobId && !job) {
      log.debug("Job not loaded, fetching from API", { jobId: activeJobId });
      getJob(activeJobId)
        .then((fetchedJob) => {
          log.debug("Fetched job from API", { jobId: fetchedJob.id, status: fetchedJob.status });
          registerJob(fetchedJob);
        })
        .catch((error) => {
          log.error("Failed to fetch job", { jobId: activeJobId, error });
          setError(`Failed to load job ${activeJobId}: ${getErrorMessage(error)}`);
        });
    }
  }, [activeJobId, job, registerJob, log]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [equitySeries, setEquitySeries] = useState<EquityPoint[]>([]);
  const [metrics, setMetrics] = useState<BacktestMetrics | null>(null);
  const [progress, setProgress] = useState<{ pct: number; completedBars?: number; totalBars?: number } | null>(null);
  const [lastResult, setLastResult] = useState<BacktestResult | null>(null);
  const completionRef = useRef<{ resolve: (value: BacktestResult | null) => void; reject: (error: unknown) => void } | null>(null);
  const settledJobRef = useRef<string | null>(null);

  const resetState = useCallback(() => {
    setTrades([]);
    setEquitySeries([]);
    setMetrics(null);
    setProgress(null);
    setLastResult(null);
    setError(null);
  }, []);

  // If the caller clears the jobId prop (e.g., symbol change cleared bt.job),
  // drop the active job reference and reset result state to avoid stale data.
  useEffect(() => {
    if (!jobId && activeJobId) {
      log.debug("Clearing active job due to falsy jobId prop", { previousActiveJobId: activeJobId });
      setActiveJobId(null);
      activeJobSourceRef.current = null;
      resetState();
    }
  }, [jobId, activeJobId, resetState, log]);

  const run = useCallback(async (req: BacktestRequest) => {
    resetState();
    settledJobRef.current = null;
    setIsRunning(true);
    try {
      const status = await submitBacktestJob(req);
      const placeholder: JobSummary = {
        id: status.jobId,
        kind: "backtest",
        status: status.status,
        payload: null,
        createdAt: status.createdAt,
        startedAt: status.startedAt ?? null,
        finishedAt: status.finishedAt ?? null,
        result: status.result ?? null,
        error: status.error ?? null,
      };
      registerJob(placeholder);
      activeJobSourceRef.current = "run";
      setActiveJobId(status.jobId);
      setIsRunning(status.status === "pending" || status.status === "running");

      // If already completed on submission, return immediately
      if (status.status === "completed") {
        const result = status.result ?? null;
        if (result) {
          setLastResult(result);
          setTrades(result.trades ?? []);
          setEquitySeries(result.equitySeries ?? []);
          setMetrics(result.metrics ?? null);
        }
        setIsRunning(false);
        return result ?? null;
      }

      // Wait for completion via SSE events
      return await new Promise<BacktestResult | null>((resolve, reject) => {
        completionRef.current = { resolve, reject };
      });
    } catch (e) {
      const msg = getErrorMessage(e);
      setError(msg);
      setIsRunning(false);
      throw e;
    }
  }, [registerJob, resetState]);

  const cancel = useCallback(() => {
    log.info("cancel requested but async jobs do not yet support cancellation");
  }, [log]);

  const exportTradesCsv = useCallback(() => {
    const headers = ['id', 'entryTs', 'exitTs', 'entryPrice', 'exitPrice', 'size', 'pnl', 'side', 'status'];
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
    a.download = `backtest_trades_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [trades]);

  useEffect(() => {
    if (!events || events.length === 0) return;

    const tradeEvents = events
      .filter((ev) => ev.type === "backtest.trade" && ev.data)
      .map((ev) => ev.data as unknown as Trade)
      .filter((item): item is Trade => !!item && typeof item.id === "string");
    if (tradeEvents.length > 0) {
      setTrades(tradeEvents);
    }

    const equityEvents = events
      .filter((ev) => ev.type === "backtest.equity_point" && ev.data)
      .map((ev) => ev.data as unknown as EquityPoint)
      .filter((item): item is EquityPoint => !!item && typeof item.ts === "string");
    if (equityEvents.length > 0) {
      setEquitySeries(equityEvents);
    }

    const latestProgressEvent = [...events].reverse().find((ev) => ev.type === "backtest.progress" && ev.data);
    if (latestProgressEvent && latestProgressEvent.data) {
      const data = latestProgressEvent.data as Record<string, unknown>;
      const completedBars = typeof data.completedBars === "number" ? data.completedBars : undefined;
      const totalBars = typeof data.totalBars === "number" ? data.totalBars : undefined;
      const pct = typeof data.pct === "number" ? data.pct : completedBars && totalBars ? completedBars / totalBars : 0;
      setProgress({ pct, completedBars, totalBars });
    }

    const latestErrorEvent = [...events].reverse().find((ev) => ev.type === "backtest.error" && ev.data);
    if (latestErrorEvent && latestErrorEvent.data) {
      const data = latestErrorEvent.data as Record<string, unknown>;
      const message = (typeof data.message === "string" ? data.message : undefined) || (typeof data.error === "string" ? data.error : undefined);
      if (message) {
        setError(message);
      }
    }

    const latestSummaryEvent = [...events].reverse().find((ev) => (ev.type === "backtest.summary" || ev.type === "bucket.summary") && ev.data);
    if (latestSummaryEvent && latestSummaryEvent.data) {
      const result = (latestSummaryEvent.data as Record<string, unknown>).result as BacktestResult | undefined;
      if (result) {
        log.debug("Processing summary event", { eventType: latestSummaryEvent.type, hasResult: !!result, tradeCount: result.trades?.length ?? 0 });
        setLastResult(result);
        setMetrics(result.metrics ?? null);
        if (result.trades?.length) {
          setTrades(result.trades);
        }
        if (result.equitySeries?.length) {
          setEquitySeries(result.equitySeries);
        }
      }
    }
  }, [events]);

  useEffect(() => {
    if (!job) return;
    const running = job.status === "pending" || job.status === "running";
    setIsRunning(running);

    if (job.status === "failed" && settledJobRef.current !== job.id) {
      const message = job.error ?? error ?? "Backtest failed";
      setError(message);
      if (completionRef.current) {
        completionRef.current.reject(new Error(message));
        completionRef.current = null;
      }
      settledJobRef.current = job.id;
      setIsRunning(false);
    }

    if (job.status === "completed" && settledJobRef.current !== job.id) {
      log.debug("Job completed, checking for result", { jobId: job.id, hasJobResult: !!job.result, hasLastResult: !!lastResult });

      const processCompletedJob = async () => {
        let result: BacktestResult | null = (job.result as BacktestResult | undefined) ?? lastResult ?? null;

        // If we don't have a result yet, try to fetch it from the API
        if (!result && job.id) {
          log.debug("No result available, fetching job from API", { jobId: job.id });
          try {
            const fetchedJob = await getJob(job.id);
            result = (fetchedJob.result as BacktestResult | undefined) ?? null;
            log.debug("Fetched result from API", { jobId: job.id, hasResult: !!result, tradeCount: result?.trades?.length ?? 0 });
          } catch (error) {
            log.error("Failed to fetch job result from API", { jobId: job.id, error });
          }
        }

        if (result) {
          log.debug("Setting result from job completion", { tradeCount: result.trades?.length ?? 0, hasMetrics: !!result.metrics });
          setLastResult(result);
          setMetrics(result.metrics ?? null);
          if (result.trades?.length) {
            log.debug("Setting trades from job completion", { count: result.trades.length });
            setTrades(result.trades);
          }
          if (result.equitySeries?.length) {
            log.debug("Setting equity series from job completion", { count: result.equitySeries.length });
            setEquitySeries(result.equitySeries);
          }
        } else {
          log.warn("Job completed but no result available", { jobId: job.id });
        }

        if (completionRef.current) {
          completionRef.current.resolve(result);
          completionRef.current = null;
        }
        settledJobRef.current = job.id;
        setIsRunning(false);
      };

      processCompletedJob();
    }
  }, [job, lastResult, error]);

  // Removed polling - now 100% SSE-driven. Job status updates come from SSE events.

  return {
    run,
    cancel,
    isRunning,
    error,
    trades,
    equitySeries,
    metrics,
    exportTradesCsv,
    jobId: activeJobId,
    progress,
    result: lastResult,
    status: job?.status ?? null,
    job,
  };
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
      schema = {}; // fallback
    }
    properties[k] = { title: k[0].toUpperCase() + k.slice(1), ...schema };
  }
  return { type: 'object', properties };
}
