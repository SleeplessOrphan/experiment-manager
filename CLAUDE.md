# Notes for agents

Read README.md first: it explains the loop and the layout.

- Never change anything in `locked/` or `.github/` unless Kirsten asks in so many words. That folder
  holds the reward; changing it would make every result meaningless.
- `data/` is written only by the loop. Don't hand-edit ledgers or champions.
- Keep `manager/` free of job-specific code; job code goes in `jobs/<name>/`.
- Tests must not call a real model: use `tests/fake-llm.ts`.
- Commands: `npx tsc --noEmit`, `npx vitest run`, `npx next build`.
