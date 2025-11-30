import { http } from "../../lib/http";
import logger from "../../lib/logger";
import type {
  OHLCVResponse,
  Interval,
  Adjust,
  BacktestRequest,
  BacktestResult,
  StrategiesResponse,
  StrategyTemplatesResponse,
} from "./types";
import type { BacktestJobStatus } from "../jobs/types";

export async function downloadYahoo(
  symbol: string,
  period = "1y",
  interval: Interval = "1d"
) {
  logger.debug("API downloadYahoo", { symbol, period, interval });
  await http.post(`/api/v1/market/download/yf`, null, {
    params: { symbol, period, interval },
  });
}

export async function fetchOHLCV(args: {
  symbol: string;
  interval?: Interval;
  start?: string;
  end?: string;
  adjust?: Adjust;
  response_tz?: string;
}): Promise<OHLCVResponse> {
  const { symbol, interval, start, end, adjust, response_tz } = args;
  logger.debug("API fetchOHLCV", { symbol, interval, start, end, adjust, response_tz });
  const r = await http.get<OHLCVResponse>(`/api/v1/market/ohlcv`, {
    params: { symbol, interval, start, end, adjust, response_tz },
  });
  logger.debug("API fetchOHLCV result", { rows: r.data?.rows?.length ?? 0, symbol: r.data?.symbol, interval: r.data?.interval, adjust: r.data?.adjust });
  return r.data;
}

// Backtesting API — real endpoint wired per design doc
export async function runBacktest(req: BacktestRequest, opts?: { signal?: AbortSignal; headers?: Record<string, string> }): Promise<BacktestResult> {
  logger.debug("API runBacktest", req);
  const r = await http.post<BacktestResult>(`/api/v1/backtest/sync`, req, { signal: opts?.signal, headers: opts?.headers });
  logger.debug("API runBacktest result", {
    trades: r.data?.trades?.length ?? 0,
    equity: r.data?.equitySeries?.length ?? 0,
    metricsKeys: Object.keys(r.data?.metrics ?? {})
  });
  return r.data;
}

export async function submitBacktestJob(req: BacktestRequest, opts?: { headers?: Record<string, string> }): Promise<BacktestJobStatus> {
  logger.debug("API submitBacktestJob", req);
  const response = await http.post<BacktestJobStatus>(`/api/v1/backtest`, req, {
    headers: opts?.headers,
  });
  logger.debug("API submitBacktestJob response", response.data);
  return response.data;
}

// Small util so pages can check debug flag without window errors in SSR
export function isDebugMode(): boolean {
  if (typeof window === 'undefined') return false;
  try { return new URLSearchParams(window.location.search).get('debug') === '1'; }
  catch { return false; }
}

// Strategy discovery API
export async function fetchStrategies(): Promise<StrategiesResponse> {
  const r = await http.get<StrategiesResponse>(`/api/v1/backtest/strategies`);
  return r.data;
}

export async function fetchStrategyTemplates(): Promise<StrategyTemplatesResponse> {
  const r = await http.get<StrategyTemplatesResponse>(`/api/v1/backtest/strategies/templates`);
  return r.data;
}
