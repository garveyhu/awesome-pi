---
name: image-gen
kind: package
category: media/image
description: Provider-aware image generation and terminal rendering for Codex, Gemini, Grok/xAI, OpenAI, and custom image APIs.
provides: tool:image_generate, command:image-gen
conflicts: codex-image-gen
---

# Image Gen

## Provides

- Tool: `image_generate`
- Command: `/image-gen [list|reload|show <path>]`
- Automatic route from the active Pi provider
- Manual provider/model selection
- Image generation, image editing/references, local output, and terminal image blocks

## Backends

- Codex subscription: bundled `scripts/gen-codex-image.sh` → `codex exec` → built-in `image_gen`
- Gemini proxy: OpenAI-compatible `/v1/chat/completions`, configured outside the repository
- Grok/xAI and OpenAI-compatible image APIs

## Local configuration

Copy this package's `config.example.json` to `config.json`. The real file is ignored by git. Prefer a `resourceRef` into `~/.agents/resources.json`; environment variables and Pi/project `image-gen` settings remain supported.

## Distribution

This directory is both the local runtime source and the npm publication source. Local activation goes through `~/.pi/agent/packages/image-gen`; no local code fork is allowed.
