/**
 * The feature menu. The loop may switch any of these on or off; it can't add new ones (that is a
 * code change, out of scope for the loop). Every feature uses only data up to and including day t,
 * which the locked look-ahead test (locked/lookahead.ts) checks.
 */
export type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };

/** Prices for one stock, plus the market (SPY) and VIX on the same dates. */
export type Series = { bars: Bar[]; spy: Bar[]; vix: Bar[] };

type FeatureFn = (s: Series, t: number) => number;

const ret = (b: Bar[], t: number, k: number) => b[t].close / b[t - k].close - 1;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const window = (b: Bar[], t: number, k: number) => b.slice(t - k + 1, t + 1);
const dailyReturns = (b: Bar[], t: number, k: number) =>
  Array.from({ length: k }, (_, i) => b[t - i].close / b[t - i - 1].close - 1);

export const FEATURES: Record<string, { about: string; needs: number; fn: FeatureFn }> = {
  ret_1: { about: "Return over the last day", needs: 1, fn: (s, t) => ret(s.bars, t, 1) },
  ret_5: { about: "Return over the last 5 days", needs: 5, fn: (s, t) => ret(s.bars, t, 5) },
  ret_20: { about: "Return over the last 20 days", needs: 20, fn: (s, t) => ret(s.bars, t, 20) },
  ret_60: { about: "Return over the last 60 days", needs: 60, fn: (s, t) => ret(s.bars, t, 60) },
  ma_gap_10: { about: "Price versus its 10-day average", needs: 10, fn: (s, t) => s.bars[t].close / mean(window(s.bars, t, 10).map((b) => b.close)) - 1 },
  ma_gap_50: { about: "Price versus its 50-day average", needs: 50, fn: (s, t) => s.bars[t].close / mean(window(s.bars, t, 50).map((b) => b.close)) - 1 },
  ma_gap_200: { about: "Price versus its 200-day average", needs: 200, fn: (s, t) => s.bars[t].close / mean(window(s.bars, t, 200).map((b) => b.close)) - 1 },
  vol_20: { about: "Volatility of daily returns, last 20 days", needs: 21, fn: (s, t) => std(dailyReturns(s.bars, t, 20)) },
  vol_60: { about: "Volatility of daily returns, last 60 days", needs: 61, fn: (s, t) => std(dailyReturns(s.bars, t, 60)) },
  volume_ratio_20: { about: "Today's volume versus its 20-day average", needs: 20, fn: (s, t) => s.bars[t].volume / (mean(window(s.bars, t, 20).map((b) => b.volume)) || 1) - 1 },
  gap: { about: "Today's open versus yesterday's close", needs: 1, fn: (s, t) => s.bars[t].open / s.bars[t - 1].close - 1 },
  range_1: { about: "Today's high-to-low range as a share of the close", needs: 0, fn: (s, t) => (s.bars[t].high - s.bars[t].low) / s.bars[t].close },
  rsi_14: {
    about: "14-day relative strength index, scaled to -1..1",
    needs: 15,
    fn: (s, t) => {
      const r = dailyReturns(s.bars, t, 14);
      const up = r.filter((x) => x > 0).reduce((a, b) => a + b, 0);
      const down = -r.filter((x) => x < 0).reduce((a, b) => a + b, 0);
      return up + down === 0 ? 0 : (up - down) / (up + down);
    },
  },
  dist_52w_high: { about: "Distance below the 52-week high", needs: 251, fn: (s, t) => s.bars[t].close / Math.max(...window(s.bars, t, 252).map((b) => b.close)) - 1 },
  day_of_week: { about: "Day of the week (Monday -1 to Friday +1)", needs: 0, fn: (s, t) => (new Date(`${s.bars[t].date}T12:00:00Z`).getUTCDay() - 3) / 2 },
  vix_level: { about: "VIX level (market fear gauge), centred on 20", needs: 0, fn: (s, t) => s.vix[t].close / 20 - 1 },
  vix_change_5: { about: "VIX change over 5 days", needs: 5, fn: (s, t) => ret(s.vix, t, 5) },
  spy_ret_5: { about: "Whole-market (SPY) return over 5 days", needs: 5, fn: (s, t) => ret(s.spy, t, 5) },
  spy_ret_20: { about: "Whole-market (SPY) return over 20 days", needs: 20, fn: (s, t) => ret(s.spy, t, 20) },
};

export const FEATURE_NAMES = Object.keys(FEATURES);
export const WARMUP = Math.max(...Object.values(FEATURES).map((f) => f.needs)) + 1;
