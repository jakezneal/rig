# Decisions

Durable project decisions and why they were made. Newest first.

## 11/12/2026: zsh completion via rig shell-init zsh

- **Decision**: `rig shell-init zsh` appends a completion block after the folder hook, generated from the citty command tree (`describeCommands` and `zshCompletion` in `src/core/completion.ts`), so new commands and groups complete with no change. Value completion goes only through `ValueKind`/`VALUE_KINDS` plus one zsh helper per kind. Hosts come only from `~/.ssh/config.d/rig.conf`, read with a zsh `read` loop. Pressing TAB runs no program. Positions with nothing to offer use `_rig_none` (returns 0). If `compdef` is missing when sourced, a one-shot precmd hook retries; rig never runs compinit. Interactive shells only.
- **Context**: `.shield/runs/2026-12-11-zsh-completion/plan.md`; user chose Q1 defer client/repo completion (leave an extension point), Q2 rig.conf hosts only, Q3 generate from citty.
- **Alternatives considered**: live ssh lookups of clients/repos on TAB; a cached lookup; local history; zsh's `_ssh_hosts`; a hand-written table with a drift test; a hidden `rig complete` subcommand; a separate fpath completion file; calling compinit.
- **Consequences**: `rig shell-init zsh` imports every command module (only when the cache refreshes). New positionals complete nothing until a `VALUE_KINDS` entry is added.
- **Revisit when**: adding client/repo completion (add `ValueKind.client`/`repo` and a `_rig_clients`/`_rig_repos` helper) or value kinds for `rig account`.

## 11/12/2026: rig account

- **Decision**: `rig account list [host]`, `add|login [host] <name>`, `delete [host] <name> [--yes]`. The host is optional and first; the number of positionals decides local or remote. Four constant one-line scripts (`ACCOUNT_*_SCRIPT` in `src/core/remote-script.ts`) run over one `ssh -T` (login: `-t`/`-T` plus `LogLevel=ERROR`) or locally with `/bin/sh` and `$0` = `this machine`; values are `shQuote`d positionals. Names pass `isValidName`, must not start with `.` (list hides dot folders), and pass the script's own guard `""|.*|-*|*/*`; a name starting with `-` is refused by `parseArgv` as an unknown option. config.toml's `account` field still accepts a leading dot (user's call). New folders are mode 700. `delete` needs the typed name (case-sensitive) or `--yes`; with no TTY it needs `--yes`. Links are unlinked, never followed. `login` runs `claude auth login` with `CLAUDE_CONFIG_DIR`. `list` prints bare names after the marker line `rig/accounts` (a `/`, so no folder can match it), skipping dot entries. The login banner is printed by `ACCOUNT_LOGIN_SCRIPT` after its checks, so failures never show it. No `config.toml` read. Real deps come from `processAccountDeps()` (Bun `prompt()`).
- **Context**: `.shield/runs/2026-12-11-rig-account/plan.md`; user chose Q1 both (remote from the client is the main use), Q2 list/add/delete, Q3 add `login`, Q4 typed confirmation, Q5 defer the clone pre-check, on 11/12/2026.
- **Alternatives considered**: `--host` option; a reserved `local` host word; Node `fs` for the local form; rig installed on hosts; login inside tmux over mosh; rename; trash instead of delete.
- **Consequences**: closes A26: `cl` can be dropped where Claude is always launched through rig sessions; it is still useful in VS Code terminals, a bare `rig connect <host>` or plain ssh. No running-session check before delete; no undo.
- **Revisit when**: adding rename, a session check, the clone pre-check, or completion of account names.

## 11/12/2026: rig config overrides

- **Decision**: rig reads an optional `${XDG_CONFIG_HOME:-~/.config}/rig/config.toml` (`XDG_CONFIG_HOME` only if absolute; home from `homedir()`), parsed with `Bun.TOML.parse`, no dependency. Schema `[clients.<client>] account = "<name>"`, strict: unknown keys, non-tables, non-string accounts and names failing `isValidName` are errors. Clients are stored in a `Map` (no prototype lookups). A missing file means defaults; any other problem makes `rig connect`, `rig claude` and `rig clone` print one `⚠️` line and exit 1 before running anything (even before argument errors). `rig code` doesn't read it. The override applies only in `accountName`; `Target` carries `client`, and the connect and claude banners add ` (Claude account: X)` when the account differs from the client.
- **Context**: `.shield/runs/2026-12-11-config-overrides/plan.md`; user approved assumptions A1–A9 on 11/12/2026. Motivating case: `~/Code/sqdstudio` uses the `personal` Claude account.
- **Alternatives considered**: a flat `[accounts]` table; a TOML dependency; a bundled `import` of the TOML; loading config in `src/cli.ts` for every command; warning and carrying on with a bad config.
- **Consequences**: a config written for a newer rig (new keys) stops an older rig until `rig self-update`. Later overrides (folder, VS Code profile) become new `[clients.<name>]` keys.
- **Revisit when**: adding folder or profile overrides, a `--account` flag or `rig account`.

## 09/12/2026: rig host and the rig.conf format

- **Decision**: `rig host add|update|delete|list` manage `~/.ssh/config.d/rig.conf` only. `~/.ssh/config` is never written; it is read only to warn when the `Include` is missing or sits after a `Host`/`Match`. The user adds `Include config.d/rig.conf` by hand. Flags only: `--hostname`, `--user`, `--port`, `--identity-file`; at least one for add/update. rig manages single-alias `Host` blocks and only those four keywords in them; every other line is kept byte for byte. A block runs from `Host`/`Match` through its last option plus indented comments directly below; column-0 comments and anything after a blank line belong to what follows. `delete` keeps comments above the `Host` line and removes at most one blank line. Rewritten lines keep their trailing comment and line ending. Lines rig can't read safely (a keyword starting with `=` or containing a quote or form feed, a quoted `Host` pattern) make update, delete and list refuse with "fix it by hand". Names are looked up case-insensitively; messages print the file's spelling. `list` shows rig's managed blocks only. Values pass strict allowlists before any file access. Writes are an exclusive 0600 temp file in `config.d`, fsync, then rename; created folders are 0700; a symlinked or non-regular `rig.conf`, or invalid UTF-8, is refused. Paths come from `homedir()` (follows `$HOME`), so tests isolate with `HOME` and no rig env var exists.
- **Context**: `.shield/runs/2026-12-09-rig-host/plan.md`; user answers Q1–Q4 (all A) and the fix-round decisions on 09/12/2026.
- **Alternatives considered**: rig owns the file and refuses foreign lines; canonical rewrite dropping unknown lines; a sidecar data file generating rig.conf; ProxyJump/IdentitiesOnly or a generic `--option`; listing every host from the main config; interactive prompts; following a symlinked rig.conf; quoting values instead of allowlists; modelling ssh's quoting fully instead of refusing odd lines.
- **Consequences**: other ssh options are added by hand and survive rig's edits. `delete` has no undo. Two simultaneous `rig host` runs can lose an update. Known issue R11: a form feed or CR typed directly before `#` on a `Host` line lets rig edit a block ssh applies to other aliases (fix: refuse lines containing `\f` or a mid-line `\r`).
- **Revisit when**: another option is needed often, prompts or `list --all` are wanted, rig.conf needs to live in dotfiles (symlink), or R11 bites.

## 09/12/2026: rig clone

- **Decision**: `rig clone <host> <client> <url> [name] [--code [--profile P]] [--claude]`. The name comes from the URL the way git does it (except that a `scheme://` URL with no path gives no name), or from the optional fourth argument. The clone runs over `ssh <-t if stdin is a terminal, else -T> -o LogLevel=ERROR <host> "sh -c '<CLONE_SCRIPT>' …"`, a constant one-line script with values passed through `shQuote`. The script appends `/usr/local/bin:/opt/homebrew/bin` to PATH, requires `~/Code/<client>` to exist, skips the clone with "Already cloned" if `<dir>/.git` exists, and otherwise runs `exec git clone -- <url> <dir>`. ssh and git exit codes pass through. Then `--code` runs `openInCode` (`src/core/launch.ts`, shared with `rig code`) and `--claude` runs the `CLAUDE_SCRIPT` mosh call, VS Code first; a failing step stops the rest. URLs with whitespace, control characters, `'`, `\` or `!` are rejected. `parseArgv` gained boolean flags (`flags: string[]`).
- **Context**: `.shield/runs/2026-12-09-rig-clone/plan.md`; the user chose Q1 B (reuse an existing clone), Q2 A (missing client folder fails), Q3 A (both flags allowed), Q4 A (optional name argument) on 09/12/2026.
- **Alternatives considered**: `ssh -T` with captured output; cloning inside mosh; `-q`; matching `origin`; creating the client folder; `--open code|claude`; `owner/repo` shorthand.
- **Consequences**: git access is the host's own (rig adds no `-A`); a missing Claude account is found only after the clone; a URL containing credentials is printed in the banner.
- **Revisit when**: adding git option passthrough, shorthand URLs or `rig account`.

## 09/12/2026: Parity scaffolding removed; rig-only end-to-end tests

- **Decision**: the stored `jarvis.zsh`, the behaviour catalogue, `docs/jarvis-parity.md` and `parity:rig` are gone. The harness lives on in `test/e2e/` as per-command case arrays (`connectCases`, `codeCases`, `hookCases`) identified by title. CI lints `test/`.
- **Context**: v1.0.0 is installed and working on both Macs.
- **Alternatives considered**: delete the harness; keep the two-target mode.
- **Consequences**: rig's behaviour is defined by its own tests; nothing compares it with jarvis any more. The old deliberate-difference notes (A1–A26) remain only in old run plans.
- **Revisit when**: n/a.

## 08/12/2026: Versioning, releases and self-update

- **Decision**: semver via Changesets (manual bumps, as in jakezneal/forge); `release.yml` on push to main runs CI, then changesets/action (Version Packages PR; on merge a `v<version>` tag), builds/smoke-tests both binaries on `macos-latest`, attests provenance and creates the GitHub Release with `rig-darwin-arm64`, `rig-darwin-x64` and `SHA256SUMS` in one `gh release create`. Never npm (`private: true`). First release 1.0.0. MIT licence. `rig self-update` fetches the latest release anonymously, pins the exact asset URL, verifies SHA-256, Mach-O CPU, codesign (arm64) and a smoke run, then atomically renames over the real file; refuses source installs; cleans up on SIGINT/SIGTERM/SIGHUP. The release build is not split into a read-only job (the changesets CLI needs the write token anyway).
- **Context**: `.shield/runs/2026-12-08-releases/plan.md` and brief.
- **Alternatives considered**: release-please/semantic-release (gitmoji breaks parsers); manual tags; letting changesets/action create releases; `gh` inside self-update; minisign/cosign.
- **Consequences**: SHA256SUMS proves integrity, not authenticity. Revisit the job split if the release job gains a secret beyond GITHUB_TOKEN.
- **Revisit when**: adding Linux targets or signing.

## 08/12/2026: rig code and rig claude

- **Decision**: `rig code` resolves the folder with one `ssh -T <host> "sh -c '<FOLDER_SCRIPT>' '<host>' '<dir>'"` call (a constant one-line script, arguments `shQuote`d), then runs `code --remote ssh-remote+<host> [--profile P] <absolute path>`; ssh failures pass through unchanged. `rig claude` uses mosh with `CLAUDE_SCRIPT` (the same prologue as `ATTACH_SCRIPT`, then `has-session`/`new-session -d`, `new-window -n claude` running the absolute `claude` path, then `exec attach-session`, all with `-t =`). It opens a new window every run (A23). `cl` stays until `rig account` (A26).
- **Context**: Run 4 (`.shield/runs/2026-12-08-rig-code-claude/plan.md`); A19–A26 accepted.
- **Alternatives considered**: a local `~` path (expanded on the client); `pwd -P`; ssh then connect for claude; `$SHELL -lic claude`; reusing an existing claude window.
- **Consequences**: an ssh-config `RemoteCommand` for the host breaks the lookup (fix later with `-o RemoteCommand=none`); a `claude` path with spaces would break. `sshFolderArgs`, `codeArgs`, `parseFolderReply` and `moshArgs(host, target, CLAUDE_SCRIPT)` take a host and target so `rig clone` can reuse them.
- **Revisit when**: building `rig clone` or `rig account`.

## 08/12/2026: Shell integration via `rig shell-init zsh`

- **Decision**: `rig shell-init zsh` prints a constant block (header + folder hook; completion was added 11/12/2026, see that entry) built from `SESSION_VAR` and `STATE_FOLDER`. Dotfiles cache it at `${XDG_CACHE_HOME:-~/.cache}/rig-init.zsh` behind a `command -v rig` guard, regenerated when `${commands[rig]}` is newer (the README snippet is the source of truth). The hook is active only in interactive shells with `RIG_SESSION`, never runs rig, is silent, and starts no program once the state folder exists.
- **Context**: Run 3 (`.shield/runs/2026-12-08-rig-shell-init/plan.md`); assumptions A13–A18 accepted.
- **Alternatives considered**: `eval "$(rig shell-init zsh)"` every start (~25–30 ms); a per-command `rig save-dir` call; a hand-written dotfiles hook.
- **Consequences**: machines without rig have no folder memory; known cosmetic snippet edge cases (parallel stale-cache starts, noclobber with a stale .tmp) were accepted by the user.
- **Revisit when**: changing the cache snippet (completion: see 11/12/2026).

## 08/12/2026: rig connect's remote half

- **Decision**: `rig connect` sends a constant POSIX sh script (`ATTACH_SCRIPT`) as `mosh … <host> -- sh -c <script> <host> <dir> <account> <session> <stateName>`. All naming and layout are worked out in TypeScript in `src/core/`. rig parses `rawArgs` strictly with its own `parseArgv` rather than citty's lenient parser. Host names must match `^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$`.
- **Context**: Run 2 (`.shield/runs/2026-12-08-rig-connect/plan.md`); assumptions A8–A12 accepted.
- **Alternatives considered**: doing layout and dot-replacement in sh; relying on citty's parsed args.
- **Consequences**: Bun stays as mosh's parent for the session. `rig code`/`claude` should reuse `parseArgv`, `resolveTarget` and `exec.ts`; Run 3's hook should reuse `SESSION_VAR` and `STATE_FOLDER`.
- **Revisit when**: a host needs a non-POSIX login shell.

## 08/12/2026: rig architecture

- **Decision**: rig is a citty CLI with one file per command in `src/commands/` (groups such as `host` and `account` in subfolders), each loaded lazily; pure logic lives in `src/core/`. Hosts come from `~/.ssh/config`, never from rig's config. The server half is a POSIX sh script sent as mosh's remote command, so hosts need only tmux. An optional `${XDG_CONFIG_HOME:-~/.config}/rig/config.toml` holds overrides only. Default host layout is `~/Code/<client>`, Claude account = client name. The last-folder hook and completion come from `rig shell-init zsh`, guarded with `command -v rig` in dotfiles. Later `rig host` will manage only its own `~/.ssh/config.d/rig.conf`, never the main `~/.ssh/config`; the user adds the one `Include` line by hand (09/12/2026), and rig never writes it.
- **Context**: startup speed matters; see `.shield/runs/2026-12-08-jarvis-parity-and-rig-structure/plan.md`.
- **Alternatives considered**: rig installed on hosts as `rig attach` (version skew, Bun stays as tmux's parent); editing `~/.ssh/config` in place; a rig-only host database invisible to ssh/mosh/VS Code.
- **Consequences**: end-to-end behaviour is pinned by the case tables in `test/e2e/`, run against rig with fake mosh, ssh, tmux and code.
- **Revisit when**: a host can't run sh+tmux, or a second layout appears.

## 08/12/2026: install rig as the compiled binary

- **Decision**: the README recommends `dist/rig` (compiled binary), for portability: no repo clone and no Bun needed on the machine.
- **Context**: the source symlink is ~5 ms faster on a quiet machine, which the user judged unnoticeable.
- **Alternatives considered**: symlink to `index.ts` (fastest, needs a clone and Bun); `bun add -g` of a published package (needs Bun).
- **Consequences**: binaries are per OS/CPU. Since 08/12/2026 `bun run build` (`scripts/build.ts`, one `TARGETS` table) makes `dist/rig-darwin-arm64` (MacBook Air) and `dist/rig-darwin-x64` (Intel host) on one Mac; other platforms need a new `TARGETS` entry. The bench budget applies to both installs.
- **Revisit when**: startup budget is at risk or cross-building becomes a burden.

## Template

### DD/MM/YYYY: Decision title

- **Decision**:
- **Context**:
- **Alternatives considered**:
- **Consequences**:
- **Revisit when**:
