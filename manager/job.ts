import type { Experiment } from "./experiment";
import type { Champion, LedgerEntry } from "./ledger";
import type { Llm } from "./llm";

export type Split = "dev" | "test";

/**
 * The scored result of one candidate on one data set. `score` is the reward (higher is better).
 * `details` holds the job's other measurements; `items` holds per-question or per-period results
 * the gate compares pairwise.
 */
export type EvalSummary = {
  score: number;
  details: Record<string, number>;
  items: Record<string, number>;
};

export type GateDecision = {
  promote: boolean;
  reason: string;
  checks: Record<string, number>;
};

/** Everything a runner needs to run one candidate on one data set. Plain data, so it can be sent elsewhere. */
export type RunSpec<C> = { experiment: string; job: string; candidate: C; split: Split };

/** What came back from a run, before scoring. Its shape belongs to the job. */
export type RunOutput = Record<string, unknown>;

export type Usage = (model: string, inputTokens: number, outputTokens: number) => void;

export type Proposal<C> = { title: string; rationale: string; candidate: C };

/** Plain-English statement of what the loop may and may not change, built from the job and the locked numbers. */
export type Scope = { canChange: string[]; cannotChange: string[]; winsWhen: string[] };

/**
 * A job is the thing being improved. The manager is the same for every job:
 * it asks the job for a proposal, has a runner run it, has the locked scorer score it,
 * and lets the job's locked gate decide.
 */
export interface Job<C> {
  readonly name: string;
  /** The starting candidate, which becomes champion v1. */
  seed(): C;
  /** What the AI may change, what it may not, and how a change wins. */
  scope(exp: Experiment): Scope;
  /** Checks the experiment's limits before spending anything. Returns a reason to reject, or null. */
  checkRules(candidate: C, exp: Experiment): string | null;
  /** Runs a candidate. Called by a runner, possibly on another machine. */
  execute(spec: RunSpec<C>, deps: { llm: Llm; exp: Experiment; usage: Usage }): Promise<RunOutput>;
  /** Scores a run with the locked scorer. */
  score(output: RunOutput, split: Split, exp: Experiment): EvalSummary;
  /** Compares challenger and champion on the locked test, with the locked gate. */
  gate(champion: EvalSummary, challenger: EvalSummary, exp: Experiment): GateDecision;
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
export type ProposerHistoryRow = { id: string; title: string; rationale: string; outcome: string };

export function proposerHistory(entries: LedgerEntry[]): ProposerHistoryRow[] {
  return entries.map((e) => {
    let outcome: string;
    if (e.status === "promoted") outcome = "Won on the locked test and became champion";
    else if (e.stage === "test") outcome = "Lost on the locked test";
    else if (e.stage === "dev") outcome = `Did not beat the champion on dev (dev score ${(e.dev?.score ?? 0).toFixed(4)})`;
    else if (e.stage === "rules") outcome = `Broke a rule: ${e.reason}`;
    else outcome = `Failed to run: ${e.reason}`;
    return { id: e.id, title: e.title, rationale: e.rationale, outcome };
  });
}
