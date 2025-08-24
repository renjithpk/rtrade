import { useEffect, useMemo, useRef, useState } from "react";
import TradingChart, { type TradingChartRef, type Marker } from "../../components/TradingChart";
import type { BacktestResult, Trade } from "../../features/market/types";
import type { IndicatorInstance } from "../../features/indicators/types";
import { computeIndicators } from "../../features/indicators/api";
import type { OHLCVRow as Candle } from "../../features/market/types";
import type { IndicatorResult } from "../../features/indicators/types";
import type { YAxisMeta } from "../../lib/types/chart";
import logger from "../../lib/logger";

export type BacktestChartWrapperProps = {
  initialCandles: Candle[];
  backtestResult?: BacktestResult & { 
    indicatorMeta?: Record<string, { 
      id: string; 
      params?: Record<string, unknown>; 
      kind?: string; 
      yAxis?: string; 
      length?: number 
    }>; 
    response_tz?: string 
  };
  indicatorInstances?: IndicatorInstance[];
  computeIndicatorsFn?: (rows: Candle[], instances: IndicatorInstance[]) => Promise<Record<string, IndicatorResult>>;
  onInstanceColorsComputed?: (colors: Record<string, string>) => void;
  width?: number | string;
  height?: number | string;
  showVolume?: boolean;
};

function buildMarkers(trades: Trade[]): Marker[] {
  const markers: Marker[] = [];

  trades.forEach((t) => {
    // Entry markers
    markers.push({
      id: `entry-${t.id}`,
      time: t.entryTs,
      color: t.side === "long" ? "#42a5f5" : "#ffab00", // blue for long, amber for short
      position: (t.side === "long" ? "belowBar" : "aboveBar") as Marker["position"],
      shape: (t.side === "long" ? "arrowUp" : "arrowDown") as Marker["shape"],
      size: 2,
    });

    // Exit markers for closed trades
    if (t.status === "closed" && t.exitTs && t.exitPrice) {
      const isProfit = (t.pnl ?? 0) > 0;
      markers.push({
        id: `exit-${t.id}`,
        time: t.exitTs,
        color: isProfit ? "#4caf50" : "#f436bbff", // green for profit, red for loss
        position: "aboveBar",
        shape: "triangleDown",
        text: "X",
        size: 2,
      });
    }
  });

  return markers;
}

function normalizeInstancesFromMeta(meta?: Record<string, { id: string; params?: Record<string, unknown>; kind?: string; yAxis?: string; length?: number }>): IndicatorInstance[] {
  if (!meta) return [];
  return Object.entries(meta).map(([key, m]) => ({
    key,
    id: m.id,
    params: m.params ?? {},
    panel: m.yAxis === "price" ? "price" : `separate:${m.id}`,
  } as IndicatorInstance));
}

export default function BacktestChartWrapper({
  initialCandles,
  backtestResult,
  indicatorInstances = [],
  computeIndicatorsFn,
  onInstanceColorsComputed,
  width = "100%",
  height = 400,
  showVolume = true,
}: BacktestChartWrapperProps) {
  const chartRef = useRef<TradingChartRef | null>(null);
  const log = useMemo(() => logger.ns('BacktestChartWrapper'), []);
  const [candles, setCandles] = useState<Candle[]>(initialCandles ?? []);
  const [precomputedIndicatorsJson, setPrecomputedIndicatorsJson] = useState<Record<string, IndicatorResult>>({});
  const [yAxisMeta, setYAxisMeta] = useState<YAxisMeta[]>([]);

  // Keep internal candles in sync with prop (when async data arrives/changes)
  useEffect(() => {
    const next = initialCandles ?? [];
    // Avoid unnecessary state churn if lengths and last timestamp match
    const sameLen = candles.length === next.length;
    const sameTail = sameLen && candles.length > 0 && next.length > 0
      ? candles[candles.length - 1]?.ts === next[next.length - 1]?.ts
      : false;
    if (!sameLen || !sameTail) {
      setCandles(next);
    }
  }, [initialCandles, candles]);

  // Merge instances: from props + from backtest indicatorMeta
  const instances: IndicatorInstance[] = useMemo(() => {
    const fromMeta = normalizeInstancesFromMeta(backtestResult?.indicatorMeta);
    const fromProps = indicatorInstances ?? [];
    const merged = [...fromMeta];
    for (const inst of fromProps) {
      if (!merged.find((m) => m.key === inst.key)) merged.push(inst);
    }
    log.debug('BacktestChartWrapper: instances computed', { fromMetaLength: fromMeta.length, fromPropsLength: fromProps.length, mergedLength: merged.length });
    return merged;
  }, [backtestResult?.indicatorMeta, indicatorInstances, log]);

  // Build markers and equity series passthroughs
  const markers = useMemo(() => (backtestResult?.trades ? buildMarkers(backtestResult.trades) : []), [backtestResult]);
  const equitySeries = useMemo(() => backtestResult?.equitySeries ?? [], [backtestResult]);

  // Compute indicators when backtestResult or instances change
  useEffect(() => {
    let isCancelled = false;
    async function run() {
      try {
        log.debug('BacktestChartWrapper: computing indicators', { instancesLength: instances.length, candlesLength: candles.length });
        const compute = computeIndicatorsFn ?? computeIndicators;
        // Filter out disabled instances - ensure proper typing
        const enabledInstances = instances.filter((inst): inst is IndicatorInstance & { enabled?: boolean } => 
          (inst as IndicatorInstance & { enabled?: boolean }).enabled !== false
        ).map((inst): IndicatorInstance => {
          // Remove the enabled property for the compute function
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { enabled: _enabled, ...cleanInst } = inst as IndicatorInstance & { enabled?: boolean };
          return cleanInst;
        });
        if (enabledInstances.length === 0) {
          setPrecomputedIndicatorsJson({});
          return;
        }
        const raw: Record<string, IndicatorResult> = await compute(candles, enabledInstances);
        if (isCancelled) return;
        // Normalize yAxis ids so renderer can target named scales consistently
        const normalized: Record<string, IndicatorResult> = {};
        Object.entries(raw).forEach(([k, r]) => {
          const scaleId = r.yAxis === "price" ? "price" : `separate:${r.id}`;
          normalized[k] = { ...r, yAxis: scaleId as IndicatorResult['yAxis'] };
        });
        setPrecomputedIndicatorsJson(normalized);
        
        // Extract colors from computed results and notify parent
        if (onInstanceColorsComputed) {
          const colors: Record<string, string> = {};
          Object.entries(normalized).forEach(([key, result]) => {
            if (result.lines?.[0]?.color) {
              colors[key] = result.lines[0].color;
            }
          });
          onInstanceColorsComputed(colors);
        }
        // derive simple yAxisMeta: separate panes for oscillators
        const meta: YAxisMeta[] = [];
        const used = new Set<string>();
        Object.values(normalized).forEach((r: IndicatorResult) => {
          const yAxis = r.yAxis ?? (r.kind === "oscillator" ? `separate:${r.id}` : "price");
          if (yAxis && yAxis !== "price") {
            const id = typeof yAxis === "string" ? yAxis : String(yAxis);
            if (!used.has(id)) {
              used.add(id);
              meta.push({ id, scaleMargins: { top: 0.75, bottom: 0.05 } });
            }
          }
        });
        // Reserve a dedicated equity pane if equity series is present
        if ((backtestResult?.equitySeries?.length ?? 0) > 0 && !used.has("equity")) {
          used.add("equity");
          meta.push({ id: "equity", scaleMargins: { top: 0.75, bottom: 0.05 } });
        }
        setYAxisMeta(meta);
      } catch (err) {
        // swallow for now; TradingChart onError will surface
        log.debug("compute failed", err);
      }
    }
    run();
    return () => {
      isCancelled = true;
    };
  }, [candles, instances, computeIndicatorsFn, log, backtestResult?.equitySeries?.length]);

  // Update candles when backtestResult has rows (if provided in a future response)
  useEffect(() => {
    if (!backtestResult) return;
    // if a future backtestResult carries ohlcvRows, prefer it
    const rows = backtestResult.ohlcvRows as Candle[] | undefined;
    if (rows && Array.isArray(rows) && rows.length > 0) setCandles(rows);
  }, [backtestResult]);

  return (
    <TradingChart
      ref={chartRef}
      candles={candles}
      precomputedIndicatorsJson={precomputedIndicatorsJson}
      markers={markers}
      equitySeries={equitySeries}
      showVolume={showVolume}
      width={width}
      height={height}
      yAxisMeta={yAxisMeta}
    />
  );
}
