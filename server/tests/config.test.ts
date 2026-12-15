import { describe, expect, it } from 'vitest';
import {
  decodeAIApiKeyBase64,
  resolveAIConfig,
} from '../src/config.js';

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return { ...values };
}

describe('resolveAIConfig', () => {
  it('gives canonical AI_* values precedence over provider aliases', () => {
    const result = resolveAIConfig(
      env({
        AI_PROVIDER: 'openai-compatible',
        AI_API_KEY: 'canonical-key',
        AI_BASE_URL: 'https://canonical.example/v1/',
        AI_MODEL: 'canonical-model',
        OPENAI_API_KEY: 'alias-key',
        OPENAI_BASE_URL: 'https://alias.example/v1',
        OPENAI_MODEL: 'alias-model',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'canonical-key',
      baseUrl: 'https://canonical.example/v1',
      model: 'canonical-model',
    });
  });

  it('round-trips base64 keys and prefers them over AI_API_KEY', () => {
    const originalKey = 'key+with/slash=#quotes"and\nnewline✓';
    const encodedKey = Buffer.from(originalKey, 'utf8').toString('base64');

    expect(decodeAIApiKeyBase64(encodedKey)).toBe(originalKey);

    const result = resolveAIConfig(
      env({
        AI_PROVIDER: 'gemini',
        AI_API_KEY_BASE64: encodedKey,
        AI_API_KEY: 'plain-text-key',
      })
    );

    expect(result.apiKey).toBe(originalKey);
  });

  it('treats an explicitly configured empty base64 key as authoritative', () => {
    const result = resolveAIConfig(
      env({
        AI_API_KEY_BASE64: '',
        AI_API_KEY: 'plain-text-key',
      })
    );

    expect(result.apiKey).toBe('');
  });

  it.each([
    ['OPENAI_API_KEY', 'openai-compatible'],
    ['FREELLMAPI_API_KEY', 'openai-compatible'],
    ['FREELLMAPI_UNIVERSAL_KEY', 'openai-compatible'],
    ['ANTHROPIC_API_KEY', 'anthropic'],
    ['GEMINI_API_KEY', 'gemini'],
    ['GOOGLE_API_KEY', 'gemini'],
  ] as const)('resolves the %s API key alias', (alias, expectedProvider) => {
    const result = resolveAIConfig(env({ [alias]: 'alias-key' }));

    expect(result.provider).toBe(expectedProvider);
    expect(result.apiKey).toBe('alias-key');
  });

  it.each([
    ['OPENAI_BASE_URL', 'openai-compatible'],
    ['FREELLMAPI_BASE_URL', 'openai-compatible'],
    ['ANTHROPIC_BASE_URL', 'anthropic'],
    ['GEMINI_BASE_URL', 'gemini'],
    ['GOOGLE_GENERATIVE_AI_BASE_URL', 'gemini'],
  ] as const)('resolves the %s base URL alias', (alias, expectedProvider) => {
    const result = resolveAIConfig(
      env({ [alias]: 'https://alias.example/v1/' })
    );

    expect(result.provider).toBe(expectedProvider);
    expect(result.baseUrl).toBe('https://alias.example/v1');
  });

  it.each([
    ['OPENAI_MODEL', 'openai-compatible'],
    ['FREELLMAPI_MODEL', 'openai-compatible'],
    ['ANTHROPIC_MODEL', 'anthropic'],
    ['GEMINI_MODEL', 'gemini'],
    ['GOOGLE_GENERATIVE_AI_MODEL', 'gemini'],
  ] as const)('resolves the %s model alias', (alias, expectedProvider) => {
    const result = resolveAIConfig(env({ [alias]: 'alias-model' }));

    expect(result.provider).toBe(expectedProvider);
    expect(result.model).toBe('alias-model');
  });

  it('uses the first nonblank alias and retains legacy FreeLLMAPI fallbacks', () => {
    const result = resolveAIConfig(
      env({
        OPENAI_API_KEY: 'openai-key',
        FREELLMAPI_API_KEY: 'legacy-key',
        FREELLMAPI_UNIVERSAL_KEY: 'universal-key',
        OPENAI_BASE_URL: 'https://openai.example/v1',
        FREELLMAPI_BASE_URL: 'https://legacy.example/v1',
        OPENAI_MODEL: 'openai-model',
        FREELLMAPI_MODEL: 'legacy-model',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'openai-key',
      baseUrl: 'https://openai.example/v1',
      model: 'openai-model',
    });

    const legacyFallback = resolveAIConfig(
      env({
        OPENAI_API_KEY: '   ',
        FREELLMAPI_API_KEY: '',
        FREELLMAPI_UNIVERSAL_KEY: 'universal-key',
      })
    );

    expect(legacyFallback.provider).toBe('openai-compatible');
    expect(legacyFallback.apiKey).toBe('universal-key');
  });

  it('keeps a legacy-only key on the legacy endpoint and model', () => {
    const result = resolveAIConfig(
      env({
        FREELLMAPI_API_KEY: 'legacy-key',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'legacy-key',
      baseUrl: 'http://127.0.0.1:31415/v1',
      model: 'auto:fast',
    });
  });

  it('keeps a legacy universal key on the legacy endpoint and model', () => {
    const result = resolveAIConfig(
      env({
        FREELLMAPI_UNIVERSAL_KEY: 'legacy-universal-key',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'legacy-universal-key',
      baseUrl: 'http://127.0.0.1:31415/v1',
      model: 'auto:fast',
    });
  });

  it('uses the legacy profile when an explicit OpenAI-compatible provider has only legacy aliases', () => {
    const result = resolveAIConfig(
      env({
        AI_PROVIDER: 'openai-compatible',
        FREELLMAPI_API_KEY: 'legacy-key',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'legacy-key',
      baseUrl: 'http://127.0.0.1:31415/v1',
      model: 'auto:fast',
    });
  });

  it.each([
    {
      FREELLMAPI_API_KEY: 'legacy-key',
      AI_BASE_URL: 'https://api.openai.com/v1',
    },
    {
      FREELLMAPI_UNIVERSAL_KEY: 'legacy-universal-key',
      AI_API_KEY: 'canonical-key',
    },
    {
      FREELLMAPI_BASE_URL: 'http://127.0.0.1:31415/v1',
      AI_MODEL: 'canonical-model',
    },
  ])(
    'rejects mixed legacy and canonical profiles',
    (values) => {
      expect(() => resolveAIConfig(env(values))).toThrow(
        'Legacy FREELLMAPI_* aliases cannot be combined'
      );
    }
  );

  it('prefers a complete OpenAI-compatible profile over a legacy profile', () => {
    const result = resolveAIConfig(
      env({
        OPENAI_API_KEY: 'openai-key',
        OPENAI_BASE_URL: 'https://openai.example/v1',
        OPENAI_MODEL: 'openai-model',
        FREELLMAPI_API_KEY: 'legacy-key',
        FREELLMAPI_UNIVERSAL_KEY: 'legacy-universal-key',
        FREELLMAPI_BASE_URL: 'http://127.0.0.1:31415/v1',
        FREELLMAPI_MODEL: 'auto:fast',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'openai-key',
      baseUrl: 'https://openai.example/v1',
      model: 'openai-model',
    });
  });

  it('never reuses a legacy key for an explicitly selected native provider', () => {
    const result = resolveAIConfig(
      env({
        AI_PROVIDER: 'anthropic',
        FREELLMAPI_API_KEY: 'legacy-key',
        FREELLMAPI_BASE_URL: 'http://127.0.0.1:31415/v1',
        FREELLMAPI_MODEL: 'auto:fast',
      })
    );

    expect(result).toEqual({
      provider: 'anthropic',
      apiKey: '',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-haiku-5-5',
    });
  });

  it('supports all legacy FreeLLMAPI aliases', () => {
    const result = resolveAIConfig(
      env({
        FREELLMAPI_API_KEY: 'legacy-key',
        FREELLMAPI_UNIVERSAL_KEY: 'universal-key',
        FREELLMAPI_BASE_URL: 'https://legacy.example/v1',
        FREELLMAPI_MODEL: 'legacy-model',
      })
    );

    expect(result).toEqual({
      provider: 'openai-compatible',
      apiKey: 'legacy-key',
      baseUrl: 'https://legacy.example/v1',
      model: 'legacy-model',
    });
  });

  it('infers providers in Anthropic, Gemini, OpenAI-compatible, legacy order', () => {
    expect(
      resolveAIConfig(
        env({
          ANTHROPIC_API_KEY: 'anthropic-key',
          GEMINI_API_KEY: 'gemini-key',
          OPENAI_API_KEY: 'openai-key',
          FREELLMAPI_API_KEY: 'legacy-key',
        })
      ).provider
    ).toBe('anthropic');

    expect(
      resolveAIConfig(
        env({
          GEMINI_API_KEY: 'gemini-key',
          OPENAI_API_KEY: 'openai-key',
          FREELLMAPI_API_KEY: 'legacy-key',
        })
      ).provider
    ).toBe('gemini');

    expect(
      resolveAIConfig(
        env({
          OPENAI_API_KEY: 'openai-key',
          FREELLMAPI_API_KEY: 'legacy-key',
        })
      ).provider
    ).toBe('openai-compatible');

    expect(
      resolveAIConfig(env({ FREELLMAPI_API_KEY: 'legacy-key' })).provider
    ).toBe('openai-compatible');
  });

  it('ignores aliases from other providers when AI_PROVIDER is explicit', () => {
    const result = resolveAIConfig(
      env({
        AI_PROVIDER: 'anthropic',
        OPENAI_API_KEY: 'openai-key',
        GEMINI_API_KEY: 'gemini-key',
        ANTHROPIC_API_KEY: 'anthropic-key',
        OPENAI_BASE_URL: 'https://openai.example/v1',
        GEMINI_BASE_URL: 'https://gemini.example/v1',
        OPENAI_MODEL: 'openai-model',
        GEMINI_MODEL: 'gemini-model',
      })
    );

    expect(result).toEqual({
      provider: 'anthropic',
      apiKey: 'anthropic-key',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-haiku-5-5',
    });
  });

  it.each([
    [
      'openai-compatible',
      'https://api.openai.com/v1',
      'gpt-4o-mini',
    ],
    ['anthropic', 'https://api.anthropic.com/v1', 'claude-haiku-5-5'],
    [
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta',
      'gemini-3.8-flash',
    ],
  ] as const)(
    'uses the %s defaults when values are absent',
    (provider, expectedBaseUrl, expectedModel) => {
      const result = resolveAIConfig(env({ AI_PROVIDER: provider }));

      expect(result).toEqual({
        provider,
        apiKey: '',
        baseUrl: expectedBaseUrl,
        model: expectedModel,
      });
    }
  );

  it('defaults to openai-compatible when no provider can be inferred', () => {
    expect(resolveAIConfig(env({}))).toEqual({
      provider: 'openai-compatible',
      apiKey: '',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
  });

  it('rejects an unknown explicit provider', () => {
    expect(() =>
      resolveAIConfig(env({ AI_PROVIDER: 'unknown-provider' }))
    ).toThrow('AI_PROVIDER must be one of');
  });

  it('reports base URL validation errors using the canonical variable name', () => {
    expect(() =>
      resolveAIConfig(env({ AI_BASE_URL: 'http://example.test/v1' }))
    ).toThrow('AI_BASE_URL must use https:// for non-loopback hosts');
    expect(() =>
      resolveAIConfig(env({ AI_BASE_URL: 'https://user:pass@example.test/v1' }))
    ).toThrow('AI_BASE_URL must not contain embedded credentials');
    expect(() =>
      resolveAIConfig(env({ AI_BASE_URL: 'https://example.test/v1?token=secret' }))
    ).toThrow('AI_BASE_URL must not contain query parameters or fragments');
  });
});
