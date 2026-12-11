# rig

## Install

Download the binary for your Mac from the [latest release](https://github.com/jakezneal/rig/releases/latest). No clone of this repo and no Bun are needed. `uname -m` prints `arm64` on Apple Silicon and `x86_64` on an Intel Mac, which uses the `x64` file. With the GitHub CLI (`gh`):

```bash
case "$(uname -m)" in arm64) arch=arm64 ;; *) arch=x64 ;; esac
cd "$(mktemp -d)"
gh release download --repo jakezneal/rig --pattern "rig-darwin-$arch" --pattern SHA256SUMS
shasum -a 256 -c SHA256SUMS --ignore-missing && install -m 755 "rig-darwin-$arch" ~/.local/bin/rig
rig --version
```

Without `gh`, download the same two files with `curl`:

```bash
case "$(uname -m)" in arm64) arch=arm64 ;; *) arch=x64 ;; esac
cd "$(mktemp -d)"
base=https://github.com/jakezneal/rig/releases/latest/download
curl -fL -O "$base/rig-darwin-$arch" -O "$base/SHA256SUMS"
shasum -a 256 -c SHA256SUMS --ignore-missing && install -m 755 "rig-darwin-$arch" ~/.local/bin/rig
rig --version
```

The checksum gates the install: if `shasum` reports `FAILED`, nothing is installed.

Optionally, check that GitHub Actions built the file from this repo (needs `gh`, logged in): `gh attestation verify "rig-darwin-$arch" --repo jakezneal/rig`.

Use `install`, not `cp`. It writes a new file with a fresh modification time. Overwriting a binary in place can get it killed on Apple Silicon ("Killed: 9"), and the new time is what makes the shell-integration cache regenerate. Files fetched with `gh` or `curl` aren't quarantined. If the file arrived by AirDrop or a browser and macOS blocks it, run `xattr -d com.apple.quarantine ~/.local/bin/rig`.

### Build from source

The compiled binary is the recommended install. It is chosen for portability, not speed. Each binary runs only on the OS and CPU it was built for: `rig-darwin-arm64` is for an Apple Silicon Mac and `rig-darwin-x64` for an Intel Mac. Other platforms (Linux, Windows) are not built: add a target to `scripts/build.ts`. The cost is about 5 ms per start. Measured 08/12/2026 (Intel Mac, 6 cores, Bun 1.4.5, `rig --help`, three rounds of 60 interleaved runs each after 5 warm-ups, load average about 8 to 9):

| How it starts                                    | Median in each of three rounds | Notes                                               |
| ------------------------------------------------ | ------------------------------ | --------------------------------------------------- |
| Source, `bun index.ts`                           | 22.6, 22.3, 21.8 ms            | Reference only; not how either install runs it      |
| Source, symlink to `index.ts` (the shebang path) | 24.8, 24.4, 24.0 ms            | The faster install; what the symlink below installs |
| Compiled binary, `dist/rig-darwin-x64`           | 29.8, 29.2, 28.9 ms            | About 5 ms slower in every round                    |

On a heavily loaded machine (load average about 40) the order was unstable and the binary sometimes came out ahead, so don't take a speed decision from a busy machine. The numbers are from the Intel Mac only; Apple Silicon is not measured. The binary row was measured before targets existed, under its old name, with the same build flags.

Build both binaries (needs Bun on the build machine only):

```bash
bun install
bun run build
```

The first build for the other CPU downloads that CPU's Bun runtime once (it needs network and is cached in `~/.bun/install/cache`). The build checks each file's CPU type and the arm64 file's code signature, because an Intel Mac can't run the arm64 file. To check by hand: `file dist/rig-darwin-arm64`.

Install on the Intel Mac that holds the repo:

```bash
install -m 755 dist/rig-darwin-x64 ~/.local/bin/rig
```

Install on the Apple Silicon Mac, pulling the file over ssh (replace the placeholders):

```bash
scp <build-mac>:<path-to-rig>/dist/rig-darwin-arm64 /tmp/rig-new
install -m 755 /tmp/rig-new ~/.local/bin/rig && rm /tmp/rig-new
rig --help
```

Rebuild and reinstall after every change. The faster alternative runs from source, needs this repo kept in place and needs `bun` on `PATH`:

```bash
bun install
ln -s "$PWD/index.ts" ~/.local/bin/rig
```

Run `bun run bench` on a quiet machine to compare the two installs there.

## Update

```bash
rig self-update
```

It asks GitHub for the latest release and does nothing if you already have it. Otherwise it downloads the binary for this Mac and checks it against the release's `SHA256SUMS`, checks its CPU type and (on Apple Silicon) its signature, and runs it once. Only then does it replace the installed file, in one step, with a new file, so the shell-integration cache refreshes. If any check fails, the installed rig is left as it was. It needs write access to the folder rig is installed in and never uses `sudo`. A source install (the symlink to `index.ts`) is updated with `git pull` instead.

## Usage

```bash
rig connect jarvis                           # plain mosh session
rig connect jarvis personal                  # tmux session for ~/Code/personal on the host
rig connect jarvis personal dotfiles         # tmux session for ~/Code/personal/dotfiles
rig connect jarvis personal dotfiles --session two   # a second session in the same folder
rig code jarvis personal dotfiles            # open ~/Code/personal/dotfiles on the host in VS Code (Remote-SSH)
rig code jarvis personal dotfiles --profile Terraform   # the same, with a VS Code profile
rig claude jarvis personal dotfiles          # a new Claude window in that tmux session, then attach
rig clone jarvis personal git@github.com:me/dotfiles.git              # clone into ~/Code/personal/dotfiles on the host
rig clone jarvis personal https://github.com/me/site.git web --code   # clone into ~/Code/personal/web, then open it in VS Code
rig clone jarvis personal git@github.com:me/dotfiles.git --claude     # clone, then a Claude window
rig host add box --hostname 100.64.0.7 --user me   # add a host to ~/.ssh/config.d/rig.conf
rig host update box --port 2222              # change only the options given
rig host delete box                          # remove the host's block
rig host list                                # the hosts rig manages
rig account list jarvis                      # the Claude accounts on the host
rig account add jarvis google                # add ~/.claude/accounts/google on the host
rig account login jarvis google              # log that account in to Claude
rig account delete jarvis google             # delete it, after you type its name
rig account list                             # the same commands without a host act on this machine
```

The host needs `tmux` and a Claude account folder at `~/.claude/accounts/<client>`, or at the account your [config](#config) sets for the client. Create one with [`rig account add`](#accounts). For `rig claude` it also needs `claude` on `PATH`, in `/usr/local/bin`, `/opt/homebrew/bin` or `~/.local/bin`. For `rig code`, your machine needs the VS Code `code` CLI and `ssh`; rig asks the host for the folder's real path with one `ssh` call.

`rig clone` needs `git` on the host and the host's own access to the repo: a key or credential helper on the host, or agent forwarding set in your ssh config. rig gives git a terminal, so passphrase and host-key prompts work. `~/Code/<client>` must already exist. If the folder is already a git repo, rig skips the clone and still opens it.

## Config

rig works without a config file. To change a default, create `~/.config/rig/config.toml` (or `$XDG_CONFIG_HOME/rig/config.toml` when `XDG_CONFIG_HOME` is an absolute path). For now it can set the Claude account a client uses, which is otherwise the client's name:

```toml
[clients.sqdstudio]
account = "personal"
```

With this, `rig claude jarvis sqdstudio site` still opens `~/Code/sqdstudio/site` in the tmux session `sqdstudio/site`, but uses the account at `~/.claude/accounts/personal`. The same applies to `rig connect` and `rig clone --claude`, and their banners show `(Claude account: personal)`. `rig code` doesn't use an account, so it ignores the file.

Names follow the same rules as client names. If the file can't be read or has an error, such as an unknown key or an account that isn't a string, `rig connect`, `rig claude` and `rig clone` print the problem with the file's path and stop without running anything.

## Hosts

`rig host` manages ssh hosts in its own file, `~/.ssh/config.d/rig.conf`, so ssh, mosh, VS Code and `rig connect` all see them. rig never edits `~/.ssh/config`. Add this line to it yourself, above its first `Host` or `Match` line:

```
Include config.d/rig.conf
```

Below a `Host` or `Match` line, ssh applies the include only to that block, so rig warns when the line is missing or in the wrong place. With the line at the top, rig's values win over later ones in `~/.ssh/config`, because ssh uses the first value it reads.

- `add` and `update` take `--hostname`, `--user`, `--port` and `--identity-file` (`~/…` or an absolute path), and need at least one. `update` changes only the options given.
- Lines you add by hand, such as comments or other ssh options, are kept. rig changes only its four options in the block it is editing, and keeps a `# comment` at the end of a line it changes.
- If the file has a line rig can't edit safely, such as `Host "box"` or a line starting with `=`, `update`, `delete` and `list` stop and ask you to fix it by hand.
- rig writes the file in one step with mode 0600, and creates `~/.ssh` and `~/.ssh/config.d` with mode 0700 if they're missing, because ssh rejects a config others can write.
- `delete` removes the `Host` line, its options and any indented comments directly below them. Comments above the `Host` line are kept. It has no undo: add the host again to restore it.

## Accounts

`rig account` manages Claude accounts, the folders in `~/.claude/accounts/<name>` that `rig connect`, `rig claude` and `rig clone --claude` pass to Claude as `CLAUDE_CONFIG_DIR`. You manage a dev machine's accounts from your own machine, without connecting to it first:

```bash
rig account list [host]
rig account add [host] <name>
rig account login [host] <name>
rig account delete [host] <name> [--yes]
```

- With a host, each command runs a short `sh` script on the host through one `ssh` call. Leave out the host to act on this machine; then rig runs the same script with `/bin/sh` and doesn't need `ssh`. Every message names the machine, such as "on jarvis" or "on this machine".
- `list` prints one name per line, sorted: each folder, or link to a folder, in `~/.claude/accounts`.
- `add` creates the account folder with mode 700, and `~/.claude` and `~/.claude/accounts` with mode 700 if they're missing. Existing folders keep their modes. It stops if anything is already at that path.
- `login` runs `claude auth login` for the account, with your terminal, so you can finish the login in a browser. On a host it uses `ssh`, and looks for `claude` on the host's `PATH`, then in `~/.local/bin`, `/usr/local/bin` and `/opt/homebrew/bin`.
- `delete` removes the account folder and everything in it, including its login and settings, and has no undo. A link is removed without touching what it points to. It first asks you to type the account's name, and stops if the answer is anything else. `--yes` skips the question, and is needed when stdin isn't a terminal. rig doesn't check whether a running session still uses the account.
- Names follow the same rules as client names, and can't start with `.`. `rig account` never reads `config.toml`.

Inside `rig connect <host> <client>` and `rig claude` sessions, tmux already sets `CLAUDE_CONFIG_DIR`, so a plain `claude` uses the right account, and `rig account login` handles a new account's first login. If you start Claude only that way, you no longer need a `cl` helper or an `alias claude="cl"` in your dotfiles to pick an account. Keep one where `CLAUDE_CONFIG_DIR` isn't set, such as VS Code's terminal after `rig code`, a bare `rig connect <host>` or a plain `ssh` session: there `claude` uses the default `~/.claude`.

## Shell integration

`rig shell-init zsh` prints a block of zsh that remembers your folder inside rig sessions, so `rig connect` starts the next session where you left off. It does nothing outside a rig session, never runs rig, and starts no program once the state folder exists. It also completes in zsh: commands, flags, and the hosts in `~/.ssh/config.d/rig.conf` (not the rest of `~/.ssh/config`) wherever rig takes a host. Completion needs `compinit` somewhere in your `.zshrc`, before or after this block; rig never runs it. Pressing TAB runs no program and makes no network call.

Add this to your `.zshrc`, directly after the starship block (so after `.exports`, which puts `~/.local/bin` on `PATH`). Add it on every machine, including the host, where the hook actually runs. A machine without rig skips it and simply has no folder memory.

```zsh
# rig shell integration: folder memory inside rig sessions, and completion.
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

- The cache is `${XDG_CACHE_HOME:-$HOME/.cache}/rig-init.zsh`. It is regenerated when the rig binary is newer than the cache. With the binary install, `install -m 755 dist/rig-darwin-<arch> ~/.local/bin/rig` refreshes it by itself.
- With the symlink install, the timestamp that counts is `index.ts`'s, so run `rm ~/.cache/rig-init.zsh` after pulling changes.

## Develop

```bash
bun install      # install dependencies
bun check        # type check
bun run format   # format the code
bun test         # unit, CLI and end-to-end tests (see Tests)
bun run build    # build dist/rig-darwin-arm64 and dist/rig-darwin-x64 and check each one's CPU type
bunx changeset   # describe a change for the next release (see Releasing)
bun run bench    # time `rig --help` for the two installs (the source symlink, this Mac's dist/rig-darwin-<arch>) plus `bun index.ts` as a reference, interleaved; exits 1 if either install's median is over 50 ms (`--budget <ms>` to change)
```

## Releasing

Versions follow semver and are managed with [Changesets](https://github.com/changesets/changesets). Never tag or create a release by hand.

1. With each change worth releasing, run `bunx changeset`, pick `patch`, `minor` or `major`, write a one-line summary, and commit the new `.changeset/*.md` file with the change.
2. Merge to `main`. The Release workflow runs CI, then opens or updates a "Version Packages" pull request that bumps `package.json` and writes `CHANGELOG.md`.
3. Merge the Version Packages pull request. The workflow builds both binaries on macOS, checks that they run, tags `v<version>`, records build provenance, and creates the GitHub release with `rig-darwin-arm64`, `rig-darwin-x64` and `SHA256SUMS`. The release notes are that version's `CHANGELOG.md` entry.

- The Version Packages pull request needs the repository setting Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" (enabled 08/12/2026). Leave it on.
- Pull requests opened by the workflow don't trigger CI, so the Version Packages pull request shows no checks. CI runs again on merge, before anything is tagged. To see checks on the pull request first, close and reopen it.
- If the workflow fails after tagging but before the release exists, rerun it: it creates the missing release. A tag that already has a release is left alone.
- `bunx changeset status` shows what the next release will contain.

## Tests

```bash
bun test            # everything
bun test test/e2e   # end-to-end tests only
```

The end-to-end tests in `test/e2e/` run the real rig against fake `mosh`, `ssh`, `tmux` and `code` programs. `PATH` is limited to the fakes plus `/usr/bin:/bin`, and `HOME`, `ZDOTDIR` and `XDG_STATE_HOME` point inside a temporary folder. The fakes record every call, and the host side runs against a separate fake home, so the tests never touch the network, your home or a real host. They need `/bin/zsh`.

Check by hand:

- **The Enter pause:** `rig connect jarvis personal nope` keeps the error on screen until you press Enter.
- **The preexec hook:** in two panes of one rig session, run a command in one pane, then in the other; the state file holds the second pane's folder.
