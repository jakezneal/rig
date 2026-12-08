# Decisions

Durable project decisions and why they were made. Newest first.

## 08/12/2026: rig connect's remote half

- **Decision**: `rig connect` sends a constant POSIX sh script (`ATTACH_SCRIPT`) as `mosh … <host> -- sh -c <script> <host> <dir> <account> <session> <stateName>`. All naming and layout are worked out in TypeScript in `src/core/`. rig parses `rawArgs` strictly with its own `parseArgv` rather than citty's lenient parser. Host names must match `^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$`.
- **Context**: Run 2 (`.shield/runs/2026-12-08-rig-connect/plan.md`); assumptions A8–A12 accepted.
- **Alternatives considered**: doing layout and dot-replacement in sh; relying on citty's parsed args.
- **Consequences**: Bun stays as mosh's parent for the session. `rig code`/`claude` should reuse `parseArgv`, `resolveTarget` and `exec.ts`; Run 3's hook should reuse `SESSION_VAR` and `STATE_FOLDER`.
- **Revisit when**: a host needs a non-POSIX login shell.

## 08/12/2026: rig architecture (from the jarvis parity run)

- **Decision**: rig is a citty CLI with one file per command in `src/commands/` (groups such as `host` and `account` in subfolders), each loaded lazily; pure logic lives in `src/core/`. Hosts come from `~/.ssh/config`, never from rig's config. The server half is a POSIX sh script sent as mosh's remote command, so hosts need only tmux. An optional `${XDG_CONFIG_HOME:-~/.config}/rig/config.toml` holds overrides only. Default host layout is `~/Code/<client>`, Claude account = client name. The last-folder hook and completion come from `rig shell-init zsh`, guarded with `command -v rig` in dotfiles. Later `rig host` will manage only its own `~/.ssh/config.d/rig.conf` via one `Include` line.
- **Context**: replacing the `jarvis` Zsh function; startup speed matters; see `.shield/runs/2026-12-08-jarvis-parity-and-rig-structure/plan.md`.
- **Alternatives considered**: rig installed on hosts as `rig attach` (version skew, Bun stays as tmux's parent); editing `~/.ssh/config` in place; a rig-only host database invisible to ssh/mosh/VS Code.
- **Consequences**: parity is measured by one case table in `test/parity/` run against a stored copy of jarvis.zsh and against rig.
- **Revisit when**: a host can't run sh+tmux, or a second layout appears.

## 08/12/2026: install rig as the compiled binary

- **Decision**: the README recommends `dist/rig` (compiled binary), for portability: no repo clone and no Bun needed on the machine.
- **Context**: the source symlink is ~5 ms faster on a quiet machine, which the user judged unnoticeable.
- **Alternatives considered**: symlink to `index.ts` (fastest, needs a clone and Bun); `bun add -g` of a published package (needs Bun).
- **Consequences**: binaries are per OS/CPU; non-Intel or Linux hosts need a `--target` build.
- **Revisit when**: startup budget is at risk or cross-building becomes a burden.

## Template

### DD/MM/YYYY: Decision title

- **Decision**:
- **Context**:
- **Alternatives considered**:
- **Consequences**:
- **Revisit when**:
