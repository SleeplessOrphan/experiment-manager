import { existsSync, readdirSync } from "node:fs";
import { loadExperiment, type Experiment } from "../../manager/experiment";
import { Ledger, type Champion, type LedgerEntry } from "../../manager/ledger";
import { monthSpend } from "../../locked/spend";

export type ExperimentView = {
  exp: Experiment;
  champion: Champion<unknown> | null;
  history: Champion<unknown>[];
  entries: LedgerEntry[];
  spentThisMonth: number;
  spentTotal: number;
};

export function experimentNames(): string[] {
  const dir = "locked/experiments";
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.replace(/\.yaml$/, ""))
    .sort();
}

export function experimentView(name: string): ExperimentView {
  const exp = loadExperiment(name);
  const ledger = new Ledger<unknown>(name);
  const entries = ledger.entries();
  return {
    exp,
    champion: ledger.champion(),
    history: ledger.history(),
    entries,
    spentThisMonth: monthSpend(entries, new Date()),
    spentTotal: entries.reduce((s, e) => s + e.costUsd, 0),
  };
}

export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
export const usd = (x: number) => `$${x.toFixed(2)}`;
export const day = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
