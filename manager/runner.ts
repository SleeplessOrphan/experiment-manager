import type { Experiment } from "./experiment";
import type { Job, RunOutput, RunSpec, Usage } from "./job";
import type { Llm } from "./llm";

/**
 * A runner runs one candidate and hands back its raw outputs. It is the only part of the
 * manager that knows where work happens. Today everything runs inside the GitHub Actions job
 * ("local"). A GPU runner would send the RunSpec to a GPU service, wait, and return the outputs;
 * the experiment file's `runner:` line picks which one is used, and nothing else changes.
 */
export interface Runner {
  readonly name: string;
  run<C>(job: Job<C>, spec: RunSpec<C>, deps: { llm: Llm; exp: Experiment; usage: Usage }): Promise<RunOutput>;
}

export class LocalRunner implements Runner {
  readonly name = "local";
  constructor(private timeoutMs = 20 * 60 * 1000) {}

  async run<C>(job: Job<C>, spec: RunSpec<C>, deps: { llm: Llm; exp: Experiment; usage: Usage }) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Run timed out after ${this.timeoutMs / 60000} minutes`)), this.timeoutMs);
    });
    try {
      return await Promise.race([job.execute(spec, deps), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

const RUNNERS: Record<string, () => Runner> = {
  local: () => new LocalRunner(),
};

export function getRunner(name: string): Runner {
  const make = RUNNERS[name];
  if (!make) throw new Error(`Unknown runner "${name}". Known: ${Object.keys(RUNNERS).join(", ")}`);
  return make();
}

/** Runs async work over items with at most `limit` running at once. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
