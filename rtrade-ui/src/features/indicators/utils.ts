export type SimpleInstance = {
  key?: string;
  id?: string;
  shortLabel?: string;
  params?: Record<string, unknown>;
};

// Format a simple, human-friendly name for an indicator instance.
// Preference order:
// 1. shortLabel if present
// 2. id + primary param (like period) e.g. 'SMA 10'
// 3. id + JSON params fallback
// 4. key as last resort
export function formatInstanceLabel(inst: SimpleInstance): string {
  if (!inst) return '';
  if (inst.shortLabel && String(inst.shortLabel).trim().length > 0) return String(inst.shortLabel);

  const id = inst.id ?? '';
  const params = inst.params ?? {};

  // common primary param names in indicators
  const primaryParams = ['period', 'length', 'window', 'n'];
  for (const p of primaryParams) {
    if (params[p] !== undefined && params[p] !== null) {
      return `${String(id).toUpperCase()} ${String(params[p])}`.trim();
    }
  }

  // If there's a single numeric param, use it
  const keys = Object.keys(params || {});
  if (keys.length === 1) {
    const val = params[keys[0]];
    if (typeof val === 'number' || typeof val === 'string') return `${String(id).toUpperCase()} ${String(val)}`.trim();
  }

  // If id is empty, fallback to key or empty
  if (!id || id.length === 0) return String(inst.key ?? '');

  // Fallback: id + compact param list
  try {
    const compact = Object.keys(params).length > 0 ? ` ${JSON.stringify(params)}` : '';
    return `${String(id).toUpperCase()}${compact}`;
  } catch {
    return String(id).toUpperCase();
  }
}