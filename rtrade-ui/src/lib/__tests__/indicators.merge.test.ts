import { describe, it, expect } from 'vitest';
import { mergeInstances, normalizeIndicatorMeta } from '../../features/indicators/merge';

describe('mergeInstances', () => {
  it('dedupes by seriesId and prefers incoming style.color', () => {
    const existing = [
      { key: '_sma_slow', id: 'sma', seriesId: 'S1', params: { period: 20 } },
    ];
    const incoming = [
      { key: '_sma_fast', id: 'sma', seriesId: 'S1', style: { color: '#abcdef' }, params: { period: 10 } },
    ];

    const out = mergeInstances(existing, incoming);
    expect(out).toHaveLength(1);
    expect(out[0].seriesId).toBe('S1');
    expect(out[0].style?.color).toBe('#abcdef');
  });

  it('appends new incoming items after existing order', () => {
    const existing = [{ key: 'one', id: 'a', params: {} }, { key: 'two', id: 'b', params: {} }];
    const incoming = [{ key: 'three', id: 'c', params: {} }];
    const out = mergeInstances(existing, incoming);
    expect(out.map(i => i.key)).toEqual(['one', 'two', 'three']);
  });

  it('normalizeIndicatorMeta handles missing params', () => {
    const meta = {
      '_sma_fast': { id: 'sma', seriesId: 'S1' }
    };
    const normalized = normalizeIndicatorMeta(meta);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].key).toBe('_sma_fast');
    expect(normalized[0].seriesId).toBe('S1');
    expect(normalized[0].params).toEqual({});
  });
});