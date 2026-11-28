// Command line entry point, used by the GitHub Actions workflow.
//   npm run loop -- init <experiment>     score the starting candidate and save champion v1
//   npm run loop -- run <experiment> [n]  run n experiments (default 1), one after another
//   npm run loop -- rollback <experiment> <version>
import { BudgetExceeded } from "../locked/spend";
import { Ledger } from "./ledger";
import { loadExperiment, modelsOf } from "./experiment";
import { KEY_NAMES, RoutedLlm, providerOf } from "./llm";
import { initChampion, runExperiment } from "./loop";

const [command, name, arg] = process.argv.slice(2);
if (!command || !name) {
  console.error("Usage: npm run loop -- <init|run|rollback> <experiment> [count|version]");
  process.exit(1);
}

try {
  if (command === "init") {
    await initChampion(name, { llm: new RoutedLlm() });
  } else if (command === "run") {
    const count = Number(arg ?? 1);
    for (let i = 0; i < count; i++) {
      const e = await runExperiment(name, { llm: new RoutedLlm() });
      console.log(`${e.id} ${e.status} at ${e.stage}: ${e.title} | ${e.reason} | $${e.costUsd.toFixed(3)}`);
      if (e.status === "failed") process.exitCode = 1;
    }
  } else if (command === "keys") {
    // Lists the API key secrets an experiment needs that aren't set. Exit code 3 if any are missing.
    const missing = [...new Set(modelsOf(loadExperiment(name)).map((m) => KEY_NAMES[providerOf(m)]))].filter(
      (k) => !process.env[k],
    );
    if (missing.length) {
      console.log(`Missing secrets for ${name}: ${missing.join(", ")}`);
      process.exitCode = 3;
    }
  } else if (command === "rollback") {
    const c = new Ledger(name).rollback(Number(arg));
    console.log(`Champion is now v${c.version} (${c.title})`);
  } else {
    throw new Error(`Unknown command ${command}`);
  }
} catch (err) {
  if (err instanceof BudgetExceeded) {
    console.error(`STOPPED: ${err.message}`);
    process.exit(2);
  }
  throw err;
}
