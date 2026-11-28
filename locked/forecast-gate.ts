// LOCKED. Gate for the forecasting job. Plain code, no AI.
import type { EvalSummary, GateDecision } from "../manager/job";

export type ForecastGateRules = {
  margin: number; // Brier skill score points the challenger must win by
  minQuartersBetter: number; // test quarters where the challenger must beat the champion
  maxTickerDrop: number; // no stock may get worse than the champion by more than this
};

/**
 * `items` hold the Brier skill score per test quarter (keys like q:2025Q1).
 * `details` hold per-stock scores (keys like ticker:SPY) and per-seed scores (keys like seed:0).
 */
export function forecastGate(champion: EvalSummary, challenger: EvalSummary, rules: ForecastGateRules): GateDecision {
  const gain = challenger.score - champion.score;
  const quarters = Object.keys(champion.items);
  const better = quarters.filter((q) => (challenger.items[q] ?? -Infinity) > champion.items[q]).length;
  const tickers = Object.keys(champion.details).filter((k) => k.startsWith("ticker:"));
  const drops = tickers.map((k) => ({ k, drop: champion.details[k] - (challenger.details[k] ?? -Infinity) }));
  const worst = drops.reduce((a, b) => (b.drop > a.drop ? b : a), { k: "", drop: -Infinity });
  const seeds = Object.entries(challenger.details).filter(([k]) => k.startsWith("seed:"));
  const weakSeed = seeds.find(([, v]) => v <= champion.score);
  const checks = { gain, quartersBetter: better, quarters: quarters.length, worstTickerDrop: worst.drop };

  if (gain < rules.margin) {
    return { promote: false, checks, reason: `Skill gain of ${gain.toFixed(4)} is below the ${rules.margin} margin` };
  }
  if (better < rules.minQuartersBetter) {
    return { promote: false, checks, reason: `Better in only ${better} of ${quarters.length} test quarters (needs ${rules.minQuartersBetter})` };
  }
  if (worst.drop > rules.maxTickerDrop) {
    return { promote: false, checks, reason: `${worst.k.slice(7)} got worse by ${worst.drop.toFixed(4)} (limit ${rules.maxTickerDrop})` };
  }
  if (weakSeed) {
    return { promote: false, checks, reason: `Run with ${weakSeed[0].replace(":", " ")} did not beat the champion, so the win depends on luck` };
  }
  return {
    promote: true,
    checks,
    reason: `Skill up ${gain.toFixed(4)}, better in ${better} of ${quarters.length} quarters, every seed ahead`,
  };
}
