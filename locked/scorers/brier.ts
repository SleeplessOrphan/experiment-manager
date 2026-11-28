// LOCKED. Scores probability forecasts. Plain code.

export type Forecast = { date: string; ticker: string; p: number; up: 0 | 1 };

const brier = (fs: Forecast[], p: (f: Forecast) => number) =>
  fs.reduce((s, f) => s + (p(f) - f.up) ** 2, 0) / fs.length;

/**
 * Brier skill score: 1 - (forecast Brier score / Brier score of always guessing the base rate).
 * 0 means no better than the base rate; above 0 is skill. `baseRate` is each stock's up-rate in
 * the training period, so the comparison never uses test outcomes.
 */
export function brierSkill(fs: Forecast[], baseRate: Record<string, number>): number {
  if (fs.length === 0) return 0;
  const model = brier(fs, (f) => f.p);
  const base = brier(fs, (f) => baseRate[f.ticker]);
  return base === 0 ? 0 : 1 - model / base;
}

export const quarterOf = (date: string) => `${date.slice(0, 4)}Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;

export function groupBy<T>(xs: T[], key: (x: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const x of xs) (out[key(x)] ??= []).push(x);
  return out;
}
