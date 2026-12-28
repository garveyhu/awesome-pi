"""Keep PDF output inside the workspace."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     ('pi-web-access/pdf-extract.ts',
      'const DEFAULT_OUTPUT_DIR = join(homedir(), "Downloads");',
      'const DEFAULT_OUTPUT_DIR = join(process.env.PI_CODING_AGENT_DIR ?? homedir(), "downloads");'),
    ]
    return rules
