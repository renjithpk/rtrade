import Plot from "react-plotly.js";
import type { OHLCVRow } from "../../features/market/types";
import styles from "./VolumeChart.module.css";

export default function VolumeChart({ rows, name, className }: { rows: OHLCVRow[]; name: string; className?: string }) {
  const trace = rows.length
    ? [{ x: rows.map(b => b.ts), y: rows.map(b => b.v), type: "bar", name: `${name} Volume` } as unknown]
    : [];

  const rootClass = [styles.root, className].filter(Boolean).join(" ");

  return (
    <div className={rootClass}>
      <Plot
        data={trace}
        layout={{
          autosize: true,
          margin: { l: 40, r: 10, t: 10, b: 40 },
          xaxis: { title: "Date" },
          yaxis: { title: "Volume" },
        }}
        useResizeHandler
        style={{ width: "100%", height: "100%" }}
        config={{ displayModeBar: false }}
      />
    </div>
  );
}
