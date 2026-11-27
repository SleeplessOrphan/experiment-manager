/** US dollars per million tokens (Anthropic API, Nov 2026). Update here when prices change. */
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for model ${model}; add it to manager/pricing.ts`);
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}
