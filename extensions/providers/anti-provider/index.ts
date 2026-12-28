import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ExtensionAPI,
  ProviderModelConfig,
} from "@earendil-works/pi-coding-agent";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(MODULE_DIR, "config.json");
const RESOURCES_PATH = join(homedir(), ".agents", "resources.json");
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

type AntiConfig = {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
};

type AntiConfigFile = Partial<AntiConfig> & { resourceRef?: string };

type ModelsResponse = {
  data?: Array<{ id?: unknown }>;
};

function resolveEnv(value: string): string {
  return value.replace(/\$\{?([A-Z_][A-Z0-9_]*)\}?/g, (_match, name) => process.env[name] ?? "");
}

function readPath(root: any, dotted: string): any {
  return dotted.split(".").reduce((value, key) => value?.[key], root);
}

async function readAntiConfig(): Promise<AntiConfig> {
  let file: AntiConfigFile = { resourceRef: "llm.antigravity2api.local" };
  try {
    file = JSON.parse(await readFile(CONFIG_PATH, "utf8")) as AntiConfigFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  let resource: any = {};
  if (file.resourceRef) {
    try {
      resource = readPath(JSON.parse(await readFile(RESOURCES_PATH, "utf8")), file.resourceRef) ?? {};
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const rawBase = process.env.ANTI_BASE_URL ?? file.baseUrl ?? resource.base_url ?? resource.baseUrl;
  const baseUrl = rawBase ? resolveEnv(String(rawBase)) : undefined;
  const rawKey = process.env.ANTI_API_KEY ?? file.apiKey ?? resource.api_key ?? resource.apiKey;
  const apiKey = rawKey ? resolveEnv(String(rawKey)) : undefined;
  const defaultModel = process.env.ANTI_DEFAULT_MODEL ?? file.defaultModel ?? resource.default_model ?? "gemini-3.1-flash-image";
  if (!baseUrl || !apiKey) {
    throw new Error(`Anti is not configured. Copy config.example.json to ${CONFIG_PATH}, reference ${RESOURCES_PATH}, or set ANTI_BASE_URL and ANTI_API_KEY.`);
  }
  return { baseUrl: String(baseUrl).replace(/\/v1\/?$/, ""), apiKey, defaultModel: String(defaultModel) };
}

function displayName(id: string): string {
  return `Anti ${id
    .split("-")
    .map((part) =>
      /^(?:gpt|oss|ui|[0-9]+[kp]?)$/i.test(part)
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ")}`;
}

function supportsImages(id: string): boolean {
  return /^(?:gemini|claude)-/i.test(id) || /image/i.test(id);
}

function supportsReasoning(id: string): boolean {
  if (/image/i.test(id)) return false;
  return /^(?:gemini|claude)-|thinking|agent|(?:extra-)?low|medium|high/i.test(id);
}

function contextWindow(id: string): number {
  return /^(?:gemini|claude)-/i.test(id) ? 1_000_000 : 128_000;
}

function maxTokens(id: string): number {
  return /^(?:gemini|claude)-/i.test(id) ? 65_536 : 16_384;
}

function toModel(id: string): ProviderModelConfig {
  return {
    id,
    name: displayName(id),
    reasoning: supportsReasoning(id),
    input: supportsImages(id) ? ["text", "image"] : ["text"],
    cost: ZERO_COST,
    contextWindow: contextWindow(id),
    maxTokens: maxTokens(id),
  };
}

async function discoverModels(
  config: AntiConfig,
  accept: (id: string) => boolean,
  signal?: AbortSignal,
): Promise<ProviderModelConfig[]> {
  const response = await fetch(`${config.baseUrl}/v1/models`, {
    headers: { Authorization: `Bearer ${config.apiKey}` },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Anti model discovery failed: HTTP ${response.status}`);
  }

  const payload = (await response.json()) as ModelsResponse;
  const ids = [
    ...new Set(
      (payload.data ?? [])
        .map((model) => model.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
        .filter(accept),
    ),
  ].sort();

  if (ids.length === 0) {
    throw new Error("Anti model discovery returned no models");
  }

  return ids.map(toModel);
}

export default async function antiProvider(pi: ExtensionAPI) {
  return registerAntiProvider(pi, await readAntiConfig());
}

/** A managed host may supply its own private configuration and model policy. */
export async function registerAntiProvider(pi: ExtensionAPI, config: AntiConfig, accept = (_id: string) => true) {
  let models: ProviderModelConfig[];

  try {
    models = await discoverModels(config, accept);
  } catch (error) {
    console.warn(
      `[anti-provider] ${error instanceof Error ? error.message : String(error)}; using fallback model`,
    );
    models = [toModel(config.defaultModel)];
  }

  pi.registerProvider("anti", {
    name: "Anti",
    baseUrl: config.baseUrl,
    api: "anthropic-messages",
    apiKey: config.apiKey,
    models,
    refreshModels: ({ signal }) => discoverModels(config, accept, signal),
  });
}
