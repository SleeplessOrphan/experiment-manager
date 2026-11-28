import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { promptTuningJob } from "../jobs/prompt-tuning/job";
import { loadExperiment } from "../manager/experiment";
import { proposerHistory } from "../manager/job";
import { Ledger } from "../manager/ledger";
import { initChampion, runExperiment } from "../manager/loop";
import { FakeLlm } from "./fake-llm";

const fresh = () => mkdtempSync(join(tmpdir(), "em-"));

describe("experiment loop (fake model, no API cost)", () => {
  it("initialises a champion, then promotes a real improvement", async () => {
    const root = fresh();
    const llm = new FakeLlm();
    const v1 = await initChampion("prompt-tuning", { llm, dataRoot: root });
    expect(v1.version).toBe(1);
    expect(v1.test.score).toBeGreaterThan(0.2);
    expect(v1.test.score).toBeLessThan(0.8);

    const e = await runExperiment("prompt-tuning", { llm, dataRoot: root });
    expect(e.status).toBe("promoted");
    expect(e.costUsd).toBeGreaterThan(0);
    const ledger = new Ledger("prompt-tuning", root);
    expect(ledger.champion()?.version).toBe(2);
    expect(ledger.history().map((c) => c.version)).toEqual([1, 2]);

    // Same idea again cannot beat itself on dev, so it never touches the test set.
    const callsBefore = llm.calls.length;
    const again = await runExperiment("prompt-tuning", { llm, dataRoot: root });
    expect(again.status).toBe("rejected");
    expect(again.stage).toBe("dev");
    expect(llm.calls.length - callsBefore).toBe(1 + 150); // proposer + dev only

    ledger.rollback(1);
    expect(ledger.champion()?.title).toBe("Rollback to v1");
    expect(ledger.champion()?.version).toBe(3);
  });

  it("rejects a proposal that breaks the rules without spending on runs", async () => {
    const root = fresh();
    const llm = new FakeLlm();
    await initChampion("prompt-tuning", { llm, dataRoot: root });
    llm.nextProposal = { ...llm.nextProposal, exampleIds: ["test-1"] };
    const callsBefore = llm.calls.length;
    const e = await runExperiment("prompt-tuning", { llm, dataRoot: root });
    expect(e.status).toBe("rejected");
    expect(e.stage).toBe("rules");
    expect(e.reason).toMatch(/not in the example pool/);
    expect(llm.calls.length - callsBefore).toBe(1);
  });

  it("logs a failure instead of crashing when the proposer returns junk", async () => {
    const root = fresh();
    const llm = new FakeLlm();
    await initChampion("prompt-tuning", { llm, dataRoot: root });
    llm.complete = async (req) =>
      req.jsonSchema ? { text: "", inputTokens: 10, outputTokens: 0 } : { text: "#### 1", inputTokens: 1, outputTokens: 1 };
    const e = await runExperiment("prompt-tuning", { llm, dataRoot: root });
    expect(e.status).toBe("failed");
    expect(new Ledger("prompt-tuning", root).entries()).toHaveLength(1);
  });

  it("shows the proposer only won or lost for the test set", () => {
    const rows = proposerHistory([
      { id: "exp-0001", at: "", title: "t", rationale: "r", status: "rejected", stage: "test", reason: "Gain of 1.2 points", championBefore: 1, costUsd: 0 },
    ]);
    expect(rows[0].outcome).toBe("Lost on the locked test");
  });

  it("runs a forecasting experiment end to end", async () => {
    const root = fresh();
    const llm = new FakeLlm();
    const v1 = await initChampion("forecasting", { llm, dataRoot: root });
    expect(Object.keys(v1.test.items)).toHaveLength(6); // six test quarters
    llm.nextProposal = {
      title: "Add market trend",
      rationale: "Whole-market momentum may help single stocks.",
      features: ["ret_5", "ret_20", "ma_gap_50", "vol_20", "vix_level", "spy_ret_20"],
      pooled: true,
      model_type: "logistic",
      l2: 1, epochs: 300, learning_rate: 0.1, trees: 0, depth: 0, min_leaf: 0, subsample: 0,
    };
    const e = await runExperiment("forecasting", { llm, dataRoot: root });
    expect(["promoted", "rejected"]).toContain(e.status);
    expect(e.dev?.score).toBeTypeOf("number");
  });

  it("keeps the starting prompt within the rules", () => {
    expect(promptTuningJob.checkRules(promptTuningJob.seed(), loadExperiment("prompt-tuning"))).toBeNull();
  });
});
