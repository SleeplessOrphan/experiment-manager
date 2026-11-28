import { describe, expect, it } from "vitest";
import { forecastGate } from "../locked/forecast-gate";
import { findLookahead } from "../locked/lookahead";
import { brierSkill, quarterOf } from "../locked/scorers/brier";
import { alignedSeries, daysIn, HORIZON } from "../jobs/forecasting/data";
import { FEATURES, type Series } from "../jobs/forecasting/features";
import { forecastingJob } from "../jobs/forecasting/job";
import { loadExperiment } from "../manager/experiment";
import type { EvalSummary } from "../manager/job";

const exp = loadExperiment("forecasting");

describe("look-ahead test", () => {
  it("passes every signal on the menu", () => {
    const s = alignedSeries("NVDA");
    const days = [260, 900, 1800, 2600, s.bars.length - 6];
    const fns = Object.fromEntries(Object.entries(FEATURES).map(([k, f]) => [k, f.fn]));
    expect(findLookahead(s, fns, days)).toBeNull();
  });
  it("catches a signal that peeks at tomorrow", () => {
    const s = alignedSeries("SPY");
    const cheat = (x: Series, t: number) => (x.bars[t + 1]?.close ?? NaN) / x.bars[t].close - 1;
    expect(findLookahead(s, { cheat }, [500])).toBe("cheat");
  });
  it("rejects a proposal that uses an unknown signal or out-of-range settings", () => {
    const seed = forecastingJob.seed();
    expect(forecastingJob.checkRules(seed, exp)).toBeNull();
    expect(forecastingJob.checkRules({ ...seed, features: ["tomorrow"] }, exp)).toMatch(/Unknown signal/);
    expect(forecastingJob.checkRules({ ...seed, model: { type: "logistic", l2: 50, epochs: 10, learningRate: 0.1 } }, exp)).toMatch(/l2/);
  });
});

describe("periods", () => {
  it("never lets a label reach into the next period", () => {
    const { bars } = alignedSeries("SPY");
    const train = daysIn(bars, "train", 300);
    const dev = daysIn(bars, "dev", 300);
    expect(bars[train[train.length - 1] + HORIZON].date < "2023-01-01").toBe(true);
    expect(bars[dev[0]].date >= "2023-01-01").toBe(true);
    expect(bars[dev[dev.length - 1] + HORIZON].date <= "2024-12-31").toBe(true);
  });
});

describe("brier scorer", () => {
  it("gives 0 skill to the base rate and positive skill to a good forecast", () => {
    const fs = [1, 0, 1, 1].map((up, i) => ({ date: `2025-01-0${i + 1}`, ticker: "SPY", up: up as 0 | 1, p: 0.75 }));
    expect(brierSkill(fs, { SPY: 0.75 })).toBeCloseTo(0);
    const sharp = fs.map((f) => ({ ...f, p: f.up ? 0.9 : 0.2 }));
    expect(brierSkill(sharp, { SPY: 0.75 })).toBeGreaterThan(0);
    expect(quarterOf("2025-08-14")).toBe("2025Q3");
  });
});

describe("forecast gate", () => {
  const rules = { margin: 0.003, minQuartersBetter: 4, maxTickerDrop: 0.005 };
  const make = (score: number, quarters: number[], tickers: number[] = [0, 0], seeds = [score, score, score]): EvalSummary => ({
    score,
    items: Object.fromEntries(quarters.map((v, i) => [`q:Q${i}`, v])),
    details: {
      ...Object.fromEntries(tickers.map((v, i) => [`ticker:T${i}`, v])),
      ...Object.fromEntries(seeds.map((v, i) => [`seed:${i}`, v])),
    },
  });
  const champ = make(0.001, [0, 0, 0, 0, 0, 0]);

  it("promotes a broad, steady win", () => {
    expect(forecastGate(champ, make(0.006, [1, 1, 1, 1, -1, -1]), rules).promote).toBe(true);
  });
  it("rejects a win from one lucky stretch", () => {
    expect(forecastGate(champ, make(0.006, [1, 1, -1, -1, -1, -1]), rules).reason).toMatch(/quarters/);
  });
  it("rejects a win that hurts one stock", () => {
    expect(forecastGate(champ, make(0.006, [1, 1, 1, 1, 1, 1], [0.02, -0.01]), rules).reason).toMatch(/T1/);
  });
  it("rejects a win that one seed doesn't share", () => {
    expect(forecastGate(champ, make(0.006, [1, 1, 1, 1, 1, 1], [0, 0], [0.01, 0.008, 0.0005]), rules).reason).toMatch(/seed 2/);
  });
});
