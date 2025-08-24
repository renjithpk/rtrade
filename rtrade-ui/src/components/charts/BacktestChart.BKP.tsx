import Plot from "react-plotly.js";
import type { OHLCVRow, Trade, EquityPoint } from "../../features/market/types";
import styles from "./BacktestChart.module.css";
import logger from "../../lib/logger";
import { memo, useEffect, useMemo, useRef, useState } from "react";

export type BacktestChartProps = {
  rows: OHLCVRow[];
  symbol: string;
  trades?: Trade[];
  equitySeries?: EquityPoint[];
  showTrades?: boolean;
  showEquity?: boolean;
  onTradeClick?: (trade: Trade) => void;
  className?: string;
};

function BacktestChart({
  rows,
  symbol,
  trades = [],
  equitySeries = [],
  showTrades = true,
  showEquity = false,
  onTradeClick,
  className
}: BacktestChartProps) {
  const log = logger.ns("BacktestChart");
  log.debug("render", { rows: rows.length, trades: trades?.length ?? 0, equity: equitySeries?.length ?? 0, showTrades, showEquity });
  const containerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    } else {
      const id = window.setInterval(measure, 500);
      return () => window.clearInterval(id);
    }
  }, []);

  useEffect(() => {
    if (logger.isEnabled()) {
      log.info('container', { width: box.w, height: box.h, rows: rows.length });
    }
  }, [box.w, box.h, rows.length]);

  const series = useMemo(() => {
    return {
      x: rows.map(r => r.ts),
      o: rows.map(r => r.o),
      h: rows.map(r => r.h),
      l: rows.map(r => r.l),
      c: rows.map(r => r.c),
      v: rows.map(r => r.v),
    };
  }, [rows]);

  const candlestickTrace = rows.length ? {
    x: series.x,
    open: series.o,
    high: series.h,
    low: series.l,
    close: series.c,
    type: "candlestick",
    name: symbol,
    xaxis: "x",
    yaxis: "y",
    increasing: { line: { color: "#26A69A", width: 1.5 }, fillcolor: "#26A69A" },
    decreasing: { line: { color: "#EF5350", width: 1.5 }, fillcolor: "#EF5350" },
    hovertemplate: `<b>%{fullData.name}</b><br>` +
                   `Date: %{x}<br>` +
                   `Open: $%{open}<br>` +
                   `High: $%{high}<br>` +
                   `Low: $%{low}<br>` +
                   `Close: $%{close}<extra></extra>`
  } as unknown : null;

  const entryMarkers = showTrades && trades.length ? {
    x: trades.map(trade => trade.entryTs),
    y: trades.map(trade => trade.entryPrice),
    mode: "markers",
    type: "scatter",
    name: "Entries",
    marker: {
      symbol: trades.map(trade => trade.side === "long" ? "triangle-up" : "triangle-down"),
      size: 12,
      color: trades.map(trade => trade.side === "long" ? "#00C851" : "#FF4444"),
      line: { width: 2, color: "#fff" }
    },
    hovertemplate: `<b>Entry</b><br>` +
                   `Date: %{x}<br>` +
                   `Price: $%{y}<br>` +
                   `Side: %{customdata.side}<br>` +
                   `Size: %{customdata.size}<extra></extra>`,
    customdata: trades.map(trade => ({ side: trade.side, size: trade.size, id: trade.id }))
  } as unknown : null;

  const closedTrades = trades.filter(trade => trade.status === "closed" && trade.exitTs && trade.exitPrice);
  const exitMarkers = showTrades && closedTrades.length ? {
    x: closedTrades.map(trade => trade.exitTs!),
    y: closedTrades.map(trade => trade.exitPrice!),
    mode: "markers",
    type: "scatter",
    name: "Exits",
    marker: {
      symbol: closedTrades.map(trade => trade.side === "long" ? "triangle-down" : "triangle-up"),
      size: 12,
      color: closedTrades.map(trade => (trade.pnl || 0) > 0 ? "#00C851" : "#FF4444"),
      line: { width: 2, color: "#fff" }
    },
    hovertemplate: `<b>Exit</b><br>` +
                   `Date: %{x}<br>` +
                   `Price: $%{y}<br>` +
                   `PnL: $%{customdata.pnl}<extra></extra>`,
    customdata: closedTrades.map(trade => ({ pnl: trade.pnl, id: trade.id }))
  } as unknown : null;

  const tradeLines = showTrades && closedTrades.length ? closedTrades.map(trade => ({
    x: [trade.entryTs, trade.exitTs!],
    y: [trade.entryPrice, trade.exitPrice!],
    mode: "lines",
    type: "scatter",
    line: {
      color: (trade.pnl || 0) > 0 ? "#00C851" : "#FF4444",
      width: 2,
      dash: "dot"
    },
    showlegend: false,
    hoverinfo: "skip"
  } as unknown)) : [];

  const equityTrace = showEquity && equitySeries.length ? {
    x: equitySeries.map(point => point.ts),
    y: equitySeries.map(point => point.equity),
    type: "scatter",
    mode: "lines",
    name: "Equity",
    yaxis: "y2",
    line: { color: "#17A2B8", width: 3 },
    hovertemplate: `<b>Equity</b><br>` +
                   `Date: %{x}<br>` +
                   `Value: $%{y:,.0f}<extra></extra>`
  } as unknown : null;

  const volumeTrace = rows.length ? {
    x: series.x,
    y: series.v,
    type: "bar",
    name: "Volume",
    yaxis: "y3",
    marker: {
      color: series.c.map((c, idx) => (c >= series.o[idx] ? "rgba(0,200,81,0.5)" : "rgba(255,68,68,0.5)"))
    },
    hovertemplate: `<b>Volume</b><br>` +
                   `Date: %{x}<br>` +
                   `Vol: %{y:,}<extra></extra>`
  } as unknown : null;

  const allTraces = [
    candlestickTrace,
    entryMarkers,
    exitMarkers,
    ...tradeLines,
    equityTrace,
    volumeTrace
  ].filter(Boolean);

  const rootClass = [styles.root, className].filter(Boolean).join(" ");

  const handleClick = (event: any) => {
    if (!onTradeClick || !event.points?.[0]) return;
    const point = event.points[0];
    log.debug("click", point.data?.name);
    if (point.data.name === "Entries" && point.customdata?.id) {
      const trade = trades.find(t => t.id === point.customdata.id);
      if (trade) onTradeClick(trade);
    }
  };

  const debugStyle = logger.isEnabled() ? { outline: '2px dashed #8ab4f8', outlineOffset: 2, position: 'relative' } as const : undefined;
  return (
    <div ref={containerRef} className={rootClass} style={debugStyle}>
      {rows.length === 0 ? (
        <div className={styles.placeholder}>
          <div className={styles.placeholderContent}>
            <h3>Chart Placeholder</h3>
            <p>Select filters to load candles. Use Run to compute trades and equity overlays.</p>
            <div className={styles.mockChart}>
              <div className={styles.mockBars}>
                {[...Array(20)].map((_, i) => (
                  <div 
                    key={i} 
                    className={styles.mockBar}
                    style={{ 
                      height: `${30 + Math.random() * 40}%`,
                      backgroundColor: Math.random() > 0.5 ? '#00C851' : '#FF4444'
                    }}
                  />
                ))}
              </div>
              <div className={styles.mockInfo}>
                <span>📈 Candlestick Chart</span>
                <span>🎯 Trade Markers</span>
                <span>📊 Equity Curve</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <Plot
          data={allTraces}
          layout={{
            autosize: true,
            margin: { l: 50, r: 60, t: 10, b: 40 },
            plot_bgcolor: "#181818",
            paper_bgcolor: "#181818",
            font: { color: "#eee" },
            hovermode: "x unified",
            hoverlabel: { bgcolor: "#222", bordercolor: "#444" },
            uirevision: "backtest-chart",
            xaxis: {
              title: "Date",
              type: "date",
              rangeslider: { visible: false },
              gridcolor: "#333",
              linecolor: "#555",
              showspikes: true,
              spikemode: "across+toaxis",
              spikecolor: "#888",
              spikethickness: 1
            },
            yaxis: {
              title: "Price ($)",
              gridcolor: "#333",
              linecolor: "#555",
              anchor: "x",
              domain: volumeTrace ? [0.28, 1] : [0, 1]
            },
            yaxis2: showEquity ? {
              overlaying: "y",
              side: "right",
              showgrid: false,
              title: "Equity ($)",
              titlefont: { color: "#17A2B8" },
              tickfont: { color: "#17A2B8" }
            } : undefined,
            yaxis3: volumeTrace ? {
              domain: [0, 0.22],
              title: "Volume",
              fixedrange: true,
              gridcolor: "#333",
              linecolor: "#555",
              anchor: "x"
            } : undefined,
            legend: {
              bgcolor: "rgba(0,0,0,0.5)",
              bordercolor: "#333",
              borderwidth: 1
            }
          }}
          useResizeHandler
          style={{ width: "100%", height: "100%" }}
          config={{
            displayModeBar: true,
            modeBarButtonsToRemove: ['pan2d', 'lasso2d', 'select2d'],
            modeBarButtonsToAdd: ['hovercompare'],
            displaylogo: false,
            scrollZoom: false,
            doubleClick: 'reset'
          }}
          onClick={handleClick}
          onInitialized={(fig: any) => log.info('plot:initialized', { traces: fig?.data?.length ?? 0, hasVolume: !!fig?.layout?.yaxis3, width: fig?.layout?.width, height: fig?.layout?.height })}
          onUpdate={(fig: any) => log.info('plot:update', { traces: fig?.data?.length ?? 0, hasVolume: !!fig?.layout?.yaxis3, width: fig?.layout?.width, height: fig?.layout?.height })}
          onRelayout={(ev: any) => log.debug('plot:relayout', ev)}
          onRestyle={(ev: any) => log.debug('plot:restyle', ev)}
          onLegendClick={(ev: any) => log.debug('plot:legend', ev)}
          onLegendDoubleClick={(ev: any) => log.debug('plot:legend-dbl', ev)}
        />
      )}
      {logger.isEnabled() && (
        <div style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(0,0,0,0.6)', border: '1px solid #444', borderRadius: 4, padding: '2px 6px', fontSize: 11, color: '#8ab4f8' }}>
          {box.w}x{box.h} • traces: {allTraces.length}
        </div>
      )}
    </div>
  );
}

export default memo(BacktestChart);
