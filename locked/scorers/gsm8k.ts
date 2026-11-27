// LOCKED. Marks GSM8K answers. Plain code: pulls the final number from a reply and checks it exactly.

/** Takes the number after the last "####" if there is one, otherwise the last number in the reply. */
export function extractAnswer(reply: string): string | null {
  const marker = reply.lastIndexOf("####");
  const text = (marker >= 0 ? reply.slice(marker + 4) : reply).replace(/(\d),(?=\d{3}\b)/g, "$1");
  const numbers = text.match(/-?\d+(?:\.\d+)?/g);
  if (!numbers) return null;
  return marker >= 0 ? numbers[0] : numbers[numbers.length - 1];
}

export function isCorrect(reply: string, expected: string): boolean {
  const got = extractAnswer(reply);
  if (got === null) return false;
  return Math.abs(Number(got) - Number(expected)) < 1e-9;
}

/** True if the text contains the start of any locked test question, so test answers can't leak into a prompt. */
export function overlapsTest(text: string, testQuestions: string[]): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").toLowerCase();
  const flat = norm(text);
  return testQuestions.some((q) => flat.includes(norm(q).slice(0, 60)));
}
