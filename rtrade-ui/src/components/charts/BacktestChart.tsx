import CoreChart from './CoreChart';
import { useMemo } from 'react';
import { getVolumeColor, getTradeColor } from '../../lib/colors';
// color fallback logic removed; prefer backend-provided colors
import type { OHLCVRow, Trade } from '../../features/market/types';
import type { IndicatorResult, UIIndicatorInstance } from '../../features/indicators/types';
import styles from './BacktestChart.module.css';
import type { SeriesData, MarkerData } from './CoreChart';
import logger from '../../lib/logger';
import type { UTCTimestamp, LineData } from 'lightweight-charts';

export type BackTestChartProps = {
  rows: OHLCVRow[];
  symbol: string;
  className?: string;
  precomputedResults?: Record<string, IndicatorResult>;
  indicatorInstances?: UIIndicatorInstance[];
  // When false, remove the entire volume subplot (not just bars)
  showVolume?: boolean;
  // Trade overlays
  trades?: Trade[];
  showTrades?: boolean;
  onTradeClick?: (trade: Trade) => void;
};

export default function BacktestChart({ 
  rows, 
  symbol, 
  className, 
  showVolume = true, 
  trades = [], 
  showTrades = true, 
  onTradeClick,
  precomputedResults,
  indicatorInstances,
}: BackTestChartProps) {
  const log = useMemo(() => logger.ns('BacktestChart'), []);
  
  // Use shared color normalizer (hex, rgb(a), hsl(a) supported)
  // Convert OHLCV data to lightweight-charts format
  const candleData = useMemo(() => {
    return rows.map(row => ({
      time: Math.floor(new Date(row.ts).getTime() / 1000) as UTCTimestamp, // Convert to timestamp
      open: row.o,
      high: row.h,
      low: row.l,
      close: row.c,
    }));
  }, [rows]);

  // Convert volume data
  const volumeData = useMemo(() => {
    if (!showVolume) return [];
    return rows.map(row => ({
      time: Math.floor(new Date(row.ts).getTime() / 1000) as UTCTimestamp,
      value: row.v,
      color: getVolumeColor(row.c >= row.o), // Semi-transparent
    }));
  }, [rows, showVolume]);

  // Convert trades to markers
  const tradeMarkers = useMemo(() => {
    if (!showTrades || !trades.length) return [];
    
    const markers: MarkerData[] = [];
    
    // Entry markers - more prominent and descriptive
    trades.forEach(trade => {
      const entryTime = Math.floor(new Date(trade.entryTs).getTime() / 1000) as UTCTimestamp;
      // Simplified entry marker: use a thin unicode arrow glyph as text so the
      // marker appears thin while keeping the library-friendly shape value.
      const entryPosition = trade.side === 'long' ? 'belowBar' : 'aboveBar';
      markers.push({
        time: entryTime,
        position: entryPosition,
        color: getTradeColor(trade.side),
        shape: trade.side === 'long' ? 'arrowUp' : 'arrowDown',
        // no text: only show the arrow mark
        size: 2,
        id: `entry-${trade.id}`,
      });
    });

    // Exit markers for closed trades - distinct from entries
    trades.filter(t => t.status === 'closed' && t.exitTs && t.exitPrice).forEach(trade => {
      const exitTime = Math.floor(new Date(trade.exitTs!).getTime() / 1000) as UTCTimestamp;
      const isProfit = (trade.pnl ?? 0) >= 0;
      // Simplified exit marker: single 'X' annotation and include short exit info
      // in an informational field (we keep id so clicking opens full trade details).
      const exitLabel = 'X';
      const shortInfo = `pnl:${(trade.pnl ?? 0).toFixed(2)}@${trade.exitPrice}`;
      // Use gold for profitable exits and slate for losing exits to avoid
      // colliding with candle colors (green/red).
      markers.push({
        time: exitTime,
        position: 'aboveBar',
        color: isProfit ? '#FFC107' : '#455A64', // gold for profit, slate for loss
        shape: 'triangleDown',
        text: exitLabel,
        size: 2,
        id: `exit-${trade.id}`,
        meta: shortInfo,
      });
    });

    return markers;
  }, [trades, showTrades]);

  // Indicator computation/rendering removed in this pass

  // Combine all series
  const allSeries = useMemo(() => {
    const series: SeriesData[] = [];
    const seen = new Set<string>(); // avoid duplicate series keys across inputs
    
    // Main candlestick series
    if (candleData.length > 0) {
      series.push({
        type: 'candlestick',
        data: candleData,
        name: symbol,
        upColor: '#26A69A',
        downColor: '#EF5350',
      });
    }

    // Volume series
    if (showVolume && volumeData.length > 0) {
      series.push({
        type: 'histogram',
        data: volumeData,
        name: 'Volume',
        color: '#26A69A80',
      });
    }

  // No indicator series in this simplified chart
    // Render precomputed indicator series (if any)
    if (precomputedResults) {
      log.debug('precomputedResults keys', Object.keys(precomputedResults));
      const keys = Object.keys(precomputedResults);
      // Build maps keyed by both instance.key and instance.seriesId so we can
      // correctly match precomputedResults which may be keyed by seriesId.
      const instMap = new Map<string, boolean>();
      const instColorMap = new Map<string, string | undefined>();
      if (indicatorInstances && Array.isArray(indicatorInstances)) {
        for (const inst of indicatorInstances) {
          const enabled = !!inst.enabled;
          if (inst.key) instMap.set(inst.key, enabled);
          if (inst.seriesId) instMap.set(inst.seriesId, enabled);
          const c = inst && inst.color ? inst.color : undefined;
          if (inst.key) instColorMap.set(inst.key, c);
          if (inst.seriesId) instColorMap.set(inst.seriesId, c);
        }
      }
  // fixed fallback color used when backend omits per-line color
      for (const k of keys) {
  // If we have an instance list, only skip if the instance is explicitly present
  // and marked disabled. Don't skip just because the key isn't present in instMap.
  if (instMap.size > 0 && instMap.has(k) && !instMap.get(k)) continue;
        const res = precomputedResults[k];
        if (!res || !res.lines) continue;
        log.debug('rendering precomputed result', { key: k, lines: res.lines?.length, xLen: (res.x || []).length });
        // Prefer seriesId for stability; fallback to the precomputedResults key
        const baseKey = res.seriesId ? String(res.seriesId) : k;
        for (const line of res.lines) {
          // Always use yellow for all indicator lines
          const color = "#FFFF00";
          const rawX = res.x || [];
          const rawY = line.y || [];
          const points = rawX.map((t: string | number, i: number) => {
            // Normalize time to UNIX seconds. Compute may return ISO strings, seconds, or milliseconds.
            let time: number;
            if (typeof t === 'string') {
              time = Math.floor(new Date(t).getTime() / 1000);
            } else if (typeof t === 'number') {
              // Heuristic: timestamps > 1e11 are almost certainly ms
              if (t > 1e11) {
                time = Math.floor(t / 1000);
              } else {
                time = Math.floor(t);
              }
            } else {
              time = t;
            }
            const value = rawY[i];
            return { time, value };
          }).filter((p: { time: number; value: number | null }) => {
            // keep only numeric values and valid times
            const okValue = typeof p.value === 'number' && isFinite(p.value);
            const okTime = (typeof p.time === 'number' && isFinite(p.time)) || (p.time && typeof p.time === 'object');
            return okValue && okTime;
          });
          if (points.length === 0) {
            log.debug('skipping empty/invalid precomputed line series', { key: k, line: line.name });
            continue;
          }
          // Build a stable key preferring seriesId; dedupe across all inputs
          const seriesKey = `${baseKey}-${line.name}`;
          if (seen.has(seriesKey)) {
            log.debug('skipping duplicate series', { seriesKey });
            continue;
          }
          seen.add(seriesKey);
          // Decide whether this indicator should have its own Y-axis/price scale.
          // Backend may provide hints: res.kind === 'oscillator' or res.yAxis === 'separate'
          const wantSeparateYAxis = (res && ((res.kind === 'oscillator') || (res.yAxis === 'separate')));
          const priceScaleId = wantSeparateYAxis ? `osc-${baseKey}` : undefined;
          const oscMargins = wantSeparateYAxis ? (showVolume ? { top: 0.6, bottom: 0.2 } : { top: 0.7, bottom: 0.15 }) : undefined;
          series.push({ type: 'line', data: points.map(p => ({ time: p.time as UTCTimestamp, value: p.value })) as LineData<UTCTimestamp>[], name: baseKey, color, key: seriesKey, ...(priceScaleId ? { priceScaleId, priceScaleMargins: oscMargins } : {}) });

          // If this is an oscillator (e.g., RSI), add an invisible helper series to
          // force the indicator's price scale to a fixed range (0-100). This keeps
          // the RSI compressed into the lower portion of the chart when combined
          // with a bottom-aligned scaleMargins (configured in LightweightChart).
          if (wantSeparateYAxis) {
            try {
              const firstTime = points[0]?.time;
              const lastTime = points[points.length - 1]?.time ?? firstTime;
              // invisible helper line that anchors min/max of the price scale (0..100 for RSI/Stoch or explicit range)
              const helperSeriesKey = `${seriesKey}-scale-extents`;
              // Assume backend will provide range in future; default to 0..100 for now
              const lo = 0;
              const hi = 100;
              const helperData = [
                { time: firstTime, value: lo },
                { time: lastTime, value: hi },
              ];
              if (!seen.has(helperSeriesKey)) seen.add(helperSeriesKey);
              series.push({
                type: 'line',
                data: helperData as LineData<UTCTimestamp>[],
                name: '',
                color: 'rgba(0,0,0,0)',
                key: helperSeriesKey,
                lineWidth: 0,
                ...(priceScaleId ? { priceScaleId, priceScaleMargins: oscMargins } : {}),
              });
            } catch {
              // ignore any issues building the helper series
            }
          }
        }
      }
    }

    return series;
  }, [candleData, volumeData, symbol, showVolume, precomputedResults, indicatorInstances]);

  const handleMarkerClick = (markerId: string) => {
    if (!onTradeClick) return;
    
    // Extract trade ID from marker ID
    const isEntry = markerId.startsWith('entry-');
    const isExit = markerId.startsWith('exit-');
    
    if (isEntry || isExit) {
      const tradeId = markerId.split('-')[1];
      const trade = trades.find(t => t.id === tradeId);
      if (trade) {
        onTradeClick(trade);
      }
    }
  };

  const classNames = [styles.root, className].filter(Boolean).join(' ');

  if (rows.length === 0) {
    return (
      <div className={classNames}>
        <div className={styles.placeholder}>No data</div>
      </div>
    );
  }

  return (
    <div className={classNames}>
      <CoreChart
        series={allSeries}
        markers={tradeMarkers}
        onMarkerClick={handleMarkerClick}
        showVolume={showVolume}
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
}

// Debug hook: log when precomputedResults or instances change (helpful during dev)
// debug helper removed; use console.debug in useMemo for tracing

