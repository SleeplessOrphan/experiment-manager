import { existsSync, readFileSync } from "node:fs";
import type { Bar, Series } from "./features";

export const STOCKS = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA"];
export const HORIZON = 5; // trading days ahead

/** Fixed periods. The loop can't move them; Kirsten rolls them forward by hand. */
export const PERIODS = {
  train: { from: "2014-01-01", to: "2022-12-31" },
  dev: { from: "2023-01-01", to: "2024-12-31" },
  test: { from: "2025-01-01", to: "2026-06-30" },
} as const;
export type Period = keyof typeof PERIODS;

export const priceDir = () => process.env.PRICE_DATA_DIR ?? "locked/data/prices";

export function readBars(ticker: string): Bar[] {
  const file = `${priceDir()}/${ticker}.csv`;
  if (!existsSync(file)) throw new Error(`Missing ${file}. Run the "Freeze price data" workflow first.`);
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [date, open, high, low, close, volume] = line.split(",");
      return { date, open: +open, high: +high, low: +low, close: +close, volume: +volume };
    });
}

/** Lines up a stock with SPY and VIX so that index t is the same date in all three. */
export function alignedSeries(ticker: string, cache = new Map<string, Bar[]>()): Series {
  const get = (t: string) => {
    if (!cache.has(t)) cache.set(t, readBars(t));
    return cache.get(t)!;
  };
  const spyBy = new Map(get("SPY").map((b) => [b.date, b]));
  const vixBy = new Map(get("VIX").map((b) => [b.date, b]));
  const bars = get(ticker).filter((b) => spyBy.has(b.date) && vixBy.has(b.date));
  return { bars, spy: bars.map((b) => spyBy.get(b.date)!), vix: bars.map((b) => vixBy.get(b.date)!) };
}

/**
 * Days t whose forecast belongs to a period. A day counts only if its outcome (5 days later) also
 * falls inside the same period, so labels never reach into the next period (a 5-day gap).
 */
export function daysIn(bars: Bar[], period: Period, warmup: number): number[] {
  const { from, to } = PERIODS[period];
  const out: number[] = [];
  for (let t = warmup; t + HORIZON < bars.length; t++) {
    if (bars[t].date >= from && bars[t + HORIZON].date <= to) out.push(t);
  }
  return out;
}

export const label = (bars: Bar[], t: number): 0 | 1 => (bars[t + HORIZON].close > bars[t].close ? 1 : 0);
