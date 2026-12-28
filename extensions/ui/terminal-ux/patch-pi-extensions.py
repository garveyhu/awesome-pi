#!/usr/bin/env python3
"""Apply local Pi adaptations, or check the installed files without writing."""
import argparse
from pathlib import Path
import sys

# Preserve the invoking profile's location even if terminal-ux is a directory link.
sys.path.insert(0, str(Path(__file__).absolute().parent))
sys.dont_write_bytecode = True
from patches import RUNTIME, plan


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='report pending changes without applying them')
    args = parser.parse_args()
    packages = RUNTIME / 'node_modules'
    try:
        counts, changes = plan(packages)
        if args.check:
            for name, count in counts.items():
                print(f'{name}: {count}')
            print(f'{sum(counts.values())} rules, {len(changes)} pending files')
            for path in changes:
                print(f'pending: {path}')
            return int(bool(changes))
        for path, text in changes.items():
            (packages / path).write_text(text)
            print(f'patched: {path}')
    except (OSError, RuntimeError, ValueError, KeyError) as exc:
        parser.error(str(exc))
    return 0


if __name__ == '__main__':
    sys.exit(main())
