import { notFound } from "next/navigation";
import { day, experimentNames, experimentView, fmt, usd } from "@/lib/data";
import { RewardChart } from "./chart";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return experimentNames().map((name) => ({ name }));
}

export default async function ExperimentPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!experimentNames().includes(name)) notFound();
  const { exp, scope, champion, history, entries, spentThisMonth, spentTotal } = experimentView(name);
  const f = (s: number) => fmt(exp, s);

  const rules = (
    <section className="rules">
      <div>
        <h2>Target and reward</h2>
        <p><b>Goal.</b> {exp.goal}</p>
        <p><b>Target.</b> {exp.target.metric}: {f(exp.target.value)}.</p>
        <p><b>Reward function.</b> {exp.reward}</p>
        <h3>A change only wins when</h3>
        <ul>{scope.winsWhen.map((w) => <li key={w}>{w}</li>)}</ul>
      </div>
      <div>
        <h2>What the AI can change</h2>
        <ul className="in">{scope.canChange.map((c) => <li key={c}>{c}</li>)}</ul>
        <h2>What it can&apos;t change</h2>
        <ul className="out">{scope.cannotChange.map((c) => <li key={c}>{c}</li>)}</ul>
        <p className="soft">
          Models: {exp.models.proposer} proposes{exp.models.answerer ? `, ${exp.models.answerer} answers` : ""}. Caps:{" "}
          {usd(exp.budget.per_experiment_usd)} per experiment, {usd(exp.budget.monthly_usd)} a month.
        </p>
      </div>
    </section>
  );

  if (!champion) {
    return (
      <>
        <h1>{exp.name}: not started</h1>
        <p className="notice">
          No champion yet. In GitHub, open Actions, choose <b>Start experiment</b>, pick <b>{exp.name}</b>, and click{" "}
          <b>Run workflow</b>.
        </p>
        {rules}
      </>
    );
  }

  const first = history[0] ?? champion;
  const promoted = entries.filter((e) => e.status === "promoted").length;
  const span = exp.target.value - first.test.score;
  const progress = span > 0 ? Math.max(0, Math.min(1, (champion.test.score - first.test.score) / span)) : 1;
  const latest = [...entries].reverse();
  const candidate = champion.candidate as Record<string, unknown>;

  return (
    <>
      <h1>
        {promoted === 0
          ? `Champion v1 holds at ${f(champion.test.score)} after ${entries.length} attempt${entries.length === 1 ? "" : "s"}`
          : `Score up from ${f(first.test.score)} to ${f(champion.test.score)} over ${promoted} promotion${promoted === 1 ? "" : "s"}`}
      </h1>
      <p className="soft">
        {Math.round(progress * 100)}% of the way from the starting score to the target of {f(exp.target.value)}.
      </p>
      <div className="track" aria-hidden="true"><span style={{ width: `${progress * 100}%` }} /></div>
      <div className="figs">
        <div><b>v{champion.version}</b><span>champion since {day(champion.since)}</span></div>
        <div><b>{entries.length}</b><span>attempts, {promoted} promoted</span></div>
        <div><b>{usd(spentThisMonth)}</b><span>of {usd(exp.budget.monthly_usd)} this month</span></div>
        <div><b>{usd(spentTotal)}</b><span>spent in total</span></div>
      </div>

      <RewardChart history={history} entries={entries} target={exp.target.value} percent={exp.target.format === "percent"} />

      {rules}

      <h2>Champions</h2>
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Version</th><th>Since</th><th>Change</th><th>Test</th><th>Dev</th></tr></thead>
          <tbody>
            {[...history].reverse().map((c) => (
              <tr key={c.version}>
                <td className="n">v{c.version}</td>
                <td className="n">{day(c.since)}</td>
                <td>{c.title}{c.fromExperiment ? <span className="soft"> ({c.fromExperiment})</span> : null}</td>
                <td className="n">{f(c.test.score)}</td>
                <td className="n">{f(c.dev.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Every attempt</h2>
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Attempt</th><th>Result</th><th>Change and reason</th><th>Dev</th><th>Test</th><th>Cost</th></tr></thead>
          <tbody>
            {latest.map((e) => (
              <tr key={e.id}>
                <td className="n">{e.id}<br /><span className="soft">{day(e.at)}</span></td>
                <td><span className={`tag ${e.status}`}>{e.status}</span><br /><span className="soft">at {e.stage}</span></td>
                <td><b>{e.title}</b><br />{e.rationale}<br /><span className="soft">{e.reason}</span></td>
                <td className="n">{e.dev ? f(e.dev.score) : "–"}</td>
                <td className="n">{e.test ? f(e.test.score) : "–"}</td>
                <td className="n">{usd(e.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>The champion now</h2>
      {typeof candidate.system === "string" ? <pre>{candidate.system}</pre> : null}
      <pre>{JSON.stringify(typeof candidate.system === "string" ? { exampleIds: candidate.exampleIds } : candidate, null, 2)}</pre>
    </>
  );
}
