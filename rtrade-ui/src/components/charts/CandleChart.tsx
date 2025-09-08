import LightweightChart from './LightweightChart';
import type { OHLCVRow } from "../../features/market/types";
import styles from "./CandleChart.module.css";
import type { IndicatorInstance } from "../../lib/indicators.types";
import { computeIndicators } from "../../lib/indicators.registry";
import { useEffect, useState } from "react";
import type { SeriesData } from './LightweightChart';

export type CandleChartProps = {
  rows: OHLCVRow[];
  name: string;
  indicatorInstances?: IndicatorInstance[];

  // Future interaction features:
  onBrush?: (t0ISO: string, t1ISO: string) => void;
  enableZoomPan?: boolean;

  className?: string;
};

export default function CandleChart({
  rows,
  name,
  indicatorInstances,
  onBrush: _onBrush,
  enableZoomPan: _enableZoomPan,
  className
}: CandleChartProps) {
  // Reference unused props to satisfy lint
  void _onBrush;
  void _enableZoomPan;
  const mainSeries: SeriesData[] = rows.length ? [{
    type: 'candlestick',
    data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as any, open: r.o, high: r.h, low: r.l, close: r.c })),
    name,
  }] : [];

  const adjSeries: SeriesData[] = rows.length ? [{
    type: 'line',
    data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as any, value: r.ac })),
    name: 'Adj Close',
    color: '#888',
  }] : [];

  const rootClass = [styles.root, className].filter(Boolean).join(" ");

  const [overlaySeries, setOverlaySeries] = useState<SeriesData[]>([]);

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
          if (!cancelled) setOverlaySeries(traces as any);
          return;
        } catch {}
      }
  if (!cancelled) setOverlaySeries(traces as any);
    };
    run();
    return () => { cancelled = true; };
  }, [rows, indicatorInstances]);

  const allSeries = [...mainSeries, ...adjSeries, ...overlaySeries];

  return (
    <div className={rootClass}>
      <LightweightChart series={allSeries} showVolume={false} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
