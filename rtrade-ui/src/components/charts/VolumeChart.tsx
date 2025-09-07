import LightweightChart from './LightweightChart';
import type { OHLCVRow } from '../../features/market/types';
import styles from "./VolumeChart.module.css";
import type { SeriesData } from './LightweightChart';
import { useMemo } from 'react';

export default function VolumeChart({ rows, name, className }: { rows: OHLCVRow[]; name: string; className?: string }) {
  const series = useMemo(() => {
    if (!rows?.length) return [] as SeriesData[];
    return [{
      type: 'histogram',
      data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as any, value: r.v, color: r.c >= r.o ? '#26A69A80' : '#EF535080' })),
      name: `${name} Volume`,
      color: '#26A69A80',
    }] as SeriesData[];
  }, [rows, name]);

  const rootClass = [styles.root, className].filter(Boolean).join(' ');

  return (
    <div className={rootClass}>
      <LightweightChart series={series} showVolume={false} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
