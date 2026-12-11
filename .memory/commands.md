# Commands

Commands verified to work in this project. Mark anything not yet run as `unverified`, and date verified entries.

## Setup

```sh
bun install   # verified 08/12/2026: exit 0, leaves bun.lock unchanged
```

## Build

```sh
bun run build                # verified 08/12/2026: scripts/build.ts builds dist/rig-darwin-arm64 and dist/rig-darwin-x64, checks each Mach-O CPU type and the arm64 code signature
bun run build:darwin-arm64   # one target only (also build:darwin-x64)
bun run bench                # verified 08/12/2026: times the symlink install and this Mac's dist/rig-darwin-<arch>; exit 1 if either median > --budget <ms> (default 50); rebuilds when index.ts, src, package.json, bun.lock, node_modules or scripts/build.ts are newer
# The first cross-build downloads Bun's runtime for that CPU into ~/.bun/install/cache (needs network once).
```

## Test

```sh
# full suite:
bun test                      # verified 11/12/2026: exit 0 (1168 pass, rig account + zsh completion). Needs /bin/zsh and /bin/sh (and uses /bin/dash if present)
bun test test/e2e             # verified 11/12/2026: end-to-end, real rig against fakes (99 pass)
bun test test/completion-zsh.test.ts  # verified 11/12/2026: real TAB completion through zsh/zpty (needs /bin/zsh with zpty)
# single file or test:
bun test path/to/file.test.ts                # unverified
bun test -t "name of test"                   # verified 09/12/2026 (e.g. -t clone: 48 pass)
```

## Lint, format and type check

```sh
bun check            # type check, reads tsconfig.json   (verified 08/12/2026: exit 0)
bun run typecheck    # package.json script, runs bun check   (verified 08/12/2026: exit 0)
bun run format:check # prettier --check .   (verified 08/12/2026: exit 0)
bun run format       # prettier --write .; shield paths are in .prettierignore
bunx prettier --check <paths>                # works on explicit paths
bun run lint         # oxlint --deny-warnings   (09/12/2026: exits 1 — 15 findings, all in shield-managed `.claude/hooks/`; not a regression check)
bunx oxlint --deny-warnings <paths>          # verified 08/12/2026 on explicit paths. func-style is an error; no-console and curly are warnings. New files must be clean: arrow const functions, process.stdout/stderr.write, braced blocks
# bun fmt is superseded by prettier; don't use it.
```

## Run locally

```sh
bun run index.ts     # verified 08/12/2026: exit 0, prints "Hello via Bun!"
bun --hot ./index.ts # watch mode with hot reload   (unverified)
```

## Notes

- Bun 1.4.5 is installed (seen 08/12/2026). `bun check` and `bun fmt` are both built into this version.
- No environment variables are needed yet. Bun loads `.env` automatically, and `.env*` files are gitignored.
- Startup timing (08/12/2026, Intel Mac, Bun 1.4.5, load average ~8): `rig --help` ~22 ms via `bun index.ts`, ~24 ms via the shebang symlink, ~29 ms via `dist/rig`. At load average ~40 the order flips unpredictably, so don't decide anything from a saturated machine.
- `bun fmt --check <paths>` works on explicit paths.

## Release

```sh
bunx changeset                      # add a changeset for a user-facing change (manual bumps)
bunx changeset status               # verified 08/12/2026: exit 0, lists pending bumps
bun scripts/release-notes.ts <ver>  # print a CHANGELOG section; exit 1 with ⚠️ if missing
rig --version                       # prints package.json version
```

- Releases come only from merging the bot's "Version Packages" PR (Changesets + `.github/workflows/release.yml`); never tag by hand. Never run `changeset version`/`publish` locally except in a scratch clone.
- CI lints `index.ts src scripts test`; `.claude/hooks/` is excluded (shield-managed, has findings).
- To test `rig self-update`'s network-error path offline: `HTTPS_PROXY=http://127.0.0.1:9`.
- Bench 08/12/2026 at load ~1.9: symlink 24.6 ms, `dist/rig-darwin-x64` 31.4 ms.
