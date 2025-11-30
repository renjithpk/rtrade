// Utilities for formatting numbers and durations used by Jobs views
export const formatCurrency = (val: number | null | undefined, opts?: {currency?: string, decimals?: number}) => {
  if (val == null || Number.isNaN(val)) return '-';
  const {currency = 'USD', decimals = 2} = opts || {};
  try {
    return new Intl.NumberFormat(undefined, {style: 'currency', currency, maximumFractionDigits: decimals}).format(val);
  } catch (e) {
    return `${val.toFixed(decimals)} ${currency}`;
  }
};

export const formatPercent = (val: number | null | undefined, opts?: {decimals?: number, showSign?: boolean}) => {
  if (val == null || Number.isNaN(val)) return '-';
  const {decimals = 2, showSign = false} = opts || {};
  const sign = showSign && val > 0 ? '+' : '';
  return `${sign}${(val * 100).toFixed(decimals)}%`;
};

// Formats a period (e.g., '2025-09-01T00:00:00.000Z' to 'YYYY-MM-DD') minimal implementation
export const formatPeriod = (startIso?: string | null, endIso?: string | null) => {
  if (!startIso && !endIso) return '-';
  try {
    const s = startIso ? new Date(startIso).toISOString().slice(0,10) : '';
    const e = endIso ? new Date(endIso).toISOString().slice(0,10) : '';
    if (s && e) return `${s} → ${e}`;
    return s || e || '-';
  } catch (e) {
    return '-';
  }
};

// Formats duration between two ISO timestamps into human friendly form (days/hours/mins)
export const formatDuration = (startIso?: string | null, endIso?: string | null) => {
  if (!startIso || !endIso) return '-';
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return '-';
  const secs = Math.floor((e - s) / 1000);
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
};

// Color helpers: simple heuristics for positive/negative metrics
export const metricColor = (val: number | null | undefined) => {
  if (val == null || Number.isNaN(val)) return 'var(--muted)';
  if (val > 0) return 'var(--positive)';
  if (val < 0) return 'var(--negative)';
  return 'var(--muted)';
};

export default {
  formatCurrency,
  formatPercent,
  formatPeriod,
  formatDuration,
  metricColor,
};
