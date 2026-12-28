import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILT_IN_MODELS, DEFAULT_API_STYLE, DEFAULT_BASE_URL, ENV_VARS, PROVIDER_DISPLAY_NAME } from './models.js';

const SETTINGS_KEY = 'image-gen';
const MODULE_CONFIG_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'config.json');

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch { return {}; }
}

function merge(a, b) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return b;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) out[key] = key in out ? merge(out[key], value) : value;
  return out;
}

/** Load Pi settings plus machine-local config kept outside the publishable repository. */
export function loadImageGenSettings(cwd, includeProject = true, configPath = MODULE_CONFIG_PATH) {
  const globalPath = join(process.env.PI_CODING_AGENT_DIR || process.env.PI_AGENT_HOME || join(homedir(), '.pi', 'agent'), 'settings.json');
  const agentPath = process.env.PI_AGENT_HOME ? join(process.env.PI_AGENT_HOME, 'settings.json') : undefined;
  const projectPath = resolve(cwd, '.pi', 'settings.json');
  let settings = readJson(globalPath)?.[SETTINGS_KEY] ?? {};
  if (agentPath && agentPath !== globalPath) settings = merge(settings, readJson(agentPath)?.[SETTINGS_KEY] ?? {});
  settings = merge(settings, readJson(configPath));
  if (includeProject) settings = merge(settings, readJson(projectPath)?.[SETTINGS_KEY] ?? {});
  return settings;
}

function resolveString(value) {
  if (!value) return undefined;
  const replaced = value.replace(/\$\{([^}]+)\}|\$([A-Z_][A-Z0-9_]*)/g, (_match, braced, bare) => {
    const name = braced ?? bare;
    if (!name) return '';
    const [varName, ...rest] = name.split(':-');
    const fallback = rest.join(':-');
    const env = process.env[varName];
    return env !== undefined && env !== '' ? env : fallback;
  });
  return replaced.length > 0 ? replaced : undefined;
}

function buildBuiltInProvider(id, settings) {
  const override = settings.providers?.[id] ?? {};
  const apiKey = resolveString(override.apiKey) ?? process.env[ENV_VARS[id]];
  const provider = {
    id, api: DEFAULT_API_STYLE[id],
    baseUrl: resolveString(override.baseUrl) ?? DEFAULT_BASE_URL[id],
    name: PROVIDER_DISPLAY_NAME[id], builtIn: true,
  };
  if (apiKey) provider.apiKey = apiKey;
  if (override.headers) provider.headers = override.headers;
  return provider;
}

function buildCustomProvider(name, raw) {
  if (!raw.api) return null;
  const baseUrl = resolveString(raw.baseUrl) ?? DEFAULT_BASE_URL[raw.api];
  if (!baseUrl) return null;
  const provider = { id: name, api: raw.api, baseUrl, name: raw.name ?? name, builtIn: false };
  const apiKey = resolveString(raw.apiKey);
  if (apiKey) provider.apiKey = apiKey;
  if (raw.headers) provider.headers = raw.headers;
  return provider;
}

function customModels(raw) {
  return (raw.models ?? []).flatMap((entry) => {
    if (typeof entry === 'string') return [{ id: entry, alias: entry }];
    if (!entry?.id) return [];
    return [{ id: entry.id, alias: entry.alias ?? entry.id }];
  });
}

export function resolveModel(modelOrAlias, settings) {
  const requested = modelOrAlias.trim();
  if (!requested) return { error: 'Image model id is empty.' };
  for (const [name, raw] of Object.entries(settings.customProviders ?? {})) {
    const provider = buildCustomProvider(name, raw);
    if (!provider) continue;
    for (const model of customModels(raw)) {
      if (model.alias === requested || model.id === requested) return { provider, remoteId: model.id, requestedId: requested };
    }
  }
  const builtIn = BUILT_IN_MODELS.find((m) => m.id === requested || m.aliases?.includes(requested));
  if (builtIn) {
    const provider = buildBuiltInProvider(builtIn.provider, settings);
    if (provider.apiKey) return { provider, remoteId: builtIn.remoteId ?? builtIn.id, requestedId: requested };
  }
  const slash = requested.indexOf('/');
  if (slash > 0) {
    const providerKey = requested.slice(0, slash);
    const remoteId = requested.slice(slash + 1);
    if (['openai', 'gemini', 'dashscope', 'openrouter', 'ark'].includes(providerKey)) {
      return { provider: buildBuiltInProvider(providerKey, settings), remoteId, requestedId: requested };
    }
    const raw = settings.customProviders?.[providerKey];
    const provider = raw && buildCustomProvider(providerKey, raw);
    if (provider) return { provider, remoteId, requestedId: requested };
  }
  for (const [name, raw] of Object.entries(settings.customProviders ?? {})) {
    if (raw.models?.length) continue;
    const provider = buildCustomProvider(name, raw);
    if (provider) return { provider, remoteId: requested, requestedId: requested };
  }
  return { error: `Unknown or unauthenticated image model "${requested}".` };
}

export function listKnownModelIds() {
  return BUILT_IN_MODELS.flatMap((m) => [m.id, ...(m.aliases ?? [])]);
}
