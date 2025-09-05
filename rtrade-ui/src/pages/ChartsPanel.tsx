import type { OHLCVRow } from "../features/market/types";
import type { IndicatorKind } from "../lib/indicators";
import type { IndicatorInstance } from "../lib/indicators.types";
import CandleChart from "../components/charts/CandleChart";
import VolumeChart from "../components/charts/VolumeChart";
import styles from "./ChartsPanel.module.css";

type Props = {
  name: string;
  rows: OHLCVRow[];
  isLoading?: boolean;
  error?: string | null;
  indicator?: IndicatorKind;
  indicatorInstances?: IndicatorInstance[];

  onBrush?: (t0ISO: string, t1ISO: string) => void;
  onWheel?: (e: React.WheelEvent<HTMLDivElement>) => void;
  sessionBreaks?: string[];
};

export default function ChartsPanel({
  name, rows, isLoading, error, indicator = "none", indicatorInstances, onBrush, onWheel, sessionBreaks
}: Props) {
  return (
    <>
  <div className={["card", styles.cardChart].join(" ")} onWheel={onWheel}>
        <h2 className={["card__title", styles.title].join(" ")}>Candles</h2>
        {isLoading ? (
          <div className={styles.loading}>Loading candles…</div>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          <div className={[styles.chartInner, styles["chart--candle"]].join(" ")}>
            <CandleChart
              rows={rows}
              name={name}
              indicator={indicator}
              indicatorInstances={indicatorInstances}
              onBrush={onBrush}
              enableZoomPan
              sessionBreaks={sessionBreaks}
              className={undefined}
            />
          </div>
        )}
      </div>

  <div className={["card", styles.cardChart].join(" ")}>
        <h2 className={["card__title", styles.title].join(" ")}>Volume</h2>
        {isLoading ? (
          <div className={styles.loading}>Loading volume…</div>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          <div className={[styles.chartInner, styles["chart--volume"]].join(" ")}>
            <VolumeChart rows={rows} name={name} className={undefined} />
          </div>
        )}
      </div>
    </>
  );
}
