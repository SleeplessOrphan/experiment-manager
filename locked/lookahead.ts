// LOCKED. Look-ahead test: a feature must give the same value on day t whether or not the data
// after day t exists. If it doesn't, it is peeking at the future. Plain code.
import type { Bar, Series } from "../jobs/forecasting/features";

const cut = (bars: Bar[], t: number) => bars.slice(0, t + 1);

/** Returns the first feature that changes when future data is removed, or null if all are clean. */
export function findLookahead(
  series: Series,
  features: Record<string, (s: Series, t: number) => number>,
  days: number[],
): string | null {
  for (const t of days) {
    const truncated: Series = { bars: cut(series.bars, t), spy: cut(series.spy, t), vix: cut(series.vix, t) };
    for (const [name, fn] of Object.entries(features)) {
      const full = fn(series, t);
      const past = fn(truncated, t);
      if (!(Math.abs(full - past) < 1e-12 || (Number.isNaN(full) && Number.isNaN(past)))) return name;
    }
  }
  return null;
}
