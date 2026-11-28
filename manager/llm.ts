import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import OpenAI from "openai";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type Provider = "anthropic" | "openai" | "google";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  effort: Effort;
  /** When set, the reply is JSON matching this schema (structured outputs). */
  jsonSchema?: Record<string, unknown>;
};

/** Output tokens include any thinking tokens, because they are billed as output. */
export type LlmResponse = { text: string; inputTokens: number; outputTokens: number };

/** The only way the manager talks to a model. Tests swap in a fake so they cost nothing. */
export interface Llm {
  complete(req: LlmRequest): Promise<LlmResponse>;
}

/** Which company a model belongs to, from its name. */
export function providerOf(model: string): Provider {
  if (model.startsWith("claude-")) return "anthropic";
  if (model.startsWith("gpt-") || /^o\d/.test(model)) return "openai";
  if (model.startsWith("gemini-")) return "google";
  throw new Error(`Can't tell which company makes "${model}". Model names start with claude-, gpt- or gemini-.`);
}

/** The GitHub secret each provider needs. */
export const KEY_NAMES: Record<Provider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_API_KEY",
};

class AnthropicLlm implements Llm {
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
    const u = response.usage;
    const usage = {
      inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outputTokens: u.output_tokens,
    };
    if (response.stop_reason === "refusal") return { text: "", ...usage };
    return { text: response.content.map((b) => (b.type === "text" ? b.text : "")).join(""), ...usage };
  }
}

class OpenAiLlm implements Llm {
  private client = new OpenAI({ maxRetries: 4 });

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const response = await this.client.responses.create({
      model: req.model,
      instructions: req.system,
      input: req.user,
      max_output_tokens: req.maxTokens,
      reasoning: { effort: req.effort },
      ...(req.jsonSchema
        ? { text: { format: { type: "json_schema" as const, name: "proposal", schema: req.jsonSchema, strict: true } } }
        : {}),
    });
    return {
      text: response.output_text ?? "",
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    };
  }
}

const GEMINI_THINKING: Record<Effort, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
  xhigh: ThinkingLevel.HIGH,
  max: ThinkingLevel.HIGH,
};

class GoogleLlm implements Llm {
  private client = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const response = await this.client.models.generateContent({
      model: req.model,
      contents: req.user,
      config: {
        systemInstruction: req.system,
        maxOutputTokens: req.maxTokens,
        thinkingConfig: { thinkingLevel: GEMINI_THINKING[req.effort] },
        ...(req.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: req.jsonSchema } : {}),
      },
    });
    const u = response.usageMetadata;
    return {
      text: response.text ?? "",
      inputTokens: u?.promptTokenCount ?? 0,
      outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    };
  }
}

/** Sends each request to the right company, by model name. Clients are made only when first needed. */
export class RoutedLlm implements Llm {
  private clients = new Map<Provider, Llm>();

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const provider = providerOf(req.model);
    let client = this.clients.get(provider);
    if (!client) {
      const key = KEY_NAMES[provider];
      if (!process.env[key]) throw new Error(`${req.model} needs the ${key} secret, which isn't set`);
      client = provider === "anthropic" ? new AnthropicLlm() : provider === "openai" ? new OpenAiLlm() : new GoogleLlm();
      this.clients.set(provider, client);
    }
    return client.complete(req);
  }
}
