# @garveyhu/pi-image-gen

Provider-aware image generation for Pi. The package registers `image_generate`, follows the active chat provider by default, accepts explicit provider/model selection, saves files locally, and returns terminal-renderable image blocks.

## Backends

- **Codex/OpenAI chat provider** → bundled Codex CLI runner → subscription built-in `image_gen` (`gpt-image-2`); no `OPENAI_API_KEY` required after `codex login`
- **Gemini/Anti** → configured Antigravity/Gemini proxy through `/v1/chat/completions`
- **Grok/xAI** → xAI Images API using Pi's authenticated xAI provider or `XAI_API_KEY`
- OpenAI, Gemini API, DashScope, Ark, OpenRouter, and custom compatible providers

## Install

After publication:

```bash
pi install npm:@garveyhu/pi-image-gen
```

Run `/reload`, then ask naturally or name a provider: `用 Grok 画一张……`, `用 Codex 生成……`, `用 Gemini 生成……`.

## Configuration

Copy this package's `config.example.json` to `config.json` in the same directory. The real file is ignored by git and excluded from npm. Prefer `resourceRef: llm.antigravity2api.local` so shared credentials remain in `~/.agents/resources.json`; environment variables and Pi global/project `image-gen` settings are also supported.

Example:

```json
{
  "outputDir": ".pi/images",
  "geminiProxy": {
    "resourceRef": "llm.antigravity2api.local"
  }
}
```

Codex requires `codex login`. Grok can reuse Pi's existing `xai` OAuth credential.

## Tool

```text
image_generate({ prompt, model?, image?, n?, size?, filename?, outputDir? })
```

Commands: `/image-gen list`, `/image-gen reload`, `/image-gen show <path>`.

## Source consistency

This package directory is both the local runtime source and npm publication source. No machine-specific code fork is maintained; only external configuration differs.
