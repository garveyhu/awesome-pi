# awesome-pi

English | [简体中文](README.zh-CN.md)

A registry-driven monorepo for Links' Pi extensions and distributable packages. It follows the same principles as awesome-skills: centralized source trees, one hand-maintained registry, generated runtime mounts, and mandatory `sync` + `doctor` verification.

## Architecture

```text
awesome-pi/
├── registry.yaml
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

## Commands

```bash
python3 scripts/pictl.py stats
python3 scripts/pictl.py sync
python3 scripts/pictl.py doctor
python3 scripts/pictl.py bootstrap
python3 scripts/pictl.py new package media/image demo
python3 -m unittest discover -s tests -v
```

## Community packages and environment replication

`registry.yaml.community_packages` records third-party npm sources with exact versions, categories, descriptions, and enablement. Third-party source code is not vendored or presented as owned code. On a new machine, clone this repository and run `python3 scripts/pictl.py bootstrap`; it syncs local modules, writes exact community specs into Pi settings, and installs only missing or mismatched packages through `pi install`.

## Distribution

- Local development uses registry-managed path mounts.
- Individual packages should be published from their workspace to npm, then installed with `pi install npm:<package>`.
- Pi treats a Git repository root as the package root and does not select a monorepo subdirectory. A future root aggregate `pi` manifest may provide an install-all option.

The locally active and publishable source is the same `@garveyhu/pi-image-gen` package. A smaller `@garveyhu/pi-codex-image-gen` package remains parked to avoid duplicate `image_generate` registration.

Every extension and package must include `MODULE.md`, the Pi-module equivalent of a skill's `SKILL.md`: description, provided tools/commands/providers, configuration, usage, conflicts, and distribution boundaries. Packages also keep a user-facing `README.md`.

Each module keeps machine-local settings in its own ignored `config.json` and commits only `config.example.json`. Shared credentials remain in `~/.agents/resources.json` and are referenced through `resourceRef`; environment variables are also supported. Local runtime code and published code remain identical.

## Safety

Never commit tokens, cookies, OAuth files, `resources.json`, private proxy configuration, or user-specific absolute paths in public packages. Run `npm pack --dry-run` before publishing. Do not push or publish without explicit user confirmation.
