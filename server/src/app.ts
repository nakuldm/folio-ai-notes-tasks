import type Database from 'better-sqlite3';
import express, { type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AIProvider } from './ai/provider.js';
import { NotesRepository } from './db/notesRepo.js';
import { PreferencesRepository } from './db/preferencesRepo.js';
import { TasksRepository } from './db/tasksRepo.js';
import { createAiRouter } from './routes/ai.js';
import { createNotesRouter } from './routes/notes.js';
import { createPreferencesRouter } from './routes/preferences.js';
import { createSearchRouter } from './routes/search.js';
import { createTasksRouter } from './routes/tasks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions {
  db: Database.Database;
  aiProvider: AIProvider;
  serveStaticClient?: boolean;
  serverPort?: number;
}

export function createApp(options: CreateAppOptions): Express {
  const app = express();
  const notesRepo = new NotesRepository(options.db);
  const tasksRepo = new TasksRepository(options.db);
  const prefsRepo = new PreferencesRepository(options.db);

  // The client uses same-origin requests (or the Vite development proxy), so
  // the local API intentionally does not opt into cross-origin browser access.
  // Reject untrusted browser origins as defense in depth against localhost
  // CSRF requests from unrelated web pages.
  const serverPort = options.serverPort ?? 3002;
  const allowedOrigins = new Set([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://[::1]:5173',
    `http://localhost:${serverPort}`,
    `http://127.0.0.1:${serverPort}`,
    `http://[::1]:${serverPort}`,
  ]);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && !allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'Origin is not allowed.' });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/notes', createNotesRouter(notesRepo));
  app.use('/api/tasks', createTasksRouter(tasksRepo));
  app.use('/api/preferences', createPreferencesRouter(prefsRepo));
  app.use('/api/search', createSearchRouter(notesRepo, tasksRepo));
  app.use('/api/ai', createAiRouter(options.aiProvider, tasksRepo));

  // Serve production client build if present
  if (options.serveStaticClient) {
    const candidateDirs = [
      path.resolve(__dirname, '..', '..', 'client', 'dist'),
      path.resolve(__dirname, '..', '..', '..', 'client', 'dist'),
      path.resolve(__dirname, '..', '..', '..', '..', 'client', 'dist'),
      path.resolve(process.cwd(), '..', 'client', 'dist'),
      path.resolve(process.cwd(), 'client', 'dist'),
    ];
    const clientDist = candidateDirs.find((dir) =>
      fs.existsSync(path.join(dir, 'index.html'))
    );
    if (clientDist) {
      app.use(express.static(clientDist));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        res.sendFile(path.join(clientDist, 'index.html'));
      });
    }
  }

  // Global error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message =
        err instanceof Error ? err.message : 'Internal server error';
      res.status(500).json({ error: message });
    }
  );

  return app;
}
