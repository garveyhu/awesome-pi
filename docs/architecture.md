# Architecture

## Decision: separate extensions and packages at the root

Pi extensions and Pi packages are related but not equivalent deployment units.

- A standalone extension is loaded directly from Pi's extension discovery path.
- A package is installed/loaded as one resource container and may expose extensions, skills, prompts, and themes through `package.json.pi`.

Therefore the repository uses `extensions/` and `packages/` as distinct roots. The package's internal extension is never mounted separately.

## Source and runtime graph

```text
catalog.yaml + ignored registry.yaml
   ├─ selected extension source ──symlink──> ~/.pi/agent/extensions/<name>
   └─ selected package source   ──symlink──> ~/.pi/agent/packages/<name>
                                               └─ exact path in settings.json.packages
```

`~/.pi/agent/state/awesome-pi-managed.json` records exact paths added by `pictl`. During sync, only those previous paths are eligible for removal. Marketplace npm/git packages and unknown settings are preserved.

## Shared catalog and personal registry

Committed operational metadata belongs in `catalog.yaml`: kind, category, source path, publication status, entry/package name, and optional exact-version community packages. User-specific runtime paths and enabled names belong in the ignored `registry.yaml`, initialized once from `registry.example.yaml`.

Human and agent-facing capability metadata belongs in each module's `MODULE.md` frontmatter and body. `pictl doctor` verifies that `name`, `kind`, `category`, and `description` agree with the catalog and rejects duplicate enabled `provides` claims.

Package marketplace/install documentation belongs in `README.md` and package distribution metadata belongs in `package.json`.

## Optional workstation overlays

For a private workstation, keep this checkout intact (for example, as a pinned Git submodule). Link `scripts/pictl.py` into the overlay's own `scripts/` directory and link only the chosen module directories at the same relative paths. Mark those entries `upstream: true` in the overlay catalog. Run the CLI through the overlay path. It reads the overlay's catalog and registry; external module paths are accepted only when they resolve to the exact counterpart inside the CLI source checkout. Arbitrary external paths and `..` are not accepted. Keep host-specific configuration, tests and dependencies outside the public checkout. A standalone installation needs no overlay.

## Configuration boundary

Published code and local runtime code are identical. Configuration resolution is:

1. Environment variables
2. The module's ignored `config.json`
3. `resourceRef` lookup in `~/.agents/resources.json`
4. Pi global/project settings where supported
5. Safe built-in defaults

Only `config.example.json` is committed. The real module-local `config.json`, credentials, OAuth files, cookies, and live proxy configuration never enter git or npm tarballs.

## User selection and update safety

The personal registry has explicit `enabled.extensions`, `enabled.packages`, and `enabled.community_packages` lists. It is never committed, so upstream catalog and documentation updates cannot conflict with a user's choices. `pictl init` refuses to overwrite an existing personal registry.

## Community package lock

Third-party packages are represented as optional exact-version install sources in `catalog.yaml.community_packages`. Each personal registry selects the desired names. They remain external code, but their installation metadata is versioned with this repository. `pictl bootstrap` reconciles settings and invokes Pi's official installer only when a selected package is absent or at the wrong version.

This makes the environment reproducible without vendoring community source, leaking npm caches, or claiming third-party ownership.

## Distribution

Local development uses the same package directory that npm packs. Individual monorepo packages are distributed through npm. Pi's git installer treats the repository root as the package root and does not select a workspace subdirectory; an optional future root aggregate package may provide install-all behavior.
