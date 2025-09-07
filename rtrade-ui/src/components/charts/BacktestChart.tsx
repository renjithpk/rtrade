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
  precomputedResults?: Record<string, IndicatorResult>;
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
  onIndicatorsComputed,
  precomputedResults
}: BackTestChartProps) {
  // Convert OHLCV data to lightweight-charts format
  const candleData = useMemo(() => {
    return rows.map(row => ({
      time: Math.floor(new Date(row.ts).getTime() / 1000) as any, // Convert to timestamp
      open: row.o,
      high: row.h,
      low: row.l,
      close: row.c,
    }));
  }, [rows]);

  // Convert volume data
  const volumeData = useMemo(() => {
    if (!showVolume) return [];
    return rows.map(row => ({
      time: Math.floor(new Date(row.ts).getTime() / 1000) as any,
      value: row.v,
      color: row.c >= row.o ? '#26A69A80' : '#EF535080', // Semi-transparent
    }));
  }, [rows, showVolume]);

  // Convert trades to markers
  const tradeMarkers = useMemo(() => {
    if (!showTrades || !trades.length) return [];
    
    const markers: MarkerData[] = [];
    
    // Entry markers - more prominent and descriptive
    trades.forEach(trade => {
      const entryTime = Math.floor(new Date(trade.entryTs).getTime() / 1000) as any;
      markers.push({
        time: entryTime,
        position: trade.side === 'long' ? 'belowBar' : 'aboveBar',
        color: trade.side === 'long' ? '#4CAF50' : '#FF5722', // More vibrant colors
        shape: 'circle', // Use circles for entries
        text: trade.side === 'long' ? 'BUY' : 'SELL', // Descriptive text
        size: 2, // Larger size for better visibility
        id: `entry-${trade.id}`,
      });
    });

    // Exit markers for closed trades - distinct from entries
    trades.filter(t => t.status === 'closed' && t.exitTs && t.exitPrice).forEach(trade => {
      const exitTime = Math.floor(new Date(trade.exitTs!).getTime() / 1000) as any;
      const isProfit = (trade.pnl ?? 0) >= 0;
      markers.push({
        time: exitTime,
        position: trade.side === 'long' ? 'aboveBar' : 'belowBar',
        color: isProfit ? '#4CAF50' : '#F44336', // Green for profit, red for loss
        shape: 'square', // Use squares for exits to distinguish from entries
        text: 'EXIT', // Clear exit label
        size: 2, // Larger size for better visibility
        id: `exit-${trade.id}`,
      });
    });

    return markers;
  }, [trades, showTrades]);

  // Indicator overlay lines
  const [indicatorSeries, setIndicatorSeries] = useState<SeriesData[]>([]);
  // Series derived from server-computed/precomputed results
  const precomputedSeries = useMemo(() => {
    const series: SeriesData[] = [];
      if (precomputedResults) {
      const palette = ['#ffab00', '#42a5f5', '#f06292', '#81c784', '#ba68c8', '#26c6da'];
      let idx = 0;
        for (const key of Object.keys(precomputedResults)) {
          const res = precomputedResults[key]!;
          for (const line of res.lines) {
            const color = line.color || palette[idx++ % palette.length];
            const lineData = res.x.map((timestamp: string, i: number) => ({
              time: Math.floor(new Date(timestamp).getTime() / 1000) as any,
              value: line.y[i],
            })).filter((d: { time: number; value: number | null | undefined }) => d.value !== null && d.value !== undefined);

            if (lineData.length > 0) {
              series.push({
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
    }
    return series;
  }, [precomputedResults]);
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

  // Combine all series
  const allSeries = useMemo(() => {
    const series: SeriesData[] = [];
    
    // Main candlestick series
    if (candleData.length > 0) {
      series.push({
        type: 'candlestick',
        data: candleData,
        name: symbol,
        upColor: '#26A69A',
        downColor: '#EF5350',
      });
    }

    // Volume series
    if (showVolume && volumeData.length > 0) {
      series.push({
        type: 'histogram',
        data: volumeData,
        name: 'Volume',
        color: '#26A69A80',
      });
    }

  // Precomputed indicator series (from backend) first
  series.push(...precomputedSeries);
  // Client-computed indicator series (from indicatorInstances)
  series.push(...indicatorSeries);

    return series;
  }, [candleData, volumeData, indicatorSeries, symbol, showVolume]);

  const handleMarkerClick = (markerId: string) => {
    if (!onTradeClick) return;
    
    // Extract trade ID from marker ID
    const isEntry = markerId.startsWith('entry-');
    const isExit = markerId.startsWith('exit-');
    
    if (isEntry || isExit) {
      const tradeId = markerId.split('-')[1];
      const trade = trades.find(t => t.id === tradeId);
      if (trade) {
        onTradeClick(trade);
      }
    }
  };

  const classNames = [styles.root, className].filter(Boolean).join(' ');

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

