import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const scriptsDirectory = fileURLToPath(new URL('../../scripts/', import.meta.url));
const temporaryDirectories: string[] = [];

const relevantEnvironmentNames = [
  'AI_PROVIDER',
  'AI_API_KEY',
  'AI_API_KEY_BASE64',
  'AI_BASE_URL',
  'AI_MODEL',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'OPENAI_MODEL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_MODEL',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_BASE_URL',
  'GOOGLE_GENERATIVE_AI_BASE_URL',
  'GEMINI_MODEL',
  'GOOGLE_GENERATIVE_AI_MODEL',
  'FREELLMAPI_API_KEY',
  'FREELLMAPI_UNIVERSAL_KEY',
  'FREELLMAPI_BASE_URL',
  'FREELLMAPI_MODEL',
];

function cleanEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of relevantEnvironmentNames) {
    delete env[name];
  }
  return env;
}

function createTemporaryProject(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-setup-test-'));
  temporaryDirectories.push(directory);
  const scriptDirectory = path.join(directory, 'scripts');
  mkdirSync(scriptDirectory, { recursive: true });
  for (const name of [
    'configure-env.ps1',
    'configure-env.sh',
    'validate-base-url.mjs',
    'api-key-codec.mjs',
  ]) {
    copyFileSync(path.join(scriptsDirectory, name), path.join(scriptDirectory, name));
  }
  return directory;
}

function executeSetup(
  projectDirectory: string,
  input = ''
): { status: number | null; output: string } {
  const isWindows = process.platform === 'win32';
  const scriptPath = path.join(
    projectDirectory,
    'scripts',
    isWindows ? 'configure-env.ps1' : 'configure-env.sh'
  );
  const command = isWindows
    ? path.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      )
    : 'bash';
  const args = isWindows
    ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
    : [scriptPath];

  const result = spawnSync(command, args, {
    cwd: projectDirectory,
    env: cleanEnvironment(),
    input,
    encoding: 'utf8',
    timeout: 30_000,
  });

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  expect(result.error, output).toBeUndefined();
  return { status: result.status, output };
}

function runSetup(projectDirectory: string, input = ''): string {
  const result = executeSetup(projectDirectory, input);
  expect(result.status, result.output).toBe(0);
  return result.output;
}

function parseEnv(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator === -1) continue;
    values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return values;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('first-run setup scripts', () => {
  it('migrates legacy aliases to canonical variables without rejecting key substrings', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'prefix-your-api-key-still-valid';
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [
        `FREELLMAPI_API_KEY=${key}`,
        'FREELLMAPI_BASE_URL=http://127.0.0.1:31415/v1',
        'FREELLMAPI_MODEL=auto:fast',
        'PORT=3999',
        '',
      ].join('\n')
    );

    const output = runSetup(projectDirectory);
    const envPath = path.join(projectDirectory, '.env');
    const values = parseEnv(readFileSync(envPath, 'utf8'));

    expect(values.AI_PROVIDER).toBe('openai-compatible');
    expect(values.AI_API_KEY).toBe(key);
    expect(values.AI_BASE_URL).toBe('http://127.0.0.1:31415/v1');
    expect(values.AI_MODEL).toBe('auto:fast');
    expect(values.PORT).toBe('3999');
    expect(values.FREELLMAPI_API_KEY).toBeUndefined();
    expect(output).not.toContain(key);

    if (process.platform !== 'win32') {
      expect(statSync(envPath).mode & 0o777).toBe(0o600);
    }
  });

  it('keeps an explicit legacy-only key on the legacy endpoint', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture-legacy-only-key';
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [
        'AI_PROVIDER=openai-compatible',
        `FREELLMAPI_API_KEY=${key}`,
        '',
      ].join('\n')
    );

    const output = runSetup(projectDirectory, '\n');
    const values = parseEnv(
      readFileSync(path.join(projectDirectory, '.env'), 'utf8')
    );

    expect(values.AI_PROVIDER).toBe('openai-compatible');
    expect(values.AI_API_KEY).toBe(key);
    expect(values.AI_BASE_URL).toBe('http://127.0.0.1:31415/v1');
    expect(values.AI_MODEL).toBe('auto:fast');
    expect(output).not.toContain(key);
  });

  it('migrates a legacy universal key without sending it to OpenAI', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture-legacy-universal-key';
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [`FREELLMAPI_UNIVERSAL_KEY=${key}`, ''].join('\n')
    );

    const output = runSetup(projectDirectory);
    const values = parseEnv(
      readFileSync(path.join(projectDirectory, '.env'), 'utf8')
    );

    expect(values.AI_PROVIDER).toBe('openai-compatible');
    expect(values.AI_API_KEY).toBe(key);
    expect(values.AI_BASE_URL).toBe('http://127.0.0.1:31415/v1');
    expect(values.AI_MODEL).toBe('auto:fast');
    expect(values.FREELLMAPI_UNIVERSAL_KEY).toBeUndefined();
    expect(output).not.toContain(key);
  });

  it('rejects a mixed legacy and canonical profile', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture-mixed-profile-key';
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [
        'AI_PROVIDER=openai-compatible',
        `FREELLMAPI_UNIVERSAL_KEY=${key}`,
        'AI_BASE_URL=https://api.openai.com/v1',
        '',
      ].join('\n')
    );

    const result = executeSetup(projectDirectory);

    expect(result.status).not.toBe(0);
    expect(result.output).toContain(
      'Legacy FREELLMAPI_* aliases cannot be combined'
    );
    expect(result.output).not.toContain(key);
  });

  it('keeps unusual keys lossless through the base64 fallback', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture#key with spaces';
    const encodedKey = Buffer.from(key, 'utf8').toString('base64');
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [
        'AI_PROVIDER=gemini',
        `AI_API_KEY_BASE64=${encodedKey}`,
        'AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta',
        'AI_MODEL=gemini-3.8-flash',
        '',
      ].join('\n')
    );

    const output = runSetup(projectDirectory);
    const content = readFileSync(path.join(projectDirectory, '.env'), 'utf8');
    const values = parseEnv(content);

    expect(values.AI_API_KEY_BASE64).toBe(encodedKey);
    expect(values.AI_API_KEY).toBeUndefined();
    expect(Buffer.from(values.AI_API_KEY_BASE64, 'base64').toString('utf8')).toBe(key);
    expect(content).not.toContain(key);
    expect(output).not.toContain(key);
  });

  it('collects a fresh native-provider configuration with masked noninteractive input', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture-fresh-anthropic-key';

    const output = runSetup(
      projectDirectory,
      `2\n${key}\n\n\n`
    );
    const values = parseEnv(readFileSync(path.join(projectDirectory, '.env'), 'utf8'));

    expect(values.AI_PROVIDER).toBe('anthropic');
    expect(values.AI_API_KEY).toBe(key);
    expect(values.AI_BASE_URL).toBe('https://api.anthropic.com/v1');
    expect(values.AI_MODEL).toBe('claude-haiku-5-5');
    expect(output).not.toContain(key);
  });

  it('infers a native provider from its standard aliases', () => {
    const projectDirectory = createTemporaryProject();
    const key = 'fixture-anthropic-key';
    writeFileSync(
      path.join(projectDirectory, '.env'),
      [
        `ANTHROPIC_API_KEY=${key}`,
        'ANTHROPIC_BASE_URL=https://api.anthropic.com/v1',
        'ANTHROPIC_MODEL=claude-haiku-5-5',
        '',
      ].join('\n')
    );

    const output = runSetup(projectDirectory);
    const values = parseEnv(readFileSync(path.join(projectDirectory, '.env'), 'utf8'));

    expect(values.AI_PROVIDER).toBe('anthropic');
    expect(values.AI_API_KEY).toBe(key);
    expect(values.AI_BASE_URL).toBe('https://api.anthropic.com/v1');
    expect(values.AI_MODEL).toBe('claude-haiku-5-5');
    expect(output).not.toContain(key);
  });
});
