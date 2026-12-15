import type { AIStatusResponse } from '../../../shared/types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AICompletionOptions {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormatJson?: boolean;
  signal?: AbortSignal;
}

export type AIErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'API_ERROR'
  | 'INVALID_RESPONSE'
  | 'TRUNCATED_RESPONSE';

export class AIProviderError extends Error {
  constructor(
    public readonly code: AIErrorCode,
    message: string,
    public readonly statusCode: number = 502
  ) {
    super(message);
    this.name = 'AIProviderError';
  }
}

export function truncatedResponseError(): AIProviderError {
  return new AIProviderError(
    'TRUNCATED_RESPONSE',
    'AI provider response was truncated because it reached the output token limit. Please try again.',
    502
  );
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  readonly baseUrl: string;
  isConfigured(): boolean;
  complete(options: AICompletionOptions): Promise<string>;
  stream(options: AICompletionOptions): AsyncGenerator<string, void, unknown>;
  checkStatus(): Promise<AIStatusResponse>;
}

/**
 * Strips any <think>...</think> reasoning blocks that reasoning-capable
 * models may prepend to their response.
 */
export function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Safely extracts a JSON object string from an LLM response that may include
 * markdown code fences or surrounding whitespace.
 */
export function extractJsonObject(raw: string): string {
  const cleaned = stripReasoningTags(raw);
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}
