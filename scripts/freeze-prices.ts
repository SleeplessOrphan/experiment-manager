// One-off: downloads daily prices and freezes them for the forecasting experiment.
// Runs in GitHub Actions (workflow "Freeze price data"), which commits locked/data/prices/.
// The end date is fixed so the data never shifts under the loop. Re-run only when Kirsten
// rolls the test period forward.
import { mkdirSync, writeFileSync } from "node:fs";

export const TICKERS = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA", "^VIX"];
const START = "2014-01-01";
const END = "2026-11-27";
const OUT = "locked/data/prices";

type Row = { date: string; open: number; high: number; low: number; close: number; volume: number };

async function yahoo(ticker: string): Promise<Row[]> {
  const p1 = Date.parse(`${START}T00:00:00Z`) / 1000;
  const p2 = Date.parse(`${END}T23:59:59Z`) / 1000;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${p1}&period2=${p2}&interval=1d&events=split,div`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 experiment-manager" } });
  if (!res.ok) throw new Error(`Yahoo ${ticker}: HTTP ${res.status}`);
  const json = (await res.json()) as any;
  const r = json.chart.result[0];
  const q = r.indicators.quote[0];
  const adj: number[] | undefined = r.indicators.adjclose?.[0]?.adjclose;
  const rows: Row[] = [];
  r.timestamp.forEach((ts: number, i: number) => {
    const close = q.close[i];
    if (close == null || q.open[i] == null) return;
    // Scale open, high and low by the same split and dividend adjustment as the close.
    const f = adj?.[i] != null ? adj[i] / close : 1;
    rows.push({
      date: new Date(ts * 1000).toISOString().slice(0, 10),
      open: q.open[i] * f,
      high: q.high[i] * f,
      low: q.low[i] * f,
      close: close * f,
      volume: q.volume[i] ?? 0,
    });
  });
  return rows;
}

mkdirSync(OUT, { recursive: true });
for (const t of TICKERS) {
  const rows = await yahoo(t);
  if (rows.length < 2500) throw new Error(`${t}: only ${rows.length} rows`);
  const csv =
    "date,open,high,low,close,volume\n" +
    rows.map((r) => [r.date, r.open, r.high, r.low, r.close, r.volume].map((v) => (typeof v === "number" ? +v.toFixed(6) : v)).join(",")).join("\n") +
    "\n";
  writeFileSync(`${OUT}/${t.replace("^", "")}.csv`, csv);
  console.log(`${t}: ${rows.length} days, ${rows[0].date} to ${rows[rows.length - 1].date}`);
}
