// Tiny logger with opt-in debug via `?debug=1` or localStorage('rtrade.debug'='1')
// Usage: const log = logger.ns('BacktestPage'); log.debug('message', data)

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function getEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const qp = new URLSearchParams(window.location.search);
    const q = qp.get('debug');
    if (q === '1') {
      window.localStorage.setItem('rtrade.debug', '1');
    } else if (q === '0') {
      window.localStorage.removeItem('rtrade.debug');
    }
    return window.localStorage.getItem('rtrade.debug') === '1';
  } catch {
    return false;
  }
}

let enabled = getEnabled();

function format(level: LogLevel, ns: string | undefined, args: unknown[]) {
  const prefix = ns ? `[${ns}]` : '';
  const ts = new Date().toISOString();
  return [`%c${ts} ${prefix} ${level.toUpperCase()}`, 'color:#8ab4f8', ...args];
}

function base(ns?: string) {
  return {
    debug: (...args: unknown[]) => { if (enabled) console.debug(...format('debug', ns, args)); },
    info: (...args: unknown[]) => { if (enabled) console.info(...format('info', ns, args)); },
    warn: (...args: unknown[]) => { console.warn(...format('warn', ns, args)); },
    error: (...args: unknown[]) => { console.error(...format('error', ns, args)); },
  };
}

export const logger = {
  ns: (namespace: string) => base(namespace),
  setEnabled: (v: boolean) => { enabled = v; },
  isEnabled: () => enabled,
  // root logger
  ...base(),
};

export default logger;
