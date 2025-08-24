import React, { useEffect, useMemo, useState } from 'react';

type PlotlyData = Record<string, unknown>;
type PlotlyLayout = Record<string, unknown>;
type PlotlyConfig = Record<string, unknown>;

// Props compatible subset of react-plotly.js <Plot />
export type LazyPlotProps = {
  data?: PlotlyData[];
  layout?: PlotlyLayout;
  config?: PlotlyConfig;
  style?: React.CSSProperties;
  className?: string;
  useResizeHandler?: boolean;
  revision?: number;
  onClick?: (ev: Event) => void;
  // Optional fixed dimensions when you can't rely on parent height
  width?: number | string;
  height?: number | string;
  // Optional custom placeholder to show while loading
  fallback?: React.ReactNode;
};

// A small skeleton to prevent CLS while the heavy Plotly bundle loads
function DefaultSkeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={className}
      style={{
        width: '100%',
        height: '100%',
        background: 'linear-gradient(135deg, #1a1a1a 0%, #222 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#888',
        fontSize: 12,
        ...style,
      }}
    >
      Loading chart…
    </div>
  );
}

export default function LazyPlot({
  data,
  layout,
  config,
  style,
  className,
  useResizeHandler,
  revision,
  onClick,
  width,
  height,
  fallback,
}: LazyPlotProps) {
  const [PlotComp, setPlotComp] = useState<React.ComponentType<LazyPlotProps> | null>(null);

  // Create a stable style that preserves space to avoid CLS
  const containerStyle = useMemo<React.CSSProperties>(() => ({
    width: width ?? '100%',
    height: height ?? '100%',
    ...style,
  }), [width, height, style]);

  useEffect(() => {
    let canceled = false;
    (async () => {
      try {
        // Prefer the smaller dist-min if available; fall back to full plotly.js
        const [factoryMod, plotlyLib] = await Promise.all([
          import('react-plotly.js/factory'),
          // Try dist-min first; if not installed, fall back to plotly.js
          import('plotly.js-dist-min').catch(async () => import('plotly.js')),
        ]);
        if (canceled) return;
        const createPlotlyComponent = (factoryMod as { default?: unknown }).default ?? factoryMod;
        const Plot = createPlotlyComponent((plotlyLib as { default?: unknown }).default ?? plotlyLib);
        setPlotComp(() => Plot as React.ComponentType<LazyPlotProps>);
      } catch {
        // As a last resort, try loading react-plotly.js default (will include its own plotly)
        try {
          const mod = await import('react-plotly.js');
          if (!canceled) setPlotComp(() => (mod as { default?: React.ComponentType<LazyPlotProps> }).default ?? (mod as React.ComponentType<LazyPlotProps>));
        } catch (e2) {
          // Keep skeleton; optionally, could log to console
          console.error('Failed to load Plotly components', e2);
        }
      }
    })();
    return () => { canceled = true; };
  }, []);

  if (!PlotComp) {
    return (
      <>
        {fallback ?? <DefaultSkeleton className={className} style={containerStyle} />}
      </>
    );
  }

  return (
    <PlotComp
      data={data}
      layout={layout}
      config={config}
      useResizeHandler={useResizeHandler}
      style={containerStyle}
      revision={revision}
      onClick={onClick}
      className={className}
    />
  );
}
