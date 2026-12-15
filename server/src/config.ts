import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeAiBaseUrl } from './ai/baseUrl.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Search candidate project root directories for .env (handles both tsx dev and compiled dist/)
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(__dirname, '..', '..', '.env'),
  path.resolve(__dirname, '..', '..', '..', '..', '.env'),
];

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

export const AI_PROVIDER_KINDS = [
  'openai-compatible',
  'anthropic',
  'gemini',
] as const;

export type AIProviderKind = (typeof AI_PROVIDER_KINDS)[number];

export interface AIConfig {
  provider: AIProviderKind;
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface ProviderAliases {
  apiKey: readonly string[];
  baseUrl: readonly string[];
  model: readonly string[];
}

const PROVIDER_ALIASES: Record<AIProviderKind, ProviderAliases> = {
  'openai-compatible': {
    apiKey: [
      'OPENAI_API_KEY',
      'FREELLMAPI_API_KEY',
      'FREELLMAPI_UNIVERSAL_KEY',
    ],
    baseUrl: ['OPENAI_BASE_URL', 'FREELLMAPI_BASE_URL'],
    model: ['OPENAI_MODEL', 'FREELLMAPI_MODEL'],
  },
  anthropic: {
    apiKey: ['ANTHROPIC_API_KEY'],
    baseUrl: ['ANTHROPIC_BASE_URL'],
    model: ['ANTHROPIC_MODEL'],
  },
  gemini: {
    apiKey: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    baseUrl: ['GEMINI_BASE_URL', 'GOOGLE_GENERATIVE_AI_BASE_URL'],
    model: ['GEMINI_MODEL', 'GOOGLE_GENERATIVE_AI_MODEL'],
  },
};

const PROVIDER_DEFAULTS: Record<
  AIProviderKind,
  { baseUrl: string; model: string }
> = {
  'openai-compatible': {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-haiku-5-5',
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-3.8-flash',
  },
};

function readNonBlank(
  env: NodeJS.ProcessEnv,
  name: string
): string | undefined {
  const value = env[name];
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function firstNonBlank(
  env: NodeJS.ProcessEnv,
  names: readonly string[]
): string | undefined {
  for (const name of names) {
    const value = readNonBlank(env, name);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function hasAnyAlias(
  env: NodeJS.ProcessEnv,
  names: readonly string[]
): boolean {
  return firstNonBlank(env, names) !== undefined;
}

function parseAIProvider(value: string): AIProviderKind {
  const normalized = value.trim().toLowerCase();
  if (
    normalized === 'openai-compatible' ||
    normalized === 'anthropic' ||
    normalized === 'gemini'
  ) {
    return normalized;
  }

  throw new Error(
    `AI_PROVIDER must be one of: ${AI_PROVIDER_KINDS.join(', ')}.`
  );
}

function inferAIProvider(env: NodeJS.ProcessEnv): AIProviderKind {
  const anthropicAliases = [
    ...PROVIDER_ALIASES.anthropic.apiKey,
    ...PROVIDER_ALIASES.anthropic.baseUrl,
    ...PROVIDER_ALIASES.anthropic.model,
  ];
  const geminiAliases = [
    ...PROVIDER_ALIASES.gemini.apiKey,
    ...PROVIDER_ALIASES.gemini.baseUrl,
    ...PROVIDER_ALIASES.gemini.model,
  ];
  const openAIAliases = [
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'OPENAI_MODEL',
  ];
  const legacyFreeLlmApiAliases = [
    'FREELLMAPI_API_KEY',
    'FREELLMAPI_UNIVERSAL_KEY',
    'FREELLMAPI_BASE_URL',
    'FREELLMAPI_MODEL',
  ];

  if (hasAnyAlias(env, anthropicAliases)) {
    return 'anthropic';
  }
  if (hasAnyAlias(env, geminiAliases)) {
    return 'gemini';
  }
  if (hasAnyAlias(env, openAIAliases)) {
    return 'openai-compatible';
  }
  if (hasAnyAlias(env, legacyFreeLlmApiAliases)) {
    return 'openai-compatible';
  }

  return 'openai-compatible';
}

/**
 * Decodes a canonical AI_API_KEY_BASE64 value without modifying the decoded
 * UTF-8 text. Whitespace in the encoded representation is ignored.
 */
export function decodeAIApiKeyBase64(encodedValue: string): string {
  const encoded = encodedValue.trim().replace(/\s+/g, '');
  if (!encoded) {
    return '';
  }

  const hasValidPadding =
    !encoded.includes('=') || encoded.length % 4 === 0;
  if (
    encoded.length % 4 === 1 ||
    !hasValidPadding ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  ) {
    throw new Error('AI_API_KEY_BASE64 must be valid base64.');
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.from(encoded, 'base64')
    );
  } catch {
    throw new Error('AI_API_KEY_BASE64 must decode to valid UTF-8.');
  }
}

function resolveAIApiKey(
  env: NodeJS.ProcessEnv,
  provider: AIProviderKind
): string {
  const encodedKey = readNonBlank(env, 'AI_API_KEY_BASE64');
  if (encodedKey !== undefined) {
    const decodedKey = decodeAIApiKeyBase64(encodedKey);
    if (decodedKey.trim().length > 0) {
      return decodedKey;
    }
  }

  const canonicalKey = readNonBlank(env, 'AI_API_KEY');
  if (canonicalKey !== undefined) {
    return canonicalKey;
  }

  return firstNonBlank(env, PROVIDER_ALIASES[provider].apiKey) ?? '';
}

/**
 * Resolves provider-neutral AI configuration from an environment object.
 * This function does not read or mutate global process state.
 */
export function resolveAIConfig(env: NodeJS.ProcessEnv): AIConfig {
  const explicitProvider = readNonBlank(env, 'AI_PROVIDER');
  const provider = explicitProvider
    ? parseAIProvider(explicitProvider)
    : inferAIProvider(env);

  const rawBaseUrl =
    firstNonBlank(env, [
      'AI_BASE_URL',
      ...PROVIDER_ALIASES[provider].baseUrl,
    ]) ?? PROVIDER_DEFAULTS[provider].baseUrl;
  const model =
    firstNonBlank(env, ['AI_MODEL', ...PROVIDER_ALIASES[provider].model]) ??
    PROVIDER_DEFAULTS[provider].model;

  return {
    provider,
    apiKey: resolveAIApiKey(env, provider),
    baseUrl: normalizeAiBaseUrl(rawBaseUrl),
    model,
  };
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databasePath: string;
  aiProvider: AIProviderKind;
  aiApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
}

export function loadConfig(): AppConfig {
  const rawDbPath = process.env.DATABASE_PATH || './data/folio.db';
  const resolvedDbPath =
    rawDbPath === ':memory:'
      ? ':memory:'
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(process.cwd(), rawDbPath);
  const ai = resolveAIConfig(process.env);

  return {
    port: Number(process.env.PORT || 3002),
    nodeEnv: process.env.NODE_ENV || 'development',
    databasePath: resolvedDbPath,
    aiProvider: ai.provider,
    aiApiKey: ai.apiKey,
    aiBaseUrl: ai.baseUrl,
    aiModel: ai.model,
  };
}

export const config = loadConfig();
