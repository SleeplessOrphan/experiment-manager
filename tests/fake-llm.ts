import { loadProblems } from "../jobs/prompt-tuning/job";
import type { Llm, LlmRequest, LlmResponse } from "../manager/llm";

/**
 * A pretend model for tests and dry runs. It costs nothing.
 * As the answerer it gets roughly half the problems right, or all of them when the
 * system prompt contains "BETTER". As the proposer it returns `nextProposal`.
 */
export class FakeLlm implements Llm {
  calls: LlmRequest[] = [];
  nextProposal: Record<string, unknown> = {
    title: "Ask for a final #### line",
    rationale: "Replies often end with words, so the scorer picks the wrong number.",
    system: "BETTER: solve step by step, then end with #### and the number.",
    exampleIds: [],
  };
  private answers = new Map(
    [...loadProblems("dev"), ...loadProblems("test")].map((p) => [p.question, p.answer]),
  );

  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    if (req.jsonSchema) {
      return { text: JSON.stringify(this.nextProposal), inputTokens: 5000, outputTokens: 800 };
    }
    const answer = this.answers.get(req.user) ?? "0";
    const good = req.system.includes("BETTER") || req.user.length % 2 === 0;
    return { text: `Working... #### ${good ? answer : "-1"}`, inputTokens: 300, outputTokens: 100 };
  }
}
