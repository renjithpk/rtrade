// src/components/TradingChart.tsx
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  createChart,
  ColorType,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
  type MouseEventParams,
  type DeepPartial,
  type PriceScaleOptions,
  type HistogramSeriesOptions,
  type LineWidth,
} from "lightweight-charts";
import type { OHLCVRow as Candle } from "../features/market/types";
import type { IndicatorResult } from "../features/indicators/types";
import { normalizeColor } from "../lib/colors";

/**
 * Types (kept minimal — match your other files)
 */

type IndicatorLine = {
  name: string;
  y: Array<number | null>;
  color?: string;
  dash?: string;
  width?: number;
};

// Use IndicatorResult from shared types instead of IndicatorResultLocal

export type Marker = {
  id?: string;
  time: string; // ISO
  color?: string;
  text?: string;
  position?: "aboveBar" | "belowBar" | "inBar"; // align with lightweight-charts
  shape?: "circle" | "square" | "arrowUp" | "arrowDown" | "triangleUp" | "triangleDown"; // triangles mapped to arrows + unicode
  size?: number;
};

export type TradingChartRef = {
  updateCandles: (c: Candle[]) => void;
  appendCandle: (c: Candle) => void;
  addIndicator: (
    opts:
      | { id: string; seriesId?: string; x: string[]; lines: IndicatorLine[] }
      | { id: string; seriesId?: string; computeFn: (candles: Candle[]) => { x: string[]; lines: IndicatorLine[] } }
  ) => string;
  updateIndicatorSeries: (seriesIdOrKey: string, res: IndicatorResult) => void;
  zoomToRange: (from: string | number, to: string | number) => void;
  resetZoom: () => void;
  exportImage: () => Promise<string | null>;
  subscribeClick: (fn: (param: MouseEventParams) => void) => void;
  unsubscribeClick: (fn: (param: MouseEventParams) => void) => void;
  applyOptions: (opt: Record<string, unknown>) => void;
  timeScale: () => { fitContent: () => void } | undefined;
};

export type TradingChartProps = {
  symbol?: string;
  candles: Candle[];
  precomputedIndicatorsJson?: Record<string, IndicatorResult>;
  indicators?: IndicatorResult[]; // alternative form
  markers?: Marker[];
  equitySeries?: { ts: string; equity: number }[];
  yAxisMeta?: Array<{ id: string; scaleMargins?: { top?: number; bottom?: number }; priceFormat?: Record<string, unknown> }>;
  showVolume?: boolean;
  width?: number | string;
  height?: number | string;
  onMarkerClick?: (id: string) => void;
  onIndicatorError?: (id: string, err: Error) => void;
  onError?: (err: Error) => void;
};

/* ----------------- helpers ----------------- */

const unixSeconds = (isoOrNumber: string | number) => {
  if (typeof isoOrNumber === "number") return Math.round(isoOrNumber as number);
  const d = new Date(isoOrNumber);
  if (isNaN(d.getTime())) return null;
  return Math.round(d.getTime() / 1000);
};


/* ----------------- component ----------------- */

const TradingChart = forwardRef<TradingChartRef, TradingChartProps>(function TradingChart(
  {
    candles,
    precomputedIndicatorsJson,
    indicators,
    markers = [],
    equitySeries,
    yAxisMeta = [],
    showVolume = true,
    width = "100%",
    height = 400,
    onMarkerClick,
    onIndicatorError,
    onError,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const equityLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  // map of seriesKey -> seriesApi (for indicator lines we use line series when possible)
  const indicatorSeriesMap = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  // map of seriesKey -> metadata (keeps x length and last known x)
  const indicatorMeta = useRef<Map<string, { x: Time[]; lineNames: string[]; lineColors: string[] }>>(new Map());
  const clickSubscribers = useRef<Set<(p: MouseEventParams) => void>>(new Set());

  const [internalCandles, setInternalCandles] = useState<Candle[]>(candles || []);

  // --- mount chart
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      layout: {
        background: {
          type: ColorType.Solid,
          color: "#0f1720",
        },
        textColor: "#cbd5e1",
      },
      grid: {
        vertLines: {
          color: "#17202a",
        },
        horzLines: {
          color: "#17202a",
        },
      },
      rightPriceScale: {
        borderColor: "#17202a",
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 0,
        barSpacing: 6,
        minBarSpacing: 3,
        fixLeftEdge: true,
        fixRightEdge: true,
      },
      crosshair: {
        // hide the horizontal crosshair line
        horzLine: {
            visible: false,
            labelVisible: false,
        },
        // hide the vertical crosshair label
        vertLine: {
            labelVisible: false,
        },
      },
      width: typeof width === "number" ? width : containerRef.current.clientWidth,
      height: typeof height === "number" ? height : parseInt(String(height)) || 400,
    });
    chartRef.current = chart;

    // Create tooltip element
    const tooltip = document.createElement('div');
    tooltip.style.cssText = `
      position: absolute;
      display: none;
      padding: 8px;
      box-sizing: border-box;
      font-size: 12px;
      text-align: left;
      z-index: 1000;
      pointer-events: none;
      border: 1px solid;
      border-radius: 2px;
      font-family: -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      background: rgba(15, 23, 32, 0.95);
      color: #cbd5e1;
      border-color: #26A69A;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
    `;
    containerRef.current.appendChild(tooltip);
    tooltipRef.current = tooltip;

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#26A69A",
      downColor: "#EF5350",
      borderDownColor: "#EF5350",
      borderUpColor: "#26A69A",
      wickDownColor: "#EF5350",
      wickUpColor: "#26A69A",
    });
    candleSeriesRef.current = candleSeries;
    try {
      // Allocate top band for price when volume is shown so series don't overlap visually
      chart.priceScale('right').applyOptions({
        scaleMargins: { top: 0.05, bottom: showVolume ? 0.25 : 0.05 },
      } as DeepPartial<PriceScaleOptions>);
    } catch {
      // Ignore errors applying price scale options
    }

    if (showVolume) {
      const vol = chart.addHistogramSeries({
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
      } as HistogramSeriesOptions);
      volumeSeriesRef.current = vol;
      try {
        // Reserve bottom area for volume bars so they don't overlap candles
        chart.priceScale('volume').applyOptions({
          scaleMargins: { top: 0.8, bottom: 0.05 },
        } as DeepPartial<PriceScaleOptions>);
      } catch {
        // Ignore errors applying volume scale options
      }
    }

    // Apply any named y-axis scales supplied via props
    try {
      yAxisMeta.forEach((m) => {
        if (!m || !m.id) return;
        chart.priceScale(m.id).applyOptions({
          ...(m.scaleMargins ? { scaleMargins: m.scaleMargins } : {}),
          ...(m.priceFormat ? { priceFormat: m.priceFormat } : {}),
        } as DeepPartial<PriceScaleOptions>);
      });
    } catch {
      // Ignore errors applying y-axis scale options
    }

    // wire click -> subscriber dispatch
    chart.subscribeClick((param) => {
      clickSubscribers.current.forEach((fn) => {
        try {
          fn(param);
        } catch (err) {
          console.error("click subscriber error", err);
        }
      });
    });

    // Handle crosshair move for tooltip
    chart.subscribeCrosshairMove((param) => {
      const tooltip = tooltipRef.current;
      const container = containerRef.current;
      if (!tooltip || !container) return;

      if (
        param.point === undefined ||
        param.time === undefined ||
        param.time === null ||
        param.point.x < 0 ||
        param.point.x > container.clientWidth ||
        param.point.y < 0 ||
        param.point.y > container.clientHeight
      ) {
        tooltip.style.display = 'none';
      } else {
        // Collect data from all series at crosshair position
        const seriesData: Array<{ name: string; value: number; color?: string }> = [];

        // Check candlestick series
        if (candleSeriesRef.current) {
          const data = param.seriesData.get(candleSeriesRef.current);
          if (data && 'close' in data) {
            seriesData.push({ name: 'Price', value: data.close, color: '#26A69A' });
          }
        }

        // Check volume series
        if (volumeSeriesRef.current) {
          const data = param.seriesData.get(volumeSeriesRef.current);
          if (data && 'value' in data) {
            seriesData.push({ name: 'Volume', value: data.value, color: '#ffab00' });
          }
        }

        // Check equity series
        if (equityLineRef.current) {
          const data = param.seriesData.get(equityLineRef.current);
          if (data && 'value' in data) {
            seriesData.push({ name: 'Equity', value: data.value, color: '#4FC3F7' });
          }
        }

        // Check all indicator series
        const indicatorData: Array<{ name: string; value: number; color: string }> = [];
        indicatorSeriesMap.current.forEach((series, key) => {
          const data = param.seriesData.get(series);
          if (data && 'value' in data) {
            // Extract seriesId from key (remove ::lineName suffix if present)
            const seriesId = key.split('::')[0];
            // Get indicator name from metadata
            const meta = indicatorMeta.current.get(seriesId);
            let indicatorName = key;
            if (meta && meta.lineNames && meta.lineNames.length > 0) {
              // Find the line name that matches this key
              const lineIndex = key.includes('::') ? meta.lineNames.indexOf(key.split('::')[1]) : 0;
              const lineName = lineIndex >= 0 ? meta.lineNames[lineIndex] : meta.lineNames[0];
              indicatorName = lineName;
            }
            // Use color from metadata or fallback to deterministic color
            const color = meta?.lineColors?.[key.includes('::') ? meta.lineNames.indexOf(key.split('::')[1]) : 0] || "#FFFF00";
            indicatorData.push({ name: indicatorName, value: data.value, color });
          }
        });

        // Sort indicators by value (descending - highest values first)
        indicatorData.sort((a, b) => b.value - a.value);

        // Add sorted indicator data to seriesData
        seriesData.push(...indicatorData);

        // Format time
        const timeValue = param.time;
        let timeStr = 'N/A';
        if (typeof timeValue === 'number' && timeValue > 0) {
          const date = new Date(timeValue * 1000);
          timeStr = date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
        } else if (typeof timeValue === 'string') {
          timeStr = timeValue; // Use as-is if it's already a formatted string
        }

        // Build tooltip content
        let tooltipContent = `<div style="color: #94a3b8; font-size: 11px; margin-bottom: 6px; font-weight: bold;">${timeStr}</div>`;

        seriesData.forEach(item => {
          tooltipContent += `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
              <span style="color: ${item.color || '#cbd5e1'}; font-size: 12px;">${item.name}:</span>
              <span style="color: #cbd5e1; font-size: 12px; font-weight: bold; margin-left: 8px;">${item.value.toLocaleString()}</span>
            </div>
          `;
        });

        // Update tooltip content
        tooltip.style.display = 'block';
        tooltip.innerHTML = tooltipContent;

        // Position tooltip
        const tooltipWidth = 120;
        const tooltipHeight = 70;
        const tooltipMargin = 15;

        const y = param.point.y;
        let left = param.point.x + tooltipMargin;
        if (left > container.clientWidth - tooltipWidth) {
          left = param.point.x - tooltipMargin - tooltipWidth;
        }

        let top = y + tooltipMargin;
        if (top > container.clientHeight - tooltipHeight) {
          top = y - tooltipHeight - tooltipMargin;
        }

        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
      }
    });

    setTimeout(() => {
      try {
        chart.timeScale().fitContent();
      } catch {
        // Ignore errors fitting content
      }
    }, 0);

    return () => {
      try {
        chart.remove();
      } catch {
        // Ignore errors removing chart
      }
      chartRef.current = null;
      indicatorSeriesMap.current.clear();
      indicatorMeta.current.clear();
      // Remove tooltip
      if (tooltipRef.current && containerRef.current) {
        try {
          containerRef.current.removeChild(tooltipRef.current);
        } catch {
          // Ignore errors removing tooltip
        }
        tooltipRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- update candles (prop -> internal state)
  useEffect(() => setInternalCandles(candles || []), [candles]);

  // --- apply candles to chart when internalCandles changes (replace)
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    try {
      const data = internalCandles.map((c) => ({
        time: unixSeconds(c.ts) as UTCTimestamp,
        open: c.o,
        high: c.h,
        low: c.l,
        close: c.c,
      }));
      candleSeriesRef.current.setData(data);
      if (volumeSeriesRef.current) {
        const vol = internalCandles.map((c) => ({
          time: unixSeconds(c.ts) as UTCTimestamp,
          value: c.v ?? 0,
          color: (c.c >= c.o ? '#26A69A80' : '#EF535080'), // dimmed up/down colors
        }));
        (volumeSeriesRef.current as ISeriesApi<"Histogram">).setData(vol);
      }
    } catch (err: unknown) {
      onError?.(err as Error);
    }
  }, [internalCandles, onError]);

  // --- render markers
  useEffect(() => {
    if (!chartRef.current || !candleSeriesRef.current) return;
    try {
      // Map our extended marker shape set to lightweight-charts' supported shapes
      const normalizeMarker = (m: Marker) => {
        const time = unixSeconds(m.time) as UTCTimestamp;
        let shape: "circle" | "square" | "arrowUp" | "arrowDown" = "circle";
        let text = m.text ?? "";
        if (m.shape) {
          if (m.shape === "triangleUp") {
            shape = "arrowUp";
            if (!text) text = "\u25B2"; // ▲
          } else if (m.shape === "triangleDown") {
            shape = "arrowDown";
            if (!text) text = "\u25BC"; // ▼
          } else {
            shape = m.shape;
          }
        }
        return {
          time,
          position: m.position ?? "aboveBar",
          color: m.color ?? "#ffb86b",
          shape,
          ...(text ? { text } : {}),
          ...(m.size ? { size: m.size } : {}),
        };
      };
      const marks = markers.map(normalizeMarker);
      candleSeriesRef.current.setMarkers(marks);
    } catch (err: unknown) {
      onError?.(err as Error);
    }
  }, [markers, onError]);

  // --- equity line: create/update on dedicated price scale 'equity'
  useEffect(() => {
    try {
      const series: { ts: string; equity: number }[] = equitySeries ?? [];
      if (!chartRef.current) return;
      if (series.length > 0) {
        if (!equityLineRef.current) {
          const s = chartRef.current.addLineSeries({
            color: "#4FC3F7",
            lineWidth: 2,
            priceScaleId: "equity",
          });
          equityLineRef.current = s;
        }
        const data = series.map((p: { ts: string; equity: number }) => ({ time: unixSeconds(p.ts) as UTCTimestamp, value: p.equity }));
        (equityLineRef.current as ISeriesApi<"Line">).setData(data);
      } else if (equityLineRef.current) {
        // Clear data if equitySeries becomes empty; keep series for scale layout stability
        (equityLineRef.current as ISeriesApi<"Line">).setData([]);
      }
    } catch (err: unknown) {
      onError?.(err as Error);
    }
  }, [equitySeries, onError]);

  // Re-apply yAxisMeta when it changes
  useEffect(() => {
    if (!chartRef.current) return;
    try {
      yAxisMeta.forEach((m) => {
        if (!m || !m.id) return;
        chartRef.current!.priceScale(m.id).applyOptions({
          ...(m.scaleMargins ? { scaleMargins: m.scaleMargins } : {}),
          ...(m.priceFormat ? { priceFormat: m.priceFormat } : {}),
        } as DeepPartial<PriceScaleOptions>);
      });
    } catch {
      // Ignore errors applying y-axis options
    }
  }, [yAxisMeta]);

  // --- helper: internal key for series (prefer seriesId)
  const seriesKeyFor = (seriesId?: string, idOrFallback?: string, lineName?: string) => {
    if (seriesId) return seriesId + (lineName ? `::${lineName}` : "");
    return (idOrFallback || "inst") + (lineName ? `::${lineName}` : "");
  };

  // --- add / update indicator series (lines)
  const addIndicatorInternal = (res: IndicatorResult) => {
    try {
      const xTimes = res.x.map((s) => unixSeconds(s) as UTCTimestamp) as Time[];
      res.lines.forEach((line) => {
        const key = seriesKeyFor(res.seriesId, res.id, line.name);
        // if series exists, update by replacing data, else create
        const existing = indicatorSeriesMap.current.get(key);
        const allPoints = xTimes.map((t, i) => {
          const v = line.y[i];
          return { time: t as UTCTimestamp, value: v as number };
        });
        const points = allPoints.filter((point) => point.value !== null && !isNaN(point.value) && isFinite(point.value));
        if (existing) {
          try {
            (existing as ISeriesApi<"Line">).setData(points);
          } catch (err) {
            // fallback: remove and recreate
            try { chartRef.current?.removeSeries(existing as ISeriesApi<"Line">); } catch {
              // Ignore errors removing series
            }
            indicatorSeriesMap.current.delete(key);
            throw err;
          }
        } else {
          // Use color from the line data, normalized for lightweight-charts compatibility
          const lineColor = normalizeColor(line.color) || "#FFFF00";
          // create a simple line series for overlay; keep it on same price scale as candles
          const s = chartRef.current!.addLineSeries({
            color: lineColor,
            lineWidth: (line.width ?? 2) as LineWidth,
            priceFormat: { type: "price" },
            priceScaleId: (res.yAxis && res.yAxis !== 'price') ? res.yAxis : 'right',
          });
          s.setData(points);
          indicatorSeriesMap.current.set(key, s);
        }
      });
      // store meta with actual colors from the result
      const metaKey = res.seriesId ?? res.id;
      indicatorMeta.current.set(metaKey, { 
        x: res.x.map((s) => unixSeconds(s) as UTCTimestamp), 
        lineNames: res.lines.map((l) => l.name),
        lineColors: res.lines.map((l) => normalizeColor(l.color) || "#FFFF00")
      });
    } catch (err: unknown) {
      console.error('addIndicatorInternal error:', err);
      onIndicatorError?.(res.id, err as Error);
    }
  };

  // --- when precomputedIndicatorsJson prop changes, apply them
  useEffect(() => {
    if (!precomputedIndicatorsJson) return;
    try {
      // Determine which series keys should exist for the incoming payload
      const desired = new Set<string>();
      Object.values(precomputedIndicatorsJson).forEach((res) => {
        const r = res;
        const sid = r.seriesId ?? r.id;
        r.lines.forEach((l) => desired.add(seriesKeyFor(sid, r.id, l.name)));
      });
      // Remove any existing series not present in desired
      Array.from(indicatorSeriesMap.current.keys()).forEach((key) => {
        if (!desired.has(key)) {
          try {
            const s = indicatorSeriesMap.current.get(key)!;
            chartRef.current?.removeSeries(s as ISeriesApi<"Line">);
          } catch {
            // Ignore errors when removing series
          }
          indicatorSeriesMap.current.delete(key);
        }
      });
      Object.values(precomputedIndicatorsJson).forEach((res) => {
        addIndicatorInternal(res);
      });
    } catch (err: unknown) {
      onError?.(err as Error);
    }
  }, [precomputedIndicatorsJson, onError]); // eslint-disable-line

  // --- when indicators[] array prop is provided
  useEffect(() => {
    if (!indicators || indicators.length === 0) return;
    try {
      indicators.forEach((res) => addIndicatorInternal(res));
    } catch (err: unknown) {
      onError?.(err as Error);
    }
  }, [indicators, onError]); // eslint-disable-line

  /* ----------------- public ref API ----------------- */
  useImperativeHandle(ref, () => ({
    updateCandles(c: Candle[]) {
      try {
        setInternalCandles(c);
      } catch (err: unknown) {
        onError?.(err as Error);
      }
    },
    appendCandle(c: Candle) {
      try {
        setInternalCandles((prev) => {
          const next = [...prev, c];
          // also incrementally append to series to avoid full replace cost
          if (candleSeriesRef.current) {
            candleSeriesRef.current.update({
              time: unixSeconds(c.ts) as UTCTimestamp,
              open: c.o,
              high: c.h,
              low: c.l,
              close: c.c,
            });
          }
          if (volumeSeriesRef.current) {
            volumeSeriesRef.current.update({
              time: unixSeconds(c.ts) as UTCTimestamp,
              value: c.v ?? 0,
            });
          }
          return next;
        });
      } catch (err: unknown) {
        onError?.(err as Error);
      }
    },
    addIndicator(opts) {
      try {
        // Support two forms: (x,lines) direct OR computeFn(candles)
        let out: { x: string[]; lines: IndicatorLine[] } | null = null;
        if ('computeFn' in opts) {
          const computeFn = opts.computeFn;
          out = computeFn(internalCandles);
        } else {
          out = { x: opts.x, lines: opts.lines };
        }
        if (!out || !Array.isArray(out.x) || !Array.isArray(out.lines)) {
          throw new Error("addIndicator: invalid output; expected { x: string[]; lines: IndicatorLine[] }");
        }
        const res: IndicatorResult = { id: opts.id, seriesId: opts.seriesId, x: out.x, lines: out.lines };
        addIndicatorInternal(res);
        return opts.seriesId ?? opts.id;
      } catch (err: unknown) {
        onError?.(err as Error);
        return opts.seriesId ?? opts.id;
      }
    },
    updateIndicatorSeries(seriesIdOrKey, res) {
      try {
        addIndicatorInternal(res);
      } catch (err: unknown) {
        onIndicatorError?.(seriesIdOrKey, err as Error);
      }
    },
    zoomToRange(from, to) {
      try {
        if (!chartRef.current) return;
        const f = typeof from === "string" ? unixSeconds(from) : from as UTCTimestamp;
        const t = typeof to === "string" ? unixSeconds(to) : to as UTCTimestamp;
        if (f == null || t == null) return;
        chartRef.current.timeScale().setVisibleRange({ from: f as Time, to: t as Time });
      } catch (err: unknown) {
        onError?.(err as Error);
      }
    },
    resetZoom() {
      try {
        chartRef.current?.timeScale().fitContent();
      } catch (err: unknown) {
        onError?.(err as Error);
      }
    },
    async exportImage() {
      try {
        if (!containerRef.current) return null;
        const canvas = containerRef.current.querySelector("canvas");
        if (!canvas) return null;
        return (canvas as HTMLCanvasElement).toDataURL("image/png");
      } catch (err: unknown) {
        onError?.(err as Error);
        return null;
      }
    },
    subscribeClick(fn) {
      clickSubscribers.current.add(fn);
    },
    unsubscribeClick(fn) {
      clickSubscribers.current.delete(fn);
    },
    applyOptions(opt) {
      try {
        chartRef.current?.applyOptions(opt);
      } catch (err: unknown) {
        onError?.(err as Error);
      }
    },
    timeScale() {
      return chartRef.current?.timeScale();
    },
  }));

  // optional: expose marker click mapping to onMarkerClick
  useEffect(() => {
    if (!chartRef.current) return;
    const handler = (param: MouseEventParams) => {
      try {
        if (!param || !param.time) return;
        const t = param.time;
        // find first marker with same time
        const found = markers.find((m) => unixSeconds(m.time) === t);
        if (found && found.id) onMarkerClick?.(found.id);
      } catch {
        // swallow marker click errors
      }
    };
    clickSubscribers.current.add(handler);
    return () => {
      // Ensure cleanup returns void; ignore boolean from Set.delete
      clickSubscribers.current.delete(handler);
    };
  }, [markers, onMarkerClick]);

  // auto-resize simple
  useEffect(() => {
    const onResize = () => {
      if (!chartRef.current || !containerRef.current) return;
      chartRef.current.applyOptions({
        width: containerRef.current.clientWidth,
        height: typeof height === "number" ? height : containerRef.current.clientHeight,
      });
      try {
        chartRef.current.timeScale().fitContent();
      } catch {
        // Ignore errors when fitting content
      }
    };
    window.addEventListener("resize", onResize);
    setTimeout(onResize, 100);
    return () => window.removeEventListener("resize", onResize);
  }, [height]);

  return <div ref={containerRef} style={{ width: typeof width === "number" ? width : "100%", height: typeof height === "number" ? height : (height || "100%")}} />;
});

export default TradingChart;
