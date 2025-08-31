import type { IndicatorDefinition, IndicatorInstance, IndicatorProvider, IndicatorResult } from "./indicators.types";
import type { OHLCVRow } from "../features/market/types";
import { bollinger, ema, sma } from "./indicators";

const catalog: IndicatorDefinition[] = [
  {
    id: "sma",
    name: "Simple Moving Average",
    kind: "overlay",
    yAxis: "price",
    lines: 1,
    defaults: { period: 20 },
    paramsSchema: {
      type: "object",
      properties: { period: { type: "integer", minimum: 1, maximum: 10000, default: 20 } },
      required: ["period"],
    },
  },
  {
    id: "ema",
    name: "Exponential Moving Average",
    kind: "overlay",
    yAxis: "price",
    lines: 1,
    defaults: { period: 20 },
    paramsSchema: {
      type: "object",
      properties: { period: { type: "integer", minimum: 1, maximum: 10000, default: 20 } },
      required: ["period"],
    },
  },
  {
    id: "bb",
    name: "Bollinger Bands",
    kind: "overlay",
    yAxis: "price",
    lines: 3,
    defaults: { period: 20, mult: 2 },
    paramsSchema: {
      type: "object",
      properties: {
        period: { type: "integer", minimum: 1, maximum: 10000, default: 20 },
        mult: { type: "number", minimum: 0.1, maximum: 10, default: 2 },
      },
      required: ["period", "mult"],
    },
  },
];

export const LocalIndicatorProvider: IndicatorProvider = {
  async getCatalog() { return catalog; },

  async compute(rows: OHLCVRow[], instances: IndicatorInstance[]) {
    const x = rows.map(r => r.ts);
    const close = rows.map(r => r.c);
    const out: Record<string, IndicatorResult> = {};
    for (const inst of instances) {
      if (inst.id === "sma") {
        const period = Number(inst.params?.period ?? 20);
        const y = sma(close, period);
        out[inst.key] = { id: inst.id, params: inst.params, kind: "overlay", yAxis: "price", x, lines: [{ name: `SMA ${period}`, y }] };
      } else if (inst.id === "ema") {
        const period = Number(inst.params?.period ?? 20);
        const y = ema(close, period);
        out[inst.key] = { id: inst.id, params: inst.params, kind: "overlay", yAxis: "price", x, lines: [{ name: `EMA ${period}`, y }] };
      } else if (inst.id === "bb") {
        const period = Number(inst.params?.period ?? 20);
        const mult = Number(inst.params?.mult ?? 2);
        const bb = bollinger(close, period, mult);
        out[inst.key] = {
          id: inst.id, params: inst.params, kind: "overlay", yAxis: "price", x,
          lines: [
            { name: `BB Upper`, y: bb.upper },
            { name: `BB Middle`, y: bb.middle },
            { name: `BB Lower`, y: bb.lower },
          ],
        };
      }
    }
    return out;
  },
};
