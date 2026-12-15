import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createViteConfig } from '../../vite.config';

const originalPort = process.env.PORT;
let temporaryDirectory: string;

beforeEach(() => {
  delete process.env.PORT;
  temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'folio-vite-test-'));
});

afterEach(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
  if (originalPort === undefined) {
    delete process.env.PORT;
  } else {
    process.env.PORT = originalPort;
  }
});

describe('Vite development server configuration', () => {
  it('uses the root environment port for the API proxy and keeps port 5173 strict', () => {
    writeFileSync(path.join(temporaryDirectory, '.env'), 'PORT=3999\n');

    const config = createViteConfig('test', temporaryDirectory);

    expect(config.envDir).toBe(temporaryDirectory);
    expect(config.server.strictPort).toBe(true);
    expect(config.server.port).toBe(5173);
    expect(config.server.proxy['/api'].target).toBe('http://127.0.0.1:3999');
  });
});
