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

A host with independent safety instructions can opt into `referencesOnly` and list already-covered workspace paths in `covered`. Matching central rules then supply paths, except those in `inline` or required by a tool preflight. `selectiveRecall` limits automatic suggestions to at most two relevant paragraphs on follow-up or preference queries, including zero on weak matches. Manual search stays available. `discovery`, `automaticMemory` and `autoCheckpoint` can independently disable project hints, automatic search and automatic checkpoint display. These options do not grant permissions.

Optional Markdown sources under the chosen workspace:

- `.agents/rules/*.md` — global rules, or match via `paths: ["**/*.py"]` or `triggers: ["prepare release"]` in YAML frontmatter. Either a matching path or a case-insensitive literal phrase in the current request is sufficient. Host adapters may pass a third argument to `registerWorkspaceContext`: `always` lists required central files, `explicitOnly: true` leaves unspecified central rules on demand, `triggers` maps relative filenames to phrase lists, and `beforeTool` may name rules needed before a tool call. Missing required rules pause that call for review; no command is automatically replayed. Project instructions remain independent. Standalone `@relative.md` references are followed within the allowed tree. Extra project `CLAUDE.md`, `.claude/rules` and `.pi/rules` supplement Pi's native instructions.
- `.agents/memory/` — existing notes, organized by topic. `.agents/journal/YYYY/MM/DD.md` — daily progress. The extension does not silently write permanent memories.
- Project discovery uses existing `Projects/<name>/` entries, `code/` links, repository paths in backticks and Git worktree metadata. No project registry is required. Name matching tolerates case and separator changes. Clear matches supply an entry path and available documentation indexes; ambiguous matches or topical hints only suggest candidates to check. The assistant still needs to read applicable instructions. Discovery is bounded, does not execute repository commands and does not import old conversations.
- Project README, `docs/` and `specs/` — matched against the current request. Source loading is bounded and keyword based; check `/context` for the match reason and skipped rules. `/memory off` also turns off discovery hints.

`/context` shows the current budget. `/context full` and `/context auto` control shortening of older successful command logs in model requests only. `context_output` retrieves stored Bash and background logs by call ID in the current branch. Set `query` to a literal keyword (case-insensitive, up to 160 characters) to retrieve up to five nearby excerpts with offsets. Keep the query and pass the next offset for more matches, or omit it for the original 8,000-character pages. Only archived output is searchable. `/memory query` ranks notes by matching headings, filenames and text windows across each paragraph; it returns up to four sources without per-source quotas. This explicit search does not expand automatic recall. `/memory` shows current suggestions; `/memory off` disables automatic recall, not project instructions. `/checkpoint note` stores a branch-local handoff. Never store credentials in notes. No user data or hosted memory service ships with the repository.
