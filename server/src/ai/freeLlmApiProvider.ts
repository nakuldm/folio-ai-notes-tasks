import type { AIStatusResponse } from '../../../shared/types.js';
import { normalizeAiBaseUrl } from './baseUrl.js';
import {
  type AICompletionOptions,
  type AIProvider,
  AIProviderError,
  stripReasoningTags,
} from './provider.js';

export interface FreeLlmApiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

export class FreeLlmApiProvider implements AIProvider {
  readonly name = 'FreeLLMAPI';
  readonly model: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(cfg: FreeLlmApiConfig) {
    this.apiKey = cfg.apiKey.trim();
    this.baseUrl = normalizeAiBaseUrl(cfg.baseUrl);
    this.model = cfg.model.trim();
    this.timeoutMs = cfg.timeoutMs ?? 30000;
  }

  isConfigured(): boolean {
    return (
      this.apiKey.length > 0 &&
      this.apiKey !== 'freellmapi-your-universal-key-here' &&
      !this.apiKey.includes('your-universal-key') &&
      !this.apiKey.includes('your-key')
    );
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new AIProviderError(
        'MISSING_API_KEY',
        'FREELLMAPI_API_KEY is not configured. Add your FreeLLMAPI universal key to .env and restart the server.',
        503
      );
    }
  }

  private buildHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };
  }

  private mapHttpError(status: number, bodyText: string): AIProviderError {
    let detail = bodyText.slice(0, 240);
    try {
      const parsed = JSON.parse(bodyText) as {
        detail?: string;
        message?: string;
        error?: { message?: string };
      };
      detail =
        parsed.error?.message || parsed.detail || parsed.message || detail;
    } catch {
      // keep raw snippet
    }

    if (status === 401 || status === 403) {
      return new AIProviderError(
        'INVALID_API_KEY',
        `FreeLLMAPI authentication failed (${status}). Check your FREELLMAPI_API_KEY. ${detail}`,
        401
      );
    }
    if (status === 429) {
      return new AIProviderError(
        'RATE_LIMITED',
        'FreeLLMAPI rate limit reached. Please wait a moment and try again.',
        429
      );
    }
    return new AIProviderError(
      'API_ERROR',
      `FreeLLMAPI request failed (${status}): ${detail}`,
      status >= 500 ? 502 : status
    );
  }

  async complete(options: AICompletionOptions): Promise<string> {
    this.assertConfigured();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const payload: Record<string, unknown> = {
        model: this.model,
        messages: options.messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 512,
        stream: false,
      };

      if (options.responseFormatJson) {
        payload.response_format = { type: 'json_object' };
      }

      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, text);
      }

      const data = (await response.json()) as OpenAIChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'FreeLLMAPI returned an empty or malformed completion.',
          502
        );
      }

      return stripReasoningTags(content);
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const message =
        err instanceof Error ? err.message : 'Unknown network error';
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Could not reach FreeLLMAPI at ${this.baseUrl}: ${message}`,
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

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(),
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          model: this.model,
          messages: options.messages,
          temperature: options.temperature ?? 0.35,
          max_tokens: options.maxTokens ?? 1500,
          stream: true,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, text);
      }

      if (!response.body) {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'FreeLLMAPI did not return a readable stream.',
          502
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let insideThink = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = parsed.choices?.[0]?.delta?.content ?? '';
            if (!delta) continue;

            if (delta.includes('<think>')) {
              insideThink = true;
              const before = delta.split('<think>')[0];
              if (before) yield before;
              if (delta.includes('</think>')) {
                insideThink = false;
                const after = delta.split('</think>').slice(1).join('');
                if (after) yield after;
              }
              continue;
            }
            if (insideThink) {
              if (delta.includes('</think>')) {
                insideThink = false;
                const after = delta.split('</think>').slice(1).join('');
                if (after) yield after;
              }
              continue;
            }

            yield delta;
          } catch {
            // Skip malformed SSE keep-alive chunks
          }
        }
      }
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const message =
        err instanceof Error ? err.message : 'Unknown streaming error';
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Streaming failed against FreeLLMAPI: ${message}`,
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
          'FREELLMAPI_API_KEY is missing or still set to the placeholder value.',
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
    } catch (err) {
      return {
        ...base,
        connected: false,
        error: err instanceof Error ? err.message : 'Connection check failed.',
        latencyMs: Date.now() - started,
      };
    }
  }
}
