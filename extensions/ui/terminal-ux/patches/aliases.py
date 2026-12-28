"""Use the original session and quota actions, including their normal error handling."""
from pathlib import Path


def build(packages: Path):
    sdk = '@earendil-works/pi-coding-agent/dist/'
    return [
        (sdk + 'core/slash-commands.js',
         '{ name: "new", description: "Start a new session" },',
         '''{ name: "new", description: "Start a new session" },
    { name: "clear", description: "Start a new session (alias for /new)" },'''),
        (sdk + 'modes/interactive/interactive-mode.js',
         'if (text === "/new") {', 'if (text === "/new" || text === "/clear") {'),
        ('@narumitw/pi-usage/dist/index.ts',
         'pi.registerCommand("usage", {',
         'for (const name of ["usage", "status"]) pi.registerCommand(name, {'),
    ]
