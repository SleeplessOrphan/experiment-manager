import { describe, expect, it } from "vitest";
import { accuracyGate as decide, signTestPValue } from "../locked/gate";
import type { EvalSummary } from "../manager/job";
import { extractAnswer, isCorrect, overlapsTest } from "../locked/scorers/gsm8k";
import { SpendTracker, BudgetExceeded, monthlyStop } from "../locked/spend";
import type { LedgerEntry } from "../manager/ledger";

const summary = (right: boolean[], tokens = 100): EvalSummary => ({
  score: right.filter(Boolean).length / right.length,
  details: { avgOutputTokens: tokens },
  items: Object.fromEntries(right.map((r, i) => [`q${i}`, r ? 1 : 0])),
});

describe("gsm8k scorer", () => {
  it("takes the number after the last ####", () => {
    expect(extractAnswer("3 + 4 = 7 so #### 7")).toBe("7");
    expect(extractAnswer("first #### 2, then #### 1,234")).toBe("1234");
  });
  it("falls back to the last number", () => {
    expect(extractAnswer("She pays $1,250.50 in total.")).toBe("1250.50");
    expect(extractAnswer("no numbers")).toBeNull();
  });
  it("compares numerically", () => {
    expect(isCorrect("#### 5.0", "5")).toBe(true);
    expect(isCorrect("#### -3", "3")).toBe(false);
  });
  it("spots test questions pasted into a prompt", () => {
    const q = "Janet has 3 apples and buys 4 more at the corner shop. How many apples does she have now?";
    expect(overlapsTest(`Example: ${q}`, [q])).toBe(true);
    expect(overlapsTest("Be careful with units.", [q])).toBe(false);
  });
});

describe("gate", () => {
  const rules = { marginPoints: 3, maxPValue: 0.1, avgOutputTokensRatio: 1.2 };
  const champ = summary(Array.from({ length: 100 }, (_, i) => i < 60));

  it("promotes a clear win", () => {
    const chal = summary(Array.from({ length: 100 }, (_, i) => i < 70));
    const d = decide(champ, chal, rules);
    expect(d.promote).toBe(true);
    expect(d.checks.wins).toBe(10);
    expect(d.checks.losses).toBe(0);
  });
  it("rejects a win below the margin", () => {
    const chal = summary(Array.from({ length: 100 }, (_, i) => i < 62));
    expect(decide(champ, chal, rules).promote).toBe(false);
  });
  it("rejects a win that is mostly churn", () => {
    // 4-point gain, but from 20 flips right against 16 flips wrong
    const chal = summary(Array.from({ length: 100 }, (_, i) => (i >= 16 && i < 60) || (i >= 60 && i < 80)));
    const d = decide(champ, chal, rules);
    expect(d.checks.gainPoints).toBeCloseTo(4);
    expect(d.promote).toBe(false);
  });
  it("rejects answers that got too long", () => {
    const chal = summary(Array.from({ length: 100 }, (_, i) => i < 80), 130);
    expect(decide(champ, chal, rules).reason).toMatch(/too long/);
  });
  it("refuses to compare different question sets", () => {
    expect(() => decide(champ, summary([true]), rules)).toThrow();
  });
  it("computes sign test p-values", () => {
    expect(signTestPValue(0, 0)).toBe(1);
    expect(signTestPValue(10, 0)).toBeCloseTo(1 / 1024);
    expect(signTestPValue(5, 5)).toBeGreaterThan(0.5);
  });
});

describe("spend guard", () => {
  it("stops an experiment over its cap", () => {
    const t = new SpendTracker(0.01);
    t.record("claude-haiku-5-5", 10000, 1000); // $0.0015
    expect(() => t.record("claude-sonnet-5-5", 10000, 1000)).toThrow(BudgetExceeded);
  });
  it("stops the month when one more experiment could pass the cap", () => {
    const row = (at: string, costUsd: number) => ({ at, costUsd }) as LedgerEntry;
    const now = new Date("2026-12-15T10:00:00Z");
    const entries = [row("2026-11-30T10:00:00Z", 50), row("2026-12-01T10:00:00Z", 14.8)];
    expect(monthlyStop(entries, now, 15, 0.3)).toMatch(/Monthly cap/);
    expect(monthlyStop(entries.slice(0, 1), now, 15, 0.3)).toBeNull();
  });
});
