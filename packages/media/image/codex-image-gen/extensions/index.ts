import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Type } from "typebox";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, "../scripts/gen-image.sh");

function safeFilename(value: string): string {
  return value.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_").slice(0, 100) || "image";
}

function resultText(images: Array<{ path: string }>): string {
  return [
    `Generated ${images.length} image(s) through Codex subscription (gpt-image-2).`,
    "",
    ...images.map(({ path }) => `![${path.split(/[\\/]/).pop()?.replace(/\.png$/i, "") ?? "image"}](${path})`),
  ].join("\n");
}

export default function codexImageGen(pi: ExtensionAPI) {
  return registerCodexImageGen(pi, SCRIPT);
}

/** The host selects its runner at registration, never from model input. */
export function registerCodexImageGen(pi: ExtensionAPI, script: string) {
  pi.registerCommand("codex-image-gen", {
    description: "Codex image generation: /codex-image-gen doctor",
    handler: async (args, ctx) => {
      if ((args ?? "").trim() !== "doctor") {
        ctx.ui.notify("Usage: /codex-image-gen doctor", "info");
        return;
      }
      const auth = existsSync(resolve(homedir(), ".codex/auth.json"));
      const check = await pi.exec("bash", ["-lc", "command -v codex || command -v npx"], { timeout: 5_000 });
      const runner = check.code === 0 ? check.stdout.trim() : "missing";
      ctx.ui.notify([
        `Codex auth: ${auth ? "ready" : "MISSING — run codex login"}`,
        `Runner: ${runner}`,
        `Script: ${existsSync(script) ? "ready" : "MISSING"}`,
      ].join("\n"), auth && runner !== "missing" && existsSync(script) ? "info" : "warning");
    },
  });

  pi.registerTool({
    name: "image_generate",
    label: "Codex ImageGen",
    description: "Generate or edit images using the user's logged-in Codex subscription and Codex CLI built-in image_gen (gpt-image-2). Supports reference images for character/style consistency. Saves PNG files and returns terminal-renderable image blocks. No OPENAI_API_KEY is required; the user must have completed `codex login`.",
    promptSnippet: "Generate or edit images through the logged-in Codex subscription",
    promptGuidelines: [
      "Use image_generate whenever the user asks to create, draw, generate, edit, restyle, or iterate on an image.",
      "After image_generate succeeds, copy the returned inline markdown image line into the reply; the tool also renders the image directly in supported terminals.",
    ],
    parameters: Type.Object({
      prompt: Type.String({ description: "What to generate or how to edit the reference image(s)." }),
      image: Type.Optional(Type.Array(Type.String(), { description: "Reference image paths for editing or consistency." })),
      n: Type.Optional(Type.Integer({ minimum: 1, maximum: 8, description: "Number of images; default 1." })),
      size: Type.Optional(Type.String({ description: "Aspect ratio or size such as 1:1, 16:9, or 1536x1024." })),
      filename: Type.Optional(Type.String({ description: "Output filename prefix without extension." })),
      outputDir: Type.Optional(Type.String({ description: "Output directory; relative to the Pi session cwd." })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      if (!existsSync(resolve(homedir(), ".codex/auth.json"))) {
        throw new Error("Codex is not logged in. Run `codex login` in a terminal, then retry.");
      }
      const outputDir = params.outputDir
        ? (isAbsolute(params.outputDir) ? params.outputDir : resolve(ctx.cwd, params.outputDir))
        : resolve(ctx.cwd, ".pi/images");
      const count = params.n ?? 1;
      const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
      const base = safeFilename(params.filename ?? `codex-${stamp}`);
      const images: Array<{ path: string; mimeType: string }> = [];

      for (let index = 0; index < count; index++) {
        const suffix = count > 1 ? `-${index + 1}` : "";
        const path = resolve(outputDir, `${base}${suffix}.png`);
        const args = [script, "--prompt", params.prompt, "--out", path, "--dir", ctx.cwd];
        if (params.size) args.push("--size", params.size);
        for (const ref of params.image ?? []) args.push("--ref", ref);
        const execution = await pi.exec("bash", args, { signal, timeout: 900_000 });
        if (execution.code !== 0) {
          const message = (execution.stderr || execution.stdout || "Codex image generation failed").trim();
          throw new Error(message.slice(-4_000));
        }
        images.push({ path, mimeType: "image/png" });
      }

      const blocks = await Promise.all(images.map(async (image) => ({
        type: "image" as const,
        data: (await readFile(image.path)).toString("base64"),
        mimeType: image.mimeType,
      })));
      return {
        content: [{ type: "text" as const, text: resultText(images) }, ...blocks],
        details: { provider: "openai-codex", model: "gpt-image-2 via codex exec", images },
      };
    },
  });
}
