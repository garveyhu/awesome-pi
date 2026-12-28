---
name: workspace-context
kind: extension
category: context
description: Trusted workspace rules, relevant Markdown snippets, checkpoints and recoverable log previews.
provides: command:context, command:memory, command:checkpoint, tool:context_output
---

# Workspace Context

Opt in with `python3 scripts/profile.py install --workspace /absolute/path/to/your/workspace`. Start the profile from that workspace. Pi must trust the project. Choose a dedicated folder, **not** a home directory. Only enable this with material you are allowed to send to the current model provider. The content filters are not a security boundary.

For a multi-user host, load a host adapter instead of the default entry. Call `registerWorkspaceContext(pi, allow)` with a synchronous permission check. It must verify the intended audience and return false if authorization is missing. The default entry assumes a personal workspace; it does not identify chat participants.

Optional Markdown sources under the chosen workspace:

- `.agents/rules/*.md` — global rules, or match via `paths: ["**/*.py"]` in YAML frontmatter. Standalone `@relative.md` references are followed within the allowed tree. Extra project `CLAUDE.md`, `.claude/rules` and `.pi/rules` supplement Pi's native instructions.
- `.agents/memory/` — existing notes, organized by topic. `.agents/journal/YYYY/MM/DD.md` — daily progress. The extension does not silently write permanent memories.
- Project README and `docs/` — matched against the current request. Source loading is bounded and keyword based; check `/context` for skipped rules and read missing files explicitly.

`/context` shows the current budget. `/context full` and `/context auto` control shortening of older successful command logs in model requests only. `context_output` retrieves stored output by call ID. `/memory query` searches notes; `/memory off` disables automatic recall, not project instructions. `/checkpoint note` stores a branch-local handoff. Never store credentials in notes. No user data or hosted memory service ships with the repository.
