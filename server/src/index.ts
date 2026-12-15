import { createAIProvider } from './ai/providerFactory.js';
import { createApp } from './app.js';
import { config } from './config.js';
import { createDatabase } from './db/database.js';

const db = createDatabase(config.databasePath);
const aiProvider = createAIProvider({
  provider: config.aiProvider,
  apiKey: config.aiApiKey,
  baseUrl: config.aiBaseUrl,
  model: config.aiModel,
});

const app = createApp({
  db,
  aiProvider,
  serveStaticClient: config.nodeEnv === 'production',
  serverPort: config.port,
});

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`Folio server running at http://127.0.0.1:${config.port}`);
  console.log(`SQLite database: ${config.databasePath}`);
  console.log(
    `${aiProvider.name} (${config.aiModel} @ ${config.aiBaseUrl}): ${
      aiProvider.isConfigured()
        ? 'API key configured'
        : 'API key missing — set AI_API_KEY in .env'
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
