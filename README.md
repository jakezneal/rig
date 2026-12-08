# rig

## Install

The compiled binary is the recommended install. It is chosen for portability, not speed: you can put it on any machine without cloning this repo and without Bun. The cost is about 5 ms per start. Measured 08/12/2026 (Intel Mac, 6 cores, Bun 1.4.5, `rig --help`, three rounds of 60 interleaved runs each after 5 warm-ups, load average about 8 to 9):

| How it starts                                    | Median across the three rounds | Notes                                               |
| ------------------------------------------------ | ------------------------------ | --------------------------------------------------- |
| Source, `bun index.ts`                           | 22.6, 22.3, 21.8 ms            | Reference only; not how either install runs it      |
| Source, symlink to `index.ts` (the shebang path) | 24.8, 24.4, 24.0 ms            | The faster install; what the symlink below installs |
| Compiled binary, `dist/rig`                      | 29.8, 29.2, 28.9 ms            | About 5 ms slower in every round                    |

On a heavily loaded machine (load average about 40) the order was unstable and the binary sometimes came out ahead, so don't take a speed decision from a busy machine.

Install the binary (needs Bun on the build machine only):

```bash
bun install
bun run build && cp dist/rig ~/.local/bin/rig
```

Rebuild it after every change. The faster alternative runs from source, needs this repo kept in place and needs `bun` on `PATH`:

```bash
bun install
ln -s "$PWD/index.ts" ~/.local/bin/rig
```

Run `bun run bench` on a quiet machine to compare the two installs there.

## Usage

```bash
rig connect jarvis                           # plain mosh session
rig connect jarvis personal                  # tmux session for ~/Code/personal on the host
rig connect jarvis personal dotfiles         # tmux session for ~/Code/personal/dotfiles
rig connect jarvis personal dotfiles --session two   # a second session in the same folder
```

The host needs `tmux` and a Claude account folder at `~/.claude/accounts/<client>`. `rig code` and `rig claude` are not built yet.

## Shell integration

`rig shell-init zsh` prints a block of zsh that remembers your folder inside rig sessions, so `rig connect` starts the next session where you left off. It does nothing outside a rig session, never runs rig, and starts no program once the state folder exists. Completion will arrive through the same output later.

Add this to your `.zshrc`, directly after the starship block (so after `.exports`, which puts `~/.local/bin` on `PATH`). Add it on every machine, including the host, where the hook actually runs. A machine without rig skips it and simply has no folder memory.

```zsh
# rig shell integration: folder memory inside rig sessions (and, later, completion).
# Cached like starship above; regenerates when the rig binary changes. Skipped
# entirely if rig is not installed, so a machine without rig has no folder memory.
if command -v rig >/dev/null 2>&1; then
	_rig_cache="${XDG_CACHE_HOME:-$HOME/.cache}/rig-init.zsh"
	# ${commands[rig]} is rig's path without starting a subshell, unlike $(command -v rig)
	if [[ ! -s "$_rig_cache" || "${commands[rig]}" -nt "$_rig_cache" ]]; then
		mkdir -p "${_rig_cache%/*}"
		# Write to a temp file first so a failure never leaves an empty cache behind
		if rig shell-init zsh > "$_rig_cache.tmp" && [[ -s "$_rig_cache.tmp" ]]; then
			mv "$_rig_cache.tmp" "$_rig_cache"
		else
			rm -f "$_rig_cache.tmp"
		fi
	fi
	[[ -s "$_rig_cache" ]] && source "$_rig_cache"
	unset _rig_cache
fi
```

- The cache is `${XDG_CACHE_HOME:-$HOME/.cache}/rig-init.zsh`. It is regenerated when the rig binary is newer than the cache. With the binary install, `cp dist/rig ~/.local/bin/rig` refreshes it by itself.
- With the symlink install, the timestamp that counts is `index.ts`'s, so run `rm ~/.cache/rig-init.zsh` after pulling changes.
- `jarvis.zsh` can stay until `rig code` exists. The two hooks use different variables and state folders, so they don't interact.

## Develop

```bash
bun install      # install dependencies
bun check        # type check
bun fmt          # format the code
bun test         # unit and CLI tests, plus every parity case against the stored jarvis
bun run build    # build the standalone binary at dist/rig
bun run bench    # time `rig --help` for the two installs (the source symlink, dist/rig) plus `bun index.ts` as a reference, interleaved; exits 1 if the faster install's median is over 50 ms
```

## Parity with jarvis

`rig connect` and `rig shell-init` are at parity with `jarvis`. `rig code` is not built yet.

`docs/jarvis-parity.md` lists every behaviour of the `jarvis` zsh function and how rig matches it. The tests in `test/parity/` run one table of cases against both.

```bash
bun test                 # the table against the stored copy of jarvis.zsh (all pass)
bun run parity:rig       # the same table against rig; the cases passing are the parity measure (40 pass, 7 fail until `code` exists)
```

The tests need `/bin/zsh`. They use fake `mosh`, `ssh`, `tmux` and `code` programs and temporary home folders.
