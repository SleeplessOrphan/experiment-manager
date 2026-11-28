import { readFileSync } from "node:fs";
import { z } from "zod";
import { accuracyGate } from "../../locked/gate";
import { isCorrect, overlapsTest } from "../../locked/scorers/gsm8k";
import type { Experiment } from "../../manager/experiment";
import type { EvalSummary, Job, ProposerHistoryRow, RunOutput, Split } from "../../manager/job";
import { seededShuffle } from "../../manager/random";
import { mapLimit } from "../../manager/runner";

/** The thing being improved: a system prompt plus worked examples picked from the example pool. */
export type PromptCandidate = { system: string; exampleIds: string[] };

export type Problem = { id: string; question: string; answer: string; solution: string };

type Replies = { items: Record<string, { reply: string; outputTokens: number }> };

/** This job's numbers from the experiment file, checked. */
const Settings = z.object({
  limits: z.object({
    avg_output_tokens_ratio: z.number().positive(),
    max_prompt_tokens: z.number().int().positive(),
    max_examples: z.number().int().min(0),
  }),
  gate: z.object({ margin_points: z.number().min(0), max_p_value: z.number().gt(0).max(1) }).passthrough(),
  models: z.object({
    answerer: z.string(),
    answerer_effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
    answerer_max_tokens: z.number().int().positive(),
  }).passthrough(),
});
const settings = (exp: Experiment) => Settings.parse(exp);

const DATA = "locked/data/gsm8k";
const cache = new Map<string, Problem[]>();
export function loadProblems(set: "dev" | "test" | "pool"): Problem[] {
  if (!cache.has(set)) {
    const rows = readFileSync(`${DATA}/${set}.jsonl`, "utf8").split("\n").filter(Boolean);
    cache.set(set, rows.map((r) => JSON.parse(r) as Problem));
  }
  return cache.get(set)!;
}

/** GSM8K solutions carry calculator notes like <<6*0.5=3>>; drop them for readable examples. */
const cleanSolution = (s: string) => s.replace(/<<[^>]*>>/g, "");

export function renderSystem(c: PromptCandidate): string {
  const pool = new Map(loadProblems("pool").map((p) => [p.id, p]));
  const examples = c.exampleIds.map((id) => {
    const p = pool.get(id);
    if (!p) throw new Error(`Unknown example ${id}`);
    return `Problem: ${p.question}\nSolution: ${cleanSolution(p.solution)}\n#### ${p.answer}`;
  });
  return examples.length ? `${c.system}\n\nWorked examples:\n\n${examples.join("\n\n")}` : c.system;
}

/** Rough token count (characters / 4). Good enough for a limit; exact counts would cost an API call. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

const PROPOSAL_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short name for the change, under 70 characters" },
    rationale: { type: "string", description: "One or two sentences: what changed and why it should help" },
    system: { type: "string", description: "The full new system prompt (without worked examples)" },
    exampleIds: { type: "array", items: { type: "string" }, description: "Ids of worked examples to include" },
  },
  required: ["title", "rationale", "system", "exampleIds"],
  additionalProperties: false,
};

export const promptTuningJob: Job<PromptCandidate> = {
  name: "prompt-tuning",

  seed: () => ({
    system: "Solve the maths word problem. Give the final answer as a number at the end.",
    exampleIds: [],
  }),

  scope(exp) {
    const s = settings(exp);
    return {
      canChange: [
        "The system prompt: its instructions, wording, structure and answer format.",
        `Worked examples: up to ${s.limits.max_examples}, chosen from a pool of 1,000 training problems.`,
      ],
      cannotChange: [
        `The answering model (${s.models.answerer}), its effort setting (${s.models.answerer_effort}) and its ${s.models.answerer_max_tokens}-token reply limit.`,
        `The proposing model (${exp.models.proposer}).`,
        "The questions, the official answers, and how answers are marked.",
        "The 300 locked test problems: the proposer never sees them, and examples may not quote them.",
        "The gate, the margins, the spend caps and this list. All live in the locked folder, which only Kirsten can change.",
        "Any code. Each change is a prompt and a list of example ids, nothing else.",
        `Prompt length: at most about ${s.limits.max_prompt_tokens} tokens including examples.`,
      ],
      winsWhen: [
        "It beats the champion on the 150 dev problems (otherwise the test set is never touched).",
        `It beats the champion on the 300 locked test problems by at least ${s.gate.margin_points} percentage points.`,
        `More test questions flipped from wrong to right than right to wrong, clearly enough that luck is unlikely (sign test p ≤ ${s.gate.max_p_value}).`,
        `Its answers are no more than ${s.limits.avg_output_tokens_ratio}× as long as the champion's on average.`,
      ],
    };
  },

  checkRules(c, exp) {
    const s = settings(exp);
    if (!c.system.trim()) return "The system prompt is empty";
    if (c.exampleIds.length > s.limits.max_examples)
      return `${c.exampleIds.length} worked examples, limit ${s.limits.max_examples}`;
    if (new Set(c.exampleIds).size !== c.exampleIds.length) return "The same worked example is used twice";
    const pool = new Set(loadProblems("pool").map((p) => p.id));
    const unknown = c.exampleIds.find((id) => !pool.has(id));
    if (unknown) return `Worked example ${unknown} is not in the example pool`;
    const full = renderSystem(c);
    const tokens = estimateTokens(full);
    if (tokens > s.limits.max_prompt_tokens) return `Prompt is about ${tokens} tokens, limit ${s.limits.max_prompt_tokens}`;
    if (overlapsTest(full, loadProblems("test").map((p) => p.question)))
      return "Prompt contains text from a locked test question";
    return null;
  },

  async execute(spec, { llm, exp, usage }): Promise<RunOutput> {
    const s = settings(exp);
    const system = renderSystem(spec.candidate);
    const problems = loadProblems(spec.split);
    const replies = await mapLimit(problems, 8, async (p) => {
      const r = await llm.complete({
        model: s.models.answerer,
        system,
        user: p.question,
        maxTokens: s.models.answerer_max_tokens,
        effort: s.models.answerer_effort,
      });
      usage(s.models.answerer, r.inputTokens, r.outputTokens);
      return [p.id, { reply: r.text, outputTokens: r.outputTokens }] as const;
    });
    return { items: Object.fromEntries(replies) } satisfies Replies;
  },

  score(output, split): EvalSummary {
    const { items: replies } = output as Replies;
    const problems = loadProblems(split);
    const items: Record<string, number> = {};
    let tokens = 0;
    for (const p of problems) {
      const out = replies[p.id];
      if (!out) throw new Error(`No reply for ${p.id}`);
      items[p.id] = isCorrect(out.reply, p.answer) ? 1 : 0;
      tokens += out.outputTokens;
    }
    const right = Object.values(items).reduce((a, b) => a + b, 0);
    return { score: right / problems.length, details: { avgOutputTokens: tokens / problems.length }, items };
  },

  gate(champion, challenger, exp) {
    const s = settings(exp);
    return accuracyGate(champion, challenger, {
      marginPoints: s.gate.margin_points,
      maxPValue: s.gate.max_p_value,
      avgOutputTokensRatio: s.limits.avg_output_tokens_ratio,
    });
  },

  notes(output, split) {
    if (split !== "dev") return undefined; // never keep test replies where the proposer can read them
    const { items } = output as Replies;
    return loadProblems("dev")
      .filter((p) => !isCorrect(items[p.id].reply, p.answer))
      .slice(0, 10)
      .map((p) => ({ id: p.id, question: p.question, expected: p.answer, reply: items[p.id].reply.slice(-700) }));
  },

  async propose({ exp, champion, history, attempt, llm, usage }) {
    const pool = seededShuffle(loadProblems("pool"), 1000 + attempt).slice(0, 20);
    const current = new Map(loadProblems("pool").map((p) => [p.id, p]));
    const r = await llm.complete({
      model: exp.models.proposer,
      system:
        "You improve a prompt for a small model that solves maths word problems. " +
        "Each turn you make one focused change, learning from what has already been tried. " +
        "Reply only with JSON matching the schema.",
      user: proposerBrief(exp, champion, history, pool, current),
      maxTokens: 16000,
      effort: exp.models.proposer_effort,
      jsonSchema: PROPOSAL_SCHEMA,
    });
    usage(exp.models.proposer, r.inputTokens, r.outputTokens);
    if (!r.text) throw new Error("The proposer returned nothing (it may have declined)");
    const parsed = JSON.parse(r.text) as PromptCandidate & { title: string; rationale: string };
    return {
      title: parsed.title,
      rationale: parsed.rationale,
      candidate: { system: parsed.system, exampleIds: parsed.exampleIds },
    };
  },
};

type Failure = { id: string; question: string; expected: string; reply: string };

function proposerBrief(
  exp: Experiment,
  champion: { candidate: PromptCandidate; dev: EvalSummary; version: number; notes?: unknown },
  history: ProposerHistoryRow[],
  pool: Problem[],
  current: Map<string, Problem>,
): string {
  const s = settings(exp);
  const failures = (champion.notes as Failure[] | undefined) ?? [];
  const recent = history.slice(-20);
  return [
    `GOAL: ${exp.goal}`,
    `RULES: at most ${s.limits.max_examples} worked examples; prompt plus examples under about ${s.limits.max_prompt_tokens} tokens; ` +
      `average answer length at most ${s.limits.avg_output_tokens_ratio}x the champion's (${champion.dev.details.avgOutputTokens.toFixed(0)} output tokens now). ` +
      `The scorer takes the number after the last "####" in a reply, or the last number if there is no "####". ` +
      `Model and settings are fixed: only the prompt and examples change.`,
    `CHAMPION v${champion.version}: dev accuracy ${(champion.dev.score * 100).toFixed(1)}% on 150 problems.`,
    `CHAMPION SYSTEM PROMPT:\n<<<\n${champion.candidate.system}\n>>>`,
    `CHAMPION WORKED EXAMPLES: ${
      champion.candidate.exampleIds.length
        ? champion.candidate.exampleIds.map((id) => `${id}: ${current.get(id)?.question.slice(0, 120)}...`).join("\n")
        : "none"
    }`,
    `PAST ATTEMPTS (oldest first, last ${recent.length}):\n${
      recent.map((h) => `- ${h.id} "${h.title}": ${h.rationale} -> ${h.outcome}`).join("\n") || "none yet"
    }`,
    `CHAMPION'S DEV FAILURES (end of each reply shown):\n${
      failures.map((f) => `- [${f.id}] ${f.question}\n  expected ${f.expected}; reply ended: ${f.reply}`).join("\n") || "none"
    }`,
    `EXAMPLE POOL SAMPLE (you may use any of these ids, or keep the champion's):\n${pool
      .map((p) => `- ${p.id}: ${p.question}\n  answer ${p.answer}`)
      .join("\n")}`,
    `Make ONE focused change likely to raise accuracy. Do not repeat an idea that already failed unless you say what is different. ` +
      `Return the full new system prompt and the full list of example ids.`,
  ].join("\n\n");
}
