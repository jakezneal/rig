# Project

## Purpose

`rig` (`@jakezneal/rig`) is a fast personal command-line tool for connecting to dev machines over mosh and tmux and opening projects on them in VS Code or Claude. It is a personal project; v1.0.0 is released and installed on both Macs (09/12/2026).

## Stack

- Languages: TypeScript (strict, ESNext, ES modules)
- Frameworks: citty ^0.2.2 for the command-line interface. Use Bun's built-in APIs (`Bun.file`, `Bun.$`, `bun:sqlite`, `Bun.serve`) over Node packages, as `CLAUDE.md` says
- Platform and hosting: runs locally on the Bun runtime (Bun 1.4.5 seen on 08/12/2026). No hosting or deployment is set up
- Package manager: Bun (`bun.lock`)
- Test tools: `bun test` (built in). End-to-end tests (`test/e2e/`) need `/bin/zsh`; on this host mosh, tmux (3.8) and claude are in `/usr/local/bin`, ssh is `/usr/bin/ssh`, and the VS Code `code` CLI is not on PATH (08/12/2026)
- Type checking: `bun check`, run against `tsconfig.json`. TypeScript ^7 is a peer dependency (7.0.2 installed, native `@typescript/typescript-darwin-x64` binary)

## Architecture

`index.ts` (shebang, `bin.rig`) runs the citty root in `src/cli.ts`, whose subcommands (`account`, `connect`, `code`, `claude`, `clone`, `host`, `ssh-config`, `host-file`, `host`, `shell-init`, `self-update`; `host` and `account` are groups in `src/commands/host/` and `src/commands/account/`) are lazily imported from `src/commands/`. As of 08/12/2026 `connect`, `code`, `claude` and `shell-init` are all implemented. `src/core/` holds pure modules `names`, `argv`, `layout`, `target`, `remote-script` (`ATTACH_SCRIPT`, `CLAUDE_SCRIPT`, `FOLDER_SCRIPT`, `CLONE_SCRIPT`), `account`, `connect`, `code`, `claude`, `clone`, `shell-init`, `completion`, `self-update`, `updater`, `macho`, plus `config` (reads the optional `config.toml`; the one I/O exception: `loadConfigOrReport` writes the error to stderr and sets exit code 1 for connect, claude and clone), `exec` (the only place that starts programs) and `launch` (`openInCode`, shared by `rig code` and `rig clone`; starts programs through `exec`). See `decisions.md` for the target structure.

## Important paths

- `index.ts`: entry point
- `src/cli.ts`, `src/commands/`: CLI root and one file per command
- `test/e2e/`: end-to-end tests: real rig against fake mosh, ssh, tmux and code (`harness.ts`, `cases.ts`, `fakes/`)
- `scripts/bench-startup.ts`: startup timing
- `package.json`: scripts (`typecheck`) and dependencies
- `tsconfig.json`: strict compiler settings (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`)
- `CLAUDE.md`, `AGENTS.md`: agent instructions (use Bun everywhere; shield team)
- `.agents/`, `.claude/`, `.skills/`, `.memory/`: shield configuration and project memory
- `.shield/`: shield run folders (gitignored)

## Machines

- Client: Apple Silicon MacBook Air (arm64) runs `rig connect`.
- Host: Intel (x86_64) dev machine; this repo's checkout reports x86_64.
- Dotfiles: the user edits their dotfiles in a separate git repo and pushes; `~/dotfiles` is the installed, running copy. Agents never edit either.

## High-risk areas

- `rig host` (`src/core/host.ts`, `src/core/ssh-config.ts`, `src/core/host-file.ts`): writes `~/.ssh/config.d/rig.conf`. Plan changes here as `high-risk`.
- `rig account delete` (`src/core/account.ts`, `ACCOUNT_DELETE_SCRIPT` in `src/core/remote-script.ts`): deletes Claude credential folders, locally or on a host. Plan changes here as `high-risk`.
- `src/core/updater.ts` (`rig self-update`: downloads and replaces a running binary) and `.github/workflows/release.yml` (repo write + OIDC permissions). Plan changes here as `high-risk`.

## External services

- GitHub Releases and the GitHub REST API (anonymous, read-only from `rig self-update`); GitHub Actions for CI and releases.

## Conventions

- Writing: British English (UK spelling, dates as DD/MM/YYYY, currency in £) for agent reports and documentation. User-facing copy follows the product's own locale.
- Branch names: `shield/<slug>` for shield runs.
- Commit messages: Conventional Commits combined with gitmoji, subject in the past tense: `<gitmoji> <type>(<scope>): <past-tense summary>`. The scope is optional. Use the Unicode emoji, not the `:shortcode:`. Examples: `✨ feat(connect): added rig connect command`, `🐛 fix(ssh): fixed host lookup when the config has includes`, `🎉 chore: initialised project and shield setup`, `✅ test: added end-to-end tests for rig code`, `📝 docs: documented shell integration`, `♻️ refactor: extracted SSH config parsing`.
- Tooling: use Bun commands only (`bun`, `bunx`, `bun test`, `bun check`, `bun fmt`), never node, npm, npx, jest, vitest or tsc directly. Bun loads `.env` itself, so don't use dotenv.
- Formatting: `bun fmt` (README). It has no project config (`bunfig.toml`), so it uses the defaults. The existing files don't share an indent: `package.json` uses 4 spaces, `tsconfig.json` uses 2.
