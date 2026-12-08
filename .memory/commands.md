# Commands

Commands verified to work in this project. Mark anything not yet run as `unverified`, and date verified entries.

## Setup

```sh
bun install   # verified 08/12/2026: exit 0, leaves bun.lock unchanged
```

## Build

```sh
# None. tsconfig has noEmit and no build script is set. Bun runs TypeScript directly.
# If a standalone binary is needed later: bun build --compile ./index.ts --outfile rig   (unverified, not yet used)
```

## Test

```sh
# full suite:
bun test                      # verified 08/12/2026: exits 1 with "0 test files" while no tests exist (expected)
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
- `bun test` exits 1 when there are no test files. Don't read that as a broken suite until a test exists.
- `bun fmt --check` currently exits 1: 26 existing files (including shield's `.agents/`, `.memory/`, `.skills/` Markdown, `AGENTS.md`, `CLAUDE.md` and `package.json`) are not in `bun fmt`'s default style. Treat that as the baseline, not a regression, until the files are formatted or excluded.
