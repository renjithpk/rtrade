import LazyPlot from "./LazyPlot";
import type { OHLCVRow } from "../../features/market/types";
import styles from "./CandleChart.module.css";
import { computeIndicator } from "../../lib/indicators";
import type { IndicatorKind } from "../../lib/indicators";
import type { IndicatorInstance } from "../../lib/indicators.types";
import { computeIndicators } from "../../lib/indicators.registry";
import { useEffect, useState } from "react";

export type CandleChartProps = {
  rows: OHLCVRow[];
  name: string;
  indicator?: IndicatorKind;
  indicatorInstances?: IndicatorInstance[];

  // New optional props for interactions/overlays:
  onBrush?: (t0ISO: string, t1ISO: string) => void;
  enableZoomPan?: boolean;
  sessionBreaks?: string[];

  className?: string;
};

export default function CandleChart({
  rows,
  name,
  indicator = "none",
  indicatorInstances,
  onBrush: _onBrush,          // optional, may be unused initially
  enableZoomPan: _enableZoomPan,    // optional
  sessionBreaks: _sessionBreaks,    // optional
  className
}: CandleChartProps) {
  // reference unused props to satisfy lint until they're used
  void _onBrush;
  void _enableZoomPan;
  void _sessionBreaks;
  const trace = rows.length
    ? [{
        x: rows.map(b => b.ts),
        open: rows.map(b => b.o),
        high: rows.map(b => b.h),
        low: rows.map(b => b.l),
        close: rows.map(b => b.c),
        type: "candlestick",
        name,
      } as unknown]
    : [];

  const adjLine = rows.length
    ? [{
        x: rows.map(b => b.ts),
        y: rows.map(b => b.ac),
        type: "scatter",
        mode: "lines",
        name: "Adj Close",
        yaxis: "y2",
      } as unknown]
    : [];

  const rootClass = [styles.root, className].filter(Boolean).join(" ");

  const [overlayTraces, setOverlayTraces] = useState<any[]>([]);

  // Compute indicator overlay lines: prefer provider-based multi-instances when present
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const traces: any[] = [];
      if (rows.length && indicatorInstances && indicatorInstances.length > 0) {
        try {
          const results = await computeIndicators(rows, indicatorInstances);
          const palette = ["#ffab00", "#42a5f5", "#f06292", "#81c784", "#ba68c8", "#26c6da"];
          let idx = 0;
          for (const key of Object.keys(results)) {
            const res = results[key]!;
            for (const line of res.lines) {
              const color = line.color || palette[idx++ % palette.length];
              traces.push({
                x: res.x,
                y: line.y,
                type: "scatter",
                mode: "lines",
                name: line.name,
                line: { color, dash: line.dash, width: line.width ?? 2 },
                yaxis: res.yAxis === "price" ? "y" : "y", // future: support separate axes
                hovertemplate: `<b>${line.name}</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
              } as any);
            }
          }
          if (!cancelled) setOverlayTraces(traces);
          return;
        } catch {
          // fall back to legacy below
        }
      }
      // Legacy single-select fallback
      const overlay = computeIndicator(rows, indicator);
      for (const line of overlay.lines) {
        traces.push({
          x: overlay.x,
          y: line.y,
          type: "scatter",
          mode: "lines",
          name: line.name,
          line: { color: line.color, dash: line.dash, width: line.width ?? 2 },
          yaxis: "y",
          hovertemplate: `<b>${line.name}</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
        } as any);
      }
      if (!cancelled) setOverlayTraces(traces);
    };
    run();
    return () => { cancelled = true; };
  }, [rows, indicator, indicatorInstances]);

  return (
    <div className={rootClass}>
  <LazyPlot
        data={[...trace, ...adjLine, ...overlayTraces]}
        layout={{
          autosize: true,
          margin: { l: 40, r: 10, t: 20, b: 40 },
          xaxis: { title: "Date", rangeslider: { visible: false } },
          yaxis: { title: "Price" },
          yaxis2: { overlaying: "y", side: "right", showgrid: false, title: "Adj Close" },
        }}
        useResizeHandler
        style={{ width: "100%", height: "100%" }}
        config={{ displayModeBar: false }}
      />
    </div>
  );
}
