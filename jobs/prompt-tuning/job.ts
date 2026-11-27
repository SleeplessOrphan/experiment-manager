import { readFileSync } from "node:fs";
import type { EvalSummary } from "../../locked/gate";
import { isCorrect, overlapsTest } from "../../locked/scorers/gsm8k";
import type { Experiment } from "../../manager/experiment";
import type { Job, ProposerHistoryRow, RunOutput, Split } from "../../manager/job";
import { seededShuffle } from "../../manager/random";
import { mapLimit } from "../../manager/runner";

/** The thing being improved: a system prompt plus worked examples picked from the example pool. */
export type PromptCandidate = { system: string; exampleIds: string[] };

export type Problem = { id: string; question: string; answer: string; solution: string };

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

  checkRules(c: PromptCandidate, exp: Experiment): string | null {
    if (!c.system.trim()) return "The system prompt is empty";
    if (c.exampleIds.length > exp.limits.max_examples)
      return `${c.exampleIds.length} worked examples, limit ${exp.limits.max_examples}`;
    if (new Set(c.exampleIds).size !== c.exampleIds.length) return "The same worked example is used twice";
    const pool = new Set(loadProblems("pool").map((p) => p.id));
    const unknown = c.exampleIds.find((id) => !pool.has(id));
    if (unknown) return `Worked example ${unknown} is not in the example pool`;
    const full = renderSystem(c);
    const tokens = estimateTokens(full);
    if (tokens > exp.limits.max_prompt_tokens)
      return `Prompt is about ${tokens} tokens, limit ${exp.limits.max_prompt_tokens}`;
    if (overlapsTest(full, loadProblems("test").map((p) => p.question)))
      return "Prompt contains text from a locked test question";
    return null;
  },

  async execute(spec, { llm, exp, usage }): Promise<RunOutput> {
    const system = renderSystem(spec.candidate);
    const problems = loadProblems(spec.split);
    const replies = await mapLimit(problems, 8, async (p) => {
      const r = await llm.complete({
        model: exp.models.answerer,
        system,
        user: p.question,
        maxTokens: exp.models.answerer_max_tokens,
        effort: exp.models.answerer_effort,
      });
      usage(exp.models.answerer, r.inputTokens, r.outputTokens);
      return [p.id, { reply: r.text, outputTokens: r.outputTokens }] as const;
    });
    return { items: Object.fromEntries(replies) };
  },

  score(output: RunOutput, split: Split): EvalSummary {
    const problems = loadProblems(split);
    const items: Record<string, boolean> = {};
    let tokens = 0;
    for (const p of problems) {
      const out = output.items[p.id];
      if (!out) throw new Error(`No reply for ${p.id}`);
      items[p.id] = isCorrect(out.reply, p.answer);
      tokens += out.outputTokens;
    }
    const right = Object.values(items).filter(Boolean).length;
    return { score: right / problems.length, avgOutputTokens: tokens / problems.length, items };
  },

  notes(output: RunOutput, split: Split) {
    if (split !== "dev") return undefined; // never keep test replies where the proposer can read them
    return loadProblems("dev")
      .filter((p) => !isCorrect(output.items[p.id].reply, p.answer))
      .slice(0, 10)
      .map((p) => ({
        id: p.id,
        question: p.question,
        expected: p.answer,
        reply: output.items[p.id].reply.slice(-700),
      }));
  },

  async propose({ exp, champion, history, attempt, llm, usage }) {
    const pool = seededShuffle(loadProblems("pool"), 1000 + attempt).slice(0, 20);
    const current = new Map(loadProblems("pool").map((p) => [p.id, p]));
    const user = proposerBrief(exp, champion, history, pool, current);
    const r = await llm.complete({
      model: exp.models.proposer,
      system:
        "You improve a prompt for a small model that solves maths word problems. " +
        "Each turn you make one focused change, learning from what has already been tried. " +
        "Reply only with JSON matching the schema.",
      user,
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
  const failures = (champion.notes as Failure[] | undefined) ?? [];
  const recent = history.slice(-20);
  return [
    `GOAL: ${exp.goal}`,
    `RULES: at most ${exp.limits.max_examples} worked examples; prompt plus examples under about ${exp.limits.max_prompt_tokens} tokens; ` +
      `average answer length at most ${exp.limits.avg_output_tokens_ratio}x the champion's (${champion.dev.avgOutputTokens.toFixed(0)} output tokens now). ` +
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
