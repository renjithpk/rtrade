import React, { useEffect, useRef, useCallback, useMemo } from 'react';
import { createChart, ColorType } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, CandlestickData, HistogramData, LineData, Time, DeepPartial, PriceScaleOptions, LineWidth, SeriesMarker, MouseEventParams, SeriesOptionsMap } from 'lightweight-charts';
import logger from '../../lib/logger';

export interface CandleStickSeriesData {
  type: 'candlestick';
  data: CandlestickData[];
  name?: string;
  upColor?: string;
  downColor?: string;
  // Optional stable key provided by caller for consistent identity across updates
  key?: string;
}

export interface HistogramSeriesData {
  type: 'histogram';
  data: HistogramData[];
  name?: string;
  color?: string;
  // Optional price scale id to render this series against a named right-side price scale
  priceScaleId?: string;
  // Optional margins to bias the price scale's vertical placement (0..1)
  priceScaleMargins?: { top: number; bottom: number };
  // Optional stable key provided by caller for consistent identity across updates
  key?: string;
}

export interface LineSeriesData {
  type: 'line';
  data: LineData[];
  name?: string;
  color?: string;
  lineWidth?: number;
  lineStyle?: number; // 0 = solid, 1 = dotted, 2 = dashed
  // Optional price scale id to render this series against a named right-side price scale
  priceScaleId?: string;
  // Optional margins to bias the price scale's vertical placement (0..1)
  priceScaleMargins?: { top: number; bottom: number };
  // Optional stable key provided by caller for consistent identity across updates
  key?: string;
}

export interface MarkerData {
  time: Time;
  position: 'aboveBar' | 'belowBar' | 'inBar';
  color: string;
  // Extend supported shapes: keep legacy circle/square, arrows for entries,
  // and triangles for exits so visual language separates entry/exit.
  shape: 'circle' | 'square' | 'arrowUp' | 'arrowDown' | 'triangleUp' | 'triangleDown';
  text?: string;
  size?: number;
  id?: string;
  meta?: unknown;
}

export type SeriesData = CandleStickSeriesData | HistogramSeriesData | LineSeriesData;

export interface CoreChartProps {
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
  backgroundColor: '#FAFBFD', // very light neutral background
  textColor: '#222', // dark text for contrast
  gridColor: '#E6E9EE', // subtle grid lines
  upColor: '#2E7D32', // green (darker)
  downColor: '#C62828', // red (darker)
};

export default function CoreChart({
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
}: CoreChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
    const seriesRefs = useRef<Map<string, ISeriesApi<keyof SeriesOptionsMap>>>(new Map());
  const log = useMemo(() => logger.ns('CoreChart'), []);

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
    let wantsVolumeScale = false;
    
    series.forEach((seriesData, index) => {
      let seriesApi: ISeriesApi<keyof SeriesOptionsMap>;
      // Prefer a stable key supplied by the caller (seriesData.key) so series identity
      // persists across renders. Fall back to type-index when absent.
      const seriesKey = seriesData.key ?? `${seriesData.type}-${index}`;
      log.debug("adding series key", seriesKey, "type", seriesData.type, "name", seriesData.name);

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
            priceScaleId: seriesData.priceScaleId ? seriesData.priceScaleId : (showVolume && !volumeSeriesAdded ? 'volume' : ''),
          });
          if (showVolume && !volumeSeriesAdded) {
            chart.priceScale('volume').applyOptions({
              scaleMargins: {
                top: 0.8,
                bottom: 0.05,
              },
            });
            volumeSeriesAdded = true;
            wantsVolumeScale = true;
          }
          seriesApi.setData(seriesData.data);
          break;

        case 'line': {
          // If caller requested a named price scale, ensure it exists and apply sane defaults
          const requestedScaleId = seriesData.priceScaleId;
          const requestedMargins = seriesData.priceScaleMargins;
          if (requestedScaleId) {
            const applyOpts = {
              visible: true,
              borderColor: gridColor,
              scaleMargins: requestedMargins ?? { top: 0.1, bottom: 0.1 },
            };
            try {
              // Ensure the named price scale exists and apply the provided margins
              chart.priceScale(requestedScaleId).applyOptions(applyOpts as DeepPartial<PriceScaleOptions>);
            } catch {
              // ignore creation/apply failures
              try {
                chart.priceScale(requestedScaleId).applyOptions(applyOpts);
              } catch {
                /* swallow */
              }
            }
          }

          seriesApi = chart.addLineSeries({
            color: seriesData.color || '#2196F3',
            lineWidth: (seriesData.lineWidth || 2) as LineWidth,
            lineStyle: seriesData.lineStyle || 0,
            priceScaleId: requestedScaleId,
          });
          seriesApi.setData(seriesData.data);
          break;
        }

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
            const td = t as { year: number; month: number; day: number };
            return Math.floor(Date.UTC(td.year, td.month - 1, td.day) / 1000);
          };

          const sortedMarkers = [...markers].sort((a, b) => {
            return timeToNumber(a.time) - timeToNumber(b.time);
          });

          // Map triangle shapes to arrows with triangle unicode as text
          const normalizeForLW = (m: MarkerData) => {
            const timeNum = timeToNumber(m.time);
            let shape = m.shape;
            let text = m.text;

            if (m.shape === 'triangleUp') {
              shape = 'arrowUp';
              text = text ?? '▲';
            } else if (m.shape === 'triangleDown') {
              shape = 'arrowDown';
              text = text ?? '▼';
            }

            const out: Record<string, unknown> = {
              time: timeNum,
              position: m.position,
              color: m.color,
              shape: shape,
            };
            if (text) out.text = text;
            if (typeof m.size === 'number') out.size = m.size;
            if (m.id) out.id = m.id;
            if (m.meta) out.meta = m.meta;
            return out;
          };

          const lwMarkers = sortedMarkers.map(normalizeForLW) as unknown as SeriesMarker<Time>[];
          candlestickSeries[1].setMarkers(lwMarkers);
      }
    }
    try {
      chart.timeScale().fitContent();
    } catch {
      // Ignore fit content errors
    }

    if (wantsVolumeScale) {
      try {
        chart.priceScale('right').applyOptions({
          scaleMargins: { top: 0.05, bottom: 0.25 },
        });
      } catch {
        // Ignore price scale errors
      }
    } else {
      try {
        chart.priceScale('right').applyOptions({
          scaleMargins: { top: 0.05, bottom: 0.05 },
        });
      } catch {
        // Ignore price scale errors
      }
    }
  }, [series, markers, showVolume]);

  // Handle marker clicks
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onMarkerClick) return;

    const handleClick = (param: MouseEventParams) => {
      if (param.time && param.point) {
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
      try {
        chartRef.current.timeScale().fitContent();
      } catch {
        // Ignore errors when fitting content
      }
    }
  }, []);

  useEffect(() => {
    window.addEventListener('resize', handleResize);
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
