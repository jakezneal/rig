## Rig rules

Rig is a fast personal CLI for connecting to dev machines over mosh and tmux: Bun, TypeScript, citty. These rules apply to every change, by people and AI agents alike. `README.md` has the details.

### Essentials

- If the task is unclear, ask. Don't guess and carry on.
- Reuse before creating: look for an existing function, type, component or module that does the job, and extend it when the concept belongs there.
- Enums are `as const` objects with a derived `<Name>Type` union. Never the `enum` keyword.
- No `any`: use `unknown` and narrow with type guards. Exported functions, components included, declare their return type. Prefer `satisfies` to annotations and type assertions.
- Comments only when absolutely necessary: to explain a non-obvious why (a workaround, an upstream bug, a browser quirk, a constraint the code can't express). Never restate what the code does, leave commented-out code, or narrate changes ("added", "now uses"). Keep existing comments that explain a why.

### Stop and ask before you

- Add, remove or upgrade a dependency in any `package.json`.
- Add an environment variable.
- Change tooling config: `tsconfig.json`, `prettier.config.mjs`.
- Build anything the task didn't describe.

### Never

- Commit `.env` files. Only `.env.example` is committed, with variable names and no values.
- Store API keys, tokens or other secrets in plaintext anywhere in the codebase.
- Use `@ts-ignore` or `@ts-nocheck`. Use `@ts-expect-error` only with a description on the same line saying exactly why. The same applies to `eslint-disable-next-line <rule> -- <why>`; never disable a rule for a whole file.

### Definition of Done

Run these checks in this session and read their output before reporting a task done. Never assume a check passes.

1. Capture a baseline before changing anything: `bun run typecheck`, `bun run lint`.
2. No new errors against the baseline (zero if the baseline was zero).
3. No new errors or warnings in the files you changed.
4. New code has tests, and changed code has new or updated tests that cover the change. Every new or updated test passes.
5. It works end to end: use the change the way it will be used, without touching shared or production systems, and check the result.
6. No secrets or unnecessary comments introduced.
7. `bun run build` exits 0.

Pre-existing issues in files you didn't touch are out of scope: don't fix them unless asked, and don't let them block you.

When every applicable check is satisfied, reply with `Done.` and one line of evidence. If a check fails or can't run, don't claim done: report exactly what failed and stop. Keep any longer reply short.

## Bun

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun check` instead of `tsc --noEmit`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

### APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

### Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

### Type checking

Use `bun check` to type check the project. It reads `tsconfig.json` and reports the same errors as `tsc`.

- `bun check src/index.ts` checks one file and what it imports
- `bun --check src/index.ts`, `bun test --check` and `bun build --check` type check first, and do nothing else if there is an error

## Commit messages

Conventional Commits combined with gitmoji, with the subject in the past tense: `<gitmoji> <type>(<scope>): <past-tense summary>` (scope optional, Unicode emoji). For example `✨ feat(connect): added rig connect command` or `🐛 fix(ssh): fixed host lookup`.

<!-- shield:start: managed by shield's install.sh. Edits between these markers are replaced on update. -->

## shield agent team

This project uses shield: a team of agents coordinated by the main assistant session acting as Dispatcher. The installed roles are listed in `.agents/roles.md`. Guide: `.agents/README.md`.

- When the user runs a shield command (`/shield`, `$shield` in Codex, and the `shield-*` variants) or asks to use shield, follow `.agents/dispatcher.md`. Don't start a shield run unprompted; for a substantial change you may suggest one.
- Shield's settings are in `.memory/workflow.md` (the ticket source and how roles are used) and `.agents/models.md` (the model for each role in each tool).
- Project memory lives in `.memory/`. Read `project.md` for orientation, `commands.md` before running build or test commands, `decisions.md` before architectural changes, and `pitfalls.md` before debugging. Follow `.memory/README.md` when adding to it, and never store secrets there.
- Local tickets, if used, live in `.tickets/`. Shield run reports live in `.shield/runs/`, which is gitignored.
- Work is never reviewed or tested in the same context that produced it.

<!-- shield:end -->
