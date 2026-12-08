# Pitfalls

Traps future agents and people should avoid. Newest first.

## 08/12/2026: Fakes and isolation in the parity harness

- **Symptom**: tests pass but real ssh would fail; or a test touches the real network or keys.
- **Cause**: real mosh shell-quotes the remote command's arguments (they arrive intact), but ssh joins them with spaces and the remote shell parses them again. OpenSSH reads `~/.ssh` from the passwd home, not `$HOME`, and `/usr/bin/ssh` is on macOS's default `PATH`.
- **How to avoid it**: keep the ssh fake joining arguments and running `sh -c "$*"`; never add a `missing: ["ssh"]` case relying on `PATH` alone (the harness guard throws on it).
- **How to check**: `bun test test/parity`.

## 08/12/2026: Testing zsh hooks under `zsh -f -i -c`

- **Symptom**: a hook test passes even with the hook removed.
- **Cause**: `zshexit` runs when the shell exits normally and writes state too.
- **How to avoid it**: end with `exec /usr/bin/true` to skip `zshexit` when proving `chpwd`; a run with no `cd` and no `exec` proves `zshexit` alone. `(cd /tmp)` alone writes no state.
- **How to check**: mutate a scratch copy of jarvis.zsh and confirm the case fails.

## 08/12/2026: Shell and tooling sharp edges

- **Symptom**: fake loops forever; help-text tests fail; a jarvis `--code` path looks right but isn't.
- **Cause**: macOS `/bin/sh` is bash, where `shift 2` with one argument left fails without shifting. citty upper-cases positional names in help and colours output. jarvis's `~` in `--code` expands locally; it works only because both machines share the same home path (J21).
- **How to avoid it**: check `$#` before `shift 2`; strip ANSI codes and match upper-case names; resolve remote paths on the host.
- **How to check**: `bun test`.

## Template

### DD/MM/YYYY: Pitfall title

- **Symptom**:
- **Cause**:
- **How to avoid it**:
- **How to check**:
