import { useEffect, useMemo, useState } from "react";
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
import { getIndicatorsCatalog } from "../lib/indicators.registry";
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
  const [slippagePct, setSlippagePct] = useState(0.05);
  const [commissionPerTrade, setCommissionPerTrade] = useState(1.0);
  const [error, setError] = useState<string | null>(null);
  const [indicatorCatalog, setIndicatorCatalog] = useState<IndicatorDefinition[]>([]);
  const [indicatorInstances, setIndicatorInstances] = useState<IndicatorInstance[]>([]);
  const [indicatorResults, setIndicatorResults] = useState<Record<string, IndicatorResult>>({});

  // Chart data state
  const [chartData, setChartData] = useState<OHLCVRow[]>([]);
  // Backtest state via hook
  const { run: runBt, cancel: cancelBt, isRunning, error: btError, trades, equitySeries, metrics } = useBacktest();
  const [showTrades] = useState(true);
  const [showVolume] = useState(true);
  const [hideOffSession, setHideOffSession] = useState(true);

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

  // Initialize template and params from first strategy when loaded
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
    try {
      const savedTpl = localStorage.getItem('bt.strategyTemplate');
      const savedParams = localStorage.getItem('bt.strategyParams');
      if (savedTpl) {
        log.debug("init:load saved template", savedTpl);
        setStrategyTemplate(savedTpl as StrategyTemplate);
      }
      if (savedParams) {
        const parsed = JSON.parse(savedParams);
        const keys = Object.keys(parsed || {});
        log.debug("init:load legacy params", { keys });
        if (keys.length > 0) setStrategyParams(parsed);
      }
    } catch { /* ignore */ }
  }, []);

  // Initialize first strategy if none selected
  useEffect(() => {
    if (!strategyTemplate && strategies.length > 0) {
      const first = strategies[0];
  log.debug("init:first strategy", first.name);
      setStrategyTemplate(first.name as StrategyTemplate);
      setStrategyParams((first.defaultParams as Record<string, unknown>) || {});
    }
  }, [strategies, strategyTemplate]);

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
    try {
      const saved = localStorage.getItem(`bt.strategyParams.${strategyTemplate}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const keys = Object.keys(parsed || {});
        if (keys.length > 0) {
          log.debug("template change:load saved", { template: strategyTemplate, source: "saved", keys });
          setStrategyParams(parsed);
          return;
        } else {
          log.debug("template change:ignore empty saved", { template: strategyTemplate });
        }
      }
    } catch { /* ignore */ }
    const def = (strategyDefaults[strategyTemplate] as Record<string, unknown> | undefined) ?? {};
  log.debug("template change:use defaults", { template: strategyTemplate, keys: Object.keys(def) });
    setStrategyParams(def);
  }, [strategyTemplate, strategyDefaults]);

  const handleQuickRange = (range: QuickRange) => {
  log.debug("quickRange", range);
    const now = new Date();
    let start = new Date();
    
    switch (range) {
      case "1M":
        start.setMonth(now.getMonth() - 1);
        break;
      case "3M":
        start.setMonth(now.getMonth() - 3);
        break;
      case "6M":
        start.setMonth(now.getMonth() - 6);
        break;
      case "YTD":
        start = new Date(now.getFullYear(), 0, 1);
        break;
      case "1Y":
        start.setFullYear(now.getFullYear() - 1);
        break;
      case "MAX":
        start = new Date("2020-01-01");
        break;
    }
    
    setStartDate(start);
    setEndDate(now);
  };

  const handleRunBacktest = async () => {
    log.info("runBacktest click");
    setError(null);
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
      strategy: { template: strategyTemplate, params: strategyParams },
      initialCapital,
      slippagePct,
      commissionPerTrade,
      response_tz: DEFAULT_TIMEZONE,
    };
    log.debug("run:request", {
      template: strategyTemplate,
      paramKeys: Object.keys((strategyParams || {}) as Record<string, unknown>),
      interval,
      adjust
    });
    await runBt(req);
  };

  // Trade click handler not used in minimal chart yet; will be re-added when overlays are ported

  const handleStopBacktest = () => {
    cancelBt();
  };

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

    // Annualized return using equitySeries if available, else netProfit
    const startTs = equitySeries?.[0]?.ts || (startDate ? startDate.toISOString() : null);
    const endTs = equitySeries?.[equitySeries.length - 1]?.ts || (endDate ? endDate.toISOString() : null);
    const startEquity = equitySeries?.[0]?.equity ?? initialCapital;
    const endEquity = equitySeries?.[equitySeries.length - 1]?.equity ?? (initialCapital + (metrics?.netProfit ?? 0));
    let annualReturn: number | null = null;
    if (startTs && endTs && startEquity > 0 && endEquity > 0) {
      const ms = new Date(endTs).getTime() - new Date(startTs).getTime();
      const years = ms / (365.25 * 24 * 3600 * 1000);
      if (years > 0) annualReturn = Math.pow(endEquity / startEquity, 1 / years) - 1;
    }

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
              slippagePct={slippagePct}
              commissionPerTrade={commissionPerTrade}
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
              onStrategyTemplateChange={setStrategyTemplate}
              onStrategyParamsChange={setStrategyParams}
              onInitialCapitalChange={setInitialCapital}
              onSlippagePctChange={setSlippagePct}
              onCommissionPerTradeChange={setCommissionPerTrade}
              onQuickRange={handleQuickRange}
              onRunBacktest={handleRunBacktest}
              onStopBacktest={handleStopBacktest}
              isRunning={isRunning}
              error={error}
            />
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
              <input id="hideOffSession" type="checkbox" checked={hideOffSession} onChange={e => setHideOffSession(e.target.checked)} />
              <label htmlFor="hideOffSession" style={{ userSelect: 'none' }}>Hide off-session time (intraday)</label>
            </div>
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
              interval={interval}
              marketMeta={ohlcv?.marketMeta as any}
              hideOffSession={hideOffSession}
              showVolume={showVolume}
              trades={trades}
              showTrades={showTrades}
              indicatorInstances={indicatorInstances}
              onIndicatorsComputed={setIndicatorResults}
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
