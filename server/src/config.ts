import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeAiBaseUrl } from './ai/baseUrl.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Search candidate project root directories for .env (handles both tsx dev and compiled dist/)
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(__dirname, '..', '..', '.env'),
  path.resolve(__dirname, '..', '..', '..', '..', '.env'),
];

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databasePath: string;
  aiApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
}

export function loadConfig(): AppConfig {
  const rawDbPath = process.env.DATABASE_PATH || './data/folio.db';
  const resolvedDbPath =
    rawDbPath === ':memory:'
      ? ':memory:'
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(process.cwd(), rawDbPath);

  return {
    port: Number(process.env.PORT || 3002),
    nodeEnv: process.env.NODE_ENV || 'development',
    databasePath: resolvedDbPath,
    aiApiKey: (
      process.env.FREELLMAPI_API_KEY ||
      process.env.FREELLMAPI_UNIVERSAL_KEY ||
      ''
    ).trim(),
    aiBaseUrl: normalizeAiBaseUrl(
      process.env.FREELLMAPI_BASE_URL || 'http://localhost:3001/v1'
    ),
    aiModel: (process.env.FREELLMAPI_MODEL || 'auto:fast').trim(),
  };
}

export const config = loadConfig();
