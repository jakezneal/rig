# Commands

Commands verified to work in this project. Mark anything not yet run as `unverified`, and date verified entries.

## Setup

```sh
bun install   # verified 08/12/2026: exit 0, leaves bun.lock unchanged
```

## Build

```sh
bun run build   # verified 08/12/2026: bun build --compile --minify --bytecode ./index.ts --outfile dist/rig (~98 MB, gitignored)
# Builds for the build machine's OS/CPU only (x86_64 macOS here); other hosts need a matching --target.
bun run bench   # verified 08/12/2026: interleaved startup timing of the symlink install, dist/rig and bun index.ts (reference); prints load average; exit 1 if the faster install's median > 50 ms
```

## Test

```sh
# full suite:
bun test                      # verified 08/12/2026: exit 0 (59 pass, 1 skip). Needs /bin/zsh and /bin/sh for the parity suite
bun test test/parity          # verified 08/12/2026: parity cases against the stored jarvis.zsh (46 pass, 1 skip)
bun run parity:rig            # verified 08/12/2026: same cases against rig; exits 1 until rig reaches parity
# single file or test:
bun test path/to/file.test.ts                # unverified
bun test -t "name of test"                   # unverified
```

## Lint, format and type check

```sh
bun check            # type check, reads tsconfig.json   (verified 08/12/2026: exit 0)
bun run typecheck    # package.json script, runs bun check   (verified 08/12/2026: exit 0)
bun fmt --check      # check formatting without writing   (verified 08/12/2026: runs, but exits 1 — 26 existing files unformatted, see Notes)
bun fmt              # format files in place   (unverified; rewrites files)
# No linter is configured.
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
- `bun fmt --check` currently exits 1: 26 existing files (including shield's `.agents/`, `.memory/`, `.skills/` Markdown, `AGENTS.md`, `CLAUDE.md` and `package.json`) are not in `bun fmt`'s default style. Treat that as the baseline, not a regression, until the files are formatted or excluded.
