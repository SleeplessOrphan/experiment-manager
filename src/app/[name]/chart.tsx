import type { Champion, LedgerEntry } from "../../../manager/ledger";

const W = 900;
const H = 280;
const M = { left: 48, right: 16, top: 16, bottom: 34 };

/**
 * Champion accuracy on the locked test as a stepped line over attempts, with each attempt's
 * dev accuracy as a dot: green promoted, grey rejected, red failed.
 */
export function RewardChart({ history, entries }: { history: Champion<unknown>[]; entries: LedgerEntry[] }) {
  const n = Math.max(entries.length, 1);
  const scores = [
    ...history.map((c) => c.test.score),
    ...entries.flatMap((e) => [e.dev?.score, e.test?.score]).filter((s): s is number => s !== undefined),
  ];
  const lo = Math.max(0, Math.floor((Math.min(...scores) - 0.05) * 10) / 10);
  const hi = Math.min(1, Math.ceil((Math.max(...scores) + 0.05) * 10) / 10);
  const x = (i: number) => M.left + (i / n) * (W - M.left - M.right);
  const y = (s: number) => M.top + (1 - (s - lo) / (hi - lo || 1)) * (H - M.top - M.bottom);

  // Champion level after each attempt.
  const byExp = new Map(history.filter((c) => c.fromExperiment).map((c) => [c.fromExperiment, c.test.score]));
  let level = history[0]?.test.score ?? 0;
  const steps: string[] = [`M${x(0)},${y(level)}`];
  entries.forEach((e, i) => {
    const next = byExp.get(e.id);
    if (next !== undefined) {
      steps.push(`H${x(i + 1)}`, `V${y(next)}`);
      level = next;
    }
  });
  steps.push(`H${x(n)}`);

  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += 0.1) ticks.push(Math.round(t * 10) / 10);
  const color = { promoted: "var(--win)", rejected: "var(--soft)", failed: "var(--line)" } as const;

  return (
    <figure style={{ margin: "8px 0 0" }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Champion accuracy over attempts">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--rule)" />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text>
          </g>
        ))}
        <path d={steps.join(" ")} fill="none" stroke="var(--line)" strokeWidth={4} />
        {entries.map((e, i) =>
          e.dev ? (
            <circle key={e.id} cx={x(i + 1)} cy={y(e.dev.score)} r={4.5} fill={color[e.status]}>
              <title>{`${e.id}: ${e.title} (${e.status})`}</title>
            </circle>
          ) : null,
        )}
        <text x={W - M.right} y={H - 8} textAnchor="end">attempts →</text>
      </svg>
      <figcaption className="key">
        <span><i style={{ background: "var(--line)" }} />Champion, locked test</span>
        <span><i style={{ background: "var(--win)" }} />Promoted (dev)</span>
        <span><i style={{ background: "var(--soft)" }} />Rejected (dev)</span>
      </figcaption>
    </figure>
  );
}
