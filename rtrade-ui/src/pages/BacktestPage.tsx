import { useEffect, useMemo, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import styles from "./BacktestPage.module.css";
import BacktestControls, { 
  type QuickRange
} from "../components/BacktestControls";
import BacktestChart from "../components/charts/BacktestChart";
import EquityCurve from "../components/charts/EquityCurve";
import type { 
  Interval, 
  Adjust, 
  OHLCVRow, 
  StrategyTemplate, 
  StrategyParams 
} from "../features/market/types";
import { useBacktest, useOHLCV, useStrategies } from "../features/market/hooks";
import { fetchStrategyTemplates, fetchStrategies as fetchStrategiesApi } from "../features/market/api";
import { DEFAULT_TIMEZONE } from "../lib/config";
import logger from "../lib/logger";
import { useQueryState, stringCodec, dateCodec } from "../lib/useQueryState";
// import { runBacktest } from "../features/market/api";
import TradeList from "../components/TradeList";
import { getIndicatorsCatalog, computeIndicators } from "../lib/indicators.registry";
import type { IndicatorDefinition, IndicatorInstance, IndicatorResult } from "../lib/indicators.types";

// Dummy child component for Parameter Sweep
function DummyParameterSweep() {
  return (
    <div className={styles.dummySweep}>
      <h4>Parameter Sweep Placeholder</h4>
      <p>(Heatmap + Table will go here)</p>
    </div>
  );
}

export default function BacktestPage() {
  const log = useMemo(() => logger.ns("BacktestPage"), []);
  
  // Helper to filter out legacy stake parameter from strategy params
  const filterOutStake = useCallback((params: StrategyParams): StrategyParams => {
    if (!params || typeof params !== 'object') return params;
    const { stake, ...filtered } = params as any;
    if (stake !== undefined) {
      log.debug("filtered out legacy stake parameter from strategy params", { stake });
    }
    return filtered as StrategyParams;
  }, [log]);
  
  // Debug helper to clear all saved strategy params
  const clearAllSavedParams = useCallback(() => {
    const keys = Object.keys(localStorage).filter(key => key.startsWith('bt.strategyParams.'));
    const items = keys.map(key => ({ key, value: localStorage.getItem(key) }));
    
    items.forEach(({ key, value }) => {
      log.debug("removing localStorage item:", { key, value });
      localStorage.removeItem(key);
    });
    
    log.info("cleared all saved strategy params", { 
      count: keys.length, 
      removedKeys: keys 
    });
    
    // Show user-friendly alert
    if (keys.length > 0) {
      alert(`✅ Cleared ${keys.length} saved strategy parameter sets:\n${keys.map(k => `• ${k.replace('bt.strategyParams.', '')}`).join('\n')}`);
    } else {
      alert('ℹ️ No saved strategy parameters found to clear.');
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
  const [symbol, setSymbol] = useQueryState("symbol", "HDFCBANK.BO", stringCodec("HDFCBANK.BO"));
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
  const [strategyTemplate, setStrategyTemplate] = useState<StrategyTemplate>("");
  const [strategyParams, setStrategyParams] = useState<StrategyParams>({});
  const [initialCapital, setInitialCapital] = useState(100000);
  const [error, setError] = useState<string | null>(null);
  const [indicatorCatalog, setIndicatorCatalog] = useState<IndicatorDefinition[]>([]);
  const [indicatorInstances, setIndicatorInstances] = useState<IndicatorInstance[]>([]);
  const [indicatorResults, setIndicatorResults] = useState<Record<string, IndicatorResult>>({});
  const [, setServerIndicatorInstances] = useState<IndicatorInstance[]>([]);

  // Chart data state
  const [chartData, setChartData] = useState<OHLCVRow[]>([]);
  // Backtest state via hook
  const { run: runBt, cancel: cancelBt, isRunning, error: btError, trades, equitySeries, metrics } = useBacktest();
  const [showTrades] = useState(true);
  const [showVolume] = useState(true);

  const intervals: Interval[] = ["1m", "5m", "15m", "1h", "1d", "1wk"];
  const { strategies, error: stratError } = useStrategies();
  const strategyTemplates: StrategyTemplate[] = useMemo(() => strategies.map(s => s.name), [strategies]);
  const strategySchemas = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.paramsSchema || null])) as Record<string, unknown>, [strategies]);
  const strategyUiSchemas = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.uiSchema || undefined])) as Record<string, unknown>, [strategies]);
  const strategyDescriptions = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.description || undefined])), [strategies]) as Record<string, string | undefined>;
  const strategyDefaults = useMemo(() => Object.fromEntries(strategies.map(s => [s.name, s.defaultParams || {}])) as Record<string, unknown>, [strategies]);

    // Canonicalize URL on first render: if a param is missing, write the default once (replaceState).
  const [hasCanonicalizedUrl, setHasCanonicalizedUrl] = useState(false);
  useEffect(() => {
    if (hasCanonicalizedUrl) return; // Only run once
    
    try {
      const needsSymbol = !search.has("symbol");
      const needsInterval = !search.has("interval");
      const needsAdjust = !search.has("adjust");
      const needsStart = !search.has("start");
      const needsEnd = !search.has("end");

      log.debug("canonicalization check", { needsSymbol, needsInterval, needsAdjust, needsStart, needsEnd });

      let wroteAny = false;
      
      // Set all missing parameters in a single URL update to avoid race conditions
      if (needsSymbol || needsInterval || needsAdjust || needsStart || needsEnd) {
        log.debug("writing default parameters");
        const params = new URLSearchParams(search);
        
        if (needsSymbol) {
          log.debug("writing default symbol");
          params.set('symbol', symbol);
        }
        if (needsInterval) {
          log.debug("writing default interval");
          params.set('interval', interval);
        }
        if (needsAdjust) {
          log.debug("writing default adjust");
          params.set('adjust', adjust);
        }
        if (needsStart || needsEnd) {
          log.debug("writing default dates");
          const now = new Date();
          const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
          params.set('start', sixMonthsAgo.toISOString());
          params.set('end', now.toISOString());
        }
        
        // Update URL all at once using React Router
        setSearchParams(params, { replace: true });
        
        wroteAny = true;
      }
      
      log.debug("canonicalization result", { wroteAny });
      setHasCanonicalizedUrl(true); // Mark as done
    } catch (e) { 
      log.error("canonicalization error", e);
      setHasCanonicalizedUrl(true); // Still mark as done to avoid infinite retries
    }
  }, [hasCanonicalizedUrl, search, symbol, interval, adjust, setSymbol, setInterval, setAdjust, setStartQ, setEndQ, setSearchParams, log]);

  // Custom handler for strategy template changes to ensure params are updated immediately
  const handleStrategyTemplateChange = useCallback((newTemplate: StrategyTemplate) => {
    log.debug("strategy template changing", { 
      from: strategyTemplate, 
      to: newTemplate,
      hasStrategies: strategies.length > 0
    });
    
    setStrategyTemplate(newTemplate);
    
    // Immediately try to set default params for the new template
    if (strategies.length > 0) {
      const rawDef = (strategyDefaults[newTemplate] as Record<string, unknown> | undefined) ?? {};
      const def = filterOutStake(rawDef as StrategyParams);
      
      if (Object.keys(def).length > 0) {
        log.debug("immediately setting defaults for new template", { 
          template: newTemplate, 
          defaultKeys: Object.keys(def) 
        });
        setStrategyParams(def);
      }
    }
  }, [strategyTemplate, strategies, strategyDefaults, filterOutStake, log]);

  // Load from localStorage on mount
  useEffect(() => {
    (async () => {
      try { setIndicatorCatalog(await getIndicatorsCatalog()); } catch {}
    })();
    // Prefetch strategies/templates ASAP to avoid late layout changes in the controls
    (async () => {
      try {
        await Promise.allSettled([fetchStrategiesApi(), fetchStrategyTemplates()]);
      } catch {}
    })();
  }, []);

  // Load saved strategy template and params after strategies are loaded
  useEffect(() => {
    if (strategies.length > 0 && !strategyTemplate) {
      try {
        const savedTpl = localStorage.getItem('bt.strategyTemplate');
        const savedParams = localStorage.getItem('bt.strategyParams');
        
        // Validate saved template exists in current strategies
        if (savedTpl && strategies.some(s => s.name === savedTpl)) {
          log.debug("init:load saved template", savedTpl);
          setStrategyTemplate(savedTpl as StrategyTemplate);
        } else if (savedTpl) {
          log.warn("saved template not found in current strategies", { 
            savedTpl, 
            availableStrategies: strategies.map(s => s.name) 
          });
          // Clear invalid template from localStorage
          localStorage.removeItem('bt.strategyTemplate');
        }
        
        if (savedParams) {
          const parsed = JSON.parse(savedParams);
          const keys = Object.keys(parsed || {});
          log.debug("init:load legacy params", { keys });
          if (keys.length > 0) setStrategyParams(parsed);
        }
      } catch (e) {
        log.error("error loading saved strategy settings", e);
      }
    }
  }, [strategies, strategyTemplate, log]);

  // Initialize first strategy if none selected
  useEffect(() => {
    if (!strategyTemplate && strategies.length > 0) {
      const first = strategies[0];
      log.debug("init:first strategy", first.name);
      setStrategyTemplate(first.name as StrategyTemplate);
      setStrategyParams((first.defaultParams as Record<string, unknown>) || {});
    }
  }, [strategies, strategyTemplate, log]);

  // Persist selection
  useEffect(() => {
    try {
      if (strategyTemplate) {
        log.debug("persist:template", strategyTemplate);
        localStorage.setItem('bt.strategyTemplate', strategyTemplate);
      }
    } catch {}
  }, [strategyTemplate]);
  // Persist params per template
  useEffect(() => {
    try {
      if (strategyTemplate) {
        const keys = Object.keys(strategyParams || {});
        // Avoid persisting empty params; let defaults win on next load
        if (keys.length > 0) {
          log.debug("persist:params", { template: strategyTemplate, keys });
          localStorage.setItem(`bt.strategyParams.${strategyTemplate}`, JSON.stringify(strategyParams || {}));
        } else {
          log.debug("persist:params:skip empty", { template: strategyTemplate });
        }
      }
    } catch {}
  }, [strategyParams, strategyTemplate]);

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
    } catch (e) {
      // fallback: update via state setters
      if (desiredInterval) setInterval(desiredInterval);
      setStartDate(start);
      setEndDate(now);
    }
  };

  const handleRunBacktest = async () => {
    log.info("runBacktest click", { 
      strategyTemplate, 
      availableStrategies: strategies.map(s => s.name),
      isTemplateValid: strategies.some(s => s.name === strategyTemplate)
    });
    setError(null);
    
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
    // If backend returned explicit OHLCV rows for this backtest, use them to redraw the chart
    try {
      if (res && Array.isArray((res as any).ohlcvRows) && (res as any).ohlcvRows.length > 0) {
        log.info("backtest returned ohlcvRows, using server rows for chart", { rows: (res as any).ohlcvRows.length });
        const rows = (res as any).ohlcvRows as any[];
        setChartData(rows);

        // If backend also returned lightweight indicator metadata, normalize and fetch full series
        try {
          const meta = (res as any).indicatorMeta;
          if (meta) {
            // Normalize metadata to an array of IndicatorInstance
            let instancesFromMeta: IndicatorInstance[] = [];
            if (Array.isArray(meta)) {
              instancesFromMeta = meta.map((m: any, idx: number) => ({
                key: m.key ?? `bt-${m.id}-${idx}`,
                id: m.id,
                params: m.params ?? {},
                style: m.style,
                panel: m.panel,
              }));
            } else if (typeof meta === 'object') {
              instancesFromMeta = Object.entries(meta).map(([k, v]: [string, any]) => ({
                key: k,
                id: (v as any).id ?? (v as any).definitionId ?? String(k),
                params: (v as any).params ?? {},
                style: (v as any).style,
                panel: (v as any).panel,
              }));
            }

            if (instancesFromMeta.length > 0) {
              setServerIndicatorInstances(instancesFromMeta);
              log.info("backtest returned indicatorMeta, fetching full indicator series via compute endpoint", { count: instancesFromMeta.length });
              try {
                const computed = await computeIndicators(rows, instancesFromMeta);
                // Merge computed results into existing indicatorResults (do not overwrite client-editable instances)
                setIndicatorResults(prev => ({ ...prev, ...computed }));

                // Append server-provided instances into the indicatorInstances list so UI shows them
                setIndicatorInstances(prev => {
                  const existing = new Set(prev.map(p => p.key));
                  const toAdd = instancesFromMeta.filter(i => !existing.has(i.key));
                  if (toAdd.length === 0) return prev;
                  return [...prev, ...toAdd];
                });
              } catch (ciErr) {
                log.error("failed to compute indicators from backend metadata", ciErr);
              }
            }
          }
        } catch (metaErr) {
          log.debug("failed to process indicatorMeta from backtest response", metaErr);
        }
      }
    } catch (e) {
      log.debug("failed to apply backtest ohlcvRows", e);
    }
  };

  // Trade click handler not used in minimal chart yet; will be re-added when overlays are ported

  const handleStopBacktest = () => {
    cancelBt();
  };

  // Single comprehensive export function
  const exportData = useCallback(() => {
    if (chartData.length === 0) {
      log.warn("no data to export");
      return;
    }
    
    const exportData: any = {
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
    if (trades.length > 0) {
      exportData.metadata.strategyTemplate = strategyTemplate;
      exportData.metadata.strategyParams = filterOutStake(strategyParams);
      exportData.metadata.initialCapital = initialCapital;
      exportData.metadata.tradeCount = trades.length;
      
      exportData.backtest = {
        trades,
        equitySeries: equitySeries || [],
        metrics: metrics || {}
      };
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
    if (trades.length > 0) {
      Object.assign(logData, { strategy: strategyTemplate, trades: trades.length });
    }
    log.info("exported data", logData);
  }, [chartData, trades, equitySeries, metrics, symbol, interval, adjust, strategyTemplate, strategyParams, initialCapital, startDate, endDate, filterOutStake, log]);

  // Build OHLCV params similar to MarketPage (interval-aware dates, tz)
  const isIntraday = (i: Interval) => /m$|h$/.test(i);
  const fmt = (d: Date | null) => d ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}` : undefined;
  
  // Create stable default dates to avoid breaking memoization
  const defaultStartDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
  }, []);
  
  const defaultEndDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const ohlcvOpts = useMemo(() => {
    // Use the actual dates if set, otherwise use stable defaults
    const s = startDate || (endDate ? null : defaultStartDate);
    const e = endDate || (startDate ? null : defaultEndDate);
    
    const startStr = s ? (isIntraday(interval) ? s.toISOString() : fmt(s)) : undefined;
    const endStr = e ? (isIntraday(interval) ? e.toISOString() : fmt(e)) : undefined;
    const opts = { interval, adjust, start: startStr, end: endStr, response_tz: DEFAULT_TIMEZONE };
    log.debug("ohlcvOpts computed", { symbol, ...opts, startDate: startDate?.toISOString(), endDate: endDate?.toISOString() });
    return opts;
  }, [interval, adjust, startDate, endDate, defaultStartDate, defaultEndDate, log]);  const { data: ohlcv, error: ohlcvError } = useOHLCV(symbol, ohlcvOpts);

  useEffect(() => {
    log.debug("ohlcv result", { rows: ohlcv?.rows?.length ?? 0, error: ohlcvError });
    setChartData(ohlcv?.rows ?? []);
    setError(ohlcvError ?? null);
  }, [ohlcv?.rows, ohlcvError]);

  useEffect(() => { log.debug("filters", { symbol, interval, adjust }); }, [symbol, interval, adjust]);
  useEffect(() => { log.debug("dates", { startDate, endDate }); }, [startDate, endDate]);
  useEffect(() => { log.debug("strategy", { strategyTemplate, strategyParams }); }, [strategyTemplate, strategyParams]);
  useEffect(() => { if (stratError) log.error("strategy discovery error", stratError); }, [stratError]);

  // Derived metrics computed client-side for a richer panel
  const derived = useMemo(() => {
    const pnls = (trades || []).map(t => t.pnl).filter((p): p is number => typeof p === 'number');
    const grossProfit = pnls.filter(p => p > 0).reduce((a, b) => a + b, 0);
    const grossLoss = pnls.filter(p => p < 0).reduce((a, b) => a + b, 0);
    const winPnls = pnls.filter(p => p > 0);
    const lossPnls = pnls.filter(p => p < 0);
    const avgWin = winPnls.length ? (winPnls.reduce((a, b) => a + b, 0) / winPnls.length) : 0;
    const avgLoss = lossPnls.length ? (lossPnls.reduce((a, b) => a + b, 0) / lossPnls.length) : 0;
    const profitFactor = (grossProfit > 0 && grossLoss < 0) ? (grossProfit / Math.abs(grossLoss)) : null;

    // Use only backend CAGR for annual return
    const annualReturn = metrics?.CAGR ?? null;

    return { grossProfit, grossLoss, avgWin, avgLoss, profitFactor, annualReturn };
  }, [trades, equitySeries, metrics, initialCapital, startDate, endDate]);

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
      {/* Main Area: Left (Controls + Results) | Right (Chart Stack) */}
      <div className={styles.mainArea}>
        {/* Left Column: Controls + Results (30%) */}
        <div className={styles.leftColumn}>
          <div className={styles.controlsContainer}>
            <BacktestControls
              symbol={symbol}
              interval={interval}
              adjust={adjust}
              startDate={startDate}
              endDate={endDate}
              strategyTemplate={strategyTemplate}
              strategyParams={strategyParams}
              strategyTemplates={strategyTemplates}
              strategyDescriptions={strategyDescriptions}
              strategySchemas={strategySchemas}
              strategyUiSchemas={strategyUiSchemas}
              strategyDefaults={strategyDefaults}
              initialCapital={initialCapital}
              intervals={intervals}
              indicatorCatalog={indicatorCatalog}
              indicatorInstances={indicatorInstances}
              indicatorResults={indicatorResults}
              onIndicatorsChange={setIndicatorInstances}
              onSymbolChange={setSymbol}
              onIntervalChange={setInterval}
              onAdjustChange={setAdjust}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
              onStrategyTemplateChange={handleStrategyTemplateChange}
              onStrategyParamsChange={(params) => setStrategyParams(filterOutStake(params))}
              onInitialCapitalChange={setInitialCapital}
              onQuickRange={handleQuickRange}
              onRunBacktest={handleRunBacktest}
              onStopBacktest={handleStopBacktest}
              onExportData={exportData}
              isRunning={isRunning}
              error={error}
            />
          </div>

          {/* Results Panel (fills remaining in left column) */}
          <div className={styles.resultsPanel}>
            <div className={styles.tradeList}>
              <TradeList trades={trades} onRowClick={() => { /* TODO: open modal */ }} />
            </div>
          </div>
        </div>

        {/* Right Column: Chart Stack (70%) */}
        <div className={styles.chartStack}>
          <div className={styles.chartArea}>
            <BacktestChart
              rows={chartData}
              symbol={symbol}
              showVolume={showVolume}
              trades={trades}
              showTrades={showTrades}
              indicatorInstances={indicatorInstances}
              onIndicatorsComputed={setIndicatorResults}
              precomputedResults={indicatorResults}
              onTradeClick={() => { /* TODO: open trade details */ }}
            />
          </div>
          {/* Equity Curve (thin panel under main chart) */}
          <div className={styles.equityCurveRight}>
            <EquityCurve series={equitySeries || []} />
          </div>
          {/* Metrics strip (single row tiles) */}
          <div className={styles.metricsStrip}>
            {!metrics ? (
              <div style={{ color: '#888', fontSize: 12 }}>No results</div>
            ) : (
              <div style={{ display: 'flex', gap: 10 }}>
                {typeof metrics.netProfit === 'number' && (
                  <MetricCard label="Net Profit" value={fmtNumber(metrics.netProfit)} />
                )}
                {typeof metrics.winRate === 'number' && (
                  <MetricCard label="Win Rate" value={`${(metrics.winRate * 100).toFixed(1)}%`} />
                )}
                {typeof metrics.totalTrades === 'number' && (
                  <MetricCard label="Total Trades" value={`${metrics.totalTrades}`} />
                )}
                {metrics.maxDrawdown != null && (
                  <MetricCard label="Max Drawdown" value={fmtPercent(metrics.maxDrawdown)} />
                )}
                {derived?.profitFactor != null && (
                  <MetricCard label="Profit Factor" value={derived.profitFactor.toFixed(2)} />
                )}
                <MetricCard label="Gross Profit" value={fmtNumber(derived.grossProfit)} />
                <MetricCard label="Gross Loss" value={fmtNumber(derived.grossLoss)} />
                <MetricCard label="Avg Win" value={fmtNumber(derived.avgWin)} />
                <MetricCard label="Avg Loss" value={fmtNumber(derived.avgLoss)} />
                {derived?.annualReturn != null && (
                  <MetricCard label="Annual Return" value={fmtPercent(derived.annualReturn)} />
                )}
              </div>
            )}
          </div>
          <div className={styles.sweepPanel}>
            <DummyParameterSweep />
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.metricCard}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{value}</div>
    </div>
  );
}

function fmtNumber(n: number) {
  try {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  } catch {
    return String(n);
  }
}

function fmtPercent(n: number) {
  try {
    return `${(n * 100).toFixed(2)}%`;
  } catch {
    return String(n);
  }
}
