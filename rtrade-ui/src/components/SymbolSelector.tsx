import AsyncSelect from "react-select/async";
import { useEffect, useState } from "react";
import type { MenuPlacement, StylesConfig } from "react-select";

type Props = {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  placeholder?: string;
  className?: string;
  maxResults?: number;
  apiEndpoint?: string; // optional override
  /**
   * If true, when the user starts typing the input will clear the current selection
   * (calls onChange("")). Defaults to true to match the requested behaviour.
   */
  clearOnInput?: boolean;
  /**
   * If true, when the input is focused the current selection will be cleared
   * (calls onChange("")). Default is false because clearing on focus can be
   * surprising; prefer selecting all text instead in most cases.
   */
  clearOnFocus?: boolean;
  /**
   * Maximum number of recent symbols to keep in localStorage
   */
  recentsMax?: number;
};

type Option = { value: string; label: string };

type SearchResult = { symbol: string; display_name?: string };

const DEFAULT_MAX = 50;
const RECENTS_KEY = "rtrade.recentSymbols.v1";
const DEFAULT_RECENTS_MAX = 10;

async function fetchOptions(q: string, limit: number, apiEndpoint?: string, signal?: AbortSignal): Promise<Option[]> {
  if (!q.trim()) return [];
  const qs = new URLSearchParams({ q: q.trim(), limit: String(limit) });
  // When debug=1 in URL, add provider=csv so backend uses CSV provider without headers
  try {
    if (typeof window !== 'undefined') {
      const debug = new URLSearchParams(window.location.search).get('debug') === '1';
      if (debug) qs.set('provider', 'csv');
    }
  } catch { /* no-op */ }
  let url: string;
  if (apiEndpoint) {
    const ep = apiEndpoint.replace(/\/$/, "");
    if (/\?/u.test(ep)) url = `${ep}&${qs.toString()}`;
    else if (/search(\/)?$/u.test(ep)) url = `${ep}?${qs.toString()}`;
    else url = `${ep}/api/v1/market/search?${qs.toString()}`;
  } else {
    const base = (import.meta as { env?: { VITE_API_BASE?: string } }).env?.VITE_API_BASE ?? "";
    const prefix = base ? base.replace(/\/$/, "") : "";
    url = `${prefix}/api/v1/market/search?${qs.toString()}`;
  }
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({ results: [] })) as { results?: SearchResult[] };
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r: SearchResult) => ({
    value: r.symbol,
    label: r.display_name ? `${r.symbol} — ${r.display_name}` : r.symbol,
  }));
}

export default function SymbolSelector({
  value,
  onChange,
  id,
  placeholder,
  className,
  maxResults = DEFAULT_MAX,
  apiEndpoint,
  clearOnInput = true,
  recentsMax = DEFAULT_RECENTS_MAX,
  clearOnFocus = false,
}: Props) {
  const loadOptions = (inputValue: string): Promise<Option[]> =>
    fetchOptions(inputValue, maxResults, apiEndpoint).catch(() => []);

  // Recent symbols shown when the input is empty. Persisted in localStorage.
  const [recentOptions, setRecentOptions] = useState<Option[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      const raw = localStorage.getItem(RECENTS_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw) as string[];
      if (!Array.isArray(list)) return [];
      return list.slice(0, recentsMax).map((s) => ({ value: s, label: s }));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    // If recentsMax changes, trim the stored list
    try {
      if (typeof window === "undefined") return;
      const raw = localStorage.getItem(RECENTS_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as string[];
      if (!Array.isArray(list)) return;
      const trimmed = list.slice(0, recentsMax);
      if (trimmed.length !== list.length) {
        localStorage.setItem(RECENTS_KEY, JSON.stringify(trimmed));
        setRecentOptions(trimmed.map((s) => ({ value: s, label: s })));
      }
    } catch {
      // no-op
    }
  }, [recentsMax]);

  const pushRecent = (sym: string) => {
    if (!sym) return;
    try {
      if (typeof window === "undefined") return;
      const raw = localStorage.getItem(RECENTS_KEY);
      const list = Array.isArray(raw ? JSON.parse(raw) : []) ? (raw ? JSON.parse(raw) as string[] : []) : [];
      // de-dup and move to front
      const next = [sym, ...list.filter((s) => s !== sym)].slice(0, recentsMax);
      localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
      setRecentOptions(next.map((s) => ({ value: s, label: s })));
    } catch {
      // ignore storage failures
    }
  };

  const handleInputChange = (input: string) => {
    // When user types and clearOnInput is enabled, clear the controlled value
    if (clearOnInput && input && value) {
      try {
        // notify parent to clear selection
        onChange("");
      } catch {
        // ignore
      }
    }
    return input;
  };

  const handleFocus = () => {
    if (clearOnFocus && value) {
      try {
        onChange("");
      } catch {
        // ignore
      }
    }
  };

  const styles: StylesConfig = {
    control: (base: Record<string, unknown>, state: Record<string, unknown>) => ({
      ...base,
      minHeight: "var(--input-height)",
      height: "var(--input-height)",
      background: "var(--bg-elevated)",
      borderColor: state.isFocused ? "var(--primary)" : "var(--border-light)",
      boxShadow: state.isFocused ? "0 0 0 1px var(--primary-focus)" : "none",
      '&:hover': { borderColor: state.isFocused ? "var(--primary)" : "var(--border-light)" },
      borderRadius: "var(--radius-sm)",
      fontSize: "var(--font-size-sm)",
    }),
    valueContainer: (base: Record<string, unknown>) => ({
      ...base,
      padding: "0 var(--space-sm)",
    }),
    indicatorsContainer: (base: Record<string, unknown>) => ({
      ...base,
      height: "var(--input-height)",
    }),
    dropdownIndicator: (base: Record<string, unknown>) => ({
      ...base,
      padding: "0 6px",
      color: "var(--text-muted)",
      '&:hover': { color: "var(--text)" },
    }),
    clearIndicator: (base: Record<string, unknown>) => ({ ...base, padding: "0 6px" }),
    menu: (base: Record<string, unknown>) => ({
      ...base,
      background: "var(--bg-elevated)",
      border: "1px solid var(--border-light)",
      boxShadow: "var(--shadow-md)",
      zIndex: 1000,
    }),
    option: (base: Record<string, unknown>, state: Record<string, unknown>) => ({
      ...base,
      fontSize: "var(--font-size-sm)",
      background: state.isSelected
        ? "var(--primary)"
        : state.isFocused
          ? "var(--card-hover)"
          : "transparent",
      color: state.isSelected ? "#fff" : "var(--text)",
    }),
    input: (base: Record<string, unknown>) => ({ ...base, color: "var(--text)" }),
    singleValue: (base: Record<string, unknown>) => ({ ...base, color: "var(--text)" }),
    placeholder: (base: Record<string, unknown>) => ({ ...base, color: "var(--text-weak)" }),
  };

  // react-select expects an object for value; we can synthesize from string
  const selected: Option | null = value ? { value, label: value } : null;
  const placement: MenuPlacement = "auto";
  // Group recent options under a header for clarity when shown as default options
  const groupedDefaultOptions = recentOptions.length > 0
    ? [{ label: "Recent", options: recentOptions }]
    : [];

  return (
    <AsyncSelect
      inputId={id}
      className={className}
      classNamePrefix="ss"
      cacheOptions
      defaultOptions={groupedDefaultOptions as unknown as Option[]}
      loadOptions={loadOptions}
      onChange={(opt: Option | null) => {
        const v = opt?.value ?? "";
        if (v) pushRecent(v);
        onChange(v);
      }}
      onInputChange={handleInputChange}
      onFocus={handleFocus}
      value={selected}
      placeholder={placeholder}
      isClearable
      styles={styles}
      menuPlacement={placement}
      menuPortalTarget={undefined}
      components={{ IndicatorSeparator: () => null }}
    />
  );
}
