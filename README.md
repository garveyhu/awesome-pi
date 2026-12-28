# awesome-pi

English | [简体中文](README.zh-CN.md)

A public collection of reusable Pi extensions and packages, plus a registry-driven pattern for managing a reproducible Pi environment. It separates the shared module catalog from each user's private selection, keeps source trees centralized, and verifies generated runtime mounts through `sync` + `doctor`.

## Reproduce the complete terminal profile

The full profile uses Pi 1.12.0. Subagents use the parent’s selected skills without rescanning default directories. [Plugin compatibility](docs/profile.md#dependency-compatibility)

Requires Node.js 22.19+ (Node 22 recommended), npm, Python 3.10+, Git and a C/C++ build toolchain. Tested on Linux. Use WSL2 on Windows. No global Pi installation or other repository is required.

```bash
git clone https://github.com/garveyhu/awesome-pi.git ~/.pi/awesome-pi
cd ~/.pi/awesome-pi
python3 scripts/profile.py install
python3 scripts/profile.py doctor
~/.pi/awesome-pi-local/bin/pi
```

Use `/login` with your own provider. Your existing `pi` command, settings and sessions are not replaced. To opt into local context, add `--workspace "$HOME/my-workspace"` to the install command, using a dedicated existing directory you trust and are allowed to send to the model. Launch from inside it.

- [Terminal UX](extensions/ui/terminal-ux/MODULE.md): gray theme, inline suggestions, status lines, collapsible commands, diffs, hover copy, Ctrl+C recall, background tasks, agents and local intercom. Use `/rename My session` (`/name`), `/status` (`/usage`) and `/clear` (`/new`, not delete).
- [Workspace Context](extensions/context/workspace-context/MODULE.md): rules, ranked Markdown search, checkpoints and keyword lookup in shortened logs. Workspace recall is off until configured.
- [Install and update details](docs/profile.md): pull with `git pull --ff-only`, then rerun the installer and restart Pi.

The `pictl.py` instructions below are for individual modules and existing Pi installations. They are not required for the isolated profile.

## Give the repository URL to your AI

New users do not need to understand the repository layout or its management scripts. Give this URL to Pi, Codex, Claude, or another coding agent and ask it to read this README and install only what fits the local environment:

```text
https://github.com/garveyhu/awesome-pi
```

The canonical local path is:

```text
~/.pi/awesome-pi
```

The installing AI must clone the repository there, not under `~/Coding`, `~/Projects`, a temporary directory, or another location. If the path already exists, inspect its remote and working tree before updating it; never overwrite it blindly.

### Instructions for the installing AI

The user is usually not the repository maintainer. Read `catalog.yaml`, `registry.example.yaml`, and the target module documentation before installing.

1. Ensure the repository is at the canonical `~/.pi/awesome-pi` path. Clone it there when absent; safely update it when present; never choose another directory.
2. Inspect or ask which providers, subscriptions, and CLIs the user actually has.
3. Install the package directly when the user needs only one capability.
4. For a managed multi-module setup, run `python3 scripts/pictl.py init`, edit the user's local `registry.yaml` enabled lists, then run `bootstrap`.
5. `registry.yaml` is private and gitignored. Never modify `registry.example.yaml` to save a user's choices.
6. Never enable duplicate capability providers. Use only the user's own login and credentials.
7. Run doctor and tell the user to execute `/reload` in Pi.

For a user with a Codex subscription and no private proxy, install the Codex-only package:

```bash
git clone https://github.com/garveyhu/awesome-pi.git ~/.pi/awesome-pi
pi install ~/.pi/awesome-pi/packages/media/image/codex-image-gen
codex login                       # skip when already logged in
```

Then run `/reload` and `/codex-image-gen doctor` in Pi. Do not install `anti-provider` or the full `image-gen` package for this environment.

For more than one package, initialize and maintain the user's own selection:

```bash
cd ~/.pi/awesome-pi
python3 scripts/pictl.py init
# Edit local registry.yaml based on catalog.yaml and the user's environment
python3 scripts/pictl.py bootstrap
```

Repository updates change only the shared catalog and example. They never touch the ignored personal `registry.yaml`, so `git pull` does not conflict with user selections.

## Architecture

```text
awesome-pi/
├── catalog.yaml             # shared module/community-package catalog
├── registry.example.yaml    # committed personal-registry template
├── registry.yaml            # ignored user selection
├── scripts/pictl.py
├── extensions/<category>/<name>/{index.ts,MODULE.md}
├── packages/<category>/<name>/{package.json,MODULE.md,README.md,...}
└── tests/
```

The physical hierarchy is **kind → category → module**.

- **Extension**: local code loaded directly by Pi. It can register tools, commands, providers, events, and TUI components.
- **Package**: an independently installable/publishable unit with its own `package.json` and `pi` manifest. It may bundle extensions, skills, prompts, and themes.

A package's internal extension must never also be mounted as a standalone extension, or Pi will load it twice.

## Runtime

`python3 scripts/pictl.py sync` creates managed links:

```text
~/.pi/agent/extensions/<name> → awesome-pi/extensions/<category>/<name>
~/.pi/agent/packages/<name>   → awesome-pi/packages/<category>/<name>
```

Local packages are also added to `~/.pi/agent/settings.json`. The manager preserves marketplace packages and unknown settings, removes only paths recorded in its own state file, creates a backup, and writes atomically.

## Shared catalog and personal registry

`catalog.yaml` is the committed source of truth for available modules and optional exact-version community packages. `registry.yaml` contains only the current user's runtime paths and enabled names; it is ignored by git.

```yaml
enabled:
  extensions: []
  packages: [codex-image-gen]
  community_packages: [web-access, subagents]
```

`python3 scripts/pictl.py init` copies `registry.example.yaml` only when no personal registry exists. `pictl` then merges `catalog.yaml + registry.yaml` for every operation.

## Commands

```bash
python3 scripts/pictl.py init
python3 scripts/pictl.py stats
python3 scripts/pictl.py sync
python3 scripts/pictl.py doctor
python3 scripts/pictl.py bootstrap
python3 scripts/pictl.py new package media/image demo
python3 -m unittest discover -s tests -v
```

## Community packages and environment replication

`catalog.yaml.community_packages` records optional third-party npm sources with exact versions, categories, and descriptions. Each personal registry selects what to install. Third-party source code is not vendored or presented as owned code. `bootstrap` syncs selected local modules, preserves unknown settings, and installs only selected missing or mismatched community packages through `pi install`.

## Distribution

- Public users and their AI agents clone the repository and install only the required local package directory with `pi install <path>`.
- Published packages should be installed with `pi install npm:<package>`; this is the preferred long-term distribution path.
- Managed multi-module environments use the shared catalog, ignored personal registry, and `pictl`.
- Pi treats a Git repository root as the package root and does not select a monorepo subdirectory.

Both `@garveyhu/pi-image-gen` and the smaller `@garveyhu/pi-codex-image-gen` are public catalog entries. They both register `image_generate`, so a personal registry must select only one.

Every extension and package must include `MODULE.md`, the Pi-module equivalent of a skill's `SKILL.md`: description, provided tools/commands/providers, configuration, usage, conflicts, and distribution boundaries. Packages also keep a user-facing `README.md`.

Each module keeps machine-local settings in its own ignored `config.json` and commits only `config.example.json`. Shared credentials remain in `~/.agents/resources.json` and are referenced through `resourceRef`; environment variables are also supported. Local runtime code and published code remain identical.

## Safety

Never commit tokens, cookies, OAuth files, `resources.json`, private proxy configuration, or user-specific absolute paths in public packages. Run `npm pack --dry-run` before publishing. Do not push or publish without explicit user confirmation.
