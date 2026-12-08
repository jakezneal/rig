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

`rig connect` is at parity with `jarvis`. `rig code` and `rig shell-init` are not built yet.

`docs/jarvis-parity.md` lists every behaviour of the `jarvis` zsh function and how rig matches it. The tests in `test/parity/` run one table of cases against both.

```bash
bun test                 # the table against the stored copy of jarvis.zsh (all pass)
bun run parity:rig       # the same table against rig; the cases passing are the parity measure (37 pass, 10 fail until `code` and `shell-init` exist)
```

The tests need `/bin/zsh`. They use fake `mosh`, `ssh`, `tmux` and `code` programs and temporary home folders.
