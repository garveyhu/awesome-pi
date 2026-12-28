"""Ordered, version-checked transformations for the private Pi runtime."""
import json
from pathlib import Path

from . import (agent_chat, aliases, background, code_copy, commands, diff, expansion,
               fleet, images, intercom, interrupt, paths, restore, skill_scope, spinner, transcript)

# The viewer is extended by agent_chat; intercom chains the image renderer.
MODULES = (paths, transcript, images, background, diff, spinner, commands,
           expansion, fleet, agent_chat, intercom, code_copy, interrupt, aliases, restore, skill_scope)
RUNTIME = Path(__file__).absolute().parents[5] / 'runtime'


def package_name(relative: str) -> str:
    return '/'.join(relative.split('/')[:2 if relative.startswith('@') else 1])


def check_versions(packages: Path, names: set[str]):
    lock = json.loads((RUNTIME / 'package-lock.json').read_text())['packages']
    for name in sorted(names):
        expected = lock[f'node_modules/{name}']['version']
        actual = json.loads((packages / name / 'package.json').read_text())['version']
        if actual != expected:
            raise RuntimeError(f'{name}: expected {expected}, found {actual}')


def plan(packages: Path, modules=MODULES):
    """Resolve every anchor in memory before writing any file."""
    original, result, counts = {}, {}, {}
    for module in modules:
        name = module.__name__.split('.')[-1]
        try:
            rules = module.build(packages)
        except (OSError, ValueError) as exc:
            raise RuntimeError(f'{name}: cannot prepare rules: {exc}') from exc
        counts[name] = len(rules)
        for index, (relative, before, after) in enumerate(rules, 1):
            if relative not in result:
                original[relative] = result[relative] = (packages / relative).read_text()
            text = result[relative]
            if after in text:
                continue
            hits = text.count(before)
            if hits != 1:
                raise RuntimeError(f'{name} #{index}: {relative}: expected one anchor, found {hits}: {before[:72]!r}')
            result[relative] = text.replace(before, after, 1)
    check_versions(packages, {package_name(path) for path in result})
    changes = {path: text for path, text in result.items() if text != original[path]}
    return counts, changes
