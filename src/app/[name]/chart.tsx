import type { Champion, LedgerEntry } from "../../../manager/ledger";

const W = 900;
const H = 280;
const M = { left: 60, right: 16, top: 16, bottom: 34 };

/**
 * Champion score on the locked test as a stepped line over attempts, the target as a dashed line,
 * and each attempt's dev score as a dot: green promoted, grey rejected.
 */
export function RewardChart({
  history,
  entries,
  target,
  percent,
}: {
  history: Champion<unknown>[];
  entries: LedgerEntry[];
  target: number;
  percent: boolean;
}) {
  const n = Math.max(entries.length, 1);
  const scores = [
    target,
    ...history.map((c) => c.test.score),
    ...entries.flatMap((e) => [e.dev?.score, e.test?.score]).filter((s): s is number => s !== undefined),
  ];
  const pad = (Math.max(...scores) - Math.min(...scores)) * 0.1 || 0.01;
  const lo = Math.min(...scores) - pad;
  const hi = Math.max(...scores) + pad;
  const x = (i: number) => M.left + (i / n) * (W - M.left - M.right);
  const y = (s: number) => M.top + (1 - (s - lo) / (hi - lo)) * (H - M.top - M.bottom);
  const label = (s: number) => (percent ? `${(s * 100).toFixed(0)}%` : s.toFixed(3));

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

  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const color = { promoted: "var(--win)", rejected: "var(--soft)", failed: "var(--line)" } as const;

  return (
    <figure style={{ margin: "8px 0 0" }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Champion score over attempts">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--rule)" />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end">{label(t)}</text>
          </g>
        ))}
        <line x1={M.left} x2={W - M.right} y1={y(target)} y2={y(target)} stroke="var(--lock)" strokeWidth={2} strokeDasharray="6 5" />
        <text x={W - M.right} y={y(target) - 6} textAnchor="end">target {label(target)}</text>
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
        <span><i style={{ background: "var(--lock)" }} />Target</span>
        <span><i style={{ background: "var(--win)" }} />Promoted (dev score)</span>
        <span><i style={{ background: "var(--soft)" }} />Rejected (dev score)</span>
      </figcaption>
    </figure>
  );
}
