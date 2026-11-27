// One-off: downloads GSM8K and freezes the splits used by the prompt tuning experiment.
// Run once with `npm run freeze-gsm8k`. The output in locked/data/gsm8k/ is then committed
// and never changed by the loop. Re-run only when Kirsten refreshes the test set.
import { mkdirSync, writeFileSync } from "node:fs";
import { seededShuffle } from "../manager/random";

const BASE = "https://raw.githubusercontent.com/openai/grade-school-math/master/grade_school_math/data";
const OUT = "locked/data/gsm8k";

type Raw = { question: string; answer: string };
export type Problem = { id: string; question: string; answer: string; solution: string };

async function load(split: "train" | "test"): Promise<Problem[]> {
  const text = await (await fetch(`${BASE}/${split}.jsonl`)).text();
  return text.trim().split("\n").map((line, i) => {
    const raw = JSON.parse(line) as Raw;
    const [solution, final] = raw.answer.split("####");
    return {
      id: `${split}-${i}`,
      question: raw.question.trim(),
      solution: solution.trim(),
      answer: final.trim().replace(/,/g, ""),
    };
  });
}

const write = (name: string, rows: Problem[]) =>
  writeFileSync(`${OUT}/${name}.jsonl`, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

const train = seededShuffle(await load("train"), 20261127);
const test = seededShuffle(await load("test"), 20261128);
mkdirSync(OUT, { recursive: true });
write("dev", train.slice(0, 150));
write("pool", train.slice(150, 1150));
write("test", test.slice(0, 300));
write("reserve", test.slice(300));
console.log("frozen: dev 150, pool 1000, test 300, reserve", test.length - 300);
