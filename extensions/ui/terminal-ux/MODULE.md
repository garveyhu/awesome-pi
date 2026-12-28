---
name: terminal-ux
kind: extension
category: ui
description: Claude-style Pi terminal, editor, tool previews, image rendering and task navigation.
provides: command:rename, command:statusline, command:image-open, command:keycheck, editor-style, footer, renderer:image-paste-preview
conflicts: other-custom-footer
---

# Terminal UX

Use `python3 scripts/profile.py install` from the repo root for the complete experience. Mounting `index.ts` alone does **not** patch Pi or install its dependencies. The profile pins Pi, applies reviewed local patches only in a fresh isolated build, and validates extension loading before switching the active version. Never point these patches at a global install.

- Click a command summary to preview it, the body to see more, or its title to close. Edits retain diffs. Hover over a fenced code block to copy its original text.
- Ctrl+C copies a selection silently. Otherwise it interrupts for queued input. Before any visible output or tool call it can return the just-submitted message to the editor. This branches history; it does not unsend requests to the provider. Esc interrupts and restores queued text.
- Empty editor: Down for shells, Left for agents. `/intercom` connects existing local windows. `/keycheck` checks terminal key encodings.
- `/settings` controls inline images. The default is off. When enabled, character thumbnails work without graphics protocols. Set `PI_TERMINAL_IMAGE_BACKEND=sixel` only on supporting terminals. Generic tmux uses the fallback. `/image-open` saves the file locally. A desktop bridge is optional, not bundled.
- `/rename <title>` saves a display name without changing the session ID. The complete profile also provides `/status` through the usage plugin and `/clear` through Pi's original new-session handler. `/resume` reopens previous sessions.
- Resized images retain coordinate hints for the model, but the transcript hides those generated suffixes. Restoring an OpenAI Codex session retries local availability checks three times before warning instead of silently switching providers. Explicit model selection takes priority.
- `/statusline` reports the footer. The footer does not represent a permission grant. No provider login, external clipboard bridge or account is included.

`patches/` contains ordered, version-checked changes. `scripts/profile.py doctor` checks the installed build, including PTY and actual Pi extension loading. Restart after updates. Source changes must be reinstalled before testing.
