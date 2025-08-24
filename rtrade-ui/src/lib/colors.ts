export function hexToRgba(hex: string, alpha = 1) {
  if (!hex) return `rgba(0,0,0,${alpha})`;
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Normalize color strings to formats lightweight-charts accepts.
// Accepts: hex, rgb(a), hsl(a). Converts hsl(a) -> rgb(a).
export function normalizeColor(c?: string, fallback = '#ffeb3b') {
  if (!c || typeof c !== 'string') return fallback;
  const s = c.trim();
  if (/^#/.test(s) || /^rgb/i.test(s)) return s; // hex or rgb(a)
  const m = s.match(/^hsla?\(([^)]+)\)$/i);
  if (m) {
    const parts = m[1].split(',').map(p => p.trim());
    if (parts.length >= 3) {
      const h = parseFloat(parts[0]);
      const sPct = parseFloat(parts[1].replace('%','')) / 100;
      const lPct = parseFloat(parts[2].replace('%','')) / 100;
      let a = 1;
      if (parts.length === 4) a = parseFloat(parts[3]);
      const hue2rgb = (p: number, q: number, t: number) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
      };
      let r: number, g: number, b: number;
      if (sPct === 0) {
        r = g = b = lPct;
      } else {
        const q = lPct < 0.5 ? lPct * (1 + sPct) : lPct + sPct - lPct * sPct;
        const p = 2 * lPct - q;
        const hk = ((h % 360) + 360) % 360 / 360;
        r = hue2rgb(p, q, hk + 1/3);
        g = hue2rgb(p, q, hk);
        b = hue2rgb(p, q, hk - 1/3);
      }
      const ri = Math.round(r * 255);
      const gi = Math.round(g * 255);
      const bi = Math.round(b * 255);
      return a >= 1 ? `rgb(${ri},${gi},${bi})` : `rgba(${ri},${gi},${bi},${a})`;
    }
  }
  return fallback;
}

// Common color constants used throughout the app
export const COLORS = {
  // Trade colors
  TRADE_LONG: '#26A69A',
  TRADE_SHORT: '#EF5350',
  TRADE_LONG_DIMMED: '#26A69A80',
  TRADE_SHORT_DIMMED: '#EF535080',

  // Status colors
  SUCCESS: '#4CAF50',
  ERROR: '#F44336',
  WARNING: '#FF9800',
  INFO: '#2196F3',

  // Chart colors
  VOLUME_UP: '#26A69A80',
  VOLUME_DOWN: '#EF535080',
  CANDLE_UP: '#26A69A',
  CANDLE_DOWN: '#EF5350',

  // Indicator colors
  INDICATOR_DEFAULT: '#ffeb3b',
  INDICATOR_PALETTE: [
    '#42a5f5', // blue
    '#ffab00', // amber
    '#81c784', // green
    '#f06292', // pink
    '#ba68c8', // purple
    '#26c6da', // teal
    '#ff7043', // orange
    '#9e9e9e', // grey
  ],
} as const;

// Get trade color based on side
export function getTradeColor(side: 'long' | 'short', dimmed = false): string {
  if (side === 'long') {
    return dimmed ? COLORS.TRADE_LONG_DIMMED : COLORS.TRADE_LONG;
  }
  return dimmed ? COLORS.TRADE_SHORT_DIMMED : COLORS.TRADE_SHORT;
}

// Get volume color based on price movement
export function getVolumeColor(isUp: boolean): string {
  return isUp ? COLORS.VOLUME_UP : COLORS.VOLUME_DOWN;
}

// Get candle color based on price movement
export function getCandleColor(isUp: boolean): string {
  return isUp ? COLORS.CANDLE_UP : COLORS.CANDLE_DOWN;
}

// Get status color
export function getStatusColor(status: 'success' | 'error' | 'warning' | 'info'): string {
  switch (status) {
    case 'success': return COLORS.SUCCESS;
    case 'error': return COLORS.ERROR;
    case 'warning': return COLORS.WARNING;
    case 'info': return COLORS.INFO;
    default: return COLORS.INFO;
  }
}

// Simple luminance check to decide readable text color
export function getReadableTextColor(hex: string): string {
  if (!hex) return '#111';
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.7 ? '#111' : '#fff';
}
