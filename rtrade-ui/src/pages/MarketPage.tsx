import { useEffect, useMemo, useState } from "react";
import { useDownloadYahoo, useOHLCV } from "../features/market/hooks";
import type { Interval, Adjust } from "../features/market/types";
import MarketLayout from "./MarketLayout";
import ControlsPanel, { type QuickRange } from "./ControlsPanel";
import ChartsPanel from "./ChartsPanel";
import { DEFAULT_TIMEZONE } from "../lib/config";
// legacy single-select removed from controls; charts still support it as fallback if needed
import { getIndicatorsCatalog } from "../lib/indicators.registry";
import type { IndicatorDefinition, IndicatorInstance } from "../lib/indicators.types";
import IndicatorManager from "../components/IndicatorManager";

/** Same interval set you had before (Yahoo-style) */
const intervals: Interval[] = [
  "1m", "5m", "15m", "1h", "1d", "1wk",
];

/** Date -> "YYYY-MM-DD" (local) */
const fmt = (d: Date | null) =>
  d ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}` : undefined;

/** keep start<=end when user picks */
const clampRange = (s: Date | null, e: Date | null) => {
  if (s && e && s > e) return { start: s, end: s };
  return { start: s, end: e };
};

const isIntraday = (i: Interval) => /m$|h$/.test(i); // minutes/hours

function addMonths(d: Date, n: number) { const x = new Date(d); x.setMonth(x.getMonth()+n); return x; }
function addYears(d: Date, n: number) { const x = new Date(d); x.setFullYear(x.getFullYear()+n); return x; }
function startOfYear(d: Date) { return new Date(d.getFullYear(), 0, 1); }

export default function MarketPage() {
  const [symbol, setSymbol] = useState("INFY.NS");
  const [interval, setInterval] = useState<Interval>("1d");
  const [adjust, setAdjust] = useState<Adjust>("split");
  const [indicatorCatalog, setIndicatorCatalog] = useState<IndicatorDefinition[]>([]);
  const [indicatorInstances, setIndicatorInstances] = useState<IndicatorInstance[]>([]);

  // Load indicator catalog (local provider now, backend later)
  useEffect(() => {
    (async () => {
      try { setIndicatorCatalog(await getIndicatorsCatalog()); } catch { /* no-op */ }
    })();
  }, []);

  // Date objects for pickers
  const [startDate, _setStartDate] = useState<Date | null>(null);
  const [endDate, _setEndDate] = useState<Date | null>(null);

  const setStartDate = (d: Date | null) => {
    const { start, end } = clampRange(d, endDate);
    _setStartDate(start);
    _setEndDate(end);
  };
  const setEndDate = (d: Date | null) => {
    const { start, end } = clampRange(startDate, d);
    _setStartDate(start);
    _setEndDate(end);
  };

    // API params as strings when present. For intraday intervals send full
    // ISO timestamps (with time and Z) so backend can interpret ranges
    // correctly. For daily/weekly, keep date-only strings.
    const opts = useMemo(() => {
      const startStr = startDate ? (isIntraday(interval) ? startDate.toISOString() : fmt(startDate)) : undefined;
      const endStr = endDate ? (isIntraday(interval) ? endDate.toISOString() : fmt(endDate)) : undefined;
      return { interval, adjust, start: startStr, end: endStr, response_tz: DEFAULT_TIMEZONE };
    }, [interval, adjust, startDate, endDate]);

  const { data, isLoading, error, refetch } = useOHLCV(symbol, opts);
  const dly = useDownloadYahoo();

  const doDownload = async () => {
    await dly.run({ symbol, period: "1y", interval });
    await refetch();
  };

  // ---- Quick ranges / Zoom & Pan / Session breaks ----
  const latestDataDate = useMemo(() => {
    const last = data?.rows?.[data.rows.length - 1];
    if (!last) return null;
    const t = new Date(last.ts);
    return isNaN(+t) ? null : t;
  }, [data?.rows]);

  const setQuickRange = (qr: QuickRange) => {
    if (qr === "MAX") { _setStartDate(null); _setEndDate(null); return; }
    const anchor = latestDataDate ?? new Date();
    let s: Date; const e: Date = anchor;
    switch (qr) {
      case "1M": s = addMonths(anchor, -1); break;
      case "3M": s = addMonths(anchor, -3); break;
      case "6M": s = addMonths(anchor, -6); break;
      case "1Y": s = addYears(anchor, -1); break;
      case "YTD": s = startOfYear(anchor); break;
      default:   s = addMonths(anchor, -3);
    }
    const { start, end } = clampRange(s, e);
    _setStartDate(start); _setEndDate(end);
  };

  const getCurrentWindow = () => {
    const end = endDate ?? latestDataDate ?? new Date();
    const start = startDate ?? addMonths(end, -6);
    return { start, end };
  };
  const panWindow = (dir: 1 | -1) => {
    const { start, end } = getCurrentWindow();
    const span = +end - +start;
    const delta = span * 0.1 * dir; // 10%
    _setStartDate(new Date(+start + delta));
    _setEndDate(new Date(+end + delta));
  };
  const zoomWindow = (factor: number) => {
    const { start, end } = getCurrentWindow();
    const right = +end;
    const span = Math.max(24*3600*1000, (+end - +start) * factor); // >= 1 day
    const newStart = new Date(right - span);
    const newEnd = new Date(right);
    const { start: s, end: e } = clampRange(newStart, newEnd);
    _setStartDate(s); _setEndDate(e);
  };
  const onWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      zoomWindow(e.deltaY < 0 ? 0.9 : 1.1);
    } else {
      panWindow(e.deltaY < 0 ? -1 : 1);
    }
  };
  const handleBrush = (t0: string, t1: string) => {
    const d0 = new Date(t0), d1 = new Date(t1);
    if (isNaN(+d0) || isNaN(+d1)) return;
    const { start, end } = clampRange(d0, d1);
    _setStartDate(start); _setEndDate(end);
  };

  const sessionBreaks = useMemo(() => {
    if (!isIntraday(interval) || !data?.rows?.length) return [];
    const breaks: string[] = [];
    let prevDay = "";
    for (const r of data.rows) {
      const d = new Date(r.ts);
      if (isNaN(+d)) continue;
      const key = `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
      if (prevDay && key !== prevDay) {
        const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        breaks.push(midnight.toISOString());
      }
      prevDay = key;
    }
    return breaks;
  }, [data?.rows, interval]);

  return (
    <MarketLayout
      controls={
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <ControlsPanel
          symbol={symbol}
          interval={interval}
          adjust={adjust}
          startDate={startDate}
          endDate={endDate}
          intervals={intervals}
          onSymbolChange={setSymbol}
          onIntervalChange={setInterval}
          onAdjustChange={setAdjust}
          onStartDateChange={setStartDate}
          onEndDateChange={setEndDate}
          onQuickRange={setQuickRange}
          onRefresh={refetch}
          onDownload={doDownload}
          isDownloading={dly.isLoading}
          error={dly.error || error}
          />
          <div className="card" style={{ padding: 12 }}>
            <h3 className="card__title" style={{ marginBottom: 8 }}>Indicators</h3>
            <IndicatorManager catalog={indicatorCatalog} instances={indicatorInstances} onChange={setIndicatorInstances} />
          </div>
        </div>
      }
      charts={
        <ChartsPanel
          name={data?.symbol ?? symbol}
          rows={data?.rows ?? []}
          indicatorInstances={indicatorInstances}
          isLoading={isLoading}
          error={error || null}
          onBrush={handleBrush}
          onWheel={onWheel}
          sessionBreaks={sessionBreaks}
        />
      }
    />
  );
}
