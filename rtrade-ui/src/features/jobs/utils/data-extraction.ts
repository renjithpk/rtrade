// Safe extraction helpers to normalize job payloads into view-friendly metrics
export type BacktestMetrics = {
  returnsPct?: number; // e.g., 0.123 for +12.3%
  annualizedPct?: number;
  sharpe?: number;
  maxDrawdownPct?: number;
  trades?: number;
  start?: string;
  end?: string;
};

export const extractBacktestMetrics = (jobPayload: any): BacktestMetrics => {
  if (!jobPayload) return {};
  // Backends vary. Common shapes we support:
  // {results: {summary: {returns: 0.12, annualized: 0.45, sharpe: 1.2, max_drawdown: -0.08, trades: 123}, start: '', end: ''}}
  const out: BacktestMetrics = {};
  try {
    const results = jobPayload.results || jobPayload.result || jobPayload;
    const summary = results?.summary || results?.stats || results?.metrics;
    if (summary) {
      if (typeof summary.returns === 'number') out.returnsPct = summary.returns;
      if (typeof summary.annualized === 'number') out.annualizedPct = summary.annualized;
      if (typeof summary.sharpe === 'number') out.sharpe = summary.sharpe;
      // support both max_drawdown and maxDrawdown
      const md = summary.max_drawdown ?? summary.maxDrawdown ?? summary.maxDrawdownPct ?? summary.max_dd;
      if (typeof md === 'number') out.maxDrawdownPct = md;
      if (typeof summary.trades === 'number') out.trades = summary.trades;
    }
    // fallback: top-level fields
    if (out.returnsPct == null && typeof results?.returns === 'number') out.returnsPct = results.returns;
    if (!out.start && results?.start) out.start = results.start;
    if (!out.end && results?.end) out.end = results.end;
  } catch (e) {
    // swallow and return partial
  }
  return out;
};

export type BucketMetrics = {
  allocationPct?: number; // 0.25 means 25%
  expectedReturnPct?: number;
  volatilityPct?: number;
  start?: string;
  end?: string;
};

export const extractBucketMetrics = (jobPayload: any): BucketMetrics => {
  if (!jobPayload) return {};
  const out: BucketMetrics = {};
  try {
    const res = jobPayload.results || jobPayload.result || jobPayload;
    // Common fields
    if (res?.allocation) {
      // allocation might be number or {pct: number}
      const a = res.allocation;
      if (typeof a === 'number') out.allocationPct = a;
      else if (typeof a?.pct === 'number') out.allocationPct = a.pct;
    }
    if (typeof res?.expected_return === 'number') out.expectedReturnPct = res.expected_return;
    if (typeof res?.volatility === 'number') out.volatilityPct = res.volatility;
    if (!out.start && res?.start) out.start = res.start;
    if (!out.end && res?.end) out.end = res.end;
  } catch (e) {
  }
  return out;
};

export default {
  extractBacktestMetrics,
  extractBucketMetrics,
};
