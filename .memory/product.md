# Product

Product context for the people and agents who plan, design or accept a change. Keep it short and current.

## Vision

_What the product is for, in a sentence or two._

## Users

- _User group_: _what they need from the product_

## Goals and success measures

- _Goal_: _how you'll know it's working_

## Current priorities

1. Parity with the `jarvis` Zsh function: `rig connect` (done), `rig shell-init zsh` (done), per-target builds for arm64 and x64 (done), then `rig code` and `rig claude` (done; full parity 47/47 on 08/12/2026). Next: versioning and releases. The order is in `.shield/runs/2026-12-08-jarvis-parity-and-rig-structure/plan.md`.
2. Versioning and releases (queued after Run 4, 08/12/2026; not urgent). Scope: semver, `rig --version`, GitHub Releases carrying both darwin binaries, install with `gh release download`, and `rig self-update` (in scope). The repo is public. Follow the user's usual release setup in their public repos jakezneal/packages and jakezneal/forge. Builds run on GitHub Actions (user decision, 08/12/2026; free for public repos). Still open: automatic vs manual bumps (gitmoji prefixes may confuse release tools).
3. Then: config overrides, `rig host` and `rig account` management, and zsh completion.
4. `rig clone` (requested 08/12/2026). Clone a repo into a client folder on a host (`~/Code/<client>/<repo>`), then optionally open it in VS Code or Claude in one command. This replaces opening an SSH session, cloning, then launching. VS Code matters more than Claude if combining the options gets complicated. Not yet planned.

## Constraints

- _Regulatory, accessibility, brand, contractual or technical limits that shape product decisions._

## Glossary

- _Term_: _meaning in this product_
