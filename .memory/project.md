# Project

## Purpose

`rig` (`@jakezneal/rig`) is a standalone command-line tool that replaces the user's `jarvis` Zsh wrapper function. The function's source: https://github.com/jakezneal/dotfiles/blob/main/dots/.zsh.d/jarvis.zsh. It is a personal project, in early setup.

## Stack

- Languages: TypeScript (strict, ESNext, ES modules)
- Frameworks: citty ^0.2.2 for the command-line interface. Use Bun's built-in APIs (`Bun.file`, `Bun.$`, `bun:sqlite`, `Bun.serve`) over Node packages, as `CLAUDE.md` says
- Platform and hosting: runs locally on the Bun runtime (Bun 1.4.5 seen on 08/12/2026). No hosting or deployment is set up
- Package manager: Bun (`bun.lock`)
- Test tools: `bun test` (built in). No tests exist yet
- Type checking: `bun check`, run against `tsconfig.json`. TypeScript ^7 is a peer dependency (7.0.2 installed, native `@typescript/typescript-darwin-x64` binary)

## Architecture

There isn't one yet. `index.ts` is the entry point (`"module": "index.ts"` in `package.json`) and only prints a greeting. `src/` exists but is empty. No `bin` entry is declared in `package.json`.

## Important paths

- `index.ts`: entry point
- `src/`: source code (empty so far)
- `package.json`: scripts (`typecheck`) and dependencies
- `tsconfig.json`: strict compiler settings (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`)
- `CLAUDE.md`, `AGENTS.md`: agent instructions (use Bun everywhere; shield team)
- `.agents/`, `.claude/`, `.skills/`, `.memory/`: shield configuration and project memory
- `.shield/`: shield run folders (gitignored)

## High-risk areas

- None identified yet (08/12/2026).

## External services

- None.

## Conventions

- Writing: British English (UK spelling, dates as DD/MM/YYYY, currency in £) for agent reports and documentation. User-facing copy follows the product's own locale.
- Branch names: `shield/<slug>` for shield runs.
- Commit messages: Conventional Commits combined with gitmoji, subject in the past tense: `<gitmoji> <type>(<scope>): <past-tense summary>`. The scope is optional. Use the Unicode emoji, not the `:shortcode:`. Examples: `✨ feat(connect): added rig connect command`, `🐛 fix(ssh): fixed host lookup when the config has includes`, `🎉 chore: initialised project and shield setup`, `✅ test: added parity tests for jarvis`, `📝 docs: documented jarvis behaviour`, `♻️ refactor: extracted SSH config parsing`.
- Tooling: use Bun commands only (`bun`, `bunx`, `bun test`, `bun check`, `bun fmt`), never node, npm, npx, jest, vitest or tsc directly. Bun loads `.env` itself, so don't use dotenv.
- Formatting: `bun fmt` (README). It has no project config (`bunfig.toml`), so it uses the defaults. The existing files don't share an indent: `package.json` uses 4 spaces, `tsconfig.json` uses 2.
