import { BudgetExceeded, SpendTracker, monthlyStop } from "../locked/spend";
import { loadExperiment, type Experiment } from "./experiment";
import { proposerHistory, type Job } from "./job";
import { getJob } from "./jobs";
import { Ledger, type Champion, type LedgerEntry } from "./ledger";
import type { Llm } from "./llm";
import { getRunner } from "./runner";

export type LoopDeps = { llm: Llm; now?: () => Date; dataRoot?: string };

/** Shows a score the way the experiment file says: a percentage or a plain decimal. */
export function fmt(exp: Experiment, score: number): string {
  return exp.target.format === "percent" ? `${(score * 100).toFixed(1)}%` : score.toFixed(4);
}

/** Scores the starting candidate on dev and test and saves it as champion v1. */
export async function initChampion(name: string, deps: LoopDeps): Promise<Champion<unknown>> {
  const exp = loadExperiment(name);
  const job = getJob(exp.job);
  const ledger = new Ledger<unknown>(name, deps.dataRoot);
  if (ledger.champion()) throw new Error(`${name} already has a champion`);
  const spend = new SpendTracker(exp.budget.per_experiment_usd * 2);
  const usage = spend.record.bind(spend);
  const runner = getRunner(exp.runner);
  const candidate = job.seed();
  const run = (split: "dev" | "test") =>
    runner.run(job, { experiment: name, job: job.name, candidate, split }, { llm: deps.llm, exp, usage });
  const devOut = await run("dev");
  const testOut = await run("test");
  const champion: Champion<unknown> = {
    version: 1,
    since: (deps.now?.() ?? new Date()).toISOString(),
    fromExperiment: null,
    title: "Starting point",
    candidate,
    dev: job.score(devOut, "dev", exp),
    test: job.score(testOut, "test", exp),
    notes: job.notes(devOut, "dev"),
  };
  ledger.promote(champion);
  console.log(
    `${name} champion v1: dev ${fmt(exp, champion.dev.score)}, test ${fmt(exp, champion.test.score)}, cost $${spend.spent.toFixed(3)}`,
  );
  return champion;
}

/** Runs one experiment from proposal to verdict, and always writes a ledger row. */
export async function runExperiment(name: string, deps: LoopDeps): Promise<LedgerEntry> {
  const exp = loadExperiment(name);
  return runWith(exp, getJob(exp.job), deps);
}

export async function runWith<C>(exp: Experiment, job: Job<C>, deps: LoopDeps): Promise<LedgerEntry> {
  const now = deps.now?.() ?? new Date();
  const ledger = new Ledger<C>(exp.name, deps.dataRoot);
  const champion = ledger.champion();
  if (!champion) throw new Error(`${exp.name} has no champion yet. Run: npm run loop -- init ${exp.name}`);
  const entries = ledger.entries();

  const stop = monthlyStop(entries, now, exp.budget.monthly_usd, exp.budget.per_experiment_usd);
  // Not written to the ledger: nothing was attempted. The CLI exits with an error so the workflow flags it.
  if (stop) throw new BudgetExceeded(stop);

  const id = ledger.nextId();
  const spend = new SpendTracker(exp.budget.per_experiment_usd);
  const usage = spend.record.bind(spend);
  const runner = getRunner(exp.runner);
  const base = { id, at: now.toISOString(), championBefore: champion.version };

  let title = "(no proposal)";
  let rationale = "";
  let candidate: C | undefined;
  const finish = (e: Omit<LedgerEntry, keyof typeof base | "title" | "rationale" | "costUsd">): LedgerEntry => {
    const entry: LedgerEntry = { ...base, title, rationale, costUsd: spend.spent, ...e };
    ledger.append(entry, candidate);
    return entry;
  };

  try {
    const proposal = await job.propose({
      exp,
      champion,
      history: proposerHistory(entries),
      attempt: entries.length + 1,
      llm: deps.llm,
      usage,
    });
    ({ title, rationale, candidate } = proposal);
    const c = proposal.candidate;
    const run = (split: "dev" | "test") =>
      runner.run(job, { experiment: exp.name, job: job.name, candidate: c, split }, { llm: deps.llm, exp, usage });

    const broken = job.checkRules(c, exp);
    if (broken) return finish({ status: "rejected", stage: "rules", reason: broken });

    const devOut = await run("dev");
    const dev = job.score(devOut, "dev", exp);
    const devSummary = { score: dev.score, details: dev.details };
    if (exp.gate.screen_on_dev !== false && dev.score <= champion.dev.score) {
      return finish({
        status: "rejected",
        stage: "dev",
        reason: `Dev score ${fmt(exp, dev.score)} did not beat the champion's ${fmt(exp, champion.dev.score)}`,
        dev: devSummary,
      });
    }

    const testOut = await run("test");
    const test = job.score(testOut, "test", exp);
    const decision = job.gate(champion.test, test, exp);
    const testSummary = { score: test.score, details: test.details, decision };
    if (!decision.promote) {
      return finish({ status: "rejected", stage: "test", reason: decision.reason, dev: devSummary, test: testSummary });
    }
    ledger.promote({
      version: champion.version + 1,
      since: now.toISOString(),
      fromExperiment: id,
      title,
      candidate: c,
      dev,
      test,
      notes: job.notes(devOut, "dev"),
    });
    return finish({ status: "promoted", stage: "test", reason: decision.reason, dev: devSummary, test: testSummary });
  } catch (err) {
    if (err instanceof BudgetExceeded) {
      return finish({ status: "failed", stage: "budget", reason: err.message });
    }
    const reason = err instanceof Error ? err.message : String(err);
    return finish({ status: "failed", stage: "error", reason });
  }
}
