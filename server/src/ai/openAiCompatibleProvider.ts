import type { AIStatusResponse } from '../../../shared/types.js';
import {
  assertApiKeyConfigured,
  isApiKeyConfigured,
  normalizeApiKey,
  redactApiKey,
} from './apiKey.js';
import { normalizeAiBaseUrl } from './baseUrl.js';
import {
  type AICompletionOptions,
  type AIProvider,
  AIProviderError,
  stripReasoningTags,
} from './provider.js';

export interface OpenAiCompatibleProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

export type OpenAICompatibleProviderConfig = OpenAiCompatibleProviderConfig;

interface ChatCompletionPayload {
  model: string;
  messages: AICompletionOptions['messages'];
  temperature: number;
  max_tokens: number;
  stream: boolean;
  response_format?: {
    type: 'json_object';
  };
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

interface ChatCompletionStreamEvent {
  choices?: Array<{
    delta?: {
      content?: string | null;
    };
  }>;
}

interface ReasoningFilterState {
  insideThink: boolean;
  pending: string;
}

function partialTagSuffixLength(text: string, tag: string): number {
  const maxLength = Math.min(text.length, tag.length - 1);
  for (let length = maxLength; length > 0; length -= 1) {
    if (tag.startsWith(text.slice(-length))) {
      return length;
    }
  }
  return 0;
}

/** Removes reasoning blocks even when an opening or closing tag spans chunks. */
function* filterReasoningChunk(
  state: ReasoningFilterState,
  chunk: string
): Generator<string> {
  let text = state.pending + chunk;
  state.pending = '';

  while (true) {
    if (state.insideThink) {
      const closeIndex = text.indexOf('</think>');
      if (closeIndex === -1) {
        const pendingLength = partialTagSuffixLength(text, '</think>');
        state.pending = text.slice(text.length - pendingLength);
        return;
      }

      state.insideThink = false;
      text = text.slice(closeIndex + '</think>'.length);
      continue;
    }

    const openIndex = text.indexOf('<think>');
    if (openIndex === -1) {
      const pendingLength = partialTagSuffixLength(text, '<think>');
      state.pending = text.slice(text.length - pendingLength);
      const visible = text.slice(0, text.length - pendingLength);
      if (visible) {
        yield visible;
      }
      return;
    }

    if (openIndex > 0) {
      yield text.slice(0, openIndex);
    }
    text = text.slice(openIndex + '<think>'.length);
    state.insideThink = true;
  }
}

async function* readSseData(response: Response): AsyncGenerator<string> {
  if (!response.body) {
    throw new AIProviderError(
      'INVALID_RESPONSE',
      'AI provider did not return a readable stream.',
      502
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice('data:'.length).trim();
        if (payload) {
          yield payload;
        }
      }
    }

    const finalLine = buffer.trim();
    if (finalLine.startsWith('data:')) {
      const payload = finalLine.slice('data:'.length).trim();
      if (payload) {
        yield payload;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export class OpenAiCompatibleProvider implements AIProvider {
  readonly name = 'OpenAI-compatible';
  readonly model: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: OpenAiCompatibleProviderConfig) {
    this.apiKey = normalizeApiKey(config.apiKey);
    this.baseUrl = normalizeAiBaseUrl(config.baseUrl);
    this.model = config.model.trim();
    this.timeoutMs = config.timeoutMs ?? 30000;
  }

  isConfigured(): boolean {
    return isApiKeyConfigured(this.apiKey);
  }

  private assertConfigured(): void {
    assertApiKeyConfigured(this.apiKey);
  }

  private buildHeaders(includeStreamAccept = false): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
      ...(includeStreamAccept ? { Accept: 'text/event-stream' } : {}),
    };
  }

  private buildPayload(
    options: AICompletionOptions,
    stream: boolean
  ): ChatCompletionPayload {
    const payload: ChatCompletionPayload = {
      model: this.model,
      messages: options.messages,
      temperature: options.temperature ?? (stream ? 0.35 : 0.2),
      max_tokens: options.maxTokens ?? (stream ? 1500 : 512),
      stream,
    };

    if (options.responseFormatJson && !stream) {
      payload.response_format = { type: 'json_object' };
    }

    return payload;
  }

  private mapHttpError(status: number, bodyText: string): AIProviderError {
    if (status === 401 || status === 403) {
      return new AIProviderError(
        'INVALID_API_KEY',
        `AI provider authentication failed (${status}). Check the configured API key.`,
        401
      );
    }

    if (status === 429) {
      return new AIProviderError(
        'RATE_LIMITED',
        'AI provider rate limit reached. Please wait a moment and try again.',
        429
      );
    }

    let detail = bodyText.slice(0, 240).trim();
    try {
      const parsed = JSON.parse(bodyText) as {
        detail?: string;
        message?: string;
        error?: { message?: string };
      };
      detail = parsed.error?.message || parsed.detail || parsed.message || detail;
    } catch {
      // Keep the bounded plain-text response detail.
    }

    detail = redactApiKey(detail, this.apiKey);
    return new AIProviderError(
      'API_ERROR',
      `AI provider request failed (${status})${detail ? `: ${detail}` : '.'}`,
      status >= 500 ? 502 : status
    );
  }

  private explicitlyRejectsResponseFormat(status: number, bodyText: string): boolean {
    if (status !== 400 && status !== 422) {
      return false;
    }

    const normalized = bodyText.toLowerCase();
    return normalized.includes('response_format') || normalized.includes('response format');
  }

  private async post(
    payload: ChatCompletionPayload,
    signal: AbortSignal
  ): Promise<{ response: Response; errorText: string }> {
    let response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.buildHeaders(payload.stream),
      body: JSON.stringify(payload),
      signal,
    });

    if (response.ok) {
      return { response, errorText: '' };
    }

    let errorText = await response.text().catch(() => '');
    if (
      payload.response_format &&
      this.explicitlyRejectsResponseFormat(response.status, errorText)
    ) {
      const retryPayload: ChatCompletionPayload = { ...payload };
      delete retryPayload.response_format;
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.buildHeaders(payload.stream),
        body: JSON.stringify(retryPayload),
        signal,
      });
      errorText = response.ok ? '' : await response.text().catch(() => '');
    }

    return { response, errorText };
  }

  async complete(options: AICompletionOptions): Promise<string> {
    this.assertConfigured();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    if (options.signal?.aborted) {
      controller.abort();
    }

    try {
      const payload = this.buildPayload(options, false);
      const { response, errorText } = await this.post(payload, controller.signal);

      if (!response.ok) {
        throw this.mapHttpError(response.status, errorText);
      }

      let data: ChatCompletionResponse;
      try {
        data = (await response.json()) as ChatCompletionResponse;
      } catch {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'AI provider returned malformed JSON.',
          502
        );
      }

      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'AI provider returned an empty or malformed completion.',
          502
        );
      }

      return stripReasoningTags(content);
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Unknown network error';
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Could not reach the AI provider: ${message}`,
        502
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async *stream(
    options: AICompletionOptions
  ): AsyncGenerator<string, void, unknown> {
    this.assertConfigured();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs * 2);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    if (options.signal?.aborted) {
      controller.abort();
    }

    try {
      const payload = this.buildPayload(options, true);
      const { response, errorText } = await this.post(payload, controller.signal);

      if (!response.ok) {
        throw this.mapHttpError(response.status, errorText);
      }

      const reasoningState: ReasoningFilterState = {
        insideThink: false,
        pending: '',
      };

      for await (const eventData of readSseData(response)) {
        if (eventData === '[DONE]') {
          continue;
        }

        try {
          const parsed = JSON.parse(eventData) as ChatCompletionStreamEvent;
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta !== 'string' || !delta) {
            continue;
          }
          yield* filterReasoningChunk(reasoningState, delta);
        } catch {
          // Ignore malformed SSE keep-alive chunks.
        }
      }
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Unknown streaming error';
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Could not reach the AI provider: ${message}`,
        502
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async checkStatus(): Promise<AIStatusResponse> {
    const base: AIStatusResponse = {
      configured: this.isConfigured(),
      connected: false,
      provider: this.name,
      model: this.model,
      baseUrl: this.baseUrl,
    };

    if (!base.configured) {
      return {
        ...base,
        error:
          'AI_API_KEY is not configured. Set AI_API_KEY or a supported provider alias, then restart the server.',
      };
    }

    const started = Date.now();
    try {
      await this.complete({
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        maxTokens: 8,
        temperature: 0,
      });
      return {
        ...base,
        connected: true,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      return {
        ...base,
        connected: false,
        error: error instanceof Error ? error.message : 'Connection check failed.',
        latencyMs: Date.now() - started,
      };
    }
  }
}

export type OpenAICompatibleProvider = OpenAiCompatibleProvider;
export const OpenAICompatibleProvider = OpenAiCompatibleProvider;
