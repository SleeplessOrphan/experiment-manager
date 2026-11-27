import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { EvalSummary, GateDecision } from "../locked/gate";

/** One row per attempt, pass or fail. Rows are only ever added, never edited. */
export type LedgerEntry = {
  id: string; // exp-0001
  at: string; // ISO time
  title: string;
  rationale: string;
  status: "promoted" | "rejected" | "failed";
  stage: "budget" | "rules" | "dev" | "test" | "error";
  reason: string;
  championBefore: number; // champion version the challenger was compared with
  dev?: Omit<EvalSummary, "items">;
  test?: Omit<EvalSummary, "items"> & { decision: GateDecision };
  costUsd: number;
};

export type Champion<C> = {
  version: number;
  since: string;
  fromExperiment: string | null;
  title: string;
  candidate: C;
  dev: EvalSummary;
  test: EvalSummary;
  notes?: unknown; // job-specific extras, such as example failures for the proposer
};

export class Ledger<C> {
  constructor(readonly name: string, readonly root = "data") {}

  get dir() {
    return `${this.root}/${this.name}`;
  }
  private get ledgerFile() {
    return `${this.dir}/ledger.jsonl`;
  }
  private get championFile() {
    return `${this.dir}/champion.json`;
  }

  entries(): LedgerEntry[] {
    if (!existsSync(this.ledgerFile)) return [];
    return readFileSync(this.ledgerFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as LedgerEntry);
  }

  nextId(): string {
    return `exp-${String(this.entries().length + 1).padStart(4, "0")}`;
  }

  append(entry: LedgerEntry, candidate?: C): void {
    mkdirSync(`${this.dir}/candidates`, { recursive: true });
    appendFileSync(this.ledgerFile, JSON.stringify(entry) + "\n");
    if (candidate !== undefined) {
      writeFileSync(`${this.dir}/candidates/${entry.id}.json`, JSON.stringify(candidate, null, 2) + "\n");
    }
  }

  champion(): Champion<C> | null {
    if (!existsSync(this.championFile)) return null;
    return JSON.parse(readFileSync(this.championFile, "utf8")) as Champion<C>;
  }

  /** Saves a new champion. Every past champion stays in history/ so it can be rolled back. */
  promote(champion: Champion<C>): void {
    mkdirSync(`${this.dir}/history`, { recursive: true });
    const text = JSON.stringify(champion, null, 2) + "\n";
    writeFileSync(`${this.dir}/history/champion-v${champion.version}.json`, text);
    writeFileSync(this.championFile, text);
  }

  history(): Champion<C>[] {
    const dir = `${this.dir}/history`;
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Champion<C>)
      .sort((a, b) => a.version - b.version);
  }

  /** Puts an earlier champion back in place, as a new version so the record stays complete. */
  rollback(toVersion: number): Champion<C> {
    const old = this.history().find((c) => c.version === toVersion);
    if (!old) throw new Error(`No champion v${toVersion}`);
    const current = this.champion();
    const restored: Champion<C> = {
      ...old,
      version: (current?.version ?? 0) + 1,
      since: new Date().toISOString(),
      title: `Rollback to v${toVersion}`,
    };
    this.promote(restored);
    return restored;
  }
}
