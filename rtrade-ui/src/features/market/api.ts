import { http } from "../../lib/http";
import type { OHLCVResponse, Interval, Adjust } from "./types";

export async function downloadYahoo(
  symbol: string,
  period = "1y",
  interval: Interval = "1d"
) {
  await http.post(`/api/v1/market/download/yf`, null, {
    params: { symbol, period, interval },
  });
}

export async function fetchOHLCV(args: {
  symbol: string;
  interval?: Interval;
  start?: string;
  end?: string;
  adjust?: Adjust;
}): Promise<OHLCVResponse> {
  const { symbol, interval, start, end, adjust } = args;
  const r = await http.get<OHLCVResponse>(`/api/v1/market/ohlcv`, {
    params: { symbol, interval, start, end, adjust },
  });
  return r.data;
}
