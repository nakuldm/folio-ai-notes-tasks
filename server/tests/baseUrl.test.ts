import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizeAiBaseUrl } from '../src/ai/baseUrl.js';

describe('normalizeAiBaseUrl', () => {
  it('accepts loopback HTTP and HTTPS endpoints and removes trailing slashes', () => {
    expect(normalizeAiBaseUrl('http://127.0.0.1:31415/v1/')).toBe(
      'http://127.0.0.1:31415/v1'
    );
    expect(normalizeAiBaseUrl('http://localhost:3001/v1')).toBe(
      'http://localhost:3001/v1'
    );
    expect(normalizeAiBaseUrl('http://[::1]:3001/v1')).toBe(
      'http://[::1]:3001/v1'
    );
    expect(normalizeAiBaseUrl('https://example.test/v1')).toBe(
      'https://example.test/v1'
    );
  });

  it('rejects URLs containing embedded credentials without echoing them', () => {
    let message = '';
    try {
      normalizeAiBaseUrl('http://embedded-secret@example.test/v1');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('must not contain embedded credentials');
    expect(message).not.toContain('embedded-secret');
  });

  it('rejects query parameters and fragments, including empty delimiters', () => {
    expect(() => normalizeAiBaseUrl('https://example.test/v1?token=secret')).toThrow(
      'must not contain query parameters or fragments'
    );
    expect(() => normalizeAiBaseUrl('https://example.test/v1#secret')).toThrow(
      'must not contain query parameters or fragments'
    );
    expect(() => normalizeAiBaseUrl('https://example.test/v1?')).toThrow(
      'must not contain query parameters or fragments'
    );
    expect(() => normalizeAiBaseUrl('https://example.test/v1#')).toThrow(
      'must not contain query parameters or fragments'
    );
  });

  it('requires HTTPS for non-loopback hosts', () => {
    expect(() => normalizeAiBaseUrl('http://example.test/v1')).toThrow(
      'must use https:// for non-loopback hosts'
    );
    expect(() => normalizeAiBaseUrl('file:///tmp/secret')).toThrow(
      'must use http:// or https://'
    );
  });

  it('keeps launcher endpoint validation aligned with the server policy', () => {
    const validatorPath = fileURLToPath(
      new URL('../../scripts/validate-base-url.mjs', import.meta.url)
    );
    const cases = [
      ['http://127.0.0.1:31415/v1', true],
      ['HTTP://localhost:3001/v1', true],
      ['http://127.1/v1', true],
      ['http://[::1]:3001/v1', true],
      ['https://example.test/v1', true],
      ['http://example.test/v1', false],
      ['http://embedded-secret@example.test/v1', false],
      ['https://example.test/v1?token=secret', false],
      ['https://example.test/v1?', false],
      ['https://example.test/v1#', false],
      ['http://[::1].evil.test/v1', false],
      ['http://localhost:bad/v1', false],
      ['file:///tmp/secret', false],
    ] as const;

    for (const [url, expected] of cases) {
      let serverAccepted = true;
      try {
        normalizeAiBaseUrl(url);
      } catch {
        serverAccepted = false;
      }

      const launcherCheck = spawnSync(process.execPath, [validatorPath], {
        env: {
          ...process.env,
          FOLIO_BASE_URL_TO_VALIDATE: url,
        },
        encoding: 'utf8',
      });

      expect(serverAccepted, url).toBe(expected);
      expect(launcherCheck.status === 0, url).toBe(serverAccepted);
    }
  });
});
