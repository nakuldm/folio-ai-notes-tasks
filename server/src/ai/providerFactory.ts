import { AnthropicProvider } from './anthropicProvider.js';
import { GeminiProvider } from './geminiProvider.js';
import { OpenAiCompatibleProvider } from './openAiCompatibleProvider.js';
import type { AIProvider } from './provider.js';

export type AIProviderKind =
  | 'openai-compatible'
  | 'anthropic'
  | 'gemini';

export type AIProviderType = AIProviderKind;

export interface AIProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

export interface AIProviderFactoryConfig extends AIProviderConfig {
  provider: AIProviderKind;
}

export function createAIProvider(config: AIProviderFactoryConfig): AIProvider;
export function createAIProvider(
  provider: AIProviderKind,
  config: AIProviderConfig
): AIProvider;
export function createAIProvider(
  providerOrConfig: AIProviderKind | AIProviderFactoryConfig,
  config?: AIProviderConfig
): AIProvider {
  const selectedProvider =
    typeof providerOrConfig === 'string' ? providerOrConfig : providerOrConfig.provider;
  const selectedConfig =
    typeof providerOrConfig === 'string' ? config : providerOrConfig;

  if (!selectedConfig) {
    throw new Error('AI provider configuration is required.');
  }

  switch (selectedProvider) {
    case 'openai-compatible':
      return new OpenAiCompatibleProvider(selectedConfig);
    case 'anthropic':
      return new AnthropicProvider(selectedConfig);
    case 'gemini':
      return new GeminiProvider(selectedConfig);
    default:
      throw new Error('Unsupported AI provider.');
  }
}

export { AnthropicProvider, GeminiProvider, OpenAiCompatibleProvider };
