import { experimentNames as names, loadExperiment, type Experiment } from "../../manager/experiment";
import type { Scope } from "../../manager/job";
import { getJob } from "../../manager/jobs";
import { Ledger, type Champion, type LedgerEntry } from "../../manager/ledger";
import { fmt } from "../../manager/loop";
import { monthSpend } from "../../locked/spend";

export type ExperimentView = {
  exp: Experiment;
  scope: Scope;
  champion: Champion<unknown> | null;
  history: Champion<unknown>[];
  entries: LedgerEntry[];
  spentThisMonth: number;
  spentTotal: number;
};

export const experimentNames = names;

export function experimentView(name: string): ExperimentView {
  const exp = loadExperiment(name);
  const ledger = new Ledger<unknown>(name);
  const entries = ledger.entries();
  return {
    exp,
    scope: getJob(exp.job).scope(exp),
    champion: ledger.champion(),
    history: ledger.history(),
    entries,
    spentThisMonth: monthSpend(entries, new Date()),
    spentTotal: entries.reduce((s, e) => s + e.costUsd, 0),
  };
}

export { fmt };
export const usd = (x: number) => `$${x.toFixed(2)}`;
export const day = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
