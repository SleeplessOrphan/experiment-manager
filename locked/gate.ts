// LOCKED. Gate for accuracy jobs (prompt tuning): compares challenger and champion question by
// question on the locked test. Plain code, no AI.
import type { EvalSummary, GateDecision } from "../manager/job";

export type AccuracyGateRules = {
  marginPoints: number; // percentage points the challenger must win by
  maxPValue: number; // paired sign test threshold
  avgOutputTokensRatio: number; // challenger may use at most this times the champion's output tokens
};

/** One-sided sign test: the chance of at least `wins` out of wins + losses flips by luck alone. */
export function signTestPValue(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  let p = 0;
  for (let k = wins; k <= n; k++) p += Math.exp(logChoose(n, k) - n * Math.LN2);
  return Math.min(1, p);
}

function logChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** `items` hold 1 for a right answer and 0 for a wrong one; `details.avgOutputTokens` is answer length. */
export function accuracyGate(champion: EvalSummary, challenger: EvalSummary, rules: AccuracyGateRules): GateDecision {
  const ids = Object.keys(challenger.items);
  if (ids.length !== Object.keys(champion.items).length || ids.some((id) => !(id in champion.items))) {
    throw new Error("Champion and challenger were scored on different question sets");
  }
  let wins = 0;
  let losses = 0;
  for (const id of ids) {
    if (challenger.items[id] > champion.items[id]) wins++;
    if (challenger.items[id] < champion.items[id]) losses++;
  }
  const gainPoints = (challenger.score - champion.score) * 100;
  const pValue = signTestPValue(wins, losses);
  const checks = { gainPoints, wins, losses, pValue };
  const limit = champion.details.avgOutputTokens * rules.avgOutputTokensRatio;
  if (challenger.details.avgOutputTokens > limit) {
    return {
      promote: false,
      checks,
      reason: `Answers too long: ${challenger.details.avgOutputTokens.toFixed(0)} output tokens on average, limit ${limit.toFixed(0)}`,
    };
  }
  if (gainPoints < rules.marginPoints) {
    return { promote: false, checks, reason: `Gain of ${gainPoints.toFixed(1)} points is below the ${rules.marginPoints}-point margin` };
  }
  if (pValue > rules.maxPValue) {
    return {
      promote: false,
      checks,
      reason: `${wins} questions flipped right and ${losses} flipped wrong, too likely to be luck (p = ${pValue.toFixed(3)})`,
    };
  }
  return {
    promote: true,
    checks,
    reason: `Won by ${gainPoints.toFixed(1)} points (${wins} flipped right, ${losses} flipped wrong, p = ${pValue.toFixed(3)})`,
  };
}
