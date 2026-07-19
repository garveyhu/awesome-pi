---
name: codex-image-gen
kind: package
category: media/image
description: Minimal shareable Pi image package using a logged-in Codex subscription and built-in image_gen.
provides: tool:image_generate, command:codex-image-gen
conflicts: image-gen
---

# Codex Image Gen

## Provides

- Tool: `image_generate`
- Command: `/codex-image-gen doctor`
- PNG output and terminal image blocks

## Requirements

Run `codex login`. No `OPENAI_API_KEY` is required. The bundled script falls back to `npx @openai/codex@latest` when `codex` is not installed globally.

## Conflict

Do not activate this minimal package together with the full `image-gen` package because both intentionally register `image_generate`.
