export type Interval = "1m" | "5m" | "15m" | "1h" | "1d" | "1wk";

export type Adjust = "split" | "none";

export interface OHLCVRow {
  ts: string;   // ISO timestamp
  o: number;    // Open
  h: number;    // High
  l: number;    // Low
  c: number;    // Close
  ac: number;   // Adjusted Close
  v: number;    // Volume
}

// Market session metadata (optional, additive per backend design doc)
export interface MarketMeta {
  exchange?: string;
  timezone: string; // IANA tz, matches response_tz
  tradingWeekdays?: number[]; // ISO 1..7 (Mon..Sun)
  sessionLocal?: { start: string; end: string }; // HH:MM in local time
  holidays?: string[]; // YYYY-MM-DD
  nonTradingDates?: string[]; // YYYY-MM-DD
}

export interface OHLCVResponse {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  rows: OHLCVRow[];
  marketMeta?: MarketMeta;
}

// === BACKTESTING TYPES ===

// Strategy templates are dynamic, discovered from backend
export type StrategyTemplate = string;

export interface StrategyParams {
  [key: string]: unknown;
}

// Trade data
export interface Trade {
  id: string;
  entryTs: string;  // ISO timestamp
  exitTs?: string;  // ISO timestamp, optional for open trades
  entryPrice: number;
  exitPrice?: number;
  size: number;
  pnl?: number;
  side: "long" | "short";
  status: "open" | "closed";
  entryCommission?: number;
  exitCommission?: number;
  totalCommission?: number;
}

export interface EquityPoint {
  ts: string;      // ISO timestamp
  equity: number;
}

// Backtest request/response types
export interface BacktestRequest {
  symbol: string;
  interval: Interval;
  adjust?: Adjust;
  startDate: string; // ISO timestamp
  endDate: string;   // ISO timestamp
  strategy: {
    template: StrategyTemplate;
    params: StrategyParams;
  };
  initialCapital: number;
  positionSizing: {
    type: "use_all_capital";
  };
  // Optional timezone override for response series/trades
  response_tz?: string;
}

export interface BacktestMetrics {
  netProfit: number;
  maxDrawdown: number | null;
  winRate: number; // 0-1
  totalTrades: number;
  avgTrade: number;
  winTrades: number;
  lossTrades: number;
  largestWin: number;
  largestLoss: number;
  CAGR?: number | null;
}

// Indicator metadata returned by backtest API
export interface IndicatorMeta {
  id: string;
  params: Record<string, unknown>;
  kind?: string;
  yAxis?: string;
  length?: number;
  seriesId?: string;
  style?: { color?: string; dash?: string; width?: number };
}

export interface BacktestResult {
  trades: Trade[];
  equitySeries: EquityPoint[];
  metrics: BacktestMetrics;
  summaryCsv?: string;
  errors?: string[];
  ohlcvRows?: OHLCVRow[];
  indicatorMeta?: Record<string, IndicatorMeta>;
  indicatorErrors?: string[];
}

// Strategy discovery types
export interface StrategyDescriptor {
  name: string;
  description?: string;
  // JSON Schema for params
  paramsSchema?: Record<string, unknown>;
  // Optional UI schema for RJSF
  uiSchema?: Record<string, unknown>;
  // Optional default params shortcut
  defaultParams?: Record<string, unknown>;
}

export interface StrategiesResponse {
  strategies: StrategyDescriptor[];
}

// Templates (defaults) endpoint
export interface StrategyTemplateInfo {
  template: string;
  params: Record<string, unknown>;
}

export interface StrategyTemplatesResponse {
  templates: StrategyTemplateInfo[];
}
