// LOCKED. Spend guard: checked before and during every experiment.
import type { LedgerEntry } from "../manager/ledger";
import { costUsd } from "../manager/pricing";

export class BudgetExceeded extends Error {}

/** Adds up what one experiment spends and stops it the moment it passes its cap. */
export class SpendTracker {
  spent = 0;
  constructor(readonly capUsd: number) {}

  record(model: string, inputTokens: number, outputTokens: number): void {
    this.spent += costUsd(model, inputTokens, outputTokens);
    if (this.spent > this.capUsd) {
      throw new BudgetExceeded(`Experiment spent $${this.spent.toFixed(3)}, over its $${this.capUsd} cap`);
    }
  }
}

export function monthSpend(entries: LedgerEntry[], now: Date): number {
  const month = now.toISOString().slice(0, 7);
  return entries.filter((e) => e.at.startsWith(month)).reduce((sum, e) => sum + e.costUsd, 0);
}

/** Returns a reason to stop, or null if there is room for one more experiment this month. */
export function monthlyStop(
  entries: LedgerEntry[],
  now: Date,
  monthlyUsd: number,
  perExperimentUsd: number,
): string | null {
  const spent = monthSpend(entries, now);
  if (spent + perExperimentUsd > monthlyUsd) {
    return `Monthly cap reached: $${spent.toFixed(2)} spent of $${monthlyUsd}, and one more experiment could cost up to $${perExperimentUsd}`;
  }
  return null;
}
