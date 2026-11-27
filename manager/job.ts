import type { EvalSummary } from "../locked/gate";
import type { Experiment } from "./experiment";
import type { Champion, LedgerEntry } from "./ledger";
import type { Llm } from "./llm";

export type Split = "dev" | "test";

/** Everything a runner needs to run one candidate on one data set. Plain data, so it can be sent elsewhere. */
export type RunSpec<C> = { experiment: string; job: string; candidate: C; split: Split };

/** What came back from a run: the raw replies per item, before scoring. */
export type RunOutput = {
  items: Record<string, { reply: string; outputTokens: number }>;
};

export type Usage = (model: string, inputTokens: number, outputTokens: number) => void;

export type Proposal<C> = { title: string; rationale: string; candidate: C };

/**
 * A job is the thing being improved. The manager is the same for every job:
 * it asks the job for a proposal, has a runner run it, has the locked scorer score it,
 * and lets the gate decide.
 */
export interface Job<C> {
  readonly name: string;
  /** The starting candidate, which becomes champion v1. */
  seed(): C;
  /** Checks the experiment's limits before spending anything. Returns a reason to reject, or null. */
  checkRules(candidate: C, exp: Experiment): string | null;
  /** Runs a candidate. Called by a runner, possibly on another machine. */
  execute(spec: RunSpec<C>, deps: { llm: Llm; exp: Experiment; usage: Usage }): Promise<RunOutput>;
  /** Scores a run with the locked scorer. */
  score(output: RunOutput, split: Split): EvalSummary;
  /** Job-specific notes kept on the champion for the proposer, such as dev failures. */
  notes(output: RunOutput, split: Split): unknown;
  /** Asks the AI for one change to the champion. */
  propose(ctx: {
    exp: Experiment;
    champion: Champion<C>;
    history: ProposerHistoryRow[];
    attempt: number;
    llm: Llm;
    usage: Usage;
  }): Promise<Proposal<C>>;
}

/** What the proposer may know about past attempts. Test scores are reduced to won or lost on purpose. */
export type ProposerHistoryRow = {
  id: string;
  title: string;
  rationale: string;
  outcome: string;
};

export function proposerHistory(entries: LedgerEntry[]): ProposerHistoryRow[] {
  return entries.map((e) => {
    let outcome: string;
    if (e.status === "promoted") outcome = "Won on the locked test and became champion";
    else if (e.stage === "test") outcome = "Lost on the locked test";
    else if (e.stage === "dev")
      outcome = `Did not beat the champion on dev (dev accuracy ${((e.dev?.score ?? 0) * 100).toFixed(1)}%)`;
    else if (e.stage === "rules") outcome = `Broke a rule: ${e.reason}`;
    else outcome = `Failed to run: ${e.reason}`;
    return { id: e.id, title: e.title, rationale: e.rationale, outcome };
  });
}
