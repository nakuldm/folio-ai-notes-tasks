import { FreeLlmApiProvider } from './ai/freeLlmApiProvider.js';
import { createApp } from './app.js';
import { config } from './config.js';
import { createDatabase } from './db/database.js';

const db = createDatabase(config.databasePath);
const aiProvider = new FreeLlmApiProvider({
  apiKey: config.aiApiKey,
  baseUrl: config.aiBaseUrl,
  model: config.aiModel,
});

const app = createApp({
  db,
  aiProvider,
  serveStaticClient: config.nodeEnv === 'production',
});

const server = app.listen(config.port, () => {
  console.log(`Folio server running at http://localhost:${config.port}`);
  console.log(`SQLite database: ${config.databasePath}`);
  console.log(
    `FreeLLMAPI (${config.aiModel} @ ${config.aiBaseUrl}): ${
      aiProvider.isConfigured()
        ? 'Universal key configured'
        : 'Key missing — set FREELLMAPI_API_KEY in .env'
    }`
  );
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
