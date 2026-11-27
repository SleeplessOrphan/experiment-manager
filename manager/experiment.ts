import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const Effort = z.enum(["low", "medium", "high", "xhigh", "max"]);

export const ExperimentSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/),
  goal: z.string().min(1),
  job: z.string().min(1),
  runner: z.string().min(1),
  reward: z.string().min(1),
  limits: z.object({
    avg_output_tokens_ratio: z.number().positive(),
    max_prompt_tokens: z.number().int().positive(),
    max_examples: z.number().int().min(0),
  }),
  gate: z.object({
    screen_on_dev: z.boolean(),
    margin_points: z.number().min(0),
    max_p_value: z.number().gt(0).max(1),
  }),
  budget: z.object({
    per_experiment_usd: z.number().positive(),
    monthly_usd: z.number().positive(),
  }),
  models: z.object({
    proposer: z.string(),
    proposer_effort: Effort,
    answerer: z.string(),
    answerer_effort: Effort,
    answerer_max_tokens: z.number().int().positive(),
  }),
});

export type Experiment = z.infer<typeof ExperimentSchema>;

/** Experiment files live in the locked folder, so the loop can read them but never change them. */
export function experimentPath(name: string): string {
  return `locked/experiments/${name}.yaml`;
}

export function parseExperiment(text: string): Experiment {
  return ExperimentSchema.parse(parse(text));
}

export function loadExperiment(name: string): Experiment {
  const exp = parseExperiment(readFileSync(experimentPath(name), "utf8"));
  if (exp.name !== name) throw new Error(`Experiment file ${name} has name ${exp.name}`);
  return exp;
}
