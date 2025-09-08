import LightweightChart from './LightweightChart';
import { useMemo } from 'react';
import type { EquityPoint } from '../../features/market/types';
import type { SeriesData } from './LightweightChart';

export default function EquityCurve({
  series,
  title = 'Equity Curve',
}: {
  series: EquityPoint[];
  title?: string;
}) {
  const chartSeries = useMemo(() => {
    if (!series?.length) return [];
    
    const lineData = series.map(p => ({
      time: Math.floor(new Date(p.ts).getTime() / 1000) as any,
      value: p.equity,
    }));

    const chartSeries: SeriesData[] = [{
      type: 'line',
      data: lineData,
      name: 'Equity',
      color: '#42A5F5',
      lineWidth: 2,
    }];

    return chartSeries;
  }, [series]);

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
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      {title && (
        <div style={{
          position: 'absolute',
          top: 8,
          left: 8,
          zIndex: 1,
          color: '#ccc',
          fontSize: 12,
          fontWeight: 500,
        }}>
          {title}
        </div>
      )}
      <LightweightChart
        series={chartSeries}
        backgroundColor="#181818"
        textColor="#eee"
        gridColor="#333"
        showVolume={false}
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
}
