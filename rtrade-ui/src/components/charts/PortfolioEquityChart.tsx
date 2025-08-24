import { useMemo, useState, useEffect } from 'react';
import CoreChart from './CoreChart';
import type { LineSeriesData } from './CoreChart';
import type { BucketAllocationDecision, BucketSymbolEvaluation, EquityPoint } from '../../features/buckets/types';
import type { UTCTimestamp, LineData } from 'lightweight-charts';
import { getChartColors } from '../../lib/chart-colors';
import styles from './PortfolioEquityChart.module.css';

export interface PortfolioEquityChartProps {
  allocationResults: BucketAllocationDecision[];
  symbolDetails: BucketSymbolEvaluation[];
  initialCapital?: number;
  className?: string;
  height?: number;
}

export default function PortfolioEquityChart({
  allocationResults,
  symbolDetails,
  initialCapital = 100000,
  className,
  height = 400
}: PortfolioEquityChartProps) {
  const [showIndividualSymbols, setShowIndividualSymbols] = useState(false);
  const [enabledSymbols, setEnabledSymbols] = useState<Set<string>>(new Set());

  // Initialize enabled symbols when individual symbols are first shown
  useEffect(() => {
    if (showIndividualSymbols && enabledSymbols.size === 0) {
      const allSymbols = new Set(
        symbolDetails
          .filter(detail => detail.equitySeries)
          .map(detail => detail.symbol)
      );
      setEnabledSymbols(allSymbols);
    }
  }, [showIndividualSymbols, symbolDetails, enabledSymbols.size]);

  // Toggle individual symbol visibility
  const toggleSymbol = (symbol: string) => {
    setEnabledSymbols(prev => {
      const newSet = new Set(prev);
      if (newSet.has(symbol)) {
        newSet.delete(symbol);
      } else {
        newSet.add(symbol);
      }
      return newSet;
    });
  };

  // Calculate portfolio equity curve by combining weighted individual curves
  const portfolioEquityData = useMemo(() => {
    if (!symbolDetails.length || !allocationResults.length) {
      return [];
    }

    // Create a map of symbol weights for quick lookup
    const weightMap = new Map(
      allocationResults.map(allocation => [allocation.symbol, allocation.weight])
    );

    // Get all equity series data with weights
    const symbolEquitySeries = symbolDetails
      .filter(detail => detail.equitySeries && weightMap.has(detail.symbol))
      .map(detail => ({
        symbol: detail.symbol,
        weight: weightMap.get(detail.symbol) || 0,
        equitySeries: detail.equitySeries as EquityPoint[]
      }));

    if (symbolEquitySeries.length === 0) {
      return [];
    }

    // Find all unique timestamps and sort them
    const allTimestamps = new Set<string>();
    symbolEquitySeries.forEach(({ equitySeries }) => {
      equitySeries.forEach(point => allTimestamps.add(point.ts));
    });

    const sortedTimestamps = Array.from(allTimestamps).sort();

    // Calculate portfolio value at each timestamp
    const portfolioData: LineData[] = [];

    sortedTimestamps.forEach(timestamp => {
      let portfolioValue = 0;

      symbolEquitySeries.forEach(({ weight, equitySeries }) => {
        // Find the equity value at this timestamp (or use the last available value)
        const point = equitySeries.find(p => p.ts === timestamp);
        if (point) {
          portfolioValue += point.equity * weight;
        } else {
          // Use the last available value before this timestamp
          const previousPoints = equitySeries.filter(p => p.ts < timestamp);
          if (previousPoints.length > 0) {
            const lastPoint = previousPoints[previousPoints.length - 1];
            portfolioValue += lastPoint.equity * weight;
          }
        }
      });

      if (portfolioValue > 0) {
        portfolioData.push({
          time: Math.floor(new Date(timestamp).getTime() / 1000) as UTCTimestamp,
          value: portfolioValue
        });
      }
    });

    return portfolioData;
  }, [symbolDetails, allocationResults]);

  // Calculate individual symbol equity curves
  const individualSymbolData = useMemo(() => {
    if (!showIndividualSymbols || !symbolDetails.length) {
      return [];
    }

    const weightMap = new Map(
      allocationResults.map(allocation => [allocation.symbol, allocation.weight])
    );

    return symbolDetails
      .filter(detail => detail.equitySeries && weightMap.has(detail.symbol) && enabledSymbols.has(detail.symbol))
      .map((detail, index) => {
        const equitySeries = detail.equitySeries as EquityPoint[];
        const weight = weightMap.get(detail.symbol) || 0;
        
        const lineData: LineData[] = equitySeries.map(point => ({
          time: Math.floor(new Date(point.ts).getTime() / 1000) as UTCTimestamp,
          value: point.equity * weight // Scale by allocation weight
        }));

        return {
          type: 'line' as const,
          data: lineData,
          name: `${detail.symbol} (${(weight * 100).toFixed(1)}%)`,
          color: getSymbolColor(index),
          lineWidth: 1,
          lineStyle: 0,
          priceScaleId: `symbol-${detail.symbol}`, // Use separate Y axis for each symbol
          priceScaleMargins: { top: 0.1, bottom: 0.1 }, // Give some margin
          key: `symbol-${detail.symbol}`
        };
      });
  }, [symbolDetails, allocationResults, showIndividualSymbols, enabledSymbols]);

  // Get resolved chart colors
  const chartColors = useMemo(() => getChartColors(), []);

  // Prepare series data for CoreChart
  const seriesData: LineSeriesData[] = useMemo(() => {
    const series: LineSeriesData[] = [];

    // Add portfolio line (always visible)
    if (portfolioEquityData.length > 0) {
      series.push({
        type: 'line',
        data: portfolioEquityData,
        name: 'Portfolio',
        color: chartColors.primaryColor,
        lineWidth: 3,
        lineStyle: 0,
        priceScaleId: 'left', // Use left Y axis for portfolio
        key: 'portfolio'
      });
    }

    // Add individual symbol lines if toggled on
    if (showIndividualSymbols) {
      series.push(...individualSymbolData);
    }

    return series;
  }, [portfolioEquityData, individualSymbolData, showIndividualSymbols, chartColors]);

  // Calculate performance metrics for display
  const performanceMetrics = useMemo(() => {
    if (portfolioEquityData.length === 0) return null;

    const startValue = portfolioEquityData[0]?.value || initialCapital;
    const endValue = portfolioEquityData[portfolioEquityData.length - 1]?.value || initialCapital;
    const totalReturn = ((endValue - startValue) / startValue) * 100;
    
    // Calculate max drawdown
    let peak = startValue;
    let maxDrawdown = 0;
    
    portfolioEquityData.forEach(point => {
      if (point.value > peak) {
        peak = point.value;
      }
      const drawdown = ((peak - point.value) / peak) * 100;
      if (drawdown > maxDrawdown) {
        maxDrawdown = drawdown;
      }
    });

    return {
      startValue,
      endValue,
      totalReturn,
      maxDrawdown
    };
  }, [portfolioEquityData, initialCapital]);

  if (!symbolDetails.length || !allocationResults.length) {
    return (
      <div className={`${styles.container} ${className || ''}`}>
        <div className={styles.emptyState}>
          <p>No equity data available to display chart.</p>
        </div>
      </div>
    );
  }

  // Check if we have valid equity series data
  const hasValidEquityData = symbolDetails.some(detail => 
    detail.equitySeries && Array.isArray(detail.equitySeries) && detail.equitySeries.length > 0
  );

  if (!hasValidEquityData) {
    return (
      <div className={`${styles.container} ${className || ''}`}>
        <div className={styles.emptyState}>
          <p>Equity time series data not available. Chart will appear once evaluation includes detailed results.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.container} ${className || ''}`}>
      {/* Chart Header */}
      <div className={styles.header}>
        <div className={styles.title}>
          <h3>Portfolio Equity Curve</h3>
          {performanceMetrics && (
            <div className={styles.metrics}>
              <span className={styles.metric}>
                Total Return: <span className={performanceMetrics.totalReturn >= 0 ? styles.positive : styles.negative}>
                  {performanceMetrics.totalReturn >= 0 ? '+' : ''}{performanceMetrics.totalReturn.toFixed(2)}%
                </span>
              </span>
              <span className={styles.metric}>
                Max Drawdown: <span className={styles.negative}>
                  -{performanceMetrics.maxDrawdown.toFixed(2)}%
                </span>
              </span>
              <span className={styles.metric}>
                Final Value: ${performanceMetrics.endValue.toLocaleString()}
              </span>
            </div>
          )}
        </div>
        
        {/* Toggle for individual symbols */}
        <div className={styles.controls}>
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={showIndividualSymbols}
              onChange={(e) => setShowIndividualSymbols(e.target.checked)}
            />
            Show Individual Symbols
          </label>
        </div>
      </div>

      {/* Chart */}
      <div className={styles.chartContainer}>
        <CoreChart
          series={seriesData}
          height={height}
          backgroundColor={chartColors.backgroundSecondary}
          gridColor={chartColors.gridColor}
          textColor={chartColors.textSecondary}
        />
      </div>

      {/* Legend */}
      {showIndividualSymbols && (
        <div className={styles.legend}>
          <div className={styles.legendItem}>
            <div className={styles.legendColor} style={{ backgroundColor: chartColors.primaryColor }}></div>
            <span>Portfolio (Combined)</span>
          </div>
          {allocationResults.map((allocation, index) => {
            const isEnabled = enabledSymbols.has(allocation.symbol);
            return (
              <div 
                key={allocation.symbol} 
                className={`${styles.legendItem} ${styles.legendItemClickable}`}
                onClick={() => toggleSymbol(allocation.symbol)}
                style={{ opacity: isEnabled ? 1 : 0.5 }}
              >
                <div 
                  className={styles.legendColor} 
                  style={{ backgroundColor: getSymbolColor(index) }}
                ></div>
                <span>{allocation.symbol} ({(allocation.weight * 100).toFixed(1)}%)</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Helper function to generate consistent colors for symbols
function getSymbolColor(index: number): string {
  const colors = [
    'rgba(255, 99, 132, 0.8)',   // Red
    'rgba(54, 162, 235, 0.8)',   // Blue
    'rgba(255, 205, 86, 0.8)',   // Yellow
    'rgba(75, 192, 192, 0.8)',   // Teal
    'rgba(153, 102, 255, 0.8)',  // Purple
    'rgba(255, 159, 64, 0.8)',   // Orange
    'rgba(199, 199, 199, 0.8)',  // Grey
    'rgba(83, 102, 255, 0.8)',   // Indigo
  ];
  return colors[index % colors.length];
}