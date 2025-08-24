import CoreChart from './CoreChart';
import type { OHLCVRow } from "../../features/market/types";
import styles from "./CandleChart.module.css";
import type { IndicatorInstance } from "../../features/indicators/types";
import { computeIndicators } from "../../features/indicators/api";
import { useEffect, useState } from "react";
import type { SeriesData } from './CoreChart';
import type { UTCTimestamp } from 'lightweight-charts';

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
    data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as UTCTimestamp, open: r.o, high: r.h, low: r.l, close: r.c })),
    name,
  }] : [];

  const adjSeries: SeriesData[] = rows.length ? [{
    type: 'line',
    data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as UTCTimestamp, value: r.ac })),
    name: 'Adj Close',
    color: '#888',
  }] : [];

  const rootClass = [styles.root, className].filter(Boolean).join(" ");

  const [overlaySeries, setOverlaySeries] = useState<SeriesData[]>([]);

  // Compute indicator overlay lines: prefer provider-based multi-instances when present
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const traces: Record<string, unknown>[] = [];
  if (rows.length && indicatorInstances && indicatorInstances.length > 0) {
        try {
          const results = await computeIndicators(rows, indicatorInstances);
          for (const key of Object.keys(results)) {
            const res = results[key]!;
            for (const line of res.lines) {
              traces.push({
                x: res.x,
                y: line.y,
                type: "scatter",
                mode: "lines",
                name: line.name,
                line: { color: "#FFFF00", dash: line.dash, width: line.width ?? 2 },
                yaxis: res.yAxis === "price" ? "y" : "y", // future: support separate axes
                hovertemplate: `<b>${line.name}</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
              });
            }
          }
          if (!cancelled) setOverlaySeries(traces as unknown as SeriesData[]);
          return;
        } catch {
          // Ignore compute errors, continue with empty traces
        }
      }
  if (!cancelled) setOverlaySeries(traces as unknown as SeriesData[]);
    };
    run();
    return () => { cancelled = true; };
  }, [rows, indicatorInstances]);

  const allSeries = [...mainSeries, ...adjSeries, ...overlaySeries];

  return (
    <div className={rootClass}>
      <CoreChart series={allSeries} showVolume={false} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
