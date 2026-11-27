import { notFound } from "next/navigation";
import { day, experimentNames, experimentView, pct, usd } from "@/lib/data";
import { RewardChart } from "./chart";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return experimentNames().map((name) => ({ name }));
}

export default async function ExperimentPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!experimentNames().includes(name)) notFound();
  const { exp, champion, history, entries, spentThisMonth, spentTotal } = experimentView(name);

  if (!champion) {
    return (
      <>
        <h1>{exp.name}: not started</h1>
        <p>{exp.goal}</p>
        <p className="notice">
          No champion yet. In GitHub, open Actions, choose <b>Start experiment</b>, and click <b>Run workflow</b>.
        </p>
      </>
    );
  }

  const first = history[0] ?? champion;
  const gain = (champion.test.score - first.test.score) * 100;
  const promoted = entries.filter((e) => e.status === "promoted").length;
  const latest = [...entries].reverse();
  const candidate = champion.candidate as { system?: string; exampleIds?: string[] };

  return (
    <>
      <h1>
        {promoted === 0
          ? `Champion v1 holds at ${pct(champion.test.score)} after ${entries.length} attempts`
          : `Accuracy up ${gain.toFixed(1)} points to ${pct(champion.test.score)} over ${promoted} promotion${promoted === 1 ? "" : "s"}`}
      </h1>
      <p className="soft">{exp.goal} Reward: {exp.reward}</p>
      <div className="figs">
        <div><b>v{champion.version}</b><span>champion since {day(champion.since)}</span></div>
        <div><b>{entries.length}</b><span>attempts, {promoted} promoted</span></div>
        <div><b>{usd(spentThisMonth)}</b><span>of {usd(exp.budget.monthly_usd)} this month</span></div>
        <div><b>{usd(spentTotal)}</b><span>spent in total</span></div>
      </div>

      <RewardChart history={history} entries={entries} />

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
                <td className="n">{pct(c.test.score)}</td>
                <td className="n">{pct(c.dev.score)}</td>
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
                <td className="n">{e.dev ? pct(e.dev.score) : "–"}</td>
                <td className="n">{e.test ? pct(e.test.score) : "–"}</td>
                <td className="n">{usd(e.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {candidate.system !== undefined && (
        <>
          <h2>The champion&apos;s prompt</h2>
          <pre>{candidate.system}</pre>
          <p className="soft">
            Worked examples: {candidate.exampleIds?.length ? candidate.exampleIds.join(", ") : "none"}
          </p>
        </>
      )}
    </>
  );
}
