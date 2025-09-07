import LazyPlot from './LazyPlot';
import { useEffect, useMemo, useState } from 'react';
import type { Interval, MarketMeta, OHLCVRow, Trade } from '../../features/market/types';
import styles from './BacktestChart.module.css';
import type { IndicatorInstance, IndicatorResult } from '../../lib/indicators.types';
import { computeIndicators } from '../../lib/indicators.registry';

export type BackTestChartProps = {
  rows: OHLCVRow[];
  symbol: string;
  interval?: Interval;
  marketMeta?: MarketMeta;
  hideOffSession?: boolean;
  className?: string;
  // When false, remove the entire volume subplot (not just bars)
  showVolume?: boolean;
  // Trade overlays
  trades?: Trade[];
  showTrades?: boolean;
  onTradeClick?: (trade: Trade) => void;
  indicatorInstances?: IndicatorInstance[];
  onIndicatorsComputed?: (results: Record<string, IndicatorResult>) => void;
};

export default function BacktestChart({ rows, symbol, interval, marketMeta, hideOffSession = true, className, showVolume = true, trades = [], showTrades = true, onTradeClick, indicatorInstances, onIndicatorsComputed }: BackTestChartProps) {
  // Build data arrays once when rows change to avoid repeated map calls
  const series = useMemo(() => {
    const len = rows.length;
    const x = new Array(len);
    const o = new Array(len);
    const h = new Array(len);
    const l = new Array(len);
    const c = new Array(len);
    const v = new Array(len);
    for (let i = 0; i < len; i++) {
      const r = rows[i]!;
      x[i] = r.ts; o[i] = r.o; h[i] = r.h; l[i] = r.l; c[i] = r.c; v[i] = r.v;
    }
    return { x, o, h, l, c, v };
  }, [rows]);

  const candleTrace = rows.length ? {
    x: series.x, open: series.o, high: series.h, low: series.l, close: series.c,
    type: 'candlestick', name: symbol,
    increasing: { line: { color: '#26A69A' } },
    decreasing: { line: { color: '#EF5350' } },
    hovertemplate: `<b>${symbol}</b><br>`+
      `Date: %{x}<br>`+
      `O: %{open}<br>`+
      `H: %{high}<br>`+
      `L: %{low}<br>`+
      `C: %{close}<extra></extra>`
  } as any : null;

  const volumeTrace = (rows.length && showVolume) ? {
    x: series.x,
    y: series.v,
    type: 'bar',
    name: 'Volume',
    yaxis: 'y2',
    marker: {
      color: series.c.map((close, i) => close >= series.o[i] ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)')
    },
    hovertemplate: `<b>Volume</b><br>Date: %{x}<br>Vol: %{y:,}<extra></extra>`
  } as any : null;

  // Trades: entries, exits, and connecting lines (on price axis 'y')
  const entryMarkers = (showTrades && trades.length) ? {
    x: trades.map(t => t.entryTs),
    y: trades.map(t => t.entryPrice),
    mode: 'markers',
    type: 'scatter',
    name: 'Entries',
    yaxis: 'y',
    marker: {
      symbol: trades.map(t => t.side === 'long' ? 'triangle-up' : 'triangle-down'),
      size: 10,
      color: trades.map(t => t.side === 'long' ? '#00C851' : '#FF4444'),
      line: { width: 1.5, color: '#111' }
    },
    customdata: trades.map(t => ({ id: t.id })),
  hovertemplate: `<b>Entry</b><br>Date: %{x}<br>Price: %{y}<extra></extra>`
  } as any : null;

  const closedTrades = useMemo(() => trades.filter(t => t.status === 'closed' && t.exitTs && t.exitPrice), [trades]);
  const exitMarkers = (showTrades && closedTrades.length) ? {
    x: closedTrades.map(t => t.exitTs as string),
    y: closedTrades.map(t => t.exitPrice as number),
    mode: 'markers',
    type: 'scatter',
    name: 'Exits',
    yaxis: 'y',
    marker: {
      symbol: closedTrades.map(t => t.side === 'long' ? 'triangle-down' : 'triangle-up'),
      size: 10,
      color: closedTrades.map(t => (t.pnl ?? 0) >= 0 ? '#00C851' : '#FF4444'),
      line: { width: 1.5, color: '#111' }
    },
  hovertemplate: `<b>Exit</b><br>Date: %{x}<br>Price: %{y}<extra></extra>`
  } as any : null;

  const tradeLines = (showTrades && closedTrades.length) ? closedTrades.map(t => ({
    x: [t.entryTs, t.exitTs!],
    y: [t.entryPrice, t.exitPrice!],
    mode: 'lines',
    type: 'scatter',
    yaxis: 'y',
    line: { color: (t.pnl ?? 0) >= 0 ? '#00C851' : '#FF4444', width: 1.5, dash: 'dot' },
    showlegend: false,
    hoverinfo: 'skip'
  })) : [];

  const classNames = [styles.root, className].filter(Boolean).join(' ');

  // Intraday session filtering via Plotly rangebreaks (only when interval is intraday)
  const rangebreaks = useMemo(() => {
    const intraday = interval ? /m$|h$/.test(interval) : false;
    if (!hideOffSession || !intraday || !marketMeta) return [] as any[];
    const breaks: any[] = [];
    // Off-hours: hide from session end to next session start
    const toHourDecimal = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number); return h + (m || 0) / 60;
    };
    const startStr = marketMeta.sessionLocal?.start;
    const endStr = marketMeta.sessionLocal?.end;
    if (startStr && endStr) {
      const start = toHourDecimal(startStr);
      const end = toHourDecimal(endStr);
      breaks.push({ pattern: 'hour', bounds: [end, start] });
    }
    // Closed weekdays vs trading weekdays
    const weekdays = marketMeta.tradingWeekdays ?? [1,2,3,4,5];
    const isMonFri = weekdays.length === 5 && weekdays.every((d, i) => d === i + 1);
    if (isMonFri) {
      // Fast path: hide Sat..Mon-open
      breaks.push({ pattern: 'day of week', bounds: [6, 1] });
    } else {
      const all = [1,2,3,4,5,6,7];
      const closed = all.filter(d => !weekdays.includes(d));
      // Hide each closed weekday d as a span [d, nextDay]
      for (const d of closed) {
        const next = d === 7 ? 1 : (d + 1);
        breaks.push({ pattern: 'day of week', bounds: [d, next] });
      }
    }
    const values = [...(marketMeta.holidays ?? []), ...(marketMeta.nonTradingDates ?? [])];
    if (values.length) breaks.push({ values });
    return breaks;
  }, [hideOffSession, interval, marketMeta?.sessionLocal?.start, marketMeta?.sessionLocal?.end, marketMeta?.tradingWeekdays, marketMeta?.holidays, marketMeta?.nonTradingDates]);

  // Indicator overlay lines computed from close prices
  const [overlayTraces, setOverlayTraces] = useState<any[]>([]);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const traces: any[] = [];
  if (rows.length && indicatorInstances && indicatorInstances.length > 0) {
        try {
          const results = await computeIndicators(rows, indicatorInstances);
          if (!cancelled) onIndicatorsComputed?.(results);
          const palette = ['#ffab00', '#42a5f5', '#f06292', '#81c784', '#ba68c8', '#26c6da'];
          let idx = 0;
          for (const key of Object.keys(results)) {
            const res = results[key]!;
            for (const line of res.lines) {
              const color = line.color || palette[idx++ % palette.length];
              traces.push({
                x: res.x,
                y: line.y,
                type: 'scatter',
                mode: 'lines',
                name: line.name,
                yaxis: 'y',
                line: { color, dash: line.dash, width: line.width ?? 2 },
                hovertemplate: `<b>${line.name}</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
              } as any);
            }
          }
          if (!cancelled) setOverlayTraces(traces);
          return;
        } catch {}
      } else {
        if (!cancelled) onIndicatorsComputed?.({});
      }
      if (!cancelled) setOverlayTraces(traces);
    };
    run();
    return () => { cancelled = true; };
  }, [rows, indicatorInstances]);

  return (
    <div className={classNames}>
      {rows.length === 0 ? (
        <div className={styles.placeholder}>No data</div>
      ) : (
  <LazyPlot
          data={[candleTrace, volumeTrace, entryMarkers, exitMarkers, ...tradeLines, ...overlayTraces].filter(Boolean)}
          layout={{
            autosize: true,
            // Leave extra space at the top so the modebar (zoom/screenshot) doesn't cover the plot
            margin: { l: 40, r: 20, t: 48, b: 30, pad: 4 },
            plot_bgcolor: '#181818',
            paper_bgcolor: '#181818',
            font: { color: '#eee' },
            xaxis: { type: 'date', rangeslider: { visible: false }, gridcolor: '#333', linecolor: '#555', rangebreaks },
            // Price panel (top)
            yaxis: { gridcolor: '#333', linecolor: '#555', domain: (showVolume && rows.length) ? [0.28, 1] : [0, 1] },
            // Volume panel (bottom)
            yaxis2: (showVolume && rows.length)
              ? { domain: [0, 0.22], fixedrange: true, gridcolor: '#333', linecolor: '#555' }
              : { visible: false, domain: [0, 0], showgrid: false, zeroline: false, showticklabels: false } as any,
            hovermode: 'x',
            // Tie uirevision to showVolume so axis re-computes when toggled
            uirevision: `bt-candle-volume-${showVolume ? 'on' : 'off'}`
          }}
          useResizeHandler
          style={{ width: '100%', height: '100%' }}
          // Force a refresh when showVolume toggles to drop any stale axis
          revision={showVolume ? 1 : 0}
          onClick={(ev: any) => {
            if (!onTradeClick || !ev?.points?.length) return;
            const p = ev.points[0];
            if (p?.data?.name === 'Entries' && p?.customdata?.id) {
              const trade = trades.find(t => t.id === p.customdata.id);
              if (trade) onTradeClick(trade);
            }
          }}
          config={{ displayModeBar: true, displaylogo: false }}
        />
      )}
    </div>
  );
}
 
