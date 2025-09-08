import LightweightChart from './LightweightChart';
import { useEffect, useMemo, useState } from 'react';
import type { OHLCVRow, Trade } from '../../features/market/types';
import styles from './BacktestChart.module.css';
import type { IndicatorInstance, IndicatorResult } from '../../lib/indicators.types';
import { computeIndicators } from '../../lib/indicators.registry';
import type { SeriesData, MarkerData } from './LightweightChart';

export type BackTestChartProps = {
  rows: OHLCVRow[];
  symbol: string;
  className?: string;
  // When false, remove the entire volume subplot (not just bars)
  showVolume?: boolean;
  // Trade overlays
  trades?: Trade[];
  showTrades?: boolean;
  onTradeClick?: (trade: Trade) => void;
  indicatorInstances?: IndicatorInstance[];
  onIndicatorsComputed?: (results: Record<string, IndicatorResult>) => void;
};

export default function BacktestChart({ 
  rows, 
  symbol, 
  className, 
  showVolume = true, 
  trades = [], 
  showTrades = true, 
  onTradeClick, 
  indicatorInstances, 
  onIndicatorsComputed 
}: BackTestChartProps) {
  // Convert OHLCV data to lightweight-charts format
  const candleData = useMemo(() => {
    return rows.map(row => ({
      time: Math.floor(new Date(row.ts).getTime() / 1000) as any,
      open: row.o,
      high: row.h,
      low: row.l,
      close: row.c,
    }));
  }, [rows]);

  // closedTrades will be inferred from trades when needed by markers

  const classNames = [styles.root, className].filter(Boolean).join(' ');

  // Indicator overlay lines
  const [indicatorSeries, setIndicatorSeries] = useState<SeriesData[]>([]);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const newSeries: SeriesData[] = [];
      if (rows.length && indicatorInstances && indicatorInstances.length > 0) {
        try {
          const results = await computeIndicators(rows, indicatorInstances);
          if (!cancelled) onIndicatorsComputed?.(results);
          
          const palette = ['#ffab00', '#42a5f5', '#f06292', '#81c784', '#ba68c8', '#26c6da'];
          let idx = 0;
          
          for (const key of Object.keys(results)) {
            const res = results[key]!;
            for (const line of res.lines) {
              const color = line.color || palette[idx++ % palette.length];
              const lineData = res.x.map((timestamp, i) => ({
                time: Math.floor(new Date(timestamp).getTime() / 1000) as any,
                value: line.y[i],
              })).filter(d => d.value !== null && d.value !== undefined);
              
              if (lineData.length > 0) {
                newSeries.push({
                  type: 'line',
                  data: lineData as any,
                  name: line.name,
                  color,
                  lineWidth: line.width ?? 2,
                  lineStyle: line.dash === 'dot' ? 1 : line.dash === 'dash' ? 2 : 0,
                });
              }
            }
          }
          if (!cancelled) setIndicatorSeries(newSeries);
        } catch (error) {
          console.error('Error computing indicators:', error);
          if (!cancelled) {
            onIndicatorsComputed?.({});
            setIndicatorSeries([]);
          }
        }
      } else {
        if (!cancelled) {
          onIndicatorsComputed?.({});
          setIndicatorSeries([]);
        }
      }
    };
    run();
    return () => { cancelled = true; };
  }, [rows, indicatorInstances, onIndicatorsComputed]);

  // Convert indicator series + main series into SeriesData
  const candleSeries: SeriesData = {
    type: 'candlestick',
    data: candleData,
    name: symbol,
    upColor: '#26A69A',
    downColor: '#EF5350',
  };

  const volumeSeries: SeriesData | null = showVolume && rows.length ? {
    type: 'histogram',
    data: rows.map(row => ({ time: Math.floor(new Date(row.ts).getTime() / 1000) as any, value: row.v, color: row.c >= row.o ? '#26A69A80' : '#EF535080' })),
    name: 'Volume',
    color: '#26A69A80',
  } : null;

  const allSeries = [candleSeries, volumeSeries, ...indicatorSeries].filter(Boolean) as SeriesData[];

  // Convert trades to markers
  const tradeMarkers = useMemo(() => {
    if (!showTrades || !trades.length) return [] as MarkerData[];
    
    const markers: MarkerData[] = [];
    
    // Entry markers
    trades.forEach(trade => {
      const entryTime = Math.floor(new Date(trade.entryTs).getTime() / 1000) as any;
      markers.push({
        time: entryTime,
        position: trade.side === 'long' ? 'belowBar' : 'aboveBar',
        color: trade.side === 'long' ? '#00C851' : '#FF4444',
        shape: trade.side === 'long' ? 'arrowUp' : 'arrowDown',
        text: 'E',
        size: 1,
        id: `entry-${trade.id}`,
      });
    });

    // Exit markers for closed trades
    trades.filter(t => t.status === 'closed' && t.exitTs && t.exitPrice).forEach(trade => {
      const exitTime = Math.floor(new Date(trade.exitTs!).getTime() / 1000) as any;
      const isProfit = (trade.pnl ?? 0) >= 0;
      markers.push({
        time: exitTime,
        position: trade.side === 'long' ? 'aboveBar' : 'belowBar',
        color: isProfit ? '#00C851' : '#FF4444',
        shape: trade.side === 'long' ? 'arrowDown' : 'arrowUp',
        text: 'X',
        size: 1,
        id: `exit-${trade.id}`,
      });
    });

    return markers;
  }, [trades, showTrades]);

  const handleMarkerClick = (markerId: string) => {
    if (!onTradeClick) return;
    
    const isEntry = markerId.startsWith('entry-');
    const isExit = markerId.startsWith('exit-');
    
    if (isEntry || isExit) {
      const tradeId = markerId.split('-')[1];
      const trade = trades.find(t => t.id === tradeId);
      if (trade) onTradeClick(trade);
    }
  };

  if (rows.length === 0) {
    return (
      <div className={classNames}>
        <div className={styles.placeholder}>No data</div>
      </div>
    );
  }

  return (
    <div className={classNames}>
      <LightweightChart
        series={allSeries}
        markers={tradeMarkers}
        onMarkerClick={handleMarkerClick}
        backgroundColor="#181818"
        textColor="#eee"
        gridColor="#333"
        showVolume={showVolume}
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
}
 
