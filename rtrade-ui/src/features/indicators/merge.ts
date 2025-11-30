import type { IndicatorInstance } from "./types";

export function normalizeIndicatorMeta(meta: Record<string, Record<string, unknown>> | undefined): IndicatorInstance[] {
  if (!meta) return [];
  return Object.entries(meta).map(([k, v]) => ({
    key: k,
    id: (v.id as string) ?? '',
    params: (v.params as Record<string, unknown>) ?? {},
    seriesId: v.seriesId as string | undefined,
  }));
}

export function identityOf(inst: IndicatorInstance) {
  return inst.seriesId ?? inst.key;
}

export function mergeInstances(existing: IndicatorInstance[], incoming: IndicatorInstance[]): IndicatorInstance[] {
  // Build lookup maps by key and by seriesId for robust matching
  const mapByKey = new Map<string, IndicatorInstance>();
  const seriesIdToKey = new Map<string, string>();
  const idToKey = new Map<string, string>();

  for (const ex of existing) {
    const k = ex.key;
    if (k) mapByKey.set(k, { ...ex });
    if (ex.seriesId) seriesIdToKey.set(ex.seriesId, k);
    if (ex.id) idToKey.set(ex.id, k);
  }

  for (const inc of incoming) {
    // Prefer matching by id, then by seriesId, otherwise by key
    let matchKey: string | undefined;
    if (inc.id && idToKey.has(inc.id)) {
      matchKey = idToKey.get(inc.id);
    } else if (inc.seriesId && seriesIdToKey.has(inc.seriesId)) {
      matchKey = seriesIdToKey.get(inc.seriesId);
    } else if (inc.key && mapByKey.has(inc.key)) {
      matchKey = inc.key;
    }

    if (!matchKey) {
      // New item: insert using inc.key if present, else generate one from id or seriesId
      const newKey = inc.key ?? (inc.id ? `${inc.id}-${Date.now()}` : (inc.seriesId ? `s-${inc.seriesId}` : `k-${Date.now()}`));
      const newInst = { ...inc, key: newKey } as IndicatorInstance;
      mapByKey.set(newKey, newInst);
      if (newInst.seriesId) seriesIdToKey.set(newInst.seriesId, newKey);
      continue;
    }

    const cur = mapByKey.get(matchKey)!;
    const merged: IndicatorInstance = {
      key: cur.key ?? inc.key,
      id: cur.id ?? inc.id,
      seriesId: cur.seriesId ?? inc.seriesId,
      params: { ...(cur.params ?? {}), ...(inc.params ?? {}) },
      panel: inc.panel ?? cur.panel,
      style: inc.style ?? cur.style,
    };
    mapByKey.set(matchKey, merged);
    if (merged.seriesId) seriesIdToKey.set(merged.seriesId, matchKey);
  }

  // produce stable array: existing order then incoming new items
  // Preserve existing order then append any new keys
  const out: IndicatorInstance[] = [];
  const added = new Set<string>();
  for (const ex of existing) {
    const k = ex.key;
    const m = k ? mapByKey.get(k) : undefined;
    if (m) { out.push(m); added.add(m.key); }
  }
  for (const [k, v] of mapByKey.entries()) {
    if (!added.has(k)) { out.push(v); added.add(k); }
  }
  return out;
}

export function uniqueInstances(instances: IndicatorInstance[]): IndicatorInstance[] {
  const map = new Map<string, IndicatorInstance>();
  for (const inst of instances) {
  const paramsKey = inst.params ? JSON.stringify(inst.params) : '';
  // Prefer seriesId, then indicator id, then key as dedupe identity
  const dedupeKey = inst.seriesId ?? inst.id ?? inst.key ?? `${inst.id ?? 'unknown'}::${paramsKey}`;
    if (!map.has(dedupeKey)) map.set(dedupeKey, inst);
    else {
      const cur = map.get(dedupeKey)!;
      map.set(dedupeKey, {
        ...cur,
        ...inst,
        params: { ...(cur.params ?? {}), ...(inst.params ?? {}) },
        panel: inst.panel ?? cur.panel,
      });
    }
  }
  return Array.from(map.values());
}