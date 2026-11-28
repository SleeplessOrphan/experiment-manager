import { readFileSync, existsSync, readdirSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { PRICES } from "./pricing";

const Effort = z.enum(["low", "medium", "high", "xhigh", "max"]);

/**
 * The parts every experiment file has. `limits` and `gate` are job-specific numbers;
 * each job checks its own with `parseSettings`.
 */
export const ExperimentSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/),
  goal: z.string().min(1),
  job: z.string().min(1),
  runner: z.string().min(1),
  target: z.object({
    metric: z.string().min(1), // what the score means, in words
    value: z.number(), // the score we are aiming for
    format: z.enum(["percent", "decimal"]),
  }),
  reward: z.string().min(1), // how the score is worked out, in words
  limits: z.record(z.string(), z.number()),
  gate: z.record(z.string(), z.union([z.number(), z.boolean()])),
  budget: z.object({
    per_experiment_usd: z.number().positive(),
    monthly_usd: z.number().positive(),
  }),
  models: z.object({
    proposer: z.string(),
    proposer_effort: Effort,
    answerer: z.string().optional(),
    answerer_effort: Effort.optional(),
    answerer_max_tokens: z.number().int().positive().optional(),
  }),
});

export type Experiment = z.infer<typeof ExperimentSchema>;

/** Experiment files live in the locked folder, so the loop can read them but never change them. */
export function experimentPath(name: string): string {
  return `locked/experiments/${name}.yaml`;
}

export function parseExperiment(text: string): Experiment {
  const exp = ExperimentSchema.parse(parse(text));
  for (const model of [exp.models.proposer, exp.models.answerer]) {
    if (model && !PRICES[model]) throw new Error(`${exp.name}: no price for ${model} in manager/pricing.ts`);
  }
  return exp;
}

export function loadExperiment(name: string): Experiment {
  const exp = parseExperiment(readFileSync(experimentPath(name), "utf8"));
  if (exp.name !== name) throw new Error(`Experiment file ${name} has name ${exp.name}`);
  return exp;
}

export function experimentNames(): string[] {
  const dir = "locked/experiments";
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.replace(/\.yaml$/, ""))
    .sort();
}

/** The models an experiment calls. */
export function modelsOf(exp: Experiment): string[] {
  return [exp.models.proposer, exp.models.answerer].filter((m): m is string => !!m);
}
