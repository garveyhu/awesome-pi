# Architecture

## Decision: separate extensions and packages at the root

Pi extensions and Pi packages are related but not equivalent deployment units.

- A standalone extension is loaded directly from Pi's extension discovery path.
- A package is installed/loaded as one resource container and may expose extensions, skills, prompts, and themes through `package.json.pi`.

Therefore the repository uses `extensions/` and `packages/` as distinct roots. The package's internal extension is never mounted separately.

## Source and runtime graph

```text
registry.yaml
   ├─ extension source ──symlink──> ~/.pi/agent/extensions/<name>
   └─ package source   ──symlink──> ~/.pi/agent/packages/<name>
                                      └─ exact path in settings.json.packages
```

`~/.pi/agent/state/awesome-pi-managed.json` records exact paths added by `pictl`. During sync, only those previous paths are eligible for removal. Marketplace npm/git packages and unknown settings are preserved.

## Module metadata

Operational metadata belongs in `registry.yaml`: kind, category, tier, source path, publication status, entry/package name.

Human and agent-facing capability metadata belongs in each module's `MODULE.md` frontmatter and body. `pictl doctor` verifies that `name`, `kind`, `category`, and `description` agree with the registry and rejects duplicate active `provides` claims.

Package marketplace/install documentation belongs in `README.md` and package distribution metadata belongs in `package.json`.

## Configuration boundary

Published code and local runtime code are identical. Configuration resolution is:

1. Environment variables
2. The module's ignored `config.json`
3. `resourceRef` lookup in `~/.agents/resources.json`
4. Pi global/project settings where supported
5. Safe built-in defaults

Only `config.example.json` is committed. The real module-local `config.json`, credentials, OAuth files, cookies, and live proxy configuration never enter git or npm tarballs.

## Tiers

- `core`, `extra`: globally active by default
- `project`: reserved for project-local activation
- `parked`: source only

`sync.extensions` and `sync.packages` may be `true`, `false`, or a whitelist. A whitelist never activates a parked/project item; change its tier intentionally first.

## Community package lock

Third-party packages are represented as exact-version install sources in `registry.yaml.community_packages`. They remain external code, but their installation metadata is versioned with this repository. `pictl bootstrap` reconciles settings and invokes Pi's official installer only when a package is absent or at the wrong version.

This makes the environment reproducible without vendoring community source, leaking npm caches, or claiming third-party ownership.

## Distribution

Local development uses the same package directory that npm packs. Individual monorepo packages are distributed through npm. Pi's git installer treats the repository root as the package root and does not select a workspace subdirectory; an optional future root aggregate package may provide install-all behavior.
