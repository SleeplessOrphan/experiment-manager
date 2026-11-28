/**
 * US dollars per million tokens. Every model an experiment uses must be listed, or the experiment
 * file is refused (the spend guard can't count what it can't price).
 * Anthropic: Anthropic's published rates, Nov 2026. OpenAI and Google: third-party price lists
 * checked 28 Nov 2026 (Google's own page covers only some models). Where a price is about to rise,
 * the higher price is used. Check the provider's pricing page before relying on one.
 */
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
  "gpt-6.2-sol": { input: 2, output: 10 },
  "gpt-6.2-astra": { input: 8, output: 40 },
  "gemini-4-neon": { input: 3, output: 15 }, // released 18 Nov 2026
  "gemini-4-hydrogen": { input: 1.5, output: 7.5 }, // released 12 Nov 2026
  "gemini-4-carbon": { input: 4, output: 20 }, // $2/$10 until 30 Nov 2026
  "gemini-4-argon": { input: 4, output: 20 }, // $2/$10 until 30 Nov 2026
  "gemini-3.8-flash": { input: 1.5, output: 7.5 }, // $0.75/$3.75 until 31 Dec 2026
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for model ${model}; add it to manager/pricing.ts`);
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}
