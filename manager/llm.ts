import Anthropic from "@anthropic-ai/sdk";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  effort: Effort;
  /** When set, the reply is JSON matching this schema (structured outputs). */
  jsonSchema?: Record<string, unknown>;
};

export type LlmResponse = { text: string; inputTokens: number; outputTokens: number };

/** The only way the manager talks to a model. Tests swap in a fake so they cost nothing. */
export interface Llm {
  complete(req: LlmRequest): Promise<LlmResponse>;
}

export class AnthropicLlm implements Llm {
  private client = new Anthropic({ maxRetries: 4 });

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const response = await this.client.messages.create({
      model: req.model,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.user }],
      output_config: {
        effort: req.effort,
        ...(req.jsonSchema ? { format: { type: "json_schema" as const, schema: req.jsonSchema } } : {}),
      },
    });
    const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const usage = {
      inputTokens:
        response.usage.input_tokens +
        (response.usage.cache_creation_input_tokens ?? 0) +
        (response.usage.cache_read_input_tokens ?? 0),
      outputTokens: response.usage.output_tokens,
    };
    if (response.stop_reason === "refusal") {
      return { text: "", ...usage };
    }
    return { text, ...usage };
  }
}
