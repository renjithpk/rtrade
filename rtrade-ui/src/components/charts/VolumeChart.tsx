import CoreChart from './CoreChart';
import type { OHLCVRow } from '../../features/market/types';
import styles from "./VolumeChart.module.css";
import type { SeriesData } from './CoreChart';
import { useMemo } from 'react';
import { getVolumeColor } from '../../lib/colors';
import type { UTCTimestamp } from 'lightweight-charts';

export default function VolumeChart({ rows, name, className }: { rows: OHLCVRow[]; name: string; className?: string }) {
  const series = useMemo(() => {
    if (!rows?.length) return [] as SeriesData[];
    return [{
      type: 'histogram',
      data: rows.map(r => ({ time: Math.floor(new Date(r.ts).getTime() / 1000) as UTCTimestamp, value: r.v, color: getVolumeColor(r.c >= r.o) })),
      name: `${name} Volume`,
      color: '#26A69A80',
    }] as SeriesData[];
  }, [rows, name]);

  const rootClass = [styles.root, className].filter(Boolean).join(' ');

  return (
    <div className={rootClass}>
      <CoreChart series={series} showVolume={false} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
