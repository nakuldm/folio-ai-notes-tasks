import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../src/ai/anthropicProvider.js';
import { GeminiProvider } from '../src/ai/geminiProvider.js';
import { OpenAiCompatibleProvider } from '../src/ai/openAiCompatibleProvider.js';
import { AIProviderError } from '../src/ai/provider.js';
import { createAIProvider } from '../src/ai/providerFactory.js';

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: unknown;
}

type TestHandler = (
  request: CapturedRequest,
  response: ServerResponse
) => void | Promise<void>;

interface TestServer {
  baseUrl: string;
  requests: CapturedRequest[];
  close(): Promise<void>;
}

const testServers: TestServer[] = [];

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

async function startServer(handler: TestHandler): Promise<TestServer> {
  const requests: CapturedRequest[] = [];
  const server = createServer(async (request, response) => {
    const rawBody = await readBody(request);
    let body: unknown;
    try {
      body = rawBody ? JSON.parse(rawBody) : undefined;
    } catch {
      body = rawBody;
    }

    const captured: CapturedRequest = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body,
    };
    requests.push(captured);

    try {
      await handler(captured, response);
    } catch {
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'application/json' });
      }
      response.end(JSON.stringify({ error: 'test handler failed' }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  let closed = false;
  const testServer: TestServer = {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: async () => {
      if (closed) return;
      closed = true;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
  testServers.push(testServer);
  return testServer;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

function sendSse(response: ServerResponse, events: string[]): void {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const event of events) {
    response.write(`data: ${event}\n\n`);
  }
  response.end();
}

async function collect(stream: AsyncGenerator<string, void, unknown>): Promise<string> {
  const chunks: string[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return chunks.join('');
}

afterEach(async () => {
  await Promise.all(testServers.splice(0).map((server) => server.close()));
});

describe('OpenAI-compatible provider', () => {
  it('uses Chat Completions, bearer auth, JSON mode, and parses non-stream text', async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, {
        choices: [{ message: { content: 'OpenAI-compatible answer' } }],
      });
    });
    const apiKey = 'fixture-openai-compatible-key';
    const provider = new OpenAiCompatibleProvider({
      apiKey,
      baseUrl: `${server.baseUrl}/v1/`,
      model: 'test-model',
    });

    const result = await provider.complete({
      messages: [
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: 'Hello' },
      ],
      temperature: 0.4,
      maxTokens: 99,
      responseFormatJson: true,
    });

    expect(provider.name).toBe('OpenAI-compatible');
    expect(provider.baseUrl).toBe(`${server.baseUrl}/v1`);
    expect(result).toBe('OpenAI-compatible answer');
    expect(server.requests).toHaveLength(1);

    const request = server.requests[0];
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/v1/chat/completions');
    expect(request.headers.authorization).toBe(`Bearer ${apiKey}`);
    expect(request.headers['content-type']).toContain('application/json');
    expect(request.headers['x-api-key']).toBeUndefined();
    expect(request.body).toMatchObject({
      model: 'test-model',
      messages: [
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: 'Hello' },
      ],
      temperature: 0.4,
      max_tokens: 99,
      stream: false,
      response_format: { type: 'json_object' },
    });
    expect(provider.isConfigured()).toBe(true);
  });

  it('parses OpenAI-compatible SSE deltas', async () => {
    const server = await startServer((_request, response) => {
      sendSse(response, [
        JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] }),
        JSON.stringify({ choices: [{ delta: { content: ' world' } }] }),
        '[DONE]',
      ]);
    });
    const provider = new OpenAiCompatibleProvider({
      apiKey: 'arbitrary-key',
      baseUrl: `${server.baseUrl}/v1`,
      model: 'test-model',
    });

    const result = await collect(
      provider.stream({
        messages: [{ role: 'user', content: 'Hello' }],
        responseFormatJson: true,
      })
    );

    expect(result).toBe('Hello world');
    expect(server.requests[0].headers.accept).toBe('text/event-stream');
    expect(server.requests[0].body).toMatchObject({
      stream: true,
    });
    expect(server.requests[0].body).not.toHaveProperty('response_format');
  });

  it.each([400, 422])(
    'retries once without response_format after an explicit %i rejection',
    async (status) => {
      const server = await startServer((request, response) => {
        const body = request.body as Record<string, unknown>;
        if (body.response_format) {
          sendJson(response, status, {
            error: {
              message: 'Unsupported parameter: response_format',
              param: 'response_format',
            },
          });
          return;
        }
        sendJson(response, 200, {
          choices: [{ message: { content: 'Retried successfully' } }],
        });
      });
      const provider = new OpenAiCompatibleProvider({
        apiKey: 'arbitrary-key',
        baseUrl: `${server.baseUrl}/v1`,
        model: 'test-model',
      });

      const result = await provider.complete({
        messages: [{ role: 'user', content: 'Hello' }],
        responseFormatJson: true,
      });

      expect(result).toBe('Retried successfully');
      expect(server.requests).toHaveLength(2);
      expect(server.requests[0].body).toHaveProperty('response_format');
      expect(server.requests[1].body).not.toHaveProperty('response_format');
    }
  );
});

describe('Anthropic provider', () => {
  it('uses the native Messages API and transforms system messages', async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, {
        content: [
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'world' },
        ],
      });
    });
    const apiKey = 'anthropic-arbitrary-key';
    const provider = new AnthropicProvider({
      apiKey,
      baseUrl: `${server.baseUrl}/v1/`,
      model: 'claude-test',
    });

    const result = await provider.complete({
      messages: [
        { role: 'system', content: 'System rules' },
        { role: 'user', content: 'Question' },
        { role: 'assistant', content: 'Previous answer' },
      ],
      temperature: 0.9,
      maxTokens: 77,
      responseFormatJson: true,
    });

    expect(provider.name).toBe('Anthropic');
    expect(provider.baseUrl).toBe(`${server.baseUrl}/v1`);
    expect(result).toBe('Hello world');
    expect(server.requests).toHaveLength(1);

    const request = server.requests[0];
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/v1/messages');
    expect(request.headers['x-api-key']).toBe(apiKey);
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
    expect(request.headers['content-type']).toContain('application/json');
    expect(request.headers.authorization).toBeUndefined();
    expect(request.body).toMatchObject({
      model: 'claude-test',
      max_tokens: 77,
      system: 'System rules',
      messages: [
        { role: 'user', content: 'Question' },
        { role: 'assistant', content: 'Previous answer' },
      ],
      stream: false,
    });
    expect(request.body).not.toHaveProperty('temperature');
    expect(request.body).not.toHaveProperty('response_format');
  });

  it('parses Anthropic content_block_delta text events', async () => {
    const server = await startServer((_request, response) => {
      sendSse(response, [
        JSON.stringify({ type: 'message_start' }),
        JSON.stringify({
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'Hi' },
        }),
        JSON.stringify({
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: ' there' },
        }),
      ]);
    });
    const provider = new AnthropicProvider({
      apiKey: 'arbitrary-key',
      baseUrl: `${server.baseUrl}/v1`,
      model: 'claude-test',
    });

    const result = await collect(
      provider.stream({
        messages: [{ role: 'user', content: 'Hello' }],
        temperature: 0.7,
      })
    );

    expect(result).toBe('Hi there');
    expect(server.requests[0].headers.accept).toBe('text/event-stream');
    expect(server.requests[0].body).toMatchObject({ stream: true });
    expect(server.requests[0].body).not.toHaveProperty('temperature');
    expect(server.requests[0].body).not.toHaveProperty('response_format');
  });
});

describe('Gemini provider', () => {
  it('uses generateContent and native role/system transformations', async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, {
        candidates: [
          {
            content: {
              parts: [{ text: 'Gemini ' }, { text: 'answer' }],
            },
          },
        ],
      });
    });
    const apiKey = 'gemini-arbitrary-key';
    const provider = new GeminiProvider({
      apiKey,
      baseUrl: `${server.baseUrl}/v1beta/`,
      model: 'gemini-test',
    });

    const result = await provider.complete({
      messages: [
        { role: 'system', content: 'System rules' },
        { role: 'assistant', content: 'Previous answer' },
        { role: 'user', content: 'Question' },
      ],
      temperature: 0.6,
      maxTokens: 42,
      responseFormatJson: true,
    });

    expect(provider.name).toBe('Google Gemini');
    expect(provider.baseUrl).toBe(`${server.baseUrl}/v1beta`);
    expect(result).toBe('Gemini answer');
    expect(server.requests).toHaveLength(1);

    const request = server.requests[0];
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/v1beta/models/gemini-test:generateContent');
    expect(request.headers['x-goog-api-key']).toBe(apiKey);
    expect(request.headers['content-type']).toContain('application/json');
    expect(request.headers.authorization).toBeUndefined();
    expect(request.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'System rules' }] },
      contents: [
        { role: 'model', parts: [{ text: 'Previous answer' }] },
        { role: 'user', parts: [{ text: 'Question' }] },
      ],
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 42,
        responseMimeType: 'application/json',
      },
    });
    expect(request.body).not.toHaveProperty('response_format');
  });

  it('uses the Gemini SSE endpoint and parses candidate parts', async () => {
    const server = await startServer((_request, response) => {
      sendSse(response, [
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Hello' }] } }],
        }),
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: ' Gemini' }] } }],
        }),
      ]);
    });
    const provider = new GeminiProvider({
      apiKey: 'arbitrary-key',
      baseUrl: `${server.baseUrl}/v1beta`,
      model: 'gemini-test',
    });

    const result = await collect(
      provider.stream({
        messages: [{ role: 'user', content: 'Hello' }],
        responseFormatJson: true,
      })
    );

    expect(result).toBe('Hello Gemini');
    expect(server.requests[0].url).toBe(
      '/v1beta/models/gemini-test:streamGenerateContent?alt=sse'
    );
    expect(server.requests[0].headers.accept).toBe('text/event-stream');
    expect(server.requests[0].body).toMatchObject({
      generationConfig: {
        responseMimeType: 'application/json',
      },
    });
  });
});

describe('provider factory and shared errors', () => {
  it('selects each provider implementation', () => {
    const common = {
      apiKey: 'arbitrary-key',
      baseUrl: 'https://provider.example.test/v1',
      model: 'test-model',
    };

    expect(createAIProvider({ provider: 'openai-compatible', ...common }).name).toBe(
      'OpenAI-compatible'
    );
    expect(createAIProvider({ provider: 'anthropic', ...common }).name).toBe(
      'Anthropic'
    );
    expect(createAIProvider({ provider: 'gemini', ...common }).name).toBe(
      'Google Gemini'
    );
  });

  it('reports the same generic missing-key error for every provider', async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 500, { error: 'should not be called' });
    });
    const providers = [
      new OpenAiCompatibleProvider({
        apiKey: '',
        baseUrl: `${server.baseUrl}/v1`,
        model: 'test-model',
      }),
      new AnthropicProvider({
        apiKey: '',
        baseUrl: `${server.baseUrl}/v1`,
        model: 'test-model',
      }),
      new GeminiProvider({
        apiKey: '',
        baseUrl: `${server.baseUrl}/v1beta`,
        model: 'test-model',
      }),
    ];

    for (const provider of providers) {
      expect(provider.isConfigured()).toBe(false);
      let captured: unknown;
      try {
        await provider.complete({
          messages: [{ role: 'user', content: 'Hello' }],
        });
      } catch (error) {
        captured = error;
      }

      expect(captured).toBeInstanceOf(AIProviderError);
      expect(captured).toMatchObject({
        code: 'MISSING_API_KEY',
        statusCode: 503,
        message:
          'AI_API_KEY is not configured. Set AI_API_KEY or a supported provider alias, then restart the server.',
      });
    }
    expect(server.requests).toHaveLength(0);
  });

  it('rejects only exact placeholder keys and accepts arbitrary key variants', () => {
    const placeholder = new OpenAiCompatibleProvider({
      apiKey: 'your-api-key-here',
      baseUrl: 'https://provider.example.test/v1',
      model: 'test-model',
    });
    const arbitrary = new OpenAiCompatibleProvider({
      apiKey: 'prefix-your-api-key-still-valid',
      baseUrl: 'https://provider.example.test/v1',
      model: 'test-model',
    });

    expect(placeholder.isConfigured()).toBe(false);
    expect(arbitrary.isConfigured()).toBe(true);
  });

  it('uses generic authentication and rate-limit errors without exposing the key', async () => {
    let status = 401;
    const apiKey = 'never-show-this-secret-key';
    const server = await startServer((_request, response) => {
      sendJson(response, status, {
        error: { message: `upstream rejected ${apiKey}` },
      });
    });
    const provider = new OpenAiCompatibleProvider({
      apiKey,
      baseUrl: `${server.baseUrl}/v1`,
      model: 'test-model',
    });

    let authError: unknown;
    try {
      await provider.complete({ messages: [{ role: 'user', content: 'Hello' }] });
    } catch (error) {
      authError = error;
    }
    expect(authError).toMatchObject({
      code: 'INVALID_API_KEY',
      statusCode: 401,
    });
    expect((authError as Error).message).toContain('AI provider authentication failed');
    expect((authError as Error).message).not.toContain(apiKey);

    status = 429;
    let rateError: unknown;
    try {
      await provider.complete({ messages: [{ role: 'user', content: 'Hello' }] });
    } catch (error) {
      rateError = error;
    }
    expect(rateError).toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
    });
    expect((rateError as Error).message).toContain('AI provider rate limit reached');
    expect((rateError as Error).message).not.toContain(apiKey);
  });
});
