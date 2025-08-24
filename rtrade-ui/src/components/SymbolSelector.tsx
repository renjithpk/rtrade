import AsyncSelect from "react-select/async";
import type { GroupBase, MenuPlacement, StylesConfig } from "react-select";

type Props = {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  placeholder?: string;
  className?: string;
  maxResults?: number;
  apiEndpoint?: string; // optional override
};

type Option = { value: string; label: string };

const DEFAULT_MAX = 50;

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
    const base = (import.meta as any).env?.VITE_API_BASE ?? "";
    const prefix = base ? base.replace(/\/$/, "") : "";
    url = `${prefix}/api/v1/market/search?${qs.toString()}`;
  }
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({ results: [] })) as { results?: any[] };
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r: any) => ({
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
}: Props) {
  const loadOptions = (inputValue: string): Promise<Option[]> =>
    fetchOptions(inputValue, maxResults, apiEndpoint).catch(() => []);

  const styles: StylesConfig<Option, false, GroupBase<Option>> = {
    control: (base: any, state: any) => ({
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
    valueContainer: (base: any) => ({
      ...base,
      padding: "0 var(--space-sm)",
    }),
    indicatorsContainer: (base: any) => ({
      ...base,
      height: "var(--input-height)",
    }),
    dropdownIndicator: (base: any) => ({
      ...base,
      padding: "0 6px",
      color: "var(--text-muted)",
      '&:hover': { color: "var(--text)" },
    }),
    clearIndicator: (base: any) => ({ ...base, padding: "0 6px" }),
    menu: (base: any) => ({
      ...base,
      background: "var(--bg-elevated)",
      border: "1px solid var(--border-light)",
      boxShadow: "var(--shadow-md)",
      zIndex: 1000,
    }),
    option: (base: any, state: any) => ({
      ...base,
      fontSize: "var(--font-size-sm)",
      background: state.isSelected
        ? "var(--primary)"
        : state.isFocused
          ? "var(--card-hover)"
          : "transparent",
      color: state.isSelected ? "#fff" : "var(--text)",
    }),
    input: (base: any) => ({ ...base, color: "var(--text)" }),
    singleValue: (base: any) => ({ ...base, color: "var(--text)" }),
    placeholder: (base: any) => ({ ...base, color: "var(--text-weak)" }),
  };

  // react-select expects an object for value; we can synthesize from string
  const selected: Option | null = value ? { value, label: value } : null;
  const placement: MenuPlacement = "auto";

  return (
    <AsyncSelect
      inputId={id}
      className={className}
  classNamePrefix="ss"
      cacheOptions
      defaultOptions={false}
      loadOptions={loadOptions}
  onChange={(opt: Option | null) => onChange(opt?.value ?? "")}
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
