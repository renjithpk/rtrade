import Plot from "react-plotly.js";
import type { OHLCVRow } from "../../features/market/types";

export default function VolumeChart({ rows, name }: { rows: OHLCVRow[]; name: string }) {
  const trace = rows.length
    ? [{ x: rows.map(b => b.ts), y: rows.map(b => b.v), type: "bar", name: `${name} Volume` } as any]
    : [];

  return (
    <Plot
      data={trace}
      layout={{
        autosize: true,
        margin: { l: 40, r: 10, t: 10, b: 40 },
        xaxis: { title: "Date" },
        yaxis: { title: "Volume" },
      }}
      useResizeHandler
      style={{ width: "100%", height: "200px" }}
      config={{ displayModeBar: false }}
    />
  );
}
