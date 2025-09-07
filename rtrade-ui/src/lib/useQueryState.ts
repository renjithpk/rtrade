import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export type Codec<T> = {
  encode: (v: T) => string | null;
  decode: (s: string | null) => T;
};

export const stringCodec = (fallback = ''): Codec<string> => ({
  encode: (v) => (v ? v : null),
  decode: (s) => (s ?? fallback),
});

export const numberCodec = (fallback = 0): Codec<number> => ({
  encode: (v) => (Number.isFinite(v) ? String(v) : null),
  decode: (s) => {
    const n = s == null ? NaN : Number(s);
    return Number.isFinite(n) ? n : fallback;
  },
});

export const boolCodec = (fallback = false): Codec<boolean> => ({
  encode: (v) => (v ? '1' : null),
  decode: (s) => (s === '1' ? true : fallback),
});

export const csvCodec = <T extends string>(fallback: T[] = [] as T[]): Codec<T[]> => ({
  encode: (arr) => (arr.length ? arr.join(',') : null),
  decode: (s) => (s ? (s.split(',') as T[]) : fallback),
});

export const dateCodec = (fallback?: Date): Codec<Date | undefined> => ({
  encode: (d) => (d ? d.toISOString() : null),
  decode: (s) => (s ? new Date(s) : fallback),
});

export function useQueryState<T>(
  key: string,
  fallback: T,
  codec: Codec<T>,
  options?: { replace?: boolean }
) {
  const [search, setSearch] = useSearchParams();
  // Read raw string once per location change; memoize decoded value by raw content, not by search object identity.
  const raw = useMemo(() => search.get(key), [search, key]);
  const value = useMemo(() => codec.decode(raw), [raw, codec]);

  const setValue = (next: T) => {
    const params = new URLSearchParams(search);
    const encoded = codec.encode(next);
    if (encoded == null) params.delete(key);
    else params.set(key, encoded);
    setSearch(params, { replace: options?.replace ?? true });
  };

  return useMemo(() => [value ?? fallback, setValue] as const, [value, fallback]);
}
