# jarvis parity

Everything the `jarvis` zsh function does, what rig does about each behaviour, and the tests that prove it. The number of rig cases passing is the measure of parity.

## Source

- File: `dots/.zsh.d/jarvis.zsh` in <https://github.com/jakezneal/dotfiles>
- Commit: `ff4c45e5960d9e75a8ef8e509fd78d5995969ec3` (04/12/2026)
- Stored unchanged as `test/parity/jarvis.zsh`
- SHA-256: `4f943ffadce57c9b06bb01480f40cddc656f1e00f8b4eae9ecb9161fa31dc1ee` (a test checks it)

If jarvis changes in the dotfiles, update the copy, the hash in `test/parity/parity.test.ts` and this file together.

## How to run

```sh
bun test                  # every case against the stored jarvis.zsh (all pass), the CLI and unit tests, and the connect cases against rig
bun run parity:rig        # the same cases against rig; exits 1 with 37 pass and 10 fail, see below
```

`rig connect` is at parity: all 34 connect cases pass against rig, and `test/connect-parity.test.ts` runs them in the normal `bun test`. The 10 cases still failing in `parity:rig` belong to later runs: P02, P09, P10, P18, P19, P20 and P42 need `rig code` (Run 4), and P34, P35 and P43 need `rig shell-init` (Run 3).

The cases are in `test/parity/cases.ts`. Each case runs the target with fake `mosh`, `ssh`, `tmux` and `code` programs (`test/parity/fakes/`), with `PATH` limited to those fakes plus `/usr/bin:/bin`, and with `HOME`, `ZDOTDIR` and `XDG_STATE_HOME` set inside a temporary folder. A case can't mark a program missing if the real one is in `/usr/bin` or `/bin` (the harness throws); the fake `ssh` joins its remote command with spaces and runs it through `sh -c`, as real ssh does. The real programs, the network and your real home are never touched. The fakes record every call, and the "remote" side runs locally against a separate fake remote home. The tests need `/bin/zsh`.

A case with `rigExpect` or `rigSetup` is a deliberate difference, and carries a `divergence` that says why. Rig cases can have no equivalent, in which case they are skipped with the reason shown.

## Behaviours

Status is **Same**, **Divergent** (rig differs on purpose, with the reason) or **Dropped**. Rig forms use `jarvis` as the host name.

| ID  | jarvis behaviour                                                                                                                                                          | rig form                                                                                          | Status                                                                                                                                                             | Cases                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| J1  | Options can go anywhere; `--opt value` and `--opt=value` both work; the last one given wins                                                                               | `rig connect jarvis <client> [repo] [--session <name>]`; `rig code jarvis ... [--profile <name>]` | Same                                                                                                                                                               | P01, P02, P03                   |
| J2  | Usage and exit 1 for an unknown option, a missing option value at the end, or other than 1 or 2 positionals                                                               | `rig connect` with the same mistakes                                                              | Divergent: the message text names the command (A3); exit code and the word Usage are compared                                                                      | P04, P05, P06, P07              |
| J3  | `--profile` without `--code` is an error                                                                                                                                  | `rig connect jarvis personal --profile X`                                                         | Divergent: `--profile` belongs only to `rig code`, so `connect` rejects it as an unknown option (still exit 1)                                                     | P08                             |
| J4  | An empty `--profile` is an error                                                                                                                                          | `rig code jarvis personal --profile=`                                                             | Same                                                                                                                                                               | P09                             |
| J5  | `--session` with `--code` is an error                                                                                                                                     | `rig code jarvis ... --session x`                                                                 | Divergent: `--session` belongs only to `rig connect`, so `code` rejects it as an unknown option (still exit 1)                                                     | P10                             |
| J6  | An empty `--session` is an error                                                                                                                                          | `rig connect jarvis ... --session=`                                                               | Same                                                                                                                                                               | P11                             |
| J7  | One trailing `/` is stripped; each part must match `^[A-Za-z0-9_.-]+$` and not be `.` or `..`                                                                             | the same check, for client, repo and session                                                      | Same (A1 also rejects names starting with `-`)                                                                                                                     | P12 to P17                      |
| J8  | `--code` checks the `code` CLI exists, then runs `code --remote ssh-remote+<host> [--profile P] <dir>`; `personal` is `~/Code/personal`, others `~/Code/clients/<client>` | `rig code jarvis <client> [repo] [--profile P]`                                                   | Divergent: layout is `~/Code/<client>` (A7), and the path comes from the host (J21)                                                                                | P02, P18, P19, P20, P42         |
| J9  | Fails if `mosh` is missing                                                                                                                                                | `rig connect`                                                                                     | Same                                                                                                                                                               | P21                             |
| J10 | Session key `client[/repo][-name]` and the "Connecting to ... [client/repo as name]" message                                                                              | `rig connect jarvis ...`                                                                          | Same (the message names the host, A3)                                                                                                                              | P01, P12, P22, P23, P24, P25    |
| J11 | The mosh call: `--server=env PATH=...:$PATH mosh-server <host> -- <remote command>`                                                                                       | `rig connect jarvis ...`                                                                          | Divergent: the remote command is a generated POSIX `sh` script, not `zsh -c` running `_jarvis_attach` (Q9). Only the `--server` option, host and `--` are compared | P22, P23                        |
| J12 | A missing remote folder gives an error, an Enter pause and exit 1                                                                                                         | `rig connect jarvis ...`                                                                          | Same                                                                                                                                                               | P26, P28 (Enter pause: Manual)  |
| J13 | A missing Claude account `~/.claude/accounts/<client>` is handled the same way; the folder is checked first                                                               | `rig connect jarvis ...`                                                                          | Same                                                                                                                                                               | P27, P28 (Enter pause: Manual)  |
| J14 | `.` becomes `_` in the tmux session name                                                                                                                                  | `rig connect jarvis ...`                                                                          | Same                                                                                                                                                               | P29, P32, P40                   |
| J15 | The start folder comes from the state file `${XDG_STATE_HOME:-~/.local/state}/jarvis/<session with / as :>`, if it holds a folder that exists                             | the same, under `.../state/rig/`                                                                  | Divergent: state folder is `rig/` (A2); remembered folders are lost once                                                                                           | P30, P31, P32                   |
| J16 | `exec tmux new-session -A -s <s> -c <dir> -e CLAUDE_CONFIG_DIR=<account> -e JARVIS_SESSION=<s>`                                                                           | the same call with `RIG_SESSION`                                                                  | Divergent: `RIG_SESSION` replaces `JARVIS_SESSION` (A2)                                                                                                            | P22, P29, P33                   |
| J17 | chpwd, preexec and zshexit hooks save `$PWD`, skipping subshells                                                                                                          | `rig shell-init zsh` prints the hook (Run 3)                                                      | Divergent: delivered by `shell-init`, driven by `RIG_SESSION`                                                                                                      | P34, P35, P43 (preexec: Manual) |
| J18 | An option and its value glued together are accepted (`--sessionroles`)                                                                                                    | none                                                                                              | Dropped (A1): rig rejects it                                                                                                                                       | P36                             |
| J19 | `--session --code` takes `--code` as the session name                                                                                                                     | none                                                                                              | Dropped (A1): names may not start with `-`                                                                                                                         | P37                             |
| J20 | Session names can collide (`-name` against a repo called `repo-name`; `.` against `_`)                                                                                    | the same                                                                                          | Same (Q8 keeps the naming)                                                                                                                                         | P38, P39, P40, P41              |
| J21 | The `--code` path is built from the local home                                                                                                                            | `rig code` asks the host for its home                                                             | Divergent: fixed, see below                                                                                                                                        | P42 (also P02, P18, P19)        |

One rig-only case, N1, covers `rig connect jarvis` with no client: a plain mosh session with no tmux call.

## Manual checks

- **The Enter pause (J12, J13).** Connect with a repo that doesn't exist, for example `rig connect jarvis personal nope`. The error must stay on screen until you press Enter. `read` only shows its prompt in an interactive shell, so the harness can't see it.
- **The preexec hook (J17).** In two panes of one rig session, run a command in one, then in the other, and check the state file holds the second pane's folder. The automated cases cover `chpwd`, `zshexit` and the subshell guard.
- **A real connection.** Run `rig connect jarvis personal dotfiles` once for real and check it attaches to the `personal/dotfiles` tmux session. Also run `rig connect jarvis`, which should land in the `main` tmux session through your `.zshrc`.

## J21 finding

jarvis builds the `--code` path on your machine: `local dir=~/Code/...` expands `~` locally before `code` is run. The harness shows this by using different local and remote homes: jarvis passes `<LOCAL_HOME>/...` to `code`. In practice the path is right because both Macs have the same home path. That last point is inferred, not observed. rig will ask the host for its real home instead (Run 4: one `ssh <host>` call), and the parity cases expect `<REMOTE_HOME>/...`. VS Code wants an absolute folder path, and I found nothing confirming that `~` works in the remote folder URI.

## `claude.zsh` and rig

Source: `dots/.zsh.d/claude.zsh` at dotfiles commit `fdbc1439bade28c58fbdf7d286f8595652b19864`.

1. `cl` and the `claude` alias exist only in interactive zsh. rig's remote commands run in non-interactive `sh`, so rig never calls `cl`. It sets `CLAUDE_CONFIG_DIR` itself and runs `claude` directly.
2. Inside a rig tmux session, `cl` sees `CLAUDE_CONFIG_DIR` already set and uses it without prompting. rig must keep setting it, and `claude.zsh` needs no change.
3. `cl`'s profiles and rig's accounts are the same folders, `~/.claude/accounts/<name>`, and `rig account ...` will manage those same folders later. A rig config account override must be a plain name that passes the same name check, which also blocks path traversal.
4. The `claude` binary may live outside a non-interactive `PATH`, so `rig claude` must reuse the PATH fix and check for `claude` before starting it.

## Deliberate differences

- **A1: tighter validation.** Names may not start with `-`, and an option's value must follow it after a space or `=`, so `--sessionroles` is rejected (J18, J19).
- **A2: new names.** `JARVIS_SESSION` becomes `RIG_SESSION`, and the state folder `.../state/jarvis/` becomes `.../state/rig/` (J15, J16, J17).
- **A3: messages.** They keep jarvis's emoji style but name the host ("Connecting to jarvis [personal/dotfiles] via Mosh..."), and errors go to stderr. Parity checks exit codes, the programs called with their arguments, and key words in the combined output, not exact text (J2, J10).
- **A4: kept as they are.** The mosh-server `PATH` fix, the "Press Enter to close" pause, `tmux new-session -A` leaving an existing session unchanged, and the folder being checked before the account.
- **Layout (A7).** Hosts use `~/Code/<client>` and the Claude account defaults to the client name. `personal` maps to `~/Code/personal` under both layouts (J8, J14 cases).
- **Option placement.** `--profile` belongs only to `rig code` and `--session` only to `rig connect` (J3, J5).
- **Bare connect.** `rig connect <host>` with no client opens a plain mosh session. jarvis has no such form (N1).
- **A8: host check.** The host must match `^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$`, so it can't start with `-` and be read as a mosh option. `user@host` is allowed.
- **A9: `--session` needs a client.** `rig connect <host> --session x` is a usage error.
- **A10: tmux check on the host.** The host script checks that `tmux` exists and fails with the Enter pause if not. jarvis doesn't.
