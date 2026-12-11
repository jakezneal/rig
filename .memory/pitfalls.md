# Pitfalls

Traps future agents and people should avoid. Newest first.

## 08/12/2026: Cross-built binaries and installing them

- **Symptom**: `dist/rig-darwin-arm64 --help` fails here with "bad CPU type in executable"; a binary copied over the old one on Apple Silicon is "Killed: 9"; the shell-init cache doesn't refresh.
- **Cause**: this build Mac is Intel, so it can't run the arm64 build. Apple Silicon needs a valid signature (Bun's ad-hoc one is fine) and caches code signatures per inode. `cp -p`/in-place overwrites keep the old inode or mtime.
- **How to avoid it**: check arm64 builds with `file`, `lipo -archs` and `codesign --verify` (the build script does this). Install with `install -m 755 <file> ~/.local/bin/rig`, never `cp` over the old file. Compare large binaries with `shasum` (`cmp` was killed on the ~98 MB file here).
- **How to check**: `bun run build`; on the target Mac, `file ~/.local/bin/rig` and `rig --help`.

## 08/12/2026: Release pipeline and self-update traps

- **Symptom**: a release run is green with no release; a Version PR never opens; tests break the checkout; codesign "fails" on x64.
- **Cause**: changesets/action 2.1.2 only _warns_ if it can't create the tag (it creates a lightweight tag via the API, not git push) and passes `GITHUB_TOKEN` to the publish script; while changesets are pending it leaves the bumped package.json checked out. The Version PR needs the repo setting "Allow GitHub Actions to create and approve pull requests" (enabled 08/12/2026); bot PRs don't trigger CI. A pending-changeset-free main with an untagged version makes Changesets tag it. Bun's cross-built x64 output has an invalid signature (fine on Intel; only arm64 needs a valid one). In compiled Bun, `Bun.main` is under `/$bunfs/` and `process.execPath` is the real file. `process.exit()` in a signal handler skips `finally`, so cleanup must happen in the handler. The `security-review` skill needs `origin/HEAD` and committed diffs.
- **How to avoid it**: keep the `has-changesets == 'false'` guard and the "No tag → exit 1" branch in release.yml (both tested); never give a temp dir in tests the same name as a module-level repo path (`rmSync(..., recursive)` would delete the checkout); use `install`/atomic rename for binaries.
- **How to check**: `bun test test/workflows.test.ts test/core/updater.test.ts`.

## 08/12/2026: tmux targets match by prefix

- **Symptom**: `tmux has-session -t personal/dotfiles` succeeds when only `personal/dotfiles-x` exists.
- **Cause**: tmux target lookup falls back to prefix matching.
- **How to avoid it**: always use `-t =<name>` (and `=<name>:` for windows), as `CLAUDE_SCRIPT` does. For private tmux experiments use `tmux -L <unique-name> -f /dev/null` and `kill-server` afterwards (scratchpad socket paths are too long).
- **How to check**: `bun test test/core/remote-script.test.ts`.

## 08/12/2026: Shell and test-runner gotchas from the Bash tool

- **Symptom**: a file list passed as `$F` reaches prettier/oxlint as one argument; `bun test` shows no per-test lines; `bun check` fails on `signalCode`.
- **Cause**: zsh doesn't word-split unquoted variables; `bun test` prints no per-test lines without a TTY; Bun types `Subprocess.signalCode` as `number | Signals | null`.
- **How to avoid it**: pass file lists with an array (`"${F[@]}"`) or `xargs`; confirm named cases with `-t '<regex>'` and read the filtered count; accept numeric signal codes in exit-status helpers.
- **How to check**: n/a.

## 08/12/2026: Writing zsh in TypeScript and testing it on macOS

- **Symptom**: generated zsh silently wrong; lint errors; path mismatches in tests; preexec never fires.
- **Cause**: in a TS string `\/` becomes `/`, so zsh's `${VAR//\//:}` needs `\\/` in source; oxlint's no-template-curly-in-string rejects `${...}` in plain strings (use a template literal with `\${`); the macOS tmpdir is a symlink, so zsh `$PWD` shows `/private/var/...`; `zsh -i -c` never fires `preexec`.
- **How to avoid it**: pin generated text with exact-substring tests; resolve sandbox paths with `realpathSync`; check preexec by hand. The README snippet's cache test uses `-nt`, which follows symlinks, so the symlink install needs `rm ~/.cache/rig-init.zsh` after hook changes.
- **How to check**: `bun test test/core/shell-init.test.ts test/zshrc-snippet.test.ts`.

## 08/12/2026: Never run a real `rig connect`, `rig code` or `rig claude` from an agent

- **Symptom**: a test or check opens a real mosh session to a real host.
- **Cause**: real mosh and claude are in `/usr/local/bin`, ssh is `/usr/bin/ssh` (on every default PATH), and `jarvis` is a real ssh host on this machine.
- **How to avoid it**: run these commands with valid arguments only in a sandbox whose PATH is fakes plus `/usr/bin:/bin` (the ssh fake must come first); argument-error tests use an empty PATH; `--help` is fine. Testing "ssh missing" needs a PATH without `/usr/bin`.
- **How to check**: grep new tests for `connect`/`code`/`claude` calls outside `test/e2e/`.

## 08/12/2026: The attach script and signal handling

- **Symptom**: remote command mangled, or Ctrl-C kills rig and orphans mosh.
- **Cause**: mosh single-quotes each argument; fish treats `\\` and `\'` specially inside single quotes. Using SIG_IGN would be inherited by mosh.
- **How to avoid it**: `ATTACH_SCRIPT` (src/core/remote-script.ts) may contain a single `\` (as in `\n`) but never `'` or `\\`, and never interpolates arguments. `runInherit` installs JavaScript no-op handlers for SIGINT/SIGQUIT (not SIG_IGN) and removes them afterwards. The script is multi-line, so a csh/tcsh login shell on a host would break it; hosts also need tmux ≥ 3.2 for `new-session -e`.
- **How to check**: `bun test test/core`.

## 08/12/2026: Fakes and isolation in the end-to-end harness

- **Symptom**: tests pass but real ssh would fail; or a test touches the real network or keys.
- **Cause**: real mosh shell-quotes the remote command's arguments (they arrive intact), but ssh joins them with spaces and the remote shell parses them again. OpenSSH reads `~/.ssh` from the passwd home, not `$HOME`, and `/usr/bin/ssh` is on macOS's default `PATH`.
- **How to avoid it**: keep the ssh fake joining arguments and running `sh -c "$*"`; never add a `missing: ["ssh"]` case relying on `PATH` alone (the harness guard throws on it).
- **How to check**: `bun test test/e2e`.

## 08/12/2026: Testing zsh hooks under `zsh -f -i -c`

- **Symptom**: a hook test passes even with the hook removed.
- **Cause**: `zshexit` runs when the shell exits normally and writes state too.
- **How to avoid it**: end with `exec /usr/bin/true` to skip `zshexit` when proving `chpwd`; a run with no `cd` and no `exec` proves `zshexit` alone. `(cd /tmp)` alone writes no state.
- **How to check**: break the hook in a scratch copy of `src/core/shell-init.ts` and confirm `bun test test/e2e/shell-init.test.ts` fails.

## 08/12/2026: Shell and tooling sharp edges

- **Symptom**: fake loops forever; help-text tests fail; a remote path built with `~` on the client looks right but isn't.
- **Cause**: macOS `/bin/sh` is bash, where `shift 2` with one argument left fails without shifting. citty upper-cases positional names in help and colours output. `~` expands on the client and only works when both machines share the home path.
- **How to avoid it**: check `$#` before `shift 2`; strip ANSI codes and match upper-case names; resolve remote paths on the host.
- **How to check**: `bun test`.

## 11/12/2026: zsh _arguments offers options at empty free-text positions

- **Symptom**: `rig connect alpha <TAB>` offers `--session` instead of nothing.
- **Cause**: in zsh 5.9, a positional whose action is message-only (`' '`) or fails makes `_arguments` fall back to offering option names. `_describe` items also need `\\` and `\:` escaped.
- **How to avoid it**: use an action that returns 0 with no matches (`_rig_none`). A custom action gets the formatted description as `-X <text>` only when a `descriptions` (or global) `format` zstyle applies; show it with `zparseopts -D -E X:=desc` and `_message -r "${desc[2]}"`.
- **How to check**: `bun test test/completion-zsh.test.ts`.

## 11/12/2026: Bun prompt(), testing prompts, and rm on links

- **Symptom**: a prompt test hangs or sees EOF; oxlint flags `prompt()`; a mutation removing a "link first" delete branch isn't caught.
- **Cause**: Bun's `prompt(msg)` writes `msg` plus one space to stdout, returns null at end of input (also for a last line without newline) and strips `\r`; oxlint's `no-alert` flags it. `rm -rf <link>` (no trailing slash) removes only the link, so a link-to-folder case can't tell the branches apart.
- **How to avoid it**: drive prompts with `/usr/bin/expect` (`send "\003"` for Ctrl-C; `[wait]` reports a signal death as `CHILDKILLED`), or `(sleep 1; printf 'answer\n'; sleep 2) | script -q /dev/null <cmd>`. Use a line-scoped `oxlint-disable-next-line no-alert -- <why>`. Test delete with a broken link. For `perl -i` mutations pass literals via the environment (`$name` interpolates even in `\Q…\E`) and `cmp` against the original.
- **Also**: Bun's transpiler rewrites non-ASCII characters inside `String.raw` templates as `\u{…}` text, so source matching with `String.raw` silently fails; assert match counts. The full `bun test` leaves the real `~/.claude/accounts` unchanged (checked 11/12/2026); entry mtimes inside it move from live Claude sessions, so compare the folder's own `stat`.
- **How to check**: `bun test test/core/account.test.ts test/core/remote-script.test.ts`.

## 11/12/2026: Bun.TOML.parse return shapes

- **Symptom**: a TOML date is accepted as a table, or values come out typed `any`.
- **Cause**: `Bun.TOML.parse` (Bun 1.4.5) returns a null-prototype root, nested and inline tables with `Object.prototype`, and Temporal objects for TOML dates and times. It is typed `object`, so `Object.entries` on it gives `any` values.
- **How to avoid it**: narrow from `unknown`; treat a value as a table only if its prototype is `Object.prototype` or null (as `isTable` in `src/core/config.ts` does).
- **How to check**: `bun test test/core/config.test.ts`.

## 11/12/2026: Resetting process.exitCode in tests

- **Symptom**: `bun test` exits 1 although every test passes.
- **Cause**: in Bun, `process.exitCode = undefined` doesn't clear an exit code set earlier.
- **How to avoid it**: a test that sets `process.exitCode` restores it with `saved ?? 0`.
- **How to check**: `bun test test/core/config.test.ts; echo $?`.

## 09/12/2026: Host-side PATH, git and quoting in remote scripts

- **Symptom**: a test runs a real program; a "git missing" end-to-end case is refused; a remote command breaks on a csh/tcsh host; ssh prints "Connection to … closed.".
- **Cause**: host scripts that prepend PATH entries put real `/usr/local/bin` programs ahead of the fakes. `/usr/bin/git` always exists on macOS. csh and tcsh expand `!` history references even inside single quotes (also under `csh -c`), so `!` in a `shQuote`d value breaks quoting and `!#` re-inserts the command line. `ssh -t` prints "Connection … closed." at INFO level.
- **How to avoid it**: append, never prepend, PATH entries in remote scripts; test "git missing" through the script's own behaviour, not the harness; never let `!` reach a remote shell (`rig clone` rejects it in URLs); use `-o LogLevel=ERROR`, not `-q` (which hides real errors).
- **How to check**: `bun test test/core/remote-script.test.ts test/e2e/clone.test.ts`; `/bin/tcsh -c "<joined ssh string>"` in a fake-PATH sandbox.

## 09/12/2026: In-place edits from agents must use absolute paths

- **Symptom**: a scratch-copy edit lands in the real worktree.
- **Cause**: a chain like `rsync … && cd <scratch> && sed -i … relative/path` runs `sed -i` in the current folder when an earlier step fails.
- **How to avoid it**: give `sed -i`/`perl -i` absolute paths, never rely on a preceding `cd`.
- **How to check**: `git status` in the worktree before and after scratch work.

## 09/12/2026: OpenSSH config parsing differs from a naive parser

- **Symptom**: rig edits or lists a block that ssh applies to different aliases, or misses a duplicate.
- **Cause** (checked with `ssh -G -F`, OpenSSH 9.9p2): `Host` patterns match the alias case-sensitively as typed. A keyword ends at space, tab, CR, LF, `"` or `=`, so `"Host" x`, `=Host x` and ` = Host x` are `Host` lines, and a form feed is part of the keyword. Values split only at space and tab, so a `#` right after a form feed or CR is not a comment. Quotes are removed anywhere in a pattern (`Host rig"-"demo`). Trailing space, tab, CR, LF and form feed are stripped per line. A leading UTF-8 BOM makes the file invalid. `Include` doesn't expand `{a,b}`. `IdentityFile2` is an alias of `IdentityFile`. Included files that are group/world-writable are rejected, and an `Include` after a `Host`/`Match` applies only to that block. Bun.Glob's `*` matches dot folders and `**` crosses folders, unlike ssh's glob.
- **How to avoid it**: refuse odd lines rather than model them; keep rig.conf 0600; check edits with ssh as the oracle.
- **How to check**: run `ssh -G -F <file> <alias>` before and after an edit for every alias (other aliases must be unchanged); also test with `IgnoreUnknown *` at the top, or ssh rejects most odd lines and hides disagreements. `ssh -G -F` with relative `Include`s resolves against the passwd home; use absolute paths. `ssh -G` output includes the local account name as the default `user`, so don't paste it into reports, and it may print "Pseudo-terminal will not be allocated" on stderr.

## 09/12/2026: Sandboxed manual runs of rig

- **Symptom**: `bun` not found, `rm -rf "$H"` blocked, or a sandbox HOME gaining `Library/Caches/bun`.
- **Cause**: `bun` isn't in `/usr/bin:/bin`; Claude Code's safety check blocks `rm -rf` on a path from command substitution; Bun writes its transpiler cache under `$HOME`.
- **How to avoid it**: call `~/.bun/bin/bun` by full path, use a literal scratchpad path for sandbox homes, and ignore `Library/Caches/bun`. In zsh helpers, use `${=cmd}` to split a stored command string.
- **How to check**: `ls` the sandbox HOME afterwards.

## Template

### DD/MM/YYYY: Pitfall title

- **Symptom**:
- **Cause**:
- **How to avoid it**:
- **How to check**:
