#!/usr/bin/env python3
"""awesome-pi registry manager.

Commands:
  pictl.py stats   Show ecosystem inventory and runtime health (default).
  pictl.py sync    Rebuild managed extension/package mounts and settings entries.
  pictl.py doctor  Validate registry, source trees, mounts, manifests and drift.
  pictl.py bootstrap  Sync everything and install missing exact-version community packages.
  pictl.py new <extension|package> <category> <name>  Scaffold a module and print its registry line.

Only registry.yaml and source modules are hand-maintained. Runtime mounts are generated.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "registry.yaml"
ACTIVE_TIERS = {"core", "extra"}
KINDS = {"extension", "package"}
TIERS = ACTIVE_TIERS | {"project", "parked"}

C = {"green": "\033[32m", "red": "\033[31m", "yellow": "\033[33m", "dim": "\033[2m", "reset": "\033[0m"}
def color(text: str, name: str) -> str: return f"{C[name]}{text}{C['reset']}"


def _section_lines(text: str, section: str) -> list[str]:
    lines = text.splitlines()
    start = next((i for i, line in enumerate(lines) if line == f"{section}:"), None)
    if start is None: return []
    out = []
    for line in lines[start + 1:]:
        if line and not line.startswith((" ", "#")): break
        out.append(line)
    return out


def _inline_fields(body: str) -> dict[str, object]:
    fields: dict[str, object] = {}
    for match in re.finditer(r"([a-z_]+):\s*(?:\"([^\"]*)\"|([^,}]+))", body):
        key, quoted, plain = match.groups()
        raw = quoted if quoted is not None else plain.strip()
        if raw == "true": value: object = True
        elif raw == "false": value = False
        else: value = raw
        fields[key] = value
    return fields


def load_registry() -> dict[str, object]:
    text = REGISTRY.read_text(encoding="utf-8")
    schema_match = re.search(r"^schema_version:\s*(\d+)", text, re.M)
    runtime: dict[str, str] = {}
    for line in _section_lines(text, "runtime"):
        match = re.match(r'^\s{2}([a-z_]+):\s*"([^"]+)"', line)
        if match: runtime[match.group(1)] = os.path.expanduser(match.group(2))
    sync: dict[str, object] = {"extensions": True, "packages": True, "community_packages": True}
    for line in _section_lines(text, "sync"):
        match = re.match(r"^\s{2}(extensions|packages|community_packages):\s*(true|false|\[[^\]]*\])", line)
        if not match: continue
        key, raw = match.groups()
        sync[key] = True if raw == "true" else False if raw == "false" else [x.strip() for x in raw[1:-1].split(",") if x.strip()]
    community: dict[str, dict[str, object]] = {}
    for line in _section_lines(text, "community_packages"):
        match = re.match(r"^\s{2}([a-z0-9][a-z0-9-]*):\s*\{(.+)\}\s*(?:#.*)?$", line)
        if match: community[match.group(1)] = _inline_fields(match.group(2))
    items: dict[str, dict[str, object]] = {}
    for line in _section_lines(text, "items"):
        match = re.match(r"^\s{2}([a-z0-9][a-z0-9-]*):\s*\{(.+)\}\s*(?:#.*)?$", line)
        if match: items[match.group(1)] = _inline_fields(match.group(2))
    return {"schema_version": int(schema_match.group(1)) if schema_match else 0, "runtime": runtime, "sync": sync, "community_packages": community, "items": items}


def source_path(item: dict[str, object]) -> Path:
    path = (ROOT / str(item.get("path", ""))).resolve()
    if ROOT.resolve() not in path.parents:
        raise ValueError(f"path escapes repository: {item.get('path')}")
    return path


def module_metadata(path: Path) -> dict[str, str]:
    module = path / "MODULE.md"
    if not module.is_file(): return {}
    lines = module.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0].strip() != "---": return {}
    out: dict[str, str] = {}
    for line in lines[1:]:
        if line.strip() == "---": break
        match = re.match(r"^([a-z_]+):\s*(.+)$", line)
        if match: out[match.group(1)] = match.group(2).strip().strip('"')
    return out


def target_names(kind: str, registry: dict[str, object]) -> set[str] | None:
    items = registry["items"]
    assert isinstance(items, dict)
    sync = registry["sync"]
    assert isinstance(sync, dict)
    setting = sync["extensions" if kind == "extension" else "packages"]
    candidates = {name for name, item in items.items() if item.get("kind") == kind and item.get("tier") in ACTIVE_TIERS}
    if setting is False: return None
    if setting is True: return candidates
    assert isinstance(setting, list)
    return {name for name in setting if name in candidates}


def community_sources(registry: dict[str, object]) -> list[str] | None:
    community = registry["community_packages"]
    sync = registry["sync"]
    assert isinstance(community, dict) and isinstance(sync, dict)
    setting = sync["community_packages"]
    if setting is False: return None
    enabled = {name for name, item in community.items() if item.get("enabled") is True}
    names = enabled if setting is True else enabled & set(setting)
    return [str(community[name]["source"]) for name in sorted(names)]


def npm_spec(source: str) -> tuple[str, str | None] | None:
    match = re.fullmatch(r"npm:(@[^/]+/[^@]+|[^@]+?)(?:@([^@]+))?", source)
    return (match.group(1), match.group(2)) if match else None


def package_identity(entry: object) -> str | None:
    if not isinstance(entry, str): return None
    spec = npm_spec(entry)
    return f"npm:{spec[0]}" if spec else entry


def validate_sources(registry: dict[str, object]) -> list[str]:
    problems: list[str] = []
    runtime = registry["runtime"]
    items = registry["items"]
    community = registry["community_packages"]
    assert isinstance(runtime, dict) and isinstance(items, dict) and isinstance(community, dict)
    required_runtime = {"extension_mount", "package_mount", "settings", "state"}
    for key in sorted(required_runtime - set(runtime)): problems.append(f"runtime missing: {key}")
    if registry["schema_version"] != 1: problems.append("unsupported schema_version (expected 1)")
    for name, item in community.items():
        source = item.get("source")
        spec = npm_spec(str(source)) if source else None
        if not spec or not spec[1]: problems.append(f"community {name}: source must be an exact-version npm spec")
        if item.get("enabled") not in (True, False): problems.append(f"community {name}: enabled must be true/false")
        if not item.get("category"): problems.append(f"community {name}: category missing")
        if not item.get("description"): problems.append(f"community {name}: description missing")
    community_setting = registry["sync"]["community_packages"]
    if isinstance(community_setting, list):
        for name in sorted(set(community_setting) - set(community)): problems.append(f"sync.community_packages references unknown item: {name}")
    seen_paths: set[Path] = set()
    package_names: set[str] = set()
    for name, item in items.items():
        kind, tier = item.get("kind"), item.get("tier")
        if kind not in KINDS: problems.append(f"{name}: invalid kind {kind}")
        if tier not in TIERS: problems.append(f"{name}: invalid tier {tier}")
        if not item.get("category"): problems.append(f"{name}: category missing")
        try: path = source_path(item)
        except ValueError as error:
            problems.append(f"{name}: {error}"); continue
        if path in seen_paths: problems.append(f"{name}: duplicate source path {path}")
        seen_paths.add(path)
        if not path.is_dir(): problems.append(f"{name}: source directory missing: {path}"); continue
        metadata = module_metadata(path)
        if not metadata: problems.append(f"{name}: MODULE.md missing or invalid frontmatter")
        else:
            if metadata.get("name") != name: problems.append(f"{name}: MODULE.md name mismatch")
            if metadata.get("kind") != kind: problems.append(f"{name}: MODULE.md kind mismatch")
            if metadata.get("category") != item.get("category"): problems.append(f"{name}: MODULE.md category mismatch")
            if not metadata.get("description"): problems.append(f"{name}: MODULE.md description missing")
        if kind == "extension":
            entry = path / str(item.get("entry", "index.ts"))
            if not entry.is_file(): problems.append(f"{name}: extension entry missing: {entry}")
        elif kind == "package":
            manifest_path = path / "package.json"
            if not manifest_path.is_file(): problems.append(f"{name}: package.json missing"); continue
            try: manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except Exception as error:
                problems.append(f"{name}: invalid package.json: {error}"); continue
            package_name = manifest.get("name")
            if not isinstance(package_name, str): problems.append(f"{name}: package name missing")
            elif package_name in package_names: problems.append(f"{name}: duplicate package name {package_name}")
            else: package_names.add(package_name)
            if "pi" not in manifest: problems.append(f"{name}: package.json missing pi manifest")
            if not (path / "README.md").is_file(): problems.append(f"{name}: package README.md missing")
            declared = item.get("package_name")
            if declared and declared != package_name: problems.append(f"{name}: registry package_name != package.json name")
    for kind in KINDS:
        setting = registry["sync"]["extensions" if kind == "extension" else "packages"]
        if isinstance(setting, list):
            unknown = set(setting) - set(items)
            for name in sorted(unknown): problems.append(f"sync.{kind}s references unknown item: {name}")
    active = (target_names("extension", registry) or set()) | (target_names("package", registry) or set())
    claims: dict[str, str] = {}
    for name in sorted(active):
        for claim in (module_metadata(source_path(items[name])).get("provides", "")).split(","):
            claim = claim.strip()
            if not claim: continue
            if claim in claims: problems.append(f"runtime capability conflict: {claim} ({claims[claim]} vs {name})")
            else: claims[claim] = name
    return problems


def _atomic_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp, path)
    finally:
        if os.path.exists(temp): os.unlink(temp)


def _load_json(path: Path, default: object) -> object:
    try: return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError: return default


def _replace_link(destination: Path, source: Path) -> None:
    if destination.is_symlink(): destination.unlink()
    elif destination.exists(): raise RuntimeError(f"refusing to overwrite non-symlink runtime entry: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.symlink_to(source)


def _prune_managed(previous: list[str], keep: set[str], mount: Path) -> list[str]:
    removed = []
    for raw in previous:
        path = Path(raw)
        if path.parent != mount or path.name in keep: continue
        if path.is_symlink(): path.unlink(); removed.append(path.name)
    return removed


def write_gitignore(items: dict[str, dict[str, object]]) -> None:
    private = sorted(str(item["path"]).rstrip("/") + "/" for item in items.values() if item.get("publish") is False)
    lines = [
        "# Generated by scripts/pictl.py — do not hand edit.",
        ".DS_Store", "**/.DS_Store", "**/__pycache__/", "*.pyc", "node_modules/", "*.tgz", ".env", "**/.env",
        "extensions/**/config.json", "packages/**/config.json", "",
        "# Private/local modules (registry publish:false)", *private, "",
    ]
    (ROOT / ".gitignore").write_text("\n".join(lines), encoding="utf-8")


def sync() -> int:
    registry = load_registry()
    problems = validate_sources(registry)
    if problems:
        print(color("sync aborted: registry/source validation failed", "red"))
        for problem in problems: print(f"  - {problem}")
        return 1
    runtime = registry["runtime"]; items = registry["items"]
    assert isinstance(runtime, dict) and isinstance(items, dict)
    extension_mount = Path(runtime["extension_mount"]); package_mount = Path(runtime["package_mount"])
    settings_path = Path(runtime["settings"]); state_path = Path(runtime["state"])
    previous = _load_json(state_path, {"extensions": [], "packages": [], "community_packages": []})
    assert isinstance(previous, dict)
    desired_ext = target_names("extension", registry)
    desired_pkg = target_names("package", registry)
    next_ext_paths: list[str] = list(previous.get("extensions", [])) if desired_ext is None else []
    next_pkg_paths: list[str] = list(previous.get("packages", [])) if desired_pkg is None else []
    desired_community = community_sources(registry)
    next_community: list[str] = list(previous.get("community_packages", [])) if desired_community is None else desired_community

    if desired_ext is not None:
        extension_mount.mkdir(parents=True, exist_ok=True)
        _prune_managed(list(previous.get("extensions", [])), desired_ext, extension_mount)
        for name in sorted(desired_ext):
            destination = extension_mount / name
            _replace_link(destination, source_path(items[name]))
            next_ext_paths.append(str(destination))
        print(color(f"✓ extensions: {len(desired_ext)} mounted", "green"))
    else: print(color("· extensions: disabled; untouched", "dim"))

    if desired_pkg is not None:
        package_mount.mkdir(parents=True, exist_ok=True)
        _prune_managed(list(previous.get("packages", [])), desired_pkg, package_mount)
        for name in sorted(desired_pkg):
            destination = package_mount / name
            _replace_link(destination, source_path(items[name]))
            next_pkg_paths.append(str(destination))
        print(color(f"✓ packages: {len(desired_pkg)} mounted", "green"))
    else: print(color("· packages: disabled; untouched", "dim"))

    settings = _load_json(settings_path, {})
    if not isinstance(settings, dict): raise RuntimeError(f"settings must be a JSON object: {settings_path}")
    package_entries = settings.get("packages", [])
    if not isinstance(package_entries, list): raise RuntimeError("settings.packages must be an array")
    old_managed = set(previous.get("packages", [])) | set(previous.get("community_packages", []))
    community_identities = {package_identity(source) for source in next_community}
    preserved = [entry for entry in package_entries if not (
        isinstance(entry, str) and (entry in old_managed or package_identity(entry) in community_identities)
    )]
    for source in [*next_community, *next_pkg_paths]:
        if source not in preserved: preserved.append(source)
    if preserved != package_entries:
        backup = state_path.parent / "settings.backup.json"
        backup.parent.mkdir(parents=True, exist_ok=True)
        if settings_path.exists(): shutil.copy2(settings_path, backup)
        settings["packages"] = preserved
        _atomic_json(settings_path, settings)
        print(color(f"✓ settings packages updated (backup: {backup.name})", "green"))
    else: print(color("✓ settings packages unchanged", "green"))

    state = {"schema_version": 1, "repo": str(ROOT), "extensions": next_ext_paths, "packages": next_pkg_paths, "community_packages": next_community}
    _atomic_json(state_path, state)
    write_gitignore(items)
    return 0


def doctor() -> int:
    registry = load_registry(); problems = validate_sources(registry)
    runtime = registry["runtime"]; items = registry["items"]
    assert isinstance(runtime, dict) and isinstance(items, dict)
    if not problems:
        state = _load_json(Path(runtime["state"]), {"extensions": [], "packages": [], "community_packages": []})
        settings = _load_json(Path(runtime["settings"]), {})
        packages = settings.get("packages", []) if isinstance(settings, dict) else []
        for kind, key, mount_key in (("extension", "extensions", "extension_mount"), ("package", "packages", "package_mount")):
            desired = target_names(kind, registry)
            if desired is None: continue
            mount = Path(runtime[mount_key])
            for name in desired:
                path = mount / name
                if not path.is_symlink(): problems.append(f"runtime {kind} link missing: {path}")
                elif not path.exists(): problems.append(f"runtime {kind} link broken: {path}")
                elif path.resolve() != source_path(items[name]): problems.append(f"runtime {kind} link drift: {path}")
            if kind == "package":
                for name in desired:
                    path = str(mount / name)
                    if path not in packages: problems.append(f"settings package missing: {path}")
        desired_community = community_sources(registry)
        if desired_community is not None:
            for source in desired_community:
                if source not in packages: problems.append(f"settings community package missing: {source}")
        if isinstance(state, dict):
            for path in state.get("extensions", []) + state.get("packages", []):
                if not Path(path).is_symlink(): problems.append(f"managed state points to missing/non-link: {path}")
    print(color(f"doctor: {len(items)} modules", "dim"))
    if problems:
        print(color(f"✗ {len(problems)} problem(s)", "red"))
        for problem in problems: print(f"  - {problem}")
        return 1
    print(color("✓ all checks passed", "green")); return 0


def stats() -> int:
    registry = load_registry(); items = registry["items"]
    assert isinstance(items, dict)
    by_kind: dict[str, int] = {}; by_tier: dict[str, int] = {}; by_category: dict[str, int] = {}
    for item in items.values():
        for bucket, value in ((by_kind, item.get("kind")), (by_tier, item.get("tier")), (by_category, item.get("category"))):
            key = str(value); bucket[key] = bucket.get(key, 0) + 1
    print(color("━━━ awesome-pi ecosystem ━━━", "green"))
    community = registry["community_packages"]
    print(f"  own modules: {len(items)}")
    print(f"  community packages: {len(community)}")
    print("  kinds: " + ", ".join(f"{k}={v}" for k, v in sorted(by_kind.items())))
    print("  tiers: " + ", ".join(f"{k}={v}" for k, v in sorted(by_tier.items())))
    print("  categories:")
    for key, value in sorted(by_category.items()): print(f"    {key}: {value}")
    return doctor()


def bootstrap() -> int:
    if sync() != 0: return 1
    registry = load_registry()
    sources = community_sources(registry) or []
    settings_path = Path(registry["runtime"]["settings"])
    node_modules = settings_path.parent / "npm" / "node_modules"
    installed = 0
    for source in sources:
        spec = npm_spec(source)
        if not spec: continue
        name, version = spec
        manifest = node_modules / name / "package.json"
        current = None
        try: current = json.loads(manifest.read_text(encoding="utf-8")).get("version")
        except FileNotFoundError: pass
        if current == version: continue
        print(color(f"· installing {source}", "dim"))
        result = subprocess.run(["pi", "install", source], check=False)
        if result.returncode != 0: return result.returncode
        installed += 1
    print(color(f"✓ bootstrap complete; installed/updated {installed}, already ready {len(sources) - installed}", "green"))
    return doctor()


def new_module(kind: str, category: str, name: str) -> int:
    if kind not in KINDS or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", name) or not re.fullmatch(r"[a-z0-9][a-z0-9/-]*", category):
        print(color("invalid kind/category/name", "red")); return 2
    base = ROOT / ("extensions" if kind == "extension" else "packages") / category / name
    if base.exists(): print(color(f"already exists: {base}", "red")); return 1
    base.mkdir(parents=True)
    metadata = f"---\nname: {name}\nkind: {kind}\ncategory: {category}\ndescription: TODO describe what this module does and when to use it.\nprovides: TODO\n---\n\n# {name}\n\n## Provides\n\nTODO\n\n## Configuration\n\nTODO\n\n## Usage\n\nTODO\n"
    (base / "MODULE.md").write_text(metadata, encoding="utf-8")
    if kind == "extension":
        (base / "index.ts").write_text('import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";\n\nexport default function extension(_pi: ExtensionAPI) {\n  // TODO register tools, commands, providers, or events.\n}\n', encoding="utf-8")
        registry_line = f"  {name}: {{kind: extension, category: {category}, tier: parked, path: extensions/{category}/{name}, publish: true, entry: index.ts}}"
    else:
        (base / "extensions").mkdir()
        (base / "extensions/index.ts").write_text('import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";\n\nexport default function extension(_pi: ExtensionAPI) {\n  // TODO package extension.\n}\n', encoding="utf-8")
        manifest = {"name": f"@garveyhu/pi-{name}", "version": "0.1.0", "private": True, "type": "module", "keywords": ["pi-package"], "pi": {"extensions": ["./extensions/index.ts"]}, "peerDependencies": {"@earendil-works/pi-coding-agent": "*"}}
        _atomic_json(base / "package.json", manifest)
        (base / "README.md").write_text(f"# @garveyhu/pi-{name}\n\nTODO\n", encoding="utf-8")
        registry_line = f'  {name}: {{kind: package, category: {category}, tier: parked, path: packages/{category}/{name}, publish: true, package_name: "@garveyhu/pi-{name}"}}'
    print(color(f"✓ scaffolded {base}", "green"))
    print("Add to registry.yaml items:\n" + registry_line)
    return 0


def main() -> int:
    command = sys.argv[1] if len(sys.argv) > 1 else "stats"
    if command == "sync": return sync()
    if command == "doctor": return doctor()
    if command == "stats": return stats()
    if command == "bootstrap": return bootstrap()
    if command == "new" and len(sys.argv) == 5: return new_module(sys.argv[2], sys.argv[3], sys.argv[4])
    print(__doc__); return 2


if __name__ == "__main__": raise SystemExit(main())
