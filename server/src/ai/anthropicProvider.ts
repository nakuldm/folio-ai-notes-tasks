import type { AIStatusResponse } from '../../../shared/types.js';
import {
  assertApiKeyConfigured,
  isApiKeyConfigured,
  normalizeApiKey,
  safeProviderErrorDetail,
} from './apiKey.js';
import { normalizeAiBaseUrl } from './baseUrl.js';
import {
  type AICompletionOptions,
  type AIProvider,
  AIProviderError,
  truncatedResponseError,
} from './provider.js';
import { readSseEvents } from './sse.js';

export interface AnthropicProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AnthropicPayload {
  model: string;
  max_tokens: number;
  messages: AnthropicMessage[];
  stream: boolean;
  system?: string;
  thinking?: {
    type: 'disabled';
  };
  output_config?: {
    effort: 'low';
  };
}

interface AnthropicResponse {
  error?: unknown;
  stop_reason?: string | null;
  content?: Array<{
    type?: string;
    text?: string;
  }>;
}

interface AnthropicStreamEvent {
  type?: string;
  error?: unknown;
  message?: {
    stop_reason?: string | null;
  };
  delta?: {
    type?: string;
    text?: string;
    stop_reason?: string | null;
  };
}

export class AnthropicProvider implements AIProvider {
  readonly name = 'Anthropic';
  readonly model: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: AnthropicProviderConfig) {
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
      'x-api-key': this.apiKey,
      'anthropic-version': '2026-10-21',
      ...(includeStreamAccept ? { Accept: 'text/event-stream' } : {}),
    };
  }

  private buildPayload(
    options: AICompletionOptions,
    stream: boolean
  ): AnthropicPayload {
    const systemText = options.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const messages: AnthropicMessage[] = options.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.content,
      }));

    const payload: AnthropicPayload = {
      model: this.model,
      max_tokens: options.maxTokens ?? (stream ? 4096 : 2048),
      messages,
      stream,
    };

    if (systemText) {
      payload.system = systemText;
    }

    // Claude Haiku 5.5 supports disabling adaptive thinking at low effort.
    // Keep these controls model-specific so custom Anthropic models that do
    // not accept them can still be used.
    if (this.model.toLowerCase().startsWith('claude-haiku-5-5')) {
      payload.thinking = { type: 'disabled' };
      payload.output_config = { effort: 'low' };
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

    let detail = '';
    try {
      const parsed = JSON.parse(bodyText) as unknown;
      detail = safeProviderErrorDetail(parsed, this.apiKey);
    } catch {
      detail = safeProviderErrorDetail(bodyText, this.apiKey);
    }
    return new AIProviderError(
      'API_ERROR',
      `AI provider request failed (${status})${detail ? `: ${detail}` : '.'}`,
      status >= 500 ? 502 : status
    );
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
      const response = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(this.buildPayload(options, false)),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, bodyText);
      }

      let data: AnthropicResponse;
      try {
        data = (await response.json()) as AnthropicResponse;
      } catch {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'AI provider returned malformed JSON.',
          502
        );
      }

      if (data.error !== undefined) {
        const detail = safeProviderErrorDetail(data.error, this.apiKey);
        throw new AIProviderError(
          'API_ERROR',
          `AI provider request failed${detail ? `: ${detail}` : '.'}`,
          502
        );
      }

      if (data.stop_reason === 'max_tokens') {
        throw truncatedResponseError();
      }

      const content = (data.content ?? [])
        .map((block) => (typeof block.text === 'string' ? block.text : ''))
        .join('');
      if (!content) {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'AI provider returned an empty or malformed completion.',
          502
        );
      }

      return content;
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
      const response = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: this.buildHeaders(true),
        body: JSON.stringify(this.buildPayload(options, true)),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, bodyText);
      }

      for await (const event of readSseEvents(response)) {
        if (event.event === 'error') {
          const detail = safeProviderErrorDetail(event.data, this.apiKey);
          throw new AIProviderError(
            'API_ERROR',
            `AI provider stream failed${detail ? `: ${detail}` : '.'}`,
            502
          );
        }

        let parsed: AnthropicStreamEvent;
        try {
          parsed = JSON.parse(event.data) as AnthropicStreamEvent;
        } catch {
          // Ignore malformed SSE keep-alive chunks.
          continue;
        }

        if (parsed.type === 'error') {
          const detail = safeProviderErrorDetail(
            parsed.error ?? event.data,
            this.apiKey
          );
          throw new AIProviderError(
            'API_ERROR',
            `AI provider stream failed${detail ? `: ${detail}` : '.'}`,
            502
          );
        }

        if (
          parsed.delta?.stop_reason === 'max_tokens' ||
          parsed.message?.stop_reason === 'max_tokens'
        ) {
          throw truncatedResponseError();
        }

        if (parsed.type !== 'content_block_delta') {
          continue;
        }
        if (parsed.delta?.type !== 'text_delta') {
          continue;
        }
        if (typeof parsed.delta.text === 'string' && parsed.delta.text) {
          yield parsed.delta.text;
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
        maxTokens: 512,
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
