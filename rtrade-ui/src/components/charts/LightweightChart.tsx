import React, { useEffect, useRef, useCallback, useMemo } from 'react';
import { createChart, ColorType } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, CandlestickData, HistogramData, LineData, Time } from 'lightweight-charts';

export interface CandleStickSeriesData {
  type: 'candlestick';
  data: CandlestickData[];
  name?: string;
  upColor?: string;
  downColor?: string;
}

export interface HistogramSeriesData {
  type: 'histogram';
  data: HistogramData[];
  name?: string;
  color?: string;
}

export interface LineSeriesData {
  type: 'line';
  data: LineData[];
  name?: string;
  color?: string;
  lineWidth?: number;
  lineStyle?: number; // 0 = solid, 1 = dotted, 2 = dashed
}

export interface MarkerData {
  time: Time;
  position: 'aboveBar' | 'belowBar' | 'inBar';
  color: string;
  shape: 'circle' | 'square' | 'arrowUp' | 'arrowDown';
  text?: string;
  size?: number;
  id?: string;
}

export type SeriesData = CandleStickSeriesData | HistogramSeriesData | LineSeriesData;

export interface LightweightChartProps {
  series: SeriesData[];
  markers?: MarkerData[];
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
  onMarkerClick?: (markerId: string) => void;
  backgroundColor?: string;
  textColor?: string;
  gridColor?: string;
  showVolume?: boolean;
}

const DEFAULT_COLORS = {
  backgroundColor: '#181818',
  textColor: '#eee',
  gridColor: '#333',
  upColor: '#26A69A',
  downColor: '#EF5350',
};

export default function LightweightChart({
  series,
  markers = [],
  width = 800,
  height = 400,
  className,
  style,
  onMarkerClick,
  backgroundColor = DEFAULT_COLORS.backgroundColor,
  textColor = DEFAULT_COLORS.textColor,
  gridColor = DEFAULT_COLORS.gridColor,
  showVolume = true,
}: LightweightChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRefs = useRef<Map<string, ISeriesApi<any>>>(new Map());

  // Chart options
  const chartOptions = useMemo(() => ({
    layout: {
      background: { type: ColorType.Solid, color: backgroundColor },
      textColor,
    },
    grid: {
      vertLines: { color: gridColor },
      horzLines: { color: gridColor },
    },
    width,
    height,
    timeScale: {
      timeVisible: true,
      secondsVisible: false,
    },
    rightPriceScale: {
      borderColor: gridColor,
    },
    crosshair: {
      mode: 1, // Normal crosshair mode
    },
  }), [width, height, backgroundColor, textColor, gridColor]);

  // Initialize chart
  useEffect(() => {
    if (!chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, chartOptions);
    chartRef.current = chart;

    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRefs.current.clear();
    };
  }, [chartOptions]);

  // Update series data
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    // Clear existing series
    seriesRefs.current.forEach(series => chart.removeSeries(series));
    seriesRefs.current.clear();

    // Add series
    let volumeSeriesAdded = false;
    
    series.forEach((seriesData, index) => {
      let seriesApi: ISeriesApi<any>;
      const seriesKey = `${seriesData.type}-${index}`;

      switch (seriesData.type) {
        case 'candlestick':
          seriesApi = chart.addCandlestickSeries({
            upColor: seriesData.upColor || DEFAULT_COLORS.upColor,
            downColor: seriesData.downColor || DEFAULT_COLORS.downColor,
            borderDownColor: seriesData.downColor || DEFAULT_COLORS.downColor,
            borderUpColor: seriesData.upColor || DEFAULT_COLORS.upColor,
            wickDownColor: seriesData.downColor || DEFAULT_COLORS.downColor,
            wickUpColor: seriesData.upColor || DEFAULT_COLORS.upColor,
          });
          seriesApi.setData(seriesData.data);
          break;

        case 'histogram':
          seriesApi = chart.addHistogramSeries({
            color: seriesData.color || '#26A69A',
            priceScaleId: showVolume && !volumeSeriesAdded ? 'volume' : '',
          });
          if (showVolume && !volumeSeriesAdded) {
            chart.priceScale('volume').applyOptions({
              scaleMargins: {
                top: 0.7,
                bottom: 0,
              },
            });
            volumeSeriesAdded = true;
          }
          seriesApi.setData(seriesData.data);
          break;

        case 'line':
          seriesApi = chart.addLineSeries({
            color: seriesData.color || '#2196F3',
            lineWidth: (seriesData.lineWidth || 2) as any,
            lineStyle: seriesData.lineStyle || 0,
          });
          seriesApi.setData(seriesData.data);
          break;

        default:
          return;
      }

      seriesRefs.current.set(seriesKey, seriesApi);
    });

    // Add markers to the first candlestick series
    if (markers.length > 0) {
      const candlestickSeries = Array.from(seriesRefs.current.entries())
        .find(([key]) => key.startsWith('candlestick-'));
      if (candlestickSeries) {
          // Ensure markers are ordered by time (lightweight-charts requires ascending times)
          const timeToNumber = (t: Time) => {
            if (typeof t === 'number') return t as number;
            if (typeof t === 'string') {
              // numeric string (unix seconds) or ISO date
              if (/^\d+$/.test(t)) return Number(t);
              const ms = Date.parse(t);
              return isNaN(ms) ? 0 : Math.floor(ms / 1000);
            }
            // business day object {year, month, day}
            if (t && typeof t === 'object' && 'year' in (t as any)) {
              const td = t as any;
              return Math.floor(Date.UTC(td.year, td.month - 1, td.day) / 1000);
            }
            return 0;
          };

          const sortedMarkers = [...markers].sort((a, b) => {
            return timeToNumber(a.time) - timeToNumber(b.time);
          });

          candlestickSeries[1].setMarkers(sortedMarkers);
      }
    }
    // Ensure the time scale fits the newly set data (remove empty left/right padding)
    try {
      chart.timeScale().fitContent();
    } catch (e) {
      // ignore if timeScale not available yet
    }
  }, [series, markers, showVolume]);

  // Handle marker clicks
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onMarkerClick) return;

    const handleClick = (param: any) => {
      if (param.time && param.point) {
        // Find markers at this time
        const clickedMarkers = markers.filter(marker => marker.time === param.time);
        if (clickedMarkers.length > 0 && clickedMarkers[0]?.id) {
          onMarkerClick(clickedMarkers[0].id);
        }
      }
    };

    chart.subscribeClick(handleClick);
    return () => chart.unsubscribeClick(handleClick);
  }, [markers, onMarkerClick]);

  // Handle resize
  const handleResize = useCallback(() => {
    if (chartRef.current && chartContainerRef.current) {
      const { width: containerWidth, height: containerHeight } = 
        chartContainerRef.current.getBoundingClientRect();
      chartRef.current.applyOptions({
        width: containerWidth,
        height: containerHeight,
      });
      // Re-fit content after resize so visible range stays tight to data
      try {
        chartRef.current.timeScale().fitContent();
      } catch (e) {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    window.addEventListener('resize', handleResize);
    // Initial resize to fit container
    setTimeout(handleResize, 0);
    return () => window.removeEventListener('resize', handleResize);
  }, [handleResize]);

  const containerStyle = useMemo(() => ({
    width: '100%',
    height: '100%',
    position: 'relative' as const,
    ...style,
  }), [style]);

  return (
    <div 
      ref={chartContainerRef} 
      className={className}
      style={containerStyle}
    />
  );
}
