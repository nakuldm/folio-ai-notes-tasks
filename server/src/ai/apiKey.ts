import { AIProviderError } from './provider.js';

/**
 * Placeholder values are rejected only when the complete value matches.
 * Substrings and prefixes are deliberately not inspected so real keys that
 * happen to contain words such as "placeholder" remain valid.
 */
export const PLACEHOLDER_API_KEYS = [
  'your-api-key-here',
  'your-universal-key-here',
  'freellmapi-your-universal-key-here',
] as const;

const placeholderApiKeys = new Set<string>(PLACEHOLDER_API_KEYS);

export function normalizeApiKey(apiKey: string): string {
  return apiKey.trim();
}

export function isPlaceholderApiKey(apiKey: string): boolean {
  return placeholderApiKeys.has(normalizeApiKey(apiKey).toLowerCase());
}

export function isApiKeyConfigured(apiKey: string): boolean {
  const normalized = normalizeApiKey(apiKey);
  return (
    normalized.length > 0 &&
    !placeholderApiKeys.has(normalized.toLowerCase())
  );
}

export function isValidApiKey(apiKey: string): boolean {
  return isApiKeyConfigured(apiKey);
}

export function assertApiKeyConfigured(apiKey: string): string {
  const normalized = normalizeApiKey(apiKey);
  if (!isApiKeyConfigured(normalized)) {
    throw new AIProviderError(
      'MISSING_API_KEY',
      'AI_API_KEY is not configured. Set AI_API_KEY or a supported provider alias, then restart the server.',
      503
    );
  }
  return normalized;
}

/** Removes a key from provider-controlled error text before it reaches a client. */
export function redactApiKey(value: string, apiKey: string): string {
  const normalized = normalizeApiKey(apiKey);
  return normalized ? value.split(normalized).join('[redacted]') : value;
}
