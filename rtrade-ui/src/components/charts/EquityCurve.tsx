import LazyPlot from './LazyPlot';
import { useMemo } from 'react';
import type { EquityPoint } from '../../features/market/types';

export default function EquityCurve({
  series,
  title = 'Equity Curve',
}: {
  series: EquityPoint[];
  title?: string;
}) {
  const data = useMemo(() => ({
    x: series.map(p => p.ts),
    y: series.map(p => p.equity),
  }), [series]);

  if (!series?.length) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#888', fontSize: 12, background: 'var(--chart-bg)'
      }}>
        No equity data
      </div>
    );
  }

  return (
  <LazyPlot
      data={[{
        x: data.x,
        y: data.y,
        type: 'scatter',
        mode: 'lines',
        name: 'Equity',
        line: { color: '#42A5F5', width: 2 },
        hovertemplate: `<b>Equity</b><br>Date: %{x}<br>Value: %{y:.2f}<extra></extra>`
      } as any]}
      layout={{
        autosize: true,
        margin: { l: 40, r: 20, t: 20, b: 24, pad: 2 },
        plot_bgcolor: '#181818',
        paper_bgcolor: '#181818',
        font: { color: '#eee' },
        xaxis: { type: 'date', gridcolor: '#333', linecolor: '#555' },
        yaxis: { gridcolor: '#333', linecolor: '#555', tickformat: ',.0f' },
        hovermode: 'x',
        showlegend: false,
        title: { text: title, x: 0, xanchor: 'left', font: { size: 12, color: '#ccc' } },
        uirevision: 'equity-curve'
      }}
      useResizeHandler
      style={{ width: '100%', height: '100%' }}
      config={{ displayModeBar: true, displaylogo: false }}
    />
  );
}
