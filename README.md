# Experiment manager

A loop that improves something on its own against a reward it can't change. An AI proposes one
change at a time, plain code scores it on a held-back test set, and the change only replaces the
champion if it wins clearly. Every attempt is logged, and the next proposal reads the log.

This is the first version of a management layer that will later drive training elsewhere (GPU
services). Two experiments run side by side, three times a day each:

- **prompt-tuning**: GPT-6 Luna (OpenAI) answers GSM8K maths word problems, and Gemini 4 Neon
  (Google) improves the prompt. Reward: exact-match accuracy on 300 locked test problems.
- **forecasting**: a model forecasts whether SPY, QQQ, AAPL, MSFT and NVDA close higher in 5
  trading days; Gemini 4 Neon picks signals, model type and settings. Reward: Brier skill score on
  the locked Jan 2025 to Jun 2026 period. Training runs on the GitHub runner, no API cost.

Each experiment's goal, target, reward function, and exactly what the AI can and can't change are
on its dashboard page. They come from `locked/experiments/<name>.yaml` and the job's `scope()`.

Models come from Anthropic, OpenAI or Google, picked by name in the experiment file (`claude-`,
`gpt-`, `gemini-`). Secrets: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_API_KEY`; an
experiment only needs the keys for the models it uses. Prices are in `manager/pricing.ts`.

## How one experiment runs

1. **Spend guard** checks the monthly cap (`locked/spend.ts`).
2. **Proposer** (the model named in the experiment file) reads the champion, its dev failures and past attempts, and
   proposes one change. It sees dev results in full but only "won" or "lost" from the test set.
3. **Rules** check the change against the limits (for prompt tuning: number of examples, prompt length, no test text).
4. **Dev screen**: the challenger runs on the dev set (150 problems, or 2023 to 2024). If it doesn't beat the champion on
   dev, it stops here and never touches the test set.
5. **Locked test**: for prompt tuning, it answers 300 test problems, and the gate (`locked/gate.ts`) compares it
   with the champion question by question. It wins only with a 3-point gain, a paired sign test
   at p ≤ 0.1, and answers no more than 1.2× as long.
6. **Promote or log**: a winner becomes the next champion (old ones stay in `history/` for
   rollback). Win or lose, a row goes in `data/<experiment>/ledger.jsonl`.

Each experiment stops itself if it passes its own cap, and the loop stops for the month at the
monthly cap. Both are in the experiment file: prompt tuning $0.40 and $15, forecasting $0.25 and $8.
The forecasting job uses its own gate (`locked/forecast-gate.ts`): skill margin, better in 4 of 6
test quarters, no stock worse, every seed ahead; and every signal must pass the look-ahead test
(`locked/lookahead.ts`).

## Layout

| Path | What it holds |
| --- | --- |
| `locked/` | Experiment files, scorer, gate, spend guard and frozen test data. Only Kirsten changes these (CODEOWNERS and the CI check). |
| `manager/` | The loop, ledger, runner interface, job interface, model client, command line. Same for every job. |
| `jobs/prompt-tuning/` | The prompt tuning job: proposer brief, answer runner, rules, scope. |
| `jobs/forecasting/` | The forecasting job: signal menu, models (logistic, boosted trees), rules, scope. |
| `data/<experiment>/` | Results written by the loop: ledger, champion, history, every candidate. |
| `src/app/` | Dashboard (Next.js, deployed on Vercel). Rebuilds on each results commit. |
| `tests/` | Vitest tests. They use a fake model, so they cost nothing. |
| `.github/workflows/` | `experiment.yml` (both experiments, 3 a day), `start.yml` (champion v1), `freeze-prices.yml`, `ci.yml`. |

## Commands

- `npm test`: unit and loop tests (no API calls)
- `npm run loop -- init prompt-tuning`: score the starting prompt as champion v1 (about 5 cents; forecasting is free)
- `npm run loop -- run prompt-tuning 1`: run one experiment (about 20 cents)
- `npm run loop -- rollback prompt-tuning 1`: put champion v1 back
- `npm run dev`: dashboard on localhost

## Adding a job or a GPU runner

A job implements `Job` in `manager/job.ts` (seed, rules, execute, score, propose) and gets one
line in `manager/jobs.ts`. A runner implements `Runner` in `manager/runner.ts`; the experiment
file's `runner:` line picks it. The proposer, gate, ledger and dashboard don't change.

## Costs (Nov 2026 prices, per million input / output tokens)

Gemini 4 Neon $3 / $15, GPT-6 Luna $0.10 / $0.50. A prompt tuning experiment is about $0.20 (proposal
about $0.12, answers about $0.08); a forecasting experiment is about $0.12 (proposal only). At three a
day each, that is about $29 a month, but the caps stop prompt tuning at $15 and forecasting at $8.
The dashboard shows actual spend.
