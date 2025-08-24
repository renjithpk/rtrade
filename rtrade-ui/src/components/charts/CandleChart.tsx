import Plot from "react-plotly.js";
import type { OHLCVRow } from "../../features/market/types";
import styles from "./CandleChart.module.css";

export type CandleChartProps = {
  rows: OHLCVRow[];
  name: string;

  // New optional props for interactions/overlays:
  onBrush?: (t0ISO: string, t1ISO: string) => void;
  enableZoomPan?: boolean;
  sessionBreaks?: string[];

  className?: string;
};

export default function CandleChart({
  rows,
  name,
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

  return (
    <div className={rootClass}>
      <Plot
        data={[...trace, ...adjLine]}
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
