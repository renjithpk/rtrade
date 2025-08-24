import { forwardRef, useEffect, useMemo, useState, useCallback, useImperativeHandle, useRef } from "react";
import type { ForwardedRef } from "react";
import { useSearchParams } from "react-router-dom";
import styles from "./BacktestPage.module.css";
import "react-datepicker/dist/react-datepicker.css";
import Form from "@rjsf/core";
import type { IChangeEvent } from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import IndicatorsBar from "../components/IndicatorsBar";
import BacktestControlPanel from "../components/BacktestControlPanel";
import BacktestChartWrapper from "../components/charts/BacktestChartWrapper";
import type {
  Interval,
  Adjust,
  OHLCVRow,
  StrategyTemplate,
  StrategyParams,
  BacktestResult,
  BacktestMetrics,
  StrategyTemplateInfo
} from "../features/market/types";
import type { IndicatorInstance, UIIndicatorInstance } from "../features/indicators/types";
import type { JobStatus } from "../features/jobs/types";
import { useBacktest, useOHLCV, useStrategies } from "../features/market/hooks";
import { fetchStrategyTemplates, fetchStrategies as fetchStrategiesApi } from "../features/market/api";
import { getJob } from "../features/jobs/api";
import { useIndicatorsCatalog } from "../features/indicators/hooks";
import { normalizeIndicatorMeta, mergeInstances } from "../features/indicators/merge";
import { DEFAULT_TIMEZONE } from "../lib/config";
import logger from "../lib/logger";
import { useQueryState, stringCodec, dateCodec, jsonCodec } from "../lib/useQueryState";
// import { runBacktest } from "../features/market/api";
import TradeList from "../components/TradeList";

type QuickRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "MAX";

// Stable fallback for strategyParams to prevent infinite loops
const EMPTY_STRATEGY_PARAMS: StrategyParams = {};

// Dummy child component for Parameter Sweep

export interface BacktestPageSnapshot {
  symbol: string;
  jobId?: string | null;
  status?: JobStatus | null;
  metrics?: BacktestMetrics | null;
  updatedAt: string;
}

export interface BacktestPageProps {
  onSnapshot?: (snapshot: BacktestPageSnapshot) => void;
}

export interface BacktestPageHandle {
  run(): Promise<void>;
  setActiveSymbol(symbol: string): void;
}

const BacktestPage = forwardRef<BacktestPageHandle, BacktestPageProps>(function BacktestPageInner({ onSnapshot }: BacktestPageProps = {}, ref: ForwardedRef<BacktestPageHandle>) {
  const log = useMemo(() => logger.ns("BacktestPage"), []);

  // Helper to filter out legacy stake parameter from strategy params
  const filterOutStake = useCallback((params: StrategyParams): StrategyParams => {
    if (!params || typeof params !== 'object') return params;
    const { stake, ...filtered } = params as StrategyParams & { stake?: unknown };
    if (stake !== undefined) {
      log.debug("filtered out legacy stake parameter from strategy params", { stake });
    }
    return filtered;
  }, [log]);

  // Debug helper to clear URL-encoded strategy params/template so the URL
  // no longer contains `bt.template` / `bt.params`. This intentionally avoids
  // any use of localStorage — the URL is the single source of truth.
  const clearAllSavedParams = useCallback(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const hadTemplate = params.has('bt.template');
      const hadParams = params.has('bt.params');
      params.delete('bt.template');
      params.delete('bt.params');
      const newSearch = params.toString();
      const newUrl = newSearch ? `${window.location.pathname}?${newSearch}` : window.location.pathname;
      window.history.replaceState({}, document.title, newUrl);
      log.info('cleared bt.* query params', { hadTemplate, hadParams });
      if (hadTemplate || hadParams) {
        alert('✅ Cleared URL strategy template and params (bt.template, bt.params)');
      } else {
        alert('ℹ️ No bt.template or bt.params found in the current URL');
      }
    } catch (e) {
      log.error('failed to clear bt.* URL params', e);
      alert('⚠️ Failed to clear URL parameters');
    }
  }, [log]);

  // Show HUD only when explicitly requested via query param ?debug=1
  const showDebugHud = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('debug') === '1';
    } catch {
      return false;
    }
  }, []);
  // Backtest state
  const [symbol, setSymbol] = useQueryState("symbol", "", stringCodec(""));
  const [intervalParam, setIntervalParam] = useQueryState("interval", "1d", stringCodec("1d"));
  const interval = intervalParam as Interval;
  const setInterval = (v: Interval) => setIntervalParam(v);
  const [adjustParam, setAdjustParam] = useQueryState("adjust", "split", stringCodec("split"));
  const adjust = adjustParam as Adjust;
  const setAdjust = (v: Adjust) => setAdjustParam(v);
  const [startQ, setStartQ] = useQueryState<Date | undefined>("start", undefined, dateCodec());
  const [endQ, setEndQ] = useQueryState<Date | undefined>("end", undefined, dateCodec());
  const startDate: Date | null = startQ ?? null;
  const endDate: Date | null = endQ ?? null;
  const setStartDate = (d: Date | null) => setStartQ(d ?? undefined);
  const setEndDate = (d: Date | null) => setEndQ(d ?? undefined);
  const [search, setSearchParams] = useSearchParams();
  // Persist template and params in the URL so the backtest can be shared/bookmarked
  // Use `bt.` prefix for query keys so they can be cleaned up easily after debugging
  const [strategyTemplate, setStrategyTemplate] = useQueryState<StrategyTemplate>("bt.template", "" as StrategyTemplate, stringCodec(""));
  const [strategyParams, setStrategyParams] = useQueryState<StrategyParams>("bt.params", EMPTY_STRATEGY_PARAMS, jsonCodec<StrategyParams>(EMPTY_STRATEGY_PARAMS));
  const [btJobQ] = useQueryState<string>('bt.job', '', stringCodec(''));
  const [initialCapital, setInitialCapital] = useState(100000);
  const [error, setError] = useState<string | null>(null);
  // Track whether we've applied job payload params (symbol/start/end) to the URL
  const [hasAppliedJobParams, setHasAppliedJobParams] = useState(false);
  // Suppress clearing effects briefly while hydrating controls from a job payload
  const [suppressClearsUntil, setSuppressClearsUntil] = useState<number | null>(null);
  // Indicator UI and client-side compute removed: dropdown + modal kept in controls only

  // Chart data state
  const [chartData, setChartData] = useState<OHLCVRow[]>([]);
  // Backtest state via hook
  const {
    run: runBt,
    cancel: cancelBt,
    isRunning,
    error: btError,
    trades,
    equitySeries,
    metrics,
    jobId: activeJobId,
    progress: backtestProgress,
    result: streamedResult,
    status: activeJobStatus,
    job,
  } = useBacktest(btJobQ);
  const [showVolume] = useState(true);
  // Indicator instances for Phase 1 (UI-only list)
  const [indicatorInstances, setIndicatorInstances] = useState<UIIndicatorInstance[]>([]);

  // Memoize enabled indicator instances to prevent infinite re-renders
  const enabledIndicatorInstances = useMemo(
    () => indicatorInstances.filter(i => i.enabled !== false),
    [indicatorInstances]
  );

  const [activeResultsTab, setActiveResultsTab] = useState<'trades' | 'activity'>('trades');
  // Keep the last raw backtest response so we can export it verbatim
  const [lastBacktestResponse, setLastBacktestResponse] = useState<BacktestResult | null>(null);

  // Indicator catalog from remote provider (used by controls dropdown)
  const { data: indicatorCatalog } = useIndicatorsCatalog();
  const indicatorOptions = useMemo(() => indicatorCatalog ?? [], [indicatorCatalog]);
  const [selectedIndicatorId, setSelectedIndicatorId] = useState<string>("");
  const [isIndicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [indicatorFormData, setIndicatorFormData] = useState<Record<string, unknown>>({});
  const selectedIndicatorDefinition = useMemo(
    () => indicatorOptions.find((def) => def.id === selectedIndicatorId) ?? null,
    [indicatorOptions, selectedIndicatorId]
  );

  useEffect(() => {
    if (!indicatorOptions.length) {
      if (selectedIndicatorId !== "") {
        setSelectedIndicatorId("");
      }
      return;
    }
    const hasSelection = indicatorOptions.some((def) => def.id === selectedIndicatorId);
    if (!hasSelection) {
      setSelectedIndicatorId(indicatorOptions[0]!.id);
    }
  }, [indicatorOptions, selectedIndicatorId]);

  // If a bt.job is present in URL, attach it so the backtest page shows the job snapshot/results
  useEffect(() => {
    if (!btJobQ) return;
    // The useBacktest hook now handles loading the job directly
    log.debug("Loading backtest job from URL", { jobId: btJobQ });
  }, [btJobQ, log]);

  // Gate writing bt.job to URL to avoid noisy loops when controls change
  const [allowJobUrlWrite, setAllowJobUrlWrite] = useState(false);
  // When active job changes (for example after a run), persist it to the URL once
  useEffect(() => {
    try {
      if (!activeJobId || !allowJobUrlWrite) return;
      const params = new URLSearchParams(search);
      params.set('bt.job', activeJobId);
      // push a new history entry so users can copy the URL after a run
      setSearchParams(params, { replace: false });
      log.info('wrote bt.job to URL', { jobId: activeJobId });
      // Write only once per run unless explicitly re-enabled
      setAllowJobUrlWrite(false);
    } catch (e) {
      log.debug('failed to write bt.job to URL', e);
    }
  }, [activeJobId, allowJobUrlWrite, search, setSearchParams, log]);

  const handleAddIndicator = useCallback((inst: IndicatorInstance) => {
    // ensure unique key
    if (!inst || !inst.id) {
      log.debug('attempted to add indicator without id; ignoring', { inst });
      return;
    }
    const key = inst.key || `${inst.id}-${Date.now()}`;
    log.debug('handleAddIndicator adding instance', { key, id: inst.id });
    setIndicatorInstances(prev => {
      const next: UIIndicatorInstance[] = [...prev, { enabled: true, ...inst }];
      log.debug('handleAddIndicator indicatorInstances after add', { key, nextLen: next.length, added: next.find((x: UIIndicatorInstance) => x.key === key) });
      return next;
    });
  }, [log]);

  const handleIndicatorAddClick = useCallback(() => {
    if (!selectedIndicatorDefinition) return;
    if (selectedIndicatorDefinition.paramsSchema) {
      const defaults = (selectedIndicatorDefinition.defaults as Record<string, unknown>) ?? {};
      setIndicatorFormData(defaults);
      setIndicatorModalOpen(true);
      return;
    }
    const params = (selectedIndicatorDefinition.defaults as Record<string, unknown>) ?? {};
    const instance: IndicatorInstance = {
      id: selectedIndicatorDefinition.id,
      key: `${selectedIndicatorDefinition.id}-${Date.now()}`,
      params,
    };
    log.debug('adding indicator without params modal', { id: instance.id, hasParams: false });
    handleAddIndicator(instance);
  }, [selectedIndicatorDefinition, handleAddIndicator, log]);

  const handleIndicatorModalSubmit = useCallback((evt: IChangeEvent<unknown>) => {
    if (!selectedIndicatorDefinition) return;
    const params = (evt.formData as Record<string, unknown>) ?? {};
    const instance: IndicatorInstance = {
      id: selectedIndicatorDefinition.id,
      key: `${selectedIndicatorDefinition.id}-${Date.now()}`,
      params,
    };
    log.debug('adding indicator from modal', { id: instance.id, paramKeys: Object.keys(params) });
    handleAddIndicator(instance);
    setIndicatorModalOpen(false);
  }, [selectedIndicatorDefinition, handleAddIndicator, log]);

  const closeIndicatorModal = useCallback(() => {
    setIndicatorModalOpen(false);
  }, []);

  const isIndicatorAddDisabled = indicatorOptions.length === 0;

  const resetIndicatorFormToDefaults = useCallback(() => {
    if (!selectedIndicatorDefinition) return;
    const defaults = (selectedIndicatorDefinition.defaults as Record<string, unknown>) ?? {};
    setIndicatorFormData(defaults);
  }, [selectedIndicatorDefinition]);

  const snapshotStatus = useMemo<JobStatus | undefined>(() => {
    if (isRunning) return "running";
    if (activeJobStatus) return activeJobStatus;
    if (metrics) return "completed";
    return undefined;
  }, [isRunning, activeJobStatus, metrics]);

  const headerStatusLabel = useMemo(() => {
    if (isRunning) return 'Running';
    switch (snapshotStatus) {
      case 'completed': return 'Completed';
      case 'failed': return 'Failed';
      case 'cancelled': return 'Cancelled';
      case 'pending': return 'Pending';
      case 'running': return 'Running';
      default: return 'Idle';
    }
  }, [isRunning, snapshotStatus]);

  // headerStatus removed — status pill simplified/hidden in header

  const progressLabel = useMemo(() => {
    if (!backtestProgress) return null;
    const pctRaw = backtestProgress.pct ?? 0;
    const pct = pctRaw > 1 ? pctRaw : pctRaw * 100;
    return `${Math.round(pct)}%`;
  }, [backtestProgress]);

  const handleToggleIndicator = (key: string, enabled: boolean) => {
    setIndicatorInstances(prev => prev.map(i => i.key === key ? { ...i, enabled } : i));
  };

  const handleDeleteIndicator = (key: string) => {
    setIndicatorInstances(prev => prev.filter(i => i.key !== key));
    log.debug('deleting indicator', { key });
  };

  const handleInstanceColorsComputed = useCallback((colors: Record<string, string>) => {
    log.debug('handleInstanceColorsComputed', { colors });
    setIndicatorInstances(prev => {
      let hasChanges = false;
      const updated = prev.map(inst => {
        const computedColor = colors[inst.key];
        if (computedColor && computedColor !== inst.color) {
          hasChanges = true;
          return { ...inst, color: computedColor };
        }
        return inst;
      });
      // Only update if there are actual changes
      return hasChanges ? updated : prev;
    });
  }, [log]);

  // intervals list is defined within the control panel; no local constant needed here
  const { strategies, error: stratError } = useStrategies();

  // When strategies update, log the list and active schema to aid debugging missing schema
  useEffect(() => {
    try {
      log.debug('strategies.updated', { count: strategies.length, names: strategies.map(s => s.name) });
      if (strategyTemplate) {
        const found = strategies.find(s => s.name === strategyTemplate);
        log.debug('strategies.active', { template: strategyTemplate, hasSchema: !!found?.paramsSchema, paramsSchema: found?.paramsSchema });
      }
    } catch {
      // no-op
    }
  }, [strategies, strategyTemplate, log]);
  const [fetchedTemplates, setFetchedTemplates] = useState<StrategyTemplate[]>([]);
  const strategyTemplates: StrategyTemplate[] = useMemo(() => {
    if (strategies && strategies.length > 0) return strategies.map(s => s.name);
    return fetchedTemplates;
  }, [strategies, fetchedTemplates]);
  const strategySchemas = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.paramsSchema || null])) as Record<string, unknown>, [strategies]);
  const strategyUiSchemas = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.uiSchema || undefined])) as Record<string, unknown>, [strategies]);
  const strategyDescriptions = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.description || undefined])), [strategies]) as Record<string, string | undefined>;
  const strategyDefaults = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.defaultParams || {}])) as Record<string, unknown>, [strategies]);
  const strategyMetaByTemplate = useMemo(() => {
    const entries = strategyTemplates.map((tpl) => {
      const rawSchema = (strategySchemas as Record<string, unknown>)[tpl];
      const schema = rawSchema && typeof rawSchema === 'object' ? (rawSchema as Record<string, unknown>) : undefined;
      const rawUi = (strategyUiSchemas as Record<string, unknown>)[tpl];
      const uiSchema = rawUi && typeof rawUi === 'object' ? (rawUi as Record<string, unknown>) : undefined;
      const defaults = (strategyDefaults as Record<string, unknown>)[tpl] as Record<string, unknown> | undefined;
      const description = (strategyDescriptions as Record<string, string | undefined>)[tpl];
      return [tpl, { schema, uiSchema, defaults, description }] as const;
    });
    return Object.fromEntries(entries);
  }, [strategyTemplates, strategySchemas, strategyUiSchemas, strategyDefaults, strategyDescriptions]);
  // Helper: infer a minimal JSON schema from defaults when server schema isn't present
  const inferSchemaFromDefaults = useCallback((defaults: Record<string, unknown> | undefined) => {
    // If no defaults provided, return an empty object schema rather than null so
    // callers can safely render a Form (it will show no fields) instead of
    // falling back to the "No schema available" message.
    if (!defaults || typeof defaults !== 'object') return { type: 'object', properties: {} } as Record<string, unknown>;
    const properties: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(defaults)) {
      const val = v as unknown;
      let t: string | null = null;
      if (val === null || val === undefined) {
        t = 'string';
      } else if (Array.isArray(val)) {
        const first = val[0];
        const itemType = first === undefined || first === null ? 'string' : typeof first === 'number' ? 'number' : typeof first === 'boolean' ? 'boolean' : 'string';
        t = 'array';
        properties[k] = { type: 'array', items: { type: itemType } };
        continue;
      } else if (typeof val === 'number') {
        t = 'number';
      } else if (typeof val === 'boolean') {
        t = 'boolean';
      } else if (typeof val === 'object') {
        t = 'object';
      } else {
        t = 'string';
      }

      properties[k] = { type: t };
    }

    return {
      type: 'object',
      properties,
    } as Record<string, unknown>;
  }, []);

  // Return a schema for a given template: server-provided or inferred from defaults
  const getSchemaForTemplate = useCallback((tpl: string | undefined) => {
    if (!tpl) return null;
    const server = (strategySchemas as Record<string, unknown> | undefined)?.[tpl] ?? null;
    if (server && typeof server === 'object') return server as Record<string, unknown>;
    // fallback to inference from defaults; if that also yields nothing, return
    // a minimal empty object schema so UI can still render a Form.
    const defs = (strategyDefaults as Record<string, unknown> | undefined)?.[tpl] as Record<string, unknown> | undefined;
    const inferred = inferSchemaFromDefaults(defs);
    return inferred ?? { type: 'object', properties: {} } as Record<string, unknown>;
  }, [strategySchemas, strategyDefaults, inferSchemaFromDefaults]);

  const activeStrategySchema = useMemo(() => getSchemaForTemplate(strategyTemplate ?? ''), [getSchemaForTemplate, strategyTemplate]);

  const isStrategyParamsValid = useMemo(() => {
    if (!activeStrategySchema) return true;
    const required = Array.isArray((activeStrategySchema as any)?.required) ? (activeStrategySchema as any).required as string[] : [];
    if (!required.length) return true;
    const params = (strategyParams || {}) as Record<string, unknown>;
    return required.every((key) => {
      const value = params[key];
      if (value === undefined || value === null) return false;
      if (typeof value === 'string' && value.trim() === '') return false;
      return true;
    });
  }, [activeStrategySchema, strategyParams]);

  // Only allow running when a symbol is selected and params are valid
  const areDatesValid = useMemo(() => !!startDate && !!endDate && startDate <= endDate, [startDate, endDate]);
  const canRun = useMemo(() => Boolean((symbol ?? '').trim()) && isStrategyParamsValid && areDatesValid, [symbol, isStrategyParamsValid, areDatesValid]);

  // Removed paramsSummary/paramsSummaryFull; summaries are now handled by the control panel

  // Helper to remove bt.job from URL when it becomes irrelevant
  const clearBtJobParam = useCallback((reason: string) => {
    try {
      const params = new URLSearchParams(search);
      const had = params.has('bt.job');
      if (!had) return;
      params.delete('bt.job');
      setSearchParams(params, { replace: true });
      log.info('cleared bt.job from URL', { reason });
    } catch (e) {
      log.debug('failed to clear bt.job from URL', e);
    }
  }, [search, setSearchParams, log]);

  // Control-change effects with stable change detection to avoid race-induced clears
  const ohlcvControlsKey = useMemo(() => {
    return [
      symbol || "",
      interval || "",
      adjust || "",
      normalizedDateForKey(startDate, interval),
      normalizedDateForKey(endDate, interval)
    ].join("|");
  }, [symbol, interval, adjust, startDate, endDate, normalizedDateForKey]);

  const prevOhlcvKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevOhlcvKeyRef.current;
    prevOhlcvKeyRef.current = ohlcvControlsKey;
    // Do not clear on first mount or when key didn't actually change
    if (prev === null || prev === ohlcvControlsKey) return;
    // Guard hydration
    if ((btJobQ && !hasAppliedJobParams) || (suppressClearsUntil && Date.now() < suppressClearsUntil)) {
      log.info('ohlcv controls changed but job hydration in progress; skipping clear');
      return;
    }
    clearBtJobParam('ohlcv_controls_changed');
    try { setLastBacktestResponse(null); } catch {/* no-op */ }
    try { setChartData([]); } catch {/* no-op */ }
    try { setError(null); } catch { /* no-op */ }
    setOverlaysCleared(true);
    setAllowJobUrlWrite(false);
    setResultsCleared(true);
    log.info('ohlcv controls changed; cleared chart/errors and invalidated results');
  }, [ohlcvControlsKey, btJobQ, hasAppliedJobParams, suppressClearsUntil, clearBtJobParam, log]);

  const strategyControlsKey = useMemo(() => {
    const paramsKey = stableStringify(strategyParams || {});
    return [strategyTemplate || "", paramsKey].join("|");
  }, [strategyTemplate, strategyParams, stableStringify]);

  const prevStrategyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevStrategyKeyRef.current;
    prevStrategyKeyRef.current = strategyControlsKey;
    if (prev === null || prev === strategyControlsKey) return;
    if ((btJobQ && !hasAppliedJobParams) || (suppressClearsUntil && Date.now() < suppressClearsUntil)) {
      log.info('strategy controls changed but job hydration in progress; skipping clear');
      return;
    }
    clearBtJobParam('strategy_controls_changed');
    try { setLastBacktestResponse(null); } catch {/* no-op */ }
    setOverlaysCleared(true);
    setAllowJobUrlWrite(false);
    setResultsCleared(true);
    log.info('strategy controls changed; hid markers and invalidated results');
  }, [strategyControlsKey, btJobQ, hasAppliedJobParams, suppressClearsUntil, clearBtJobParam, log]);

  // If symbol is cleared, reset chart data and errors immediately
  useEffect(() => {
    if (!symbol || !symbol.trim()) {
      setChartData([]);
      setError(null);
      // Hide backtest markers to avoid showing stale markers (indicators persist)
      setOverlaysCleared(true);
    }
  }, [symbol]);


  // If templates become available via fallback fetch, pick the first as default
  useEffect(() => {
    if (!strategyTemplate && strategyTemplates && strategyTemplates.length > 0) {
      const first = strategyTemplates[0];
      log.debug("auto-selecting first strategy template from templates list", { first });
      setStrategyTemplate(first as StrategyTemplate);
      // Try to set params from defaults map if present
      try {
        const def = (strategyDefaults as Record<string, unknown>)[first] ?? {};
        setStrategyParams(def as StrategyParams);
      } catch { /* ignore */ }
    }
  }, [strategyTemplates, strategyTemplate, strategyDefaults, log]);

  // When arriving via bt.job, fill in any missing URL params (symbol/start/end)
  // from the job payload once it becomes available. Do not override if present.
  useEffect(() => {
    try {
      if (!btJobQ || hasAppliedJobParams) return;

      // If job is not loaded or doesn't have payload, fetch it directly
      let payloadToUse: Record<string, unknown> | null = null;
      if (job?.payload && typeof job.payload === 'object') {
        payloadToUse = job.payload as Record<string, unknown>;
      } else {
        // Fetch job directly to get payload
        getJob(btJobQ)
          .then(fetchedJob => {
            if (fetchedJob.payload && typeof fetchedJob.payload === 'object') {
              payloadToUse = fetchedJob.payload as Record<string, unknown>;
              applyPayload(payloadToUse);
            }
          })
          .catch(err => {
            log.debug('failed to fetch job payload', err);
            setHasAppliedJobParams(true);
          });
        return;
      }

      function applyPayload(payload: Record<string, unknown>) {
        const p = payload;
        const payloadSymbol = typeof p.symbol === 'string' ? p.symbol : undefined;
        const payloadStart = typeof p.start === 'string' ? p.start : (typeof p.startDate === 'string' ? p.startDate : undefined);
        const payloadEnd = typeof p.end === 'string' ? p.end : (typeof p.endDate === 'string' ? p.endDate : undefined);

        const params = new URLSearchParams(search);
        let applied = false;
        let changed = false;
        if (payloadSymbol && !params.has('symbol')) { params.set('symbol', payloadSymbol); applied = true; changed = true; }
        if (payloadStart && !params.has('start')) { params.set('start', payloadStart); applied = true; changed = true; }
        if (payloadEnd && !params.has('end')) { params.set('end', payloadEnd); applied = true; changed = true; }
        // Important: Do NOT drop bt.job here. Keep it while viewing a job snapshot.
        // We'll clear bt.job only when the user changes controls (e.g., symbol).

        if (changed) {
          // Suppress clearing effects briefly while the URL updates propagate
          try { setSuppressClearsUntil(Date.now() + 1000); } catch { /* no-op */ }
          setSearchParams(params, { replace: true });
          log.info(applied ? 'applied URL params from job payload' : 'updated URL', { jobId: btJobQ, symbol: payloadSymbol, start: payloadStart, end: payloadEnd });
        }
        setHasAppliedJobParams(true);
      }

      if (payloadToUse) {
        applyPayload(payloadToUse);
      }
    } catch (e) {
      log.debug('failed to apply job params to URL', e);
      setHasAppliedJobParams(true);
    }
  }, [btJobQ, job, hasAppliedJobParams, search, setSearchParams, log]);

  // Load from localStorage on mount
  useEffect(() => {
    // Prefetch strategies/templates ASAP to avoid late layout changes in the controls
    (async () => {
      try {
        const tpl = await fetchStrategyTemplates();
        if (tpl?.templates && Array.isArray(tpl.templates)) {
          setFetchedTemplates(tpl.templates.map((t: StrategyTemplateInfo) => t.template));
        }
        await fetchStrategiesApi();
      } catch {
        // ignore
      }
    })();
  }, []);

  // UI state to support clearing overlays (indicators + trade markers)
  const [resultsCleared, setResultsCleared] = useState(false);
  const [overlaysCleared, setOverlaysCleared] = useState(false);

  // Initialize first strategy if none selected (single effect)
  useEffect(() => {
    if (!strategyTemplate && strategies.length > 0) {
      const first = strategies[0];
      log.debug("init:first strategy", first.name);
      setStrategyTemplate(first.name as StrategyTemplate);
      setStrategyParams((first.defaultParams as Record<string, unknown>) || {});
    }
  }, [strategies, strategyTemplate, log]);

  // Persist selection and params are intentionally handled via URL query state
  // (useQueryState). We removed localStorage-based persistence to make the URL
  // the canonical shareable representation.

  // When template changes, attempt to load saved params for that template or fall back to defaults
  useEffect(() => {
    if (!strategyTemplate) return;

    log.debug("template change effect", {
      strategyTemplate,
      hasStrategies: strategies.length > 0,
      hasDefaults: Object.keys(strategyDefaults).length > 0,
      currentParamKeys: Object.keys(strategyParams || {})
    });

    // Try to load saved params first, with filtering
    try {
      const saved = localStorage.getItem(`bt.strategyParams.${strategyTemplate}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const keys = Object.keys(parsed || {});
        if (keys.length > 0) {
          const filteredParsed = filterOutStake(parsed);
          log.debug("template change:load saved", {
            template: strategyTemplate,
            source: "saved",
            keys: Object.keys(filteredParsed)
          });
          setStrategyParams(filteredParsed);
          return;
        } else {
          log.debug("template change:ignore empty saved", { template: strategyTemplate });
        }
      }
    } catch (e) {
      log.debug("template change:failed to load saved", { template: strategyTemplate, error: e });
    }

    // Fall back to defaults with filtering
    // Wait for strategies to be loaded before using defaults
    if (strategies.length === 0) {
      log.debug("template change:waiting for strategies to load", { template: strategyTemplate });
      return;
    }

    const rawDef = (strategyDefaults[strategyTemplate] as Record<string, unknown> | undefined) ?? {};
    const def = filterOutStake(rawDef as StrategyParams);
    const defKeys = Object.keys(def);

    log.debug("template change:use defaults", {
      template: strategyTemplate,
      defaultKeys: defKeys,
      rawDefaultKeys: Object.keys(rawDef)
    });

    // Only update if we actually have some defaults or if current params are empty
    if (defKeys.length > 0 || Object.keys(strategyParams || {}).length === 0) {
      setStrategyParams(def);
    }
  }, [strategyTemplate, strategies, strategyDefaults, filterOutStake, log]);

  const handleQuickRange = (range: QuickRange) => {
    log.debug("quickRange", range);
    const now = new Date();
    let start = new Date();
    let desiredInterval: Interval | null = null;

    switch (range) {
      case "1M":
        start.setMonth(now.getMonth() - 1);
        desiredInterval = "15m";
        break;
      case "3M":
        start.setMonth(now.getMonth() - 3);
        desiredInterval = "1h";
        break;
      case "6M":
        start.setMonth(now.getMonth() - 6);
        desiredInterval = "1d";
        break;
      case "YTD":
        start = new Date(now.getFullYear(), 0, 1);
        desiredInterval = "1d";
        break;
      case "1Y":
        start.setFullYear(now.getFullYear() - 1);
        desiredInterval = "1d";
        break;
      case "MAX":
        start = new Date("2020-01-01");
        desiredInterval = "1d";
        break;
    }

    // If the quick range implies a different interval, switch it so the OHLCV query matches
    if (desiredInterval && desiredInterval !== interval) {
      // don't call individual setters (they update URL separately) — we'll update URL atomically below
      // setInterval(desiredInterval);
    }

    // Atomically update search params so the address bar immediately reflects the new range + interval.
    try {
      const params = new URLSearchParams(search);
      params.set('start', start.toISOString());
      params.set('end', now.toISOString());
      if (desiredInterval) params.set('interval', desiredInterval);
      // push a new history entry so user can navigate back
      setSearchParams(params, { replace: false });
    } catch {
      // fallback: update via state setters
      if (desiredInterval) setInterval(desiredInterval);
      setStartDate(start);
      setEndDate(now);
    }
  };

  // New compact BacktestControlPanel API wiring
  type ControlsPatch = Partial<{
    symbol: string;
    interval: Interval;
    adjust: Adjust;
    startDate: Date | null;
    endDate: Date | null;
    strategyTemplate: StrategyTemplate;
    strategyParams: StrategyParams;
    initialCapital: number;
  }>;
  const handleControlsChange = useCallback((patch: ControlsPatch) => {
    // If the user changes the symbol, immediately clear any bt.job from the URL
    // so we don't keep pointing at an old job (e.g., when arriving from Jobs view).
    if (patch.symbol !== undefined && patch.symbol !== symbol) {
      clearBtJobParam('symbol_changed');
      setAllowJobUrlWrite(false);
    }
    if (patch.symbol !== undefined) setSymbol(patch.symbol);
    if (patch.interval !== undefined) setInterval(patch.interval);
    if (patch.adjust !== undefined) setAdjust(patch.adjust);
    if (patch.startDate !== undefined) setStartDate(patch.startDate);
    if (patch.endDate !== undefined) setEndDate(patch.endDate);
    if (patch.strategyTemplate !== undefined) setStrategyTemplate(patch.strategyTemplate);
    if (patch.strategyParams !== undefined) setStrategyParams(patch.strategyParams);
    if (patch.initialCapital !== undefined) setInitialCapital(patch.initialCapital);
  }, [symbol, clearBtJobParam, setAllowJobUrlWrite, setSymbol, setInterval, setAdjust, setStartDate, setEndDate, setStrategyTemplate, setStrategyParams, setInitialCapital]);

  const applyBacktestResult = useCallback((res: BacktestResult | null | undefined) => {
    if (!res) return;
    try {
      if (Array.isArray(res.ohlcvRows) && res.ohlcvRows.length > 0) {
        log.info("backtest returned ohlcvRows, using server rows for chart", { rows: res.ohlcvRows.length });
        setChartData(res.ohlcvRows);
      }
    } catch (e) {
      log.debug("failed to apply backtest ohlcvRows", e);
    }

    try {
      const meta = res.indicatorMeta;
      if (meta && typeof meta === 'object') {
        setIndicatorInstances(prev => {
          const metaInst = normalizeIndicatorMeta(meta as unknown as Record<string, Record<string, unknown>>);
          const merged = mergeInstances(prev, metaInst).map(inst => ({ ...inst, enabled: true } as UIIndicatorInstance));
          log.debug('merged indicatorInstances after indicatorMeta', { beforeLen: prev.length, mergedLen: merged.length });
          return merged;
        });
      }
    } catch (e) {
      log.debug("failed to process indicatorMeta", e);
    }
  }, [log]);

  const handleRunBacktest = async () => {
    log.info("runBacktest click", {
      strategyTemplate,
      availableStrategies: strategies.map(s => s.name),
      isTemplateValid: strategies.some(s => s.name === strategyTemplate)
    });
    setError(null);
    // Remove previous job id before starting a new run
    clearBtJobParam('run_start');
    // Allow one write of bt.job to the URL for this run
    setAllowJobUrlWrite(true);
  // Drop stale results immediately
    try { setLastBacktestResponse(null); } catch {/* no-op */ }
    setResultsCleared(false);
  setOverlaysCleared(false);

    // Validate strategy template before making request
    if (!strategies.some(s => s.name === strategyTemplate)) {
      const errorMsg = `Selected strategy template "${strategyTemplate}" is not available. Available strategies: ${strategies.map(s => s.name).join(', ')}`;
      log.error("invalid strategy template", { strategyTemplate, availableStrategies: strategies.map(s => s.name) });
      setError(errorMsg);
      return;
    }

    const isIntraday = (i: Interval) => /m$|h$/.test(i);
    const toISOorDate = (d: Date | null) => {
      if (!d) return undefined;
      return isIntraday(interval)
        ? d.toISOString()
        : new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0)).toISOString();
    };
    // Guard against missing/invalid dates
    const areDatesValid = !!startDate && !!endDate && startDate <= endDate;
    if (!areDatesValid) {
      setError('Please select valid start and end dates');
      return;
    }

    const req = {
      symbol,
      interval,
      adjust,
      startDate: toISOorDate(startDate)!,
      endDate: toISOorDate(endDate)!,
      strategy: { template: strategyTemplate, params: filterOutStake(strategyParams) },
      initialCapital,
      positionSizing: { type: "use_all_capital" as const },
      response_tz: DEFAULT_TIMEZONE,
    };
    log.debug("run:request", {
      template: strategyTemplate,
      paramKeys: Object.keys((strategyParams || {}) as Record<string, unknown>),
      interval,
      adjust
    });
    const res = await runBt(req);
    try { setLastBacktestResponse(res); } catch { /* no-op */ }
    applyBacktestResult(res);
  };

  useImperativeHandle(ref, () => ({
    run: () => handleRunBacktest(),
    setActiveSymbol: (nextSymbol: string) => setSymbol(nextSymbol),
  }), [handleRunBacktest, setSymbol]);

  useEffect(() => {
    if (!streamedResult) return;
    try { setLastBacktestResponse(streamedResult); } catch { /* ignore */ }
    setResultsCleared(false);
    setOverlaysCleared(false);
    applyBacktestResult(streamedResult);
  }, [streamedResult, applyBacktestResult]);

  useEffect(() => {
    if (!onSnapshot) return;
    onSnapshot({
      symbol,
      jobId: activeJobId ?? null,
      status: snapshotStatus ?? null,
      metrics: metrics ?? null,
      updatedAt: new Date().toISOString(),
    });
  }, [onSnapshot, symbol, activeJobId, snapshotStatus, metrics]);

  // Trade click handler not used in minimal chart yet; will be re-added when overlays are ported

  const handleStopBacktest = () => {
    cancelBt();
  };

  // Single comprehensive export function
  const exportData = useCallback(() => {
    const hasBacktest = !resultsCleared && trades.length > 0;
    // If the backend returned a full backtest response, export it verbatim to preserve server-owned fields
    if (lastBacktestResponse) {
      try {
        const blob = new Blob([JSON.stringify(lastBacktestResponse, null, 2)], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const newTab = window.open(url, '_blank');
        if (newTab) newTab.document.title = `${symbol} - Backtest Response`;
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        log.info('exported raw backtest response', { symbol, rows: chartData.length });
        return;
      } catch (e) {
        log.debug('failed to export raw backtest response, falling back to composed export', e);
        // fallthrough to composed export
      }
    }

    if (chartData.length === 0) {
      log.warn("no data to export");
      return;
    }

    const exportData: {
      metadata: {
        symbol: string;
        interval: Interval;
        adjust: Adjust;
        startDate?: string;
        endDate?: string;
        exportedAt: string;
        ohlcvRowCount: number;
        strategyTemplate?: string;
        strategyParams?: Record<string, unknown>;
        initialCapital?: number;
        tradeCount?: number;
      };
      ohlcv: OHLCVRow[];
      backtest?: {
        trades: unknown[];
        equitySeries: unknown[];
        metrics: BacktestMetrics | Record<string, unknown>;
        indicatorInstances?: UIIndicatorInstance[];
      };
    } = {
      metadata: {
        symbol,
        interval,
        adjust,
        startDate: startDate?.toISOString(),
        endDate: endDate?.toISOString(),
        exportedAt: new Date().toISOString(),
        ohlcvRowCount: chartData.length
      },
      ohlcv: chartData
    };

    // Add backtest results only if a backtest was run
    if (hasBacktest) {
      exportData.metadata.strategyTemplate = strategyTemplate;
      exportData.metadata.strategyParams = filterOutStake(strategyParams);
      exportData.metadata.initialCapital = initialCapital;
      exportData.metadata.tradeCount = trades.length;

      exportData.backtest = {
        trades,
        equitySeries: equitySeries || [],
        metrics: metrics || {}
      };
      // Also include indicator metadata if present (series are handled by chart wrapper)
      if (indicatorInstances && indicatorInstances.length > 0 && exportData.backtest) {
        exportData.backtest.indicatorInstances = indicatorInstances;
      }
    }

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: 'application/json;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);

    // Open JSON in new tab instead of downloading
    const newTab = window.open(url, '_blank');
    if (newTab) {
      newTab.document.title = trades.length > 0
        ? `${symbol} - ${strategyTemplate} - Backtest Data`
        : `${symbol} - OHLCV Data`;
    }

    // Clean up the URL after a short delay to allow the tab to load
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);

    const logData = { symbol, ohlcvRows: chartData.length };
    if (hasBacktest) {
      Object.assign(logData, { strategy: strategyTemplate, trades: trades.length });
    }
    log.info("exported data", logData);
  }, [resultsCleared, chartData, trades, equitySeries, metrics, symbol, interval, adjust, strategyTemplate, strategyParams, initialCapital, startDate, endDate, filterOutStake, log]);

  // Build OHLCV params similar to MarketPage (interval-aware dates, tz)
  const isIntraday = (i: Interval) => /m$|h$/.test(i);
  const fmt = (d: Date | null) => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : undefined;

  // Helpers to compute stable keys for change detection
  function ymd(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function normalizedDateForKey(d: Date | null, i: Interval): string {
    if (!d) return "";
    const isIntra = /m$|h$/.test(i);
    return isIntra ? d.toISOString() : ymd(d);
  }
  function stableStringify(obj: unknown): string {
    if (obj == null) return "";
    if (typeof obj !== "object") return String(obj);
    const o = obj as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = o[k];
    return JSON.stringify(out);
  }

  // Create stable default dates to avoid breaking memoization
  const defaultStartDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
  }, []);

  const defaultEndDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  // If user hasn't chosen dates yet, pre-populate pickers (and URL) with sensible defaults
  useEffect(() => {
    // Avoid overriding dates if a job is being viewed via bt.job; that flow hydrates separately
    if (btJobQ) return;
    if (!startDate && !endDate) {
      try {
        setStartDate(defaultStartDate);
        setEndDate(defaultEndDate);
        log.debug("initialized default dates", { start: defaultStartDate.toISOString(), end: defaultEndDate.toISOString() });
      } catch {
        // no-op
      }
    }
  }, [btJobQ, startDate, endDate, defaultStartDate, defaultEndDate, setStartDate, setEndDate, log]);

  const ohlcvOpts = useMemo(() => {
    // Use the actual dates if set, otherwise use stable defaults
    const s = startDate || (endDate ? null : defaultStartDate);
    const e = endDate || (startDate ? null : defaultEndDate);

    const startStr = s ? (isIntraday(interval) ? s.toISOString() : fmt(s)) : undefined;
    const endStr = e ? (isIntraday(interval) ? e.toISOString() : fmt(e)) : undefined;
    const opts = { interval, adjust, start: startStr, end: endStr, response_tz: DEFAULT_TIMEZONE };
    log.debug("ohlcvOpts computed", { symbol, ...opts, startDate: startDate?.toISOString(), endDate: endDate?.toISOString() });
    return opts;
  }, [interval, adjust, startDate, endDate, defaultStartDate, defaultEndDate, log]); const { data: ohlcv, error: ohlcvError, isLoading: ohlcvLoading } = useOHLCV(symbol, ohlcvOpts);

  useEffect(() => {
    log.debug("ohlcv result", { rows: ohlcv?.rows?.length ?? 0, error: ohlcvError });
    setChartData(ohlcv?.rows ?? []);
    setError(ohlcvError ?? null);
  }, [ohlcv?.rows, ohlcvError]);

  // Client-side indicator compute removed; BacktestChartWrapper handles compute/render.

  useEffect(() => { log.debug("filters", { symbol, interval, adjust }); }, [symbol, interval, adjust]);
  useEffect(() => { log.debug("dates", { startDate, endDate }); }, [startDate, endDate]);
  useEffect(() => { log.debug("strategy", { strategyTemplate, strategyParams }); }, [strategyTemplate, strategyParams]);
  useEffect(() => { if (stratError) log.error("strategy discovery error", stratError); }, [stratError]);

  // Build a minimal backtestResult for the wrapper so it can render markers (and later equity)
  const backtestResultForWrapper = useMemo(() => {
    if (resultsCleared) return undefined;
    // If there are no trades yet, return undefined to avoid forcing a pane
    if (!trades || trades.length === 0) return undefined;
    const defaultMetrics = {
      netProfit: 0,
      maxDrawdown: null as number | null,
      winRate: 0,
      totalTrades: 0,
      avgTrade: 0,
      winTrades: 0,
      lossTrades: 0,
      largestWin: 0,
      largestLoss: 0,
      CAGR: null as number | null,
    };
    return {
      trades,
      equitySeries: equitySeries || [],
      metrics: metrics || defaultMetrics,
    };
  }, [trades, equitySeries, metrics, resultsCleared]);

  const effectiveMetrics = resultsCleared ? null : (metrics ?? backtestResultForWrapper?.metrics ?? null);

  const metricsSummary = useMemo(() => {
    if (resultsCleared) {
      return [] as Array<{ key: string; label: string; value: string; color?: string }>;
    }
    if (!effectiveMetrics) {
      return [] as Array<{ key: string; label: string; value: string; color?: string }>;
    }

    const isFiniteNumber = (value: number | null | undefined): value is number =>
      typeof value === "number" && Number.isFinite(value);

    const amountFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    const smallAmountFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
    const percentFormatter = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
    const integerFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

    const formatAmount = (value: number | null | undefined) => {
      if (!isFiniteNumber(value)) {
        return "—";
      }
      const formatter = Math.abs(value) < 1 ? smallAmountFormatter : amountFormatter;
      return formatter.format(value);
    };

    const formatPercent = (value: number | null | undefined) =>
      isFiniteNumber(value) ? percentFormatter.format(value) : "—";

    const formatInteger = (value: number | null | undefined) =>
      isFiniteNumber(value) ? integerFormatter.format(Math.round(value)) : "—";

    const getValueColor = (key: string, value: number | null | undefined): string | undefined => {
      if (!isFiniteNumber(value)) return undefined;

      switch (key) {
        case "netProfit":
        case "avgTrade":
        case "largestWin":
          return value > 0 ? "positive" : value < 0 ? "negative" : undefined;
        case "maxDrawdown":
        case "largestLoss":
          return value < 0 ? "negative" : undefined;
        default:
          return undefined;
      }
    };

    const summary: Array<{ key: string; label: string; value: string; color?: string }> = [
      {
        key: "netProfit",
        label: "Net Profit",
        value: formatAmount(effectiveMetrics.netProfit),
        color: getValueColor("netProfit", effectiveMetrics.netProfit)
      },
      { key: "winRate", label: "Win Rate", value: formatPercent(effectiveMetrics.winRate) },
      { key: "totalTrades", label: "Total Trades", value: formatInteger(effectiveMetrics.totalTrades) },
      {
        key: "avgTrade",
        label: "Avg Trade",
        value: formatAmount(effectiveMetrics.avgTrade),
        color: getValueColor("avgTrade", effectiveMetrics.avgTrade)
      },
      {
        key: "maxDrawdown",
        label: "Max Drawdown",
        value: formatAmount(effectiveMetrics.maxDrawdown),
        color: getValueColor("maxDrawdown", effectiveMetrics.maxDrawdown)
      },
      {
        key: "largestWin",
        label: "Largest Win",
        value: formatAmount(effectiveMetrics.largestWin),
        color: getValueColor("largestWin", effectiveMetrics.largestWin)
      },
      {
        key: "largestLoss",
        label: "Largest Loss",
        value: formatAmount(effectiveMetrics.largestLoss),
        color: getValueColor("largestLoss", effectiveMetrics.largestLoss)
      },
    ];

    const hasWinLossBreakdown =
      isFiniteNumber(effectiveMetrics.winTrades) || isFiniteNumber(effectiveMetrics.lossTrades);

    if (hasWinLossBreakdown) {
      summary.splice(3, 0, {
        key: "winLoss",
        label: "Wins / Losses",
        value: `${formatInteger(effectiveMetrics.winTrades)} / ${formatInteger(effectiveMetrics.lossTrades)}`,
      });
    }

    if (isFiniteNumber(effectiveMetrics.CAGR)) {
      summary.push({ key: "cagr", label: "CAGR", value: formatPercent(effectiveMetrics.CAGR) });
    }

    return summary;
  }, [effectiveMetrics, resultsCleared]);

  return (
    <div className={styles.backtestLayout}>
      {showDebugHud && (
        <div style={{
          position: 'fixed', top: 8, right: 8, zIndex: 9999,
          background: 'rgba(0,0,0,0.7)', color: '#ddd', border: '1px solid #444',
          borderRadius: 6, padding: '8px 10px', fontSize: 12, maxWidth: 360, lineHeight: 1.3
        }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Debug</div>
          <div>symbol: <b>{symbol}</b></div>
          <div>interval: <b>{interval}</b> | adjust: <b>{adjust}</b></div>
          <div>start: <b>{ohlcvOpts.start || '—'}</b></div>
          <div>end: <b>{ohlcvOpts.end || '—'}</b></div>
          <div>rows: <b>{chartData.length}</b> | running: <b>{String(isRunning)}</b></div>
          <div>jobId: <b>{activeJobId ?? '—'}</b></div>
          <div>status: <b>{activeJobStatus ?? '—'}</b></div>
          {backtestProgress && (
            <div>
              progress: <b>{Math.round((backtestProgress.pct > 1 ? backtestProgress.pct : backtestProgress.pct * 100))}%</b>
              {typeof backtestProgress.completedBars === 'number' && typeof backtestProgress.totalBars === 'number' && backtestProgress.totalBars > 0 && (
                <span> ({backtestProgress.completedBars}/{backtestProgress.totalBars})</span>
              )}
            </div>
          )}
          {error && <div style={{ color: '#ff6b6b' }}>error: {error}</div>}
          {btError && <div style={{ color: '#ff6b6b' }}>bt error: {btError}</div>}
          <button
            onClick={clearAllSavedParams}
            style={{
              marginTop: 8, padding: '4px 8px', fontSize: 11,
              background: '#dc3545', color: 'white', border: 'none',
              borderRadius: 4, cursor: 'pointer'
            }}
          >
            Clear Saved Params
          </button>
        </div>
      )}
      <BacktestControlPanel
        // New compact API props only
        value={{
          symbol,
          interval,
          adjust,
          startDate,
          endDate,
          strategyTemplate,
          strategyParams,
          initialCapital,
        }}
        data={{
          strategyTemplates,
          strategyMetaByTemplate,
        }}
        status={{
          isRunning,
          label: (backtestProgress ? `${Math.round((backtestProgress.pct > 1 ? backtestProgress.pct : backtestProgress.pct * 100))}%` : headerStatusLabel) ?? undefined,
          errorMessage: error ?? (btError ? String(btError) : null) ?? undefined,
          badge: activeJobId ? `Job ${activeJobId}` : undefined,
          canRun,
        }}
        actions={{
          onChange: handleControlsChange,
          onRun: handleRunBacktest,
          onStop: handleStopBacktest,
          onExport: exportData,
          onQuickRange: handleQuickRange,
        }}
        options={{
          canExport: chartData.length > 0,
          showDebug: undefined, // keep URL-based debug handling in child for now
          indicators: {
            options: indicatorOptions.map(def => ({ id: String(def.id), name: String(def.name) })),
            selectedId: selectedIndicatorId,
            disabled: isIndicatorAddDisabled,
            onChangeSelected: setSelectedIndicatorId,
            onAdd: handleIndicatorAddClick,
          }
        }}
      />
      {isIndicatorModalOpen && selectedIndicatorDefinition && (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true">
          <div className={styles.modalContent} role="document">
            <div className={styles.modalHeader}>
              <div className={styles.modalTitle}>Add {selectedIndicatorDefinition.name}</div>
              <button type="button" className={styles.modalClose} onClick={closeIndicatorModal} aria-label="Close indicator editor">
                ×
              </button>
            </div>
            <div className={styles.modalBody}>
              <Form
                schema={selectedIndicatorDefinition.paramsSchema as unknown}
                uiSchema={(selectedIndicatorDefinition.uiSchema || {}) as unknown}
                formData={indicatorFormData}
                validator={validator}
                onChange={(e: IChangeEvent<unknown>) => setIndicatorFormData(e.formData as Record<string, unknown>)}
                onSubmit={handleIndicatorModalSubmit}
                onError={() => {
                  /* keep modal open */
                }}
              >
                <div className={styles.modalActions}>
                  <button type="button" className={styles.modalBtn} onClick={resetIndicatorFormToDefaults}>
                    Reset
                  </button>
                  <button type="button" className={styles.modalBtn} onClick={closeIndicatorModal}>
                    Cancel
                  </button>
                  <button type="submit" className={`${styles.modalBtn} ${styles.modalPrimary}`}>
                    Save
                  </button>
                </div>
              </Form>
            </div>
          </div>
        </div>
      )}
      <div className={styles.panel}>
        <div className={styles.chartWrapper}>
          <div className={styles.chartToolbar}>
            <div className={styles.toolbarSection}>
              <IndicatorsBar instances={indicatorInstances} onToggle={handleToggleIndicator} onDelete={handleDeleteIndicator} />
            </div>
          </div>
          {(!symbol || !symbol.trim()) ? (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              height: '100%', color: 'var(--text-weak)', fontSize: 14
            }}>
              Select a symbol to begin
            </div>
          ) : ohlcvLoading ? (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              height: '100%', color: 'var(--text-muted)', fontSize: 14
            }}>
              Loading data…
            </div>
          ) : (
            <BacktestChartWrapper
              initialCandles={chartData}
              backtestResult={overlaysCleared ? undefined : backtestResultForWrapper}
              indicatorInstances={enabledIndicatorInstances}
              onInstanceColorsComputed={handleInstanceColorsComputed}
              showVolume={showVolume}
              width="100%"
              height="100%"
            />
          )}
        </div>
      </div>

      {metricsSummary.length > 0 && (
        <div className={styles.panel}>
          <div className={styles.metricsBar} role="region" aria-label="Backtest metrics summary">
            {metricsSummary.map((item) => (
              <div key={item.key} className={styles.metricItem}>
                <span className={styles.metricLabel}>{item.label}</span>
                <span className={`${styles.metricValue} ${item.color ? styles[item.color] : ''}`}>{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.panel}>
        <div className={styles.resultsContainer}>
          <div className={styles.resultsTabs} role="tablist" aria-label="Backtest results view">
            <button
              type="button"
              role="tab"
              aria-selected={activeResultsTab === 'trades'}
              className={`${styles.tabButton} ${activeResultsTab === 'trades' ? styles.tabButtonActive : ''}`}
              id="results-tab-trades"
              aria-controls="results-panel-trades"
              onClick={() => setActiveResultsTab('trades')}
            >
              Trades
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeResultsTab === 'activity'}
              className={`${styles.tabButton} ${activeResultsTab === 'activity' ? styles.tabButtonActive : ''}`}
              id="results-tab-activity"
              aria-controls="results-panel-activity"
              onClick={() => setActiveResultsTab('activity')}
            >
              Activity
            </button>
          </div>
          <div className={styles.resultsBody}>
            {resultsCleared ? (
              <div className={styles.activityEmpty} style={{ padding: '8px 12px' }}>
                Results cleared after control changes. Click Run to refresh.
              </div>
            ) : activeResultsTab === 'trades' ? (
              <div
                className={styles.tradeListWrap}
                role="tabpanel"
                id="results-panel-trades"
                aria-labelledby="results-tab-trades"
                hidden={activeResultsTab !== 'trades'}
              >
                <TradeList trades={trades} onRowClick={() => { /* TODO: open modal */ }} />
              </div>
            ) : (
              <div
                className={styles.activityPanel}
                role="tabpanel"
                id="results-panel-activity"
                aria-labelledby="results-tab-activity"
                hidden={activeResultsTab !== 'activity'}
              >
                <div className={styles.activityRow}>
                  <span className={styles.activityLabel}>Status</span>
                  <span className={styles.activityValue}>{headerStatusLabel}</span>
                </div>
                {progressLabel && (
                  <div className={styles.activityRow}>
                    <span className={styles.activityLabel}>Progress</span>
                    <span className={styles.activityValue}>{progressLabel}</span>
                  </div>
                )}
                {backtestProgress?.completedBars != null && backtestProgress?.totalBars != null && backtestProgress.totalBars > 0 && (
                  <div className={styles.activityRow}>
                    <span className={styles.activityLabel}>Bars processed</span>
                    <span className={styles.activityValue}>{backtestProgress.completedBars}/{backtestProgress.totalBars}</span>
                  </div>
                )}
                {metrics && (
                  <div className={styles.activityRow}>
                    <span className={styles.activityLabel}>Net profit</span>
                    <span className={styles.activityValue}>{metrics.netProfit?.toLocaleString(undefined, { maximumFractionDigits: 2 }) ?? '—'}</span>
                  </div>
                )}
                {activeJobId && (
                  <div className={styles.activityRow}>
                    <span className={styles.activityLabel}>Job ID</span>
                    <span className={styles.activityValue}>{activeJobId}</span>
                  </div>
                )}
                {(error || btError) && (
                  <div className={`${styles.activityRow} ${styles.activityError}`}>
                    <span className={styles.activityLabel}>Last error</span>
                    <span className={styles.activityValue}>{error || btError}</span>
                  </div>
                )}
                {!metrics && !backtestProgress && !error && !btError && (
                  <div className={styles.activityEmpty}>Runs and progress updates will appear here.</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default BacktestPage;
