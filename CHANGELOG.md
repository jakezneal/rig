# @jakezneal/rig

## 1.3.0

### Minor Changes

- 32b11a9: Added `rig account list`, `add`, `login` and `delete` to manage Claude accounts in `~/.claude/accounts`, on a host over ssh or on this machine.
- 55a9811: Added zsh completion to `rig shell-init zsh`: commands, flags and the hosts in `~/.ssh/config.d/rig.conf`.

## 1.2.0

### Minor Changes

- 92a609c: Added an optional `~/.config/rig/config.toml` that can set the Claude account a client uses, for `rig connect`, `rig claude` and `rig clone --claude`.

## 1.1.0

### Minor Changes

- d8033a5: Added `rig clone`: clone a repo into a client folder on a host, then optionally open it in VS Code (`--code`) or Claude (`--claude`).
- 5641f1b: Added `rig host add`, `update`, `delete` and `list` to manage ssh hosts in `~/.ssh/config.d/rig.conf`.

## 1.0.0

### Major Changes

- 96754a5: First release: `rig connect`, `rig code`, `rig claude` and `rig shell-init zsh` at full parity with jarvis, `rig --version`, and `rig self-update`. Binaries for Apple Silicon and Intel Macs are attached to each GitHub release.
