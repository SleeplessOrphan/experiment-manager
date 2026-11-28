import { experimentNames, experimentView, fmt, usd } from "@/lib/data";

export const dynamic = "force-static";

export default function Home() {
  const views = experimentNames().map(experimentView);
  return (
    <>
      <h1>Experiments</h1>
      <p className="soft">
        An AI proposes one change at a time. Plain code scores it on a locked test set, and it only replaces the
        champion if it wins clearly. This page rebuilds after every run.
      </p>
      {views.map(({ exp, champion, entries, spentThisMonth }) => (
        <a className="card" href={`/${exp.name}`} key={exp.name}>
          <h2 style={{ margin: "0 0 6px" }}>{exp.name}</h2>
          <p style={{ margin: "0 0 8px" }}>{exp.goal}</p>
          <span className="soft">
            {champion
              ? `Champion v${champion.version}: ${fmt(exp, champion.test.score)} on the locked test (target ${fmt(exp, exp.target.value)}) · ${entries.length} attempts · ${usd(spentThisMonth)} of ${usd(exp.budget.monthly_usd)} this month`
              : "Not started yet"}
          </span>
        </a>
      ))}
    </>
  );
}
