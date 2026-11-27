# Experiment manager

A loop that improves something on its own against a reward it can't change. An AI proposes one
change at a time, plain code scores it on a held-back test set, and the change only replaces the
champion if it wins clearly. Every attempt is logged, and the next proposal reads the log.

This is the first version of a management layer that will later drive training elsewhere (GPU
services). Today the first job is **prompt tuning**: Claude Haiku 5.5 answers GSM8K maths word
problems, and the loop improves its prompt.

## How one experiment runs

1. **Spend guard** checks the monthly cap (`locked/spend.ts`).
2. **Proposer** (Claude Sonnet 5.5) reads the champion, its dev failures and past attempts, and
   proposes one change. It sees dev results in full but only "won" or "lost" from the test set.
3. **Rules** check the change (number of examples, prompt length, no test text).
4. **Dev screen**: the challenger answers 150 dev problems. If it doesn't beat the champion on
   dev, it stops here and never touches the test set.
5. **Locked test**: it answers 300 test problems, and the gate (`locked/gate.ts`) compares it
   with the champion question by question. It wins only with a 3-point gain, a paired sign test
   at p ≤ 0.1, and answers no more than 1.2× as long.
6. **Promote or log**: a winner becomes the next champion (old ones stay in `history/` for
   rollback). Win or lose, a row goes in `data/<experiment>/ledger.jsonl`.

Each experiment stops itself if it passes its own cap ($0.30), and the loop stops for the month at
the monthly cap ($15). Both are in `locked/experiments/prompt-tuning.yaml`.

## Layout

| Path | What it holds |
| --- | --- |
| `locked/` | Experiment files, scorer, gate, spend guard and frozen test data. Only Kirsten changes these (CODEOWNERS and the CI check). |
| `manager/` | The loop, ledger, runner interface, job interface, model client, command line. Same for every job. |
| `jobs/prompt-tuning/` | The prompt tuning job: proposer brief, answer runner, rules. |
| `data/<experiment>/` | Results written by the loop: ledger, champion, history, every candidate. |
| `src/app/` | Dashboard (Next.js, deployed on Vercel). Rebuilds on each results commit. |
| `tests/` | Vitest tests. They use a fake model, so they cost nothing. |
| `.github/workflows/` | `experiment.yml` (3 a day), `start.yml` (champion v1), `ci.yml`. |

## Commands

- `npm test`: unit and loop tests (no API calls)
- `npm run loop -- init prompt-tuning`: score the starting prompt as champion v1 (about $0.05)
- `npm run loop -- run prompt-tuning 1`: run one experiment (about $0.15)
- `npm run loop -- rollback prompt-tuning 1`: put champion v1 back
- `npm run dev`: dashboard on localhost

## Adding a job or a GPU runner

A job implements `Job` in `manager/job.ts` (seed, rules, execute, score, propose) and gets one
line in `manager/jobs.ts`. A runner implements `Runner` in `manager/runner.ts`; the experiment
file's `runner:` line picks it. The proposer, gate, ledger and dashboard don't change.

## Costs (Nov 2026 prices)

Haiku 5.5 $0.10 / $0.50 and Sonnet 5.5 $2 / $10 per million input / output tokens. One experiment
is about $0.15, so three a day is roughly $14 a month. The dashboard shows actual spend.
