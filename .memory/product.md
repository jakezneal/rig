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
2. Versioning and releases: done 08/12/2026 (Changesets, GitHub Actions, `rig --version`, `rig self-update`); first release will be v1.0.0 once the Version Packages PR is merged.
3. Then: config overrides, `rig host` and `rig account` management, and zsh completion.
4. `rig clone` (requested 08/12/2026). Clone a repo into a client folder on a host (`~/Code/<client>/<repo>`), then optionally open it in VS Code or Claude in one command. This replaces opening an SSH session, cloning, then launching. VS Code matters more than Claude if combining the options gets complicated. Not yet planned.

## Constraints

- _Regulatory, accessibility, brand, contractual or technical limits that shape product decisions._

## Glossary

- _Term_: _meaning in this product_
