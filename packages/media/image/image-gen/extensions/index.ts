import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Image } from "@earendil-works/pi-tui";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Type } from "typebox";
import { generateImage } from "../lib/generate.js";
import { loadImageGenSettings } from "../lib/config.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const CODEX_SCRIPT = resolve(HERE, "../scripts/gen-codex-image.sh");

type Settings = Record<string, any>;

function mimeFromPath(path: string): string {
  switch (extname(path).toLowerCase()) {
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".gif": return "image/gif";
    default: return "image/png";
  }
}

async function mimeFromFile(path: string): Promise<string> {
  const bytes = await readFile(path);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (bytes.subarray(0, 3).toString("ascii") === "GIF") return "image/gif";
  return mimeFromPath(path);
}

function formatToolResultText(result: any): string {
  const lines = [
    `Generated ${result.images.length} image(s) via ${result.provider} (${result.model}). Copy each markdown line below into the reply so it renders inline:`,
    "",
  ];
  for (const image of result.images) {
    const base = String(image.path).split(/[\\/]/).pop() ?? "image";
    const alt = base.replace(/\.[^.]+$/, "").replace(/\]/g, "\\]") || "image";
    lines.push(`![${alt}](${image.path})`);
    if (image.revisedPrompt) lines.push(`> revised prompt: ${image.revisedPrompt}`);
  }
  return lines.join("\n");
}

const AUTO_ROUTES: Record<string, string> = {
  "openai-codex": "gpt-image-2",
  openai: "gpt-image-2",
  xai: "xai/grok-imagine-image-quality",
  gemini: "gemini-3.1-flash-image",
  google: "gemini-3.1-flash-image",
  "google-gemini-cli": "gemini-3.1-flash-image",
  anti: "anti/gemini-3.1-flash-image",
};

const MANUAL_ALIASES: Record<string, string> = {
  codex: "gpt-image-2",
  "openai-codex": "gpt-image-2",
  openai: "gpt-image-2",
  gemini: "gemini-3.1-flash-image",
  google: "gemini-3.1-flash-image",
  anti: "anti/gemini-3.1-flash-image",
  grok: "xai/grok-imagine-image-quality",
  xai: "xai/grok-imagine-image-quality",
};

function autoModel(provider: string, modelId: string): string {
  if (/image|banana|seedream|qwen-image/i.test(modelId)) {
    if (provider === "anti" || provider === "xai") return `${provider}/${modelId}`;
    return modelId;
  }
  return AUTO_ROUTES[provider] ?? "gemini-3.1-flash-image";
}

function safeFilename(value: string): string {
  return value.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_").slice(0, 100) || "image";
}

function configValue(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const match = /^\$\{?([A-Z_][A-Z0-9_]*)\}?$/.exec(value);
  return match ? process.env[match[1]] : value;
}

function outputPath(cwd: string, value: string | undefined): string {
  if (!value) return resolve(cwd, ".pi/images");
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return resolve(homedir(), value.slice(2));
  return isAbsolute(value) ? value : resolve(cwd, value);
}

function readPath(root: any, dotted: string): any {
  return dotted.split(".").reduce((current, key) => current?.[key], root);
}

async function resourceByRef(ref: unknown): Promise<any> {
  if (typeof ref !== "string" || !ref) return {};
  try {
    const resources = JSON.parse(await readFile(resolve(homedir(), ".agents/resources.json"), "utf8"));
    return readPath(resources, ref) ?? {};
  } catch {
    return {};
  }
}

function chooseAvailableAutoRoute(primary: string, settings: Settings): string {
  if (primary === "gpt-image-2" && !settings.providers?.openai?.apiKey) {
    if (settings.customProviders?.anti?.apiKey) return "anti/gemini-3.1-flash-image";
    if (settings.customProviders?.xai?.apiKey) return "xai/grok-imagine-image-quality";
  }
  if (primary.startsWith("gemini-") && !settings.providers?.gemini?.apiKey && settings.customProviders?.anti?.apiKey) {
    return `anti/${primary}`;
  }
  return primary;
}

async function hydrateProviderAuth(ctx: any, settings: Settings): Promise<Settings> {
  const next: Settings = {
    ...settings,
    providers: { ...(settings.providers ?? {}) },
    customProviders: { ...(settings.customProviders ?? {}) },
  };

  const credential = async (provider: string) => {
    try { return await ctx.modelRegistry.getApiKeyForProvider(provider); }
    catch { return undefined; }
  };

  const openaiKey = process.env.OPENAI_API_KEY || await credential("openai");
  if (openaiKey) next.providers.openai = { ...(next.providers.openai ?? {}), apiKey: openaiKey };

  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || await credential("google-gemini-cli") || await credential("google");
  if (geminiKey) next.providers.gemini = { ...(next.providers.gemini ?? {}), apiKey: geminiKey };

  const xaiKey = process.env.XAI_API_KEY || await credential("xai");
  if (xaiKey) {
    next.customProviders.xai = {
      api: "openai",
      baseUrl: "https://api.x.ai/v1",
      apiKey: xaiKey,
      name: "xAI",
      models: [
        { id: "grok-imagine-image-quality", alias: "grok-imagine-image-quality" },
        { id: "grok-imagine-image", alias: "grok-imagine-image" },
      ],
      ...(next.customProviders.xai ?? {}),
    };
  }

  // The installed Anti provider exposes Gemini image models through its local
  // Google-compatible gateway. Reuse the provider credential instead of copying it.
  const antiKey = await credential("anti");
  const antiImage = ctx.modelRegistry.find("anti", "gemini-3.1-flash-image");
  if (antiKey && antiImage) {
    next.customProviders.anti = {
      api: "gemini",
      baseUrl: `${String(antiImage.baseUrl).replace(/\/$/, "")}/v1beta`,
      apiKey: antiKey,
      name: "Anti Gemini",
      models: [
        "gemini-3.1-flash-image",
        "gemini-3.1-flash-image-2K",
        "gemini-3.1-flash-image-4K",
      ],
      ...(next.customProviders.anti ?? {}),
    };
  }
  return next;
}

export default function imageGen(pi: ExtensionAPI) {
  return registerImageGen(pi, { resourceByRef, script: CODEX_SCRIPT });
}

/** Fixed at registration by the host, never supplied by tool arguments. */
export function registerImageGen(pi: ExtensionAPI, host: {
  resourceByRef: (ref: unknown) => Promise<any>;
  configPath?: string;
  script: string;
}) {
  const settingsFor = (ctx: any) => loadImageGenSettings(ctx.cwd, ctx.isProjectTrusted(), host.configPath) as Settings;
  let diskSettings: Settings = {};

  pi.on("session_start", (_event, ctx) => {
    diskSettings = settingsFor(ctx);
  });

  pi.registerCommand("image-gen", {
    description: "Image generation: /image-gen [list|reload|show <path>]",
    handler: async (args, ctx) => {
      const input = (args ?? "").trim();
      if (input === "reload") {
        diskSettings = settingsFor(ctx);
        ctx.ui.notify("Image settings reloaded.", "info");
        return;
      }
      if (input.startsWith("show ")) {
        const path = input.slice(5).trim().replace(/^['\"]|['\"]$/g, "");
        const data = (await readFile(path)).toString("base64");
        const mimeType = await mimeFromFile(path);
        await ctx.ui.custom<void>((_tui, theme, _keys, done) => {
          const image = new Image(
            data,
            mimeType,
            { fallbackColor: (text: string) => theme.fg("muted", text) },
            { maxWidthCells: 100, maxHeightCells: 40, filename: path },
          );
          return {
            render: (width: number) => image.render(width),
            invalidate: () => image.invalidate(),
            handleInput: () => done(undefined),
          };
        });
        return;
      }
      const active = ctx.model;
      const routed = autoModel(active.provider, active.id);
      ctx.ui.notify([
        `Active chat model: ${active.provider}/${active.id}`,
        `Automatic image route: ${routed}`,
        `Configured fallback: ${diskSettings.defaultModel ?? "gemini-3.1-flash-image"}`,
        "Manual choices: model=gemini|openai|codex|grok|xai|<exact-model-id>",
      ].join("\n"), "info");
    },
  });

  async function generateWithGeminiProxy(params: any, ctx: any, signal?: AbortSignal) {
    const configured = diskSettings.geminiProxy ?? {};
    const resource = await host.resourceByRef(configured.resourceRef);
    const antiModel = ctx.modelRegistry.find("anti", "gemini-3.1-flash-image");
    const apiKey = process.env.GEMINI_PROXY_API_KEY || configValue(configured.apiKey) || resource.api_key || resource.apiKey || await ctx.modelRegistry.getApiKeyForProvider("anti");
    const rawBase = process.env.GEMINI_PROXY_BASE_URL || configValue(configured.baseUrl) || resource.base_url || resource.baseUrl || antiModel?.baseUrl;
    if (!apiKey || !rawBase) {
      throw new Error("Gemini proxy is not configured. Copy this package's config.example.json to config.json, set a resourceRef, or enable an authenticated Anti provider.");
    }
    const baseUrl = String(rawBase).replace(/\/$/, "").replace(/\/v1$/, "");
    const configuredOutputDir = params.outputDir ?? diskSettings.outputDir;
    const outputDir = outputPath(ctx.cwd, configuredOutputDir);
    const count = params.n ?? 1;
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const base = safeFilename(params.filename ?? `gemini-${stamp}`);
    const rawModel = String(params.requestedModel ?? configured.defaultModel ?? resource.default_image_model ?? resource.default_model ?? "gemini-3.1-flash-image").replace(/^anti\//, "");
    const requestedModel = ["gemini", "google", "anti"].includes(rawModel) ? "gemini-3.1-flash-image" : rawModel;
    const resolution = /4k/i.test(requestedModel) || /4k/i.test(params.size ?? "") ? "4K"
      : /2k/i.test(requestedModel) || /2k/i.test(params.size ?? "") ? "2K" : "1K";
    const proxyModel = requestedModel.replace(/-(2K|4K)$/i, "");
    const fullModel = resolution === "1K" ? proxyModel : `${proxyModel}-${resolution}`;
    let prompt = params.prompt;
    if (params.size?.includes(":")) prompt += `\n(aspect ratio: ${params.size})`;
    const content: any[] = [{ type: "text", text: prompt }];
    for (const ref of params.image ?? []) {
      let bytes: Buffer;
      let mimeType: string;
      if (/^https?:\/\//i.test(ref)) {
        const response = await fetch(ref, { signal });
        if (!response.ok) throw new Error(`Failed to download reference image: HTTP ${response.status}`);
        bytes = Buffer.from(await response.arrayBuffer());
        mimeType = response.headers.get("content-type")?.split(";")[0] || "image/png";
      } else {
        const path = isAbsolute(ref) ? ref : resolve(ctx.cwd, ref);
        bytes = await readFile(path);
        mimeType = await mimeFromFile(path);
      }
      content.push({ type: "image_url", image_url: { url: `data:${mimeType};base64,${bytes.toString("base64")}` } });
    }
    const images = [];
    await mkdir(outputDir, { recursive: true });
    for (let index = 0; index < count; index++) {
      const response = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: fullModel, messages: [{ role: "user", content }], stream: false }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`Gemini proxy failed: HTTP ${response.status} ${text.slice(0, 500)}`);
      const payload = JSON.parse(text);
      const reply = payload?.choices?.[0]?.message?.content;
      if (typeof reply !== "string") throw new Error("Gemini proxy returned no text content containing an image URL.");
      const url = /!\[image\]\((.*?)\)/.exec(reply)?.[1];
      if (!url) throw new Error(`Gemini proxy returned no image URL: ${reply.slice(0, 300)}`);
      const imageResponse = await fetch(url, { signal });
      if (!imageResponse.ok) throw new Error(`Failed to download generated Gemini image: HTTP ${imageResponse.status}`);
      const bytes = Buffer.from(await imageResponse.arrayBuffer());
      const mimeType = imageResponse.headers.get("content-type")?.split(";")[0] || "image/jpeg";
      const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const suffix = count > 1 ? `-${index + 1}` : "";
      const path = resolve(outputDir, `${base}${suffix}.${extension}`);
      await writeFile(path, bytes);
      images.push({ path, mimeType });
    }
    return { model: `${fullModel} via antigravity2api`, provider: "gemini proxy", images };
  }

  async function generateWithCodexCli(params: any, ctx: any, signal?: AbortSignal) {
    const script = host.script;
    const configuredOutputDir = params.outputDir ?? diskSettings.outputDir;
    const outputDir = outputPath(ctx.cwd, configuredOutputDir);
    const count = params.n ?? 1;
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const base = safeFilename(params.filename ?? `codex-${stamp}`);
    const images = [];

    for (let index = 0; index < count; index++) {
      const suffix = count > 1 ? `-${index + 1}` : "";
      const path = resolve(outputDir, `${base}${suffix}.png`);
      const args = [script, "--prompt", params.prompt, "--out", path, "--dir", ctx.cwd];
      if (params.size) args.push("--size", params.size);
      for (const ref of params.image ?? []) args.push("--ref", ref);
      const execution = await pi.exec("bash", args, { signal, timeout: 900_000 });
      if (execution.code !== 0) {
        const message = (execution.stderr || execution.stdout || "Codex CLI image generation failed").trim();
        throw new Error(message.slice(-4000));
      }
      images.push({ path, mimeType: "image/png" });
    }
    return { model: "gpt-image-2 via codex exec", provider: "openai-codex subscription", images };
  }

  pi.registerTool({
    name: "image_generate",
    label: "ImageGen",
    description: "Generate or edit images. By default, automatically chooses the matching image provider for the active chat model (Gemini→Gemini Image, OpenAI/Codex→gpt-image-2, Grok/xAI→Grok Imagine). The user may explicitly request a provider or exact image model with `model`. Pass `image` for image editing or style/character preservation. Saves files locally and returns inline-markdown image links.",
    promptSnippet: "Generate or edit images, automatically following the active model provider or a user-selected provider/model",
    promptGuidelines: [
      "Use image_generate whenever the user asks to create, draw, generate, edit, restyle, or iterate on an image.",
      "For image_generate, omit model to follow the active chat provider; set model only when the user explicitly names Gemini, OpenAI/Codex, Grok/xAI, or an exact image model.",
      "After image_generate succeeds, copy every returned inline markdown image line into the reply so the image renders in the CLI.",
    ],
    parameters: Type.Object({
      prompt: Type.String({ description: "What to generate or how to edit the reference image(s)." }),
      model: Type.Optional(Type.String({ description: "Optional provider alias (gemini, openai, codex, grok, xai) or exact image model id. Omit for automatic routing from the active chat model." })),
      image: Type.Optional(Type.Array(Type.String(), { description: "Local paths or http(s) URLs of reference images." })),
      n: Type.Optional(Type.Integer({ minimum: 1, maximum: 8, description: "Number of images; default 1." })),
      size: Type.Optional(Type.String({ description: "Provider-specific size, for example 1024x1024." })),
      filename: Type.Optional(Type.String({ description: "Output filename prefix without extension." })),
      outputDir: Type.Optional(Type.String({ description: "Output directory; relative paths resolve from the session cwd." })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      const explicit = params.model?.trim().toLowerCase();
      const useCodexCli = explicit === "codex" || explicit === "openai-codex" || (!explicit && ctx.model.provider === "openai-codex");
      const useGeminiProxy = explicit === "gemini" || explicit === "google" || explicit === "anti" || explicit?.startsWith("anti/gemini-") || explicit?.startsWith("gemini-") || (!explicit && ctx.model.provider === "anti");
      const primary = explicit
        ? (MANUAL_ALIASES[explicit] ?? params.model!.trim())
        : autoModel(ctx.model.provider, ctx.model.id);
      const { model: _model, ...generationParams } = params;
      let result: any;
      if (useCodexCli) {
        // Codex subscription image generation is exposed by the Codex CLI's
        // built-in image_gen tool, not by api.openai.com Images authentication.
        result = await generateWithCodexCli(generationParams, ctx, signal);
      } else if (useGeminiProxy) {
        // The local Antigravity proxy exposes image output through its
        // OpenAI-compatible chat/completions endpoint, wrapped by gemini-gen.
        result = await generateWithGeminiProxy({ ...generationParams, requestedModel: explicit }, ctx, signal);
      } else {
        const settings = await hydrateProviderAuth(ctx, diskSettings);
        const requested = explicit
          ? ((explicit === "gemini" || explicit === "google") && !settings.providers?.gemini?.apiKey && settings.customProviders?.anti?.apiKey
            ? "anti/gemini-3.1-flash-image"
            : primary)
          : chooseAvailableAutoRoute(primary, settings);
        settings.defaultModel = requested || settings.defaultModel || "gemini-3.1-flash-image";
        result = await generateImage(generationParams, {
          cwd: ctx.cwd,
          settings,
          ...(signal ? { signal } : {}),
        });
      }
      const imageBlocks = await Promise.all(result.images.map(async (image: any) => ({
        type: "image" as const,
        data: (await readFile(image.path)).toString("base64"),
        mimeType: image.mimeType,
      })));
      return {
        content: [
          { type: "text" as const, text: formatToolResultText(result) },
          ...imageBlocks,
        ],
        details: { ...result, automatic: !explicit, activeProvider: ctx.model.provider },
      };
    },
  });
}
