import type { OHLCVRow } from "../features/market/types";
import CandleChart from "../components/charts/CandleChart";
import VolumeChart from "../components/charts/VolumeChart";

type Props = {
  name: string;
  rows: OHLCVRow[];
  isLoading?: boolean;
  error?: string | null;

  onBrush?: (t0ISO: string, t1ISO: string) => void;
  onWheel?: (e: React.WheelEvent<HTMLDivElement>) => void;
  sessionBreaks?: string[];
};

export default function ChartsPanel({
  name, rows, isLoading, error, onBrush, onWheel, sessionBreaks
}: Props) {
  return (
    <>
      <div className="card bg-white rounded-2xl shadow p-4 chart chart--candle" onWheel={onWheel}>
        <h2 className="card__title mb-2">Candles</h2>
        {isLoading ? (
          <div className="text-sm text-gray-600">Loading candles…</div>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          <CandleChart
            rows={rows}
            name={name}
            onBrush={onBrush}
            enableZoomPan
            sessionBreaks={sessionBreaks}
          />
        )}
      </div>

      <div className="card bg-white rounded-2xl shadow p-4 chart chart--volume">
        <h2 className="card__title mb-2">Volume</h2>
        {isLoading ? (
          <div className="text-sm text-gray-600">Loading volume…</div>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          <VolumeChart rows={rows} name={name} />
        )}
      </div>
    </>
  );
}
