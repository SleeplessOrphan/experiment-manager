import { z } from "zod";
import { forecastGate } from "../../locked/forecast-gate";
import { findLookahead } from "../../locked/lookahead";
import { brierSkill, groupBy, quarterOf, type Forecast } from "../../locked/scorers/brier";
import type { Experiment } from "../../manager/experiment";
import type { EvalSummary, Job, ProposerHistoryRow, RunOutput } from "../../manager/job";
import { STOCKS, PERIODS, alignedSeries, daysIn, label, type Period } from "./data";
import { FEATURES, FEATURE_NAMES, WARMUP, type Bar, type Series } from "./features";
import { RANGES, checkModel, train, type ModelConfig } from "./models";

/** The thing being improved: which features to use, which model, and its settings. */
export type ForecastCandidate = { features: string[]; model: ModelConfig; pooled: boolean };

type Output = { forecasts: Record<string, Forecast[]>; baseRate: Record<string, number> };

const Settings = z.object({
  limits: z.object({ max_features: z.number().int().positive(), seeds: z.number().int().min(1).max(5) }),
  gate: z.object({
    margin: z.number().min(0),
    min_quarters_better: z.number().int().min(0),
    max_ticker_drop: z.number().min(0),
  }).passthrough(),
});
const settings = (exp: Experiment) => Settings.parse(exp);

const CLIP = 0.02; // forecasts are kept within 2%..98%, so one confident miss can't dominate

type Row = { ticker: string; date: string; x: number[]; y: 0 | 1 };

function buildRows(features: string[], period: Period): { rows: Row[]; series: Map<string, Series> } {
  const cache = new Map<string, Bar[]>();
  const series = new Map(STOCKS.map((t) => [t, alignedSeries(t, cache)]));
  const rows: Row[] = [];
  for (const [ticker, s] of series) {
    for (const t of daysIn(s.bars, period, WARMUP)) {
      rows.push({ ticker, date: s.bars[t].date, x: features.map((f) => FEATURES[f].fn(s, t)), y: label(s.bars, t) });
    }
  }
  return { rows, series };
}

/** Scales each feature to mean 0 and spread 1, using training data only. */
function scaler(rows: Row[]) {
  const d = rows[0].x.length;
  const mu = Array.from({ length: d }, (_, j) => rows.reduce((s, r) => s + r.x[j], 0) / rows.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(rows.reduce((s, r) => s + (r.x[j] - mu[j]) ** 2, 0) / rows.length) || 1);
  return (x: number[]) => x.map((v, j) => Math.max(-6, Math.min(6, (v - mu[j]) / sd[j])));
}

export function runForecast(c: ForecastCandidate, period: "dev" | "test", seeds: number): Output {
  const train_ = buildRows(c.features, "train").rows;
  const target = buildRows(c.features, period).rows;
  const scale = scaler(train_);
  const baseRate = Object.fromEntries(
    STOCKS.map((t) => {
      const r = train_.filter((row) => row.ticker === t);
      return [t, r.reduce((s, row) => s + row.y, 0) / r.length];
    }),
  );
  const forecasts: Record<string, Forecast[]> = {};
  for (let seed = 0; seed < seeds; seed++) {
    const groups = c.pooled ? { all: train_ } : groupBy(train_, (r) => r.ticker);
    const models = Object.fromEntries(
      Object.entries(groups).map(([k, rows]) => [k, train(rows.map((r) => scale(r.x)), rows.map((r) => r.y), c.model, 1000 + seed)]),
    );
    forecasts[`seed:${seed}`] = target.map((r) => {
      const p = models[c.pooled ? "all" : r.ticker].predict(scale(r.x));
      return { date: r.date, ticker: r.ticker, up: r.y, p: Math.min(1 - CLIP, Math.max(CLIP, p)) };
    });
  }
  return { forecasts, baseRate };
}

const PROPOSAL_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short name for the change, under 70 characters" },
    rationale: { type: "string", description: "One or two sentences: what changed and why it should help" },
    features: { type: "array", items: { type: "string", enum: FEATURE_NAMES } },
    pooled: { type: "boolean", description: "true: one model for all five stocks; false: one model per stock" },
    model_type: { type: "string", enum: ["logistic", "boosted"] },
    l2: { type: "number" },
    epochs: { type: "number" },
    learning_rate: { type: "number" },
    trees: { type: "number" },
    depth: { type: "number" },
    min_leaf: { type: "number" },
    subsample: { type: "number" },
  },
  required: ["title", "rationale", "features", "pooled", "model_type", "l2", "epochs", "learning_rate", "trees", "depth", "min_leaf", "subsample"],
  additionalProperties: false,
};

export const forecastingJob: Job<ForecastCandidate> = {
  name: "forecasting",

  seed: () => ({
    features: ["ret_5", "ret_20", "ma_gap_50", "vol_20", "vix_level"],
    model: { type: "logistic", l2: 1, epochs: 300, learningRate: 0.1 },
    pooled: true,
  }),

  scope(exp) {
    const s = settings(exp);
    return {
      canChange: [
        `Which signals the model uses, up to ${s.limits.max_features} at once, from this menu of ${FEATURE_NAMES.length}: ${FEATURE_NAMES.map((f) => `${f} (${FEATURES[f].about.toLowerCase()})`).join("; ")}.`,
        "The model type: logistic regression or gradient-boosted trees.",
        `The model's settings, within fixed ranges: logistic ${fmtRanges(RANGES.logistic)}; boosted ${fmtRanges(RANGES.boosted)}.`,
        "Whether one model covers all five stocks or each stock gets its own.",
      ],
      cannotChange: [
        `The stocks (${STOCKS.join(", ")}), the 5-day horizon and the question (will the close be higher?).`,
        `The periods: training ${PERIODS.train.from} to ${PERIODS.train.to}, dev ${PERIODS.dev.from} to ${PERIODS.dev.to}, locked test ${PERIODS.test.from} to ${PERIODS.test.to}.`,
        "The price data, which is frozen in the locked folder.",
        "The signal code. New signals are a code change, which only Kirsten can approve. Every signal passes the locked look-ahead test.",
        "How forecasts are scored, the gate, the spend caps and this list (all in the locked folder).",
        `The proposing model (${exp.models.proposer}).`,
      ],
      winsWhen: [
        "It beats the champion's skill score on the 2023 to 2024 dev period (otherwise the test period is never touched).",
        `It beats the champion's skill score on the locked test period by at least ${s.gate.margin}.`,
        `It is better in at least ${s.gate.min_quarters_better} of the 6 test quarters, so one lucky stretch can't win.`,
        `No stock gets worse than the champion by more than ${s.gate.max_ticker_drop}.`,
        `Each of ${s.limits.seeds} training runs with different random seeds beats the champion on its own.`,
      ],
    };
  },

  checkRules(c, exp) {
    const s = settings(exp);
    if (c.features.length === 0) return "No signals chosen";
    if (c.features.length > s.limits.max_features) return `${c.features.length} signals, limit ${s.limits.max_features}`;
    const unknown = c.features.find((f) => !FEATURES[f]);
    if (unknown) return `Unknown signal ${unknown}`;
    if (new Set(c.features).size !== c.features.length) return "The same signal is listed twice";
    const bad = checkModel(c.model);
    if (bad) return bad;
    const s0 = alignedSeries("SPY");
    const days = [300, 1000, 2000, s0.bars.length - 10].filter((t) => t < s0.bars.length);
    const leak = findLookahead(s0, Object.fromEntries(c.features.map((f) => [f, FEATURES[f].fn])), days);
    if (leak) return `Signal ${leak} uses future data`;
    return null;
  },

  async execute(spec, { exp }): Promise<RunOutput> {
    return runForecast(spec.candidate, spec.split, settings(exp).limits.seeds) as unknown as RunOutput;
  },

  score(output): EvalSummary {
    const { forecasts, baseRate } = output as unknown as Output;
    const seedKeys = Object.keys(forecasts);
    // Average the seeds' forecasts for the headline score, per-quarter and per-stock results.
    const first = forecasts[seedKeys[0]];
    const avg: Forecast[] = first.map((f, i) => ({ ...f, p: seedKeys.reduce((s, k) => s + forecasts[k][i].p, 0) / seedKeys.length }));
    const details: Record<string, number> = { accuracy: avg.filter((f) => (f.p > 0.5 ? 1 : 0) === f.up).length / avg.length, forecasts: avg.length };
    for (const [t, fs] of Object.entries(groupBy(avg, (f) => f.ticker))) details[`ticker:${t}`] = brierSkill(fs, baseRate);
    for (const k of seedKeys) details[k] = brierSkill(forecasts[k], baseRate);
    const items: Record<string, number> = {};
    for (const [q, fs] of Object.entries(groupBy(avg, (f) => quarterOf(f.date)))) items[`q:${q}`] = brierSkill(fs, baseRate);
    return { score: brierSkill(avg, baseRate), details, items };
  },

  gate(champion, challenger, exp) {
    const s = settings(exp);
    return forecastGate(champion, challenger, {
      margin: s.gate.margin,
      minQuartersBetter: s.gate.min_quarters_better,
      maxTickerDrop: s.gate.max_ticker_drop,
    });
  },

  notes() {
    return undefined; // the proposer gets the champion's dev scores, which are on the champion record
  },

  async propose({ exp, champion, history, llm, usage }) {
    const r = await llm.complete({
      model: exp.models.proposer,
      system:
        "You improve a model that forecasts whether stocks close higher in 5 trading days. " +
        "Each turn you make one focused change, learning from what has already been tried. " +
        "Reply only with JSON matching the schema. Fill every model setting; the ones the chosen type doesn't use are ignored.",
      user: brief(exp, champion, history),
      maxTokens: 16000,
      effort: exp.models.proposer_effort,
      jsonSchema: PROPOSAL_SCHEMA,
    });
    usage(exp.models.proposer, r.inputTokens, r.outputTokens);
    if (!r.text) throw new Error("The proposer returned nothing (it may have declined)");
    const p = JSON.parse(r.text);
    const model: ModelConfig =
      p.model_type === "logistic"
        ? { type: "logistic", l2: p.l2, epochs: Math.round(p.epochs), learningRate: p.learning_rate }
        : { type: "boosted", trees: Math.round(p.trees), depth: Math.round(p.depth), learningRate: p.learning_rate, minLeaf: Math.round(p.min_leaf), subsample: p.subsample };
    return { title: p.title, rationale: p.rationale, candidate: { features: p.features, model, pooled: p.pooled } };
  },
};

const fmtRanges = (r: Record<string, readonly [number, number]>) =>
  Object.entries(r).map(([k, [lo, hi]]) => `${k} ${lo}–${hi}`).join(", ");

function brief(
  exp: Experiment,
  champion: { candidate: ForecastCandidate; dev: EvalSummary; version: number },
  history: ProposerHistoryRow[],
): string {
  const s = settings(exp);
  const d = champion.dev.details;
  const recent = history.slice(-25);
  return [
    `GOAL: ${exp.goal}`,
    `SCORE: Brier skill score versus always guessing each stock's usual up-rate. 0 = no skill. Typical real skill for 5-day stock direction is 0 to 0.02, so small honest gains matter and overfitting is the main risk.`,
    `RULES: up to ${s.limits.max_features} signals from the menu; model settings within ranges: logistic ${fmtRanges(RANGES.logistic)}; boosted ${fmtRanges(RANGES.boosted)}.`,
    `CHAMPION v${champion.version}: ${JSON.stringify(champion.candidate)}`,
    `CHAMPION DEV (2023-2024): skill ${champion.dev.score.toFixed(4)}, accuracy ${((d.accuracy ?? 0) * 100).toFixed(1)}%. Per stock: ${Object.entries(d)
      .filter(([k]) => k.startsWith("ticker:"))
      .map(([k, v]) => `${k.slice(7)} ${v.toFixed(4)}`)
      .join(", ")}`,
    `PAST ATTEMPTS (oldest first, last ${recent.length}):\n${recent.map((h) => `- ${h.id} "${h.title}": ${h.rationale} -> ${h.outcome}`).join("\n") || "none yet"}`,
    `SIGNAL MENU:\n${FEATURE_NAMES.map((f) => `- ${f}: ${FEATURES[f].about}`).join("\n")}`,
    `Make ONE focused change likely to raise skill on unseen data. Prefer simpler models when unsure. Do not repeat an idea that already failed unless you say what is different.`,
  ].join("\n\n");
}
