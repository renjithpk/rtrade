import type { ReactNode } from "react";

type MarketLayoutProps = {
  controls: ReactNode;   // left column
  charts: ReactNode;     // right column
  className?: string;
};

export default function MarketLayout({ controls, charts, className }: MarketLayoutProps) {
  return (
    <div className={["market", className].filter(Boolean).join(" ")}>
      <div className="market__container">
        <h1 className="text-2xl font-bold mb-4">Market</h1>

        <div className="market__grid">
          <aside className="market__controls">{controls}</aside>
          <main className="market__charts min-w-0">{charts}</main>
        </div>
      </div>
    </div>
  );
}
