# @garveyhu/pi-codex-image-gen

Generate and edit images directly inside Pi using a logged-in Codex subscription. The extension invokes `codex exec`, asks Codex to use its built-in `image_gen` tool (`gpt-image-2`), saves PNG output, and returns an image content block that Pi renders in supported terminals.

## Requirements

- Pi
- Node.js/npm (already required by Pi)
- A ChatGPT/Codex subscription
- Codex login state

```bash
npm install -g @openai/codex   # optional; the package falls back to npx
codex login
```

No `OPENAI_API_KEY` is required.

## Install

After the package is published:

```bash
pi install npm:@garveyhu/pi-codex-image-gen
```

Then run `/reload` in Pi and verify:

```text
/codex-image-gen doctor
```

Ask naturally: `用 Codex 生成一张写实风格的橘猫照片`.

## Tool

`image_generate({ prompt, image?, n?, size?, filename?, outputDir? })`

- `image`: local reference images for editing/character consistency
- `size`: `1:1`, `16:9`, `1536x1024`, etc.
- output defaults to `<cwd>/.pi/images`

## Security

Pi packages execute with the user's full local permissions. This package invokes only the bundled shell script and the locally installed Codex CLI/npx. It never copies or prints `~/.codex/auth.json`.
