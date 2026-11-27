// LOCKED. The gate decides whether a challenger replaces the champion. Plain code, no AI.

/** The result of running a candidate on one data set. `items` maps each question id to right or wrong. */
export type EvalSummary = {
  score: number; // fraction correct, 0 to 1
  avgOutputTokens: number;
  items: Record<string, boolean>;
};

export type GateRules = {
  marginPoints: number; // percentage points the challenger must win by
  maxPValue: number; // paired sign test threshold
  avgOutputTokensRatio: number; // challenger may use at most this times the champion's output tokens
};

export type GateDecision = {
  promote: boolean;
  reason: string;
  gainPoints: number;
  wins: number; // questions the challenger got right and the champion got wrong
  losses: number; // the reverse
  pValue: number;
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

/** Output tokens the challenger may use on average, given the champion's. */
export function tokenLimit(champion: EvalSummary, rules: GateRules): number {
  return champion.avgOutputTokens * rules.avgOutputTokensRatio;
}

export function decide(champion: EvalSummary, challenger: EvalSummary, rules: GateRules): GateDecision {
  const ids = Object.keys(challenger.items);
  if (ids.length !== Object.keys(champion.items).length || ids.some((id) => !(id in champion.items))) {
    throw new Error("Champion and challenger were scored on different question sets");
  }
  let wins = 0;
  let losses = 0;
  for (const id of ids) {
    if (challenger.items[id] && !champion.items[id]) wins++;
    if (!challenger.items[id] && champion.items[id]) losses++;
  }
  const gainPoints = (challenger.score - champion.score) * 100;
  const pValue = signTestPValue(wins, losses);
  const base = { gainPoints, wins, losses, pValue };
  const limit = tokenLimit(champion, rules);
  if (challenger.avgOutputTokens > limit) {
    return {
      ...base,
      promote: false,
      reason: `Answers too long: ${challenger.avgOutputTokens.toFixed(0)} output tokens on average, limit ${limit.toFixed(0)}`,
    };
  }
  if (gainPoints < rules.marginPoints) {
    return {
      ...base,
      promote: false,
      reason: `Gain of ${gainPoints.toFixed(1)} points is below the ${rules.marginPoints}-point margin`,
    };
  }
  if (pValue > rules.maxPValue) {
    return {
      ...base,
      promote: false,
      reason: `${wins} questions flipped right and ${losses} flipped wrong, too likely to be luck (p = ${pValue.toFixed(3)})`,
    };
  }
  return {
    ...base,
    promote: true,
    reason: `Won by ${gainPoints.toFixed(1)} points (${wins} flipped right, ${losses} flipped wrong, p = ${pValue.toFixed(3)})`,
  };
}
