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
} from './provider.js';

export interface GeminiProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

interface GeminiPart {
  text: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiGenerationConfig {
  temperature: number;
  maxOutputTokens: number;
  responseMimeType?: 'application/json';
}

interface GeminiPayload {
  contents: GeminiContent[];
  generationConfig: GeminiGenerationConfig;
  systemInstruction?: {
    parts: GeminiPart[];
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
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

export class GeminiProvider implements AIProvider {
  readonly name = 'Google Gemini';
  readonly model: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: GeminiProviderConfig) {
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
      'x-goog-api-key': this.apiKey,
      ...(includeStreamAccept ? { Accept: 'text/event-stream' } : {}),
    };
  }

  private buildPayload(options: AICompletionOptions, stream: boolean): GeminiPayload {
    const systemText = options.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const contents: GeminiContent[] = options.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      }));
    const generationConfig: GeminiGenerationConfig = {
      temperature: options.temperature ?? (stream ? 0.35 : 0.2),
      maxOutputTokens: options.maxTokens ?? (stream ? 1500 : 512),
    };

    if (options.responseFormatJson) {
      generationConfig.responseMimeType = 'application/json';
    }

    const payload: GeminiPayload = {
      contents,
      generationConfig,
    };
    if (systemText) {
      payload.systemInstruction = { parts: [{ text: systemText }] };
    }

    return payload;
  }

  private modelPath(): string {
    const model = this.model.replace(/^models\//, '');
    return encodeURIComponent(model);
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

  private extractText(data: GeminiResponse): string {
    return (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('');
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
      const response = await fetch(
        `${this.baseUrl}/models/${this.modelPath()}:generateContent`,
        {
          method: 'POST',
          headers: this.buildHeaders(),
          body: JSON.stringify(this.buildPayload(options, false)),
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, bodyText);
      }

      let data: GeminiResponse;
      try {
        data = (await response.json()) as GeminiResponse;
      } catch {
        throw new AIProviderError(
          'INVALID_RESPONSE',
          'AI provider returned malformed JSON.',
          502
        );
      }

      const content = this.extractText(data);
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
      const response = await fetch(
        `${this.baseUrl}/models/${this.modelPath()}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: this.buildHeaders(true),
          body: JSON.stringify(this.buildPayload(options, true)),
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw this.mapHttpError(response.status, bodyText);
      }

      for await (const eventData of readSseData(response)) {
        try {
          const parsed = JSON.parse(eventData) as GeminiResponse;
          const text = this.extractText(parsed);
          if (text) {
            yield text;
          }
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
