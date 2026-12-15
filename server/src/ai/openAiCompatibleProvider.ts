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
  stripReasoningTags,
  truncatedResponseError,
} from './provider.js';
import { readSseEvents } from './sse.js';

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
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  stream: boolean;
  response_format?: {
    type: 'json_object';
  };
}

interface ChatCompletionResponse {
  error?: unknown;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | null;
    };
  }>;
}

interface ChatCompletionStreamEvent {
  error?: unknown;
  choices?: Array<{
    finish_reason?: string | null;
    delta?: {
      content?: string | null;
    };
  }>;
}

interface ReasoningFilterState {
  insideThink: boolean;
  pending: string;
}

/**
 * OpenAI reasoning models use `max_completion_tokens` instead of the legacy
 * `max_tokens` field and reject explicit sampling values such as
 * `temperature`. The final path segment is checked so routed model names such
 * as `openai/o3-mini` are recognized as well.
 */
function isKnownReasoningModel(model: string): boolean {
  const normalized = (model.trim().toLowerCase().split('/').pop() ?? '');
  if (normalized.includes('chat-latest')) {
    return false;
  }

  return (
    /^o\d(?:$|[-.])/.test(normalized) ||
    /^gpt-(?:5|6)(?:$|[-.])/.test(normalized) ||
    /^codex(?:$|-)/.test(normalized)
  );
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

export class OpenAiCompatibleProvider implements AIProvider {
  readonly name = 'OpenAI-compatible';
  readonly model: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly reasoningModel: boolean;

  constructor(config: OpenAiCompatibleProviderConfig) {
    this.apiKey = normalizeApiKey(config.apiKey);
    this.baseUrl = normalizeAiBaseUrl(config.baseUrl);
    this.model = config.model.trim();
    this.timeoutMs = config.timeoutMs ?? 30000;
    this.reasoningModel = isKnownReasoningModel(this.model);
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
    const maxTokens = options.maxTokens ?? (stream ? 4096 : 2048);
    const payload: ChatCompletionPayload = {
      model: this.model,
      messages: options.messages,
      stream,
    };

    if (this.reasoningModel) {
      payload.max_completion_tokens = maxTokens;
    } else {
      payload.temperature = options.temperature ?? (stream ? 0.35 : 0.2);
      payload.max_tokens = maxTokens;
    }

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

  private explicitlyRejectsParameter(
    status: number,
    bodyText: string,
    parameter: string
  ): boolean {
    if (status !== 400 && status !== 422) {
      return false;
    }

    const rejectedParameter = this.extractRejectedParameter(bodyText);
    if (!rejectedParameter) {
      return false;
    }

    const normalizedRejected = rejectedParameter
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
    const normalizedExpected = parameter.trim().toLowerCase();
    return (
      normalizedRejected === normalizedExpected ||
      normalizedRejected.endsWith(`.${normalizedExpected}`)
    );
  }

  private extractRejectedParameter(bodyText: string): string | undefined {
    try {
      const parsed = JSON.parse(bodyText) as {
        param?: unknown;
        parameter?: unknown;
        error?: {
          param?: unknown;
          parameter?: unknown;
        };
      };
      const candidates = [
        parsed.error?.param,
        parsed.error?.parameter,
        parsed.param,
        parsed.parameter,
      ];
      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) {
          return candidate.trim();
        }
      }
    } catch {
      // Fall through to the common message formats below.
    }

    const patterns = [
      /(?:unsupported|unknown|invalid)\s+parameter:?\s*(?:['"`]([a-z0-9_ ]+)['"`]|([a-z0-9_]+))/i,
      /parameter\s+(?:['"`]([a-z0-9_ ]+)['"`]|([a-z0-9_]+))\s+(?:is|was)\s+(?:not supported|unsupported|invalid)/i,
      /(?:['"`]([a-z0-9_ ]+)['"`]|([a-z0-9_]+))\s+(?:is|was)\s+not\s+supported/i,
      /does not support (?:the )?(?:parameter )?(?:['"`]([a-z0-9_ ]+)['"`]|([a-z0-9_]+))/i,
    ];

    for (const pattern of patterns) {
      const match = pattern.exec(bodyText);
      const candidate = match?.[1] ?? match?.[2];
      if (candidate) {
        return candidate.trim().replace(/[.'"`]+$/g, '');
      }
    }

    return undefined;
  }

  private explicitlyRejectsResponseFormat(status: number, bodyText: string): boolean {
    return this.explicitlyRejectsParameter(status, bodyText, 'response_format');
  }

  /**
   * Builds one conservative compatibility retry for providers that explicitly
   * reject a supported request field. The retry is never triggered by a
   * generic 400 response, and it never forwards credentials to a new host.
   */
  private buildCompatibilityRetryPayload(
    payload: ChatCompletionPayload,
    status: number,
    bodyText: string
  ): ChatCompletionPayload | undefined {
    const retryPayload: ChatCompletionPayload = { ...payload };
    let changed = false;

    if (
      retryPayload.response_format &&
      this.explicitlyRejectsResponseFormat(status, bodyText)
    ) {
      delete retryPayload.response_format;
      changed = true;
    }

    if (
      retryPayload.max_completion_tokens !== undefined &&
      this.explicitlyRejectsParameter(status, bodyText, 'max_completion_tokens')
    ) {
      retryPayload.max_tokens = retryPayload.max_completion_tokens;
      delete retryPayload.max_completion_tokens;
      changed = true;
    } else if (
      retryPayload.max_tokens !== undefined &&
      this.explicitlyRejectsParameter(status, bodyText, 'max_tokens')
    ) {
      retryPayload.max_completion_tokens = retryPayload.max_tokens;
      delete retryPayload.max_tokens;
      changed = true;
    }

    if (
      retryPayload.temperature !== undefined &&
      this.explicitlyRejectsParameter(status, bodyText, 'temperature')
    ) {
      delete retryPayload.temperature;
      changed = true;
    }

    return changed ? retryPayload : undefined;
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
      redirect: 'error',
    });

    if (response.ok) {
      return { response, errorText: '' };
    }

    let errorText = await response.text().catch(() => '');
    const retryPayload = this.buildCompatibilityRetryPayload(
      payload,
      response.status,
      errorText
    );
    if (retryPayload) {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.buildHeaders(payload.stream),
        body: JSON.stringify(retryPayload),
        signal,
        redirect: 'error',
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

      if (data.error !== undefined) {
        const detail = safeProviderErrorDetail(data.error, this.apiKey);
        throw new AIProviderError(
          'API_ERROR',
          `AI provider request failed${detail ? `: ${detail}` : '.'}`,
          502
        );
      }

      if (data.choices?.[0]?.finish_reason === 'length') {
        throw truncatedResponseError();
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

      for await (const event of readSseEvents(response)) {
        if (event.data === '[DONE]') {
          continue;
        }

        if (event.event === 'error') {
          const detail = safeProviderErrorDetail(event.data, this.apiKey);
          throw new AIProviderError(
            'API_ERROR',
            `AI provider stream failed${detail ? `: ${detail}` : '.'}`,
            502
          );
        }

        let parsed: ChatCompletionStreamEvent;
        try {
          parsed = JSON.parse(event.data) as ChatCompletionStreamEvent;
        } catch {
          // Ignore malformed SSE keep-alive chunks.
          continue;
        }

        if (parsed.error !== undefined) {
          const detail = safeProviderErrorDetail(parsed.error, this.apiKey);
          throw new AIProviderError(
            'API_ERROR',
            `AI provider stream failed${detail ? `: ${detail}` : '.'}`,
            502
          );
        }

        if (parsed.choices?.[0]?.finish_reason === 'length') {
          throw truncatedResponseError();
        }

        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta !== 'string' || !delta) {
          continue;
        }
        yield* filterReasoningChunk(reasoningState, delta);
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
        maxTokens: 256,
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
