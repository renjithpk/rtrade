import type { ReactNode } from "react";
import styles from "./market.module.css";

type MarketLayoutProps = {
  controls: ReactNode;   // left column
  charts: ReactNode;     // right column
  className?: string;
};

export default function MarketLayout({ controls, charts, className }: MarketLayoutProps) {
  return (
    <div className={[styles.market, className].filter(Boolean).join(" ")}>
      <div className={styles.market__container}>
  <h1 className={styles.pageTitle}>Market</h1>

        <div className={styles.market__grid}>
          <aside className={styles.market__controls}>{controls}</aside>
          <main className={[styles.market__charts, "min-w-0"].join(" ")}>{charts}</main>
        </div>
      </div>
    </div>
  );
}
