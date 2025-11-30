import React, { useMemo } from 'react';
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

// JSON codec: encodes arbitrary objects/arrays as URI-safe JSON string or removes key when empty
export const jsonCodec = <T extends unknown>(fallback: T) : Codec<T> => ({
  encode: (v: T) => {
    try {
      // If value is null/undefined or empty object/array, treat as absent
      if (v == null) return null;
      if (typeof v === 'object') {
        if (Array.isArray(v) && v.length === 0) return null;
        if (!Array.isArray(v) && Object.keys(v as Record<string, unknown>).length === 0) return null;
      }
      const json = JSON.stringify(v);
      return encodeURIComponent(json);
    } catch {
      return null;
    }
  },
  decode: (s: string | null) => {
    try {
      if (!s) return fallback;
      const decoded = decodeURIComponent(s);
      return JSON.parse(decoded) as T;
    } catch {
      return fallback;
    }
  }
});

export function useQueryState<T>(
  key: string,
  fallback: T,
  codec: Codec<T>,
  options?: { replace?: boolean }
) {
  const [search, setSearch] = useSearchParams();
  // Memoize fallback to prevent infinite loops when caller passes new object/array on every render
  const stableFallback = useMemo(() => fallback, []);
  // Memoize codec to prevent infinite loops when caller passes new codec object on every render
  const stableCodec = useMemo(() => codec, []);
  
  // Read raw string once per location change; memoize decoded value by raw content, not by search object identity.
  const raw = useMemo(() => search.get(key), [search, key]);
  const decoded = useMemo(() => stableCodec.decode(raw), [raw, stableCodec]);

  // Mirror value in local state so setters can synchronously update it and avoid
  // races where setSearch (URL update) is asynchronous.
  const [localValue, setLocalValue] = React.useState<T>(() => decoded ?? stableFallback);

  // Keep mirror in sync when the URL-driven value changes externally
  React.useEffect(() => {
    setLocalValue(decoded ?? stableFallback);
  }, [decoded, stableFallback]);

  const setValue = (next: T) => {
    try {
      // update URL
      const params = new URLSearchParams(search);
      const encoded = stableCodec.encode(next);
      if (encoded == null) params.delete(key);
      else params.set(key, encoded);
      setSearch(params, { replace: options?.replace ?? true });
    } finally {
      // update local mirror immediately so callers see the new value synchronously
      setLocalValue(next ?? stableFallback);
    }
  };

  return useMemo(() => [localValue ?? stableFallback, setValue] as const, [localValue, stableFallback, setValue]);
}
