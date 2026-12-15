import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AIStatusResponse } from '../../shared/types.js';
import { OpenAiCompatibleProvider } from '../src/ai/openAiCompatibleProvider.js';
import {
  type AICompletionOptions,
  type AIProvider,
  AIProviderError,
} from '../src/ai/provider.js';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/database.js';

class MockAiProvider implements AIProvider {
  readonly name = 'Mock AI provider';
  readonly model = 'mock-model';
  readonly baseUrl = 'https://api.example.test/v1';

  constructor(
    private readonly handler: (opts: AICompletionOptions) => Promise<string>
  ) {}

  isConfigured(): boolean {
    return true;
  }

  async complete(options: AICompletionOptions): Promise<string> {
    return this.handler(options);
  }

  async *stream(
    options: AICompletionOptions
  ): AsyncGenerator<string, void, unknown> {
    const text = await this.handler(options);
    yield text.slice(0, Math.ceil(text.length / 2));
    yield text.slice(Math.ceil(text.length / 2));
  }

  async checkStatus(): Promise<AIStatusResponse> {
    return {
      configured: true,
      connected: true,
      provider: this.name,
      model: this.model,
      baseUrl: this.baseUrl,
      latencyMs: 12,
    };
  }
}

describe('Folio Backend API', () => {
  it('supports full Notes CRUD, folders, tags, search, pin, and archive', async () => {
    const db = createDatabase(':memory:');
    const app = createApp({
      db,
      aiProvider: new MockAiProvider(async () => '{}'),
    });

    const createRes = await request(app)
      .post('/api/notes')
      .send({
        title: 'Team Standup',
        content: '<p>Discussed Friday deadline.</p>',
        plainText: 'Discussed Friday deadline.',
        folder: 'Work',
        tags: ['meeting', 'deadline'],
        pinned: true,
      })
      .expect(201);

    const noteId = createRes.body.note.id as string;
    expect(createRes.body.note.pinned).toBe(true);

    const searchRes = await request(app)
      .get('/api/notes?search=Friday&folder=Work&tag=meeting')
      .expect(200);
    expect(searchRes.body.notes).toHaveLength(1);

    await request(app)
      .patch(`/api/notes/${noteId}`)
      .send({ archived: true })
      .expect(200);

    const activeRes = await request(app)
      .get('/api/notes?archived=false')
      .expect(200);
    expect(activeRes.body.notes).toHaveLength(0);

    const archivedRes = await request(app)
      .get('/api/notes?archived=true')
      .expect(200);
    expect(archivedRes.body.notes).toHaveLength(1);

    await request(app).delete(`/api/notes/${noteId}`).expect(204);
    await request(app).get(`/api/notes/${noteId}`).expect(404);
    db.close();
  });

  it('supports Tasks CRUD, subtasks, views, filtering, and batch apply', async () => {
    const db = createDatabase(':memory:');
    const app = createApp({
      db,
      aiProvider: new MockAiProvider(async () => '{}'),
    });

    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');

    const parentRes = await request(app)
      .post('/api/tasks')
      .send({
        title: 'Finish DSA Assignment',
        priority: 'urgent',
        dueDate: today,
        category: 'Study',
      })
      .expect(201);

    const parentId = parentRes.body.task.id as string;

    await request(app)
      .post('/api/tasks')
      .send({
        title: 'Implement Dijkstra algorithm',
        parentId,
      })
      .expect(201);

    const todayRes = await request(app).get('/api/tasks?view=today').expect(200);
    expect(todayRes.body.tasks).toHaveLength(1);
    expect(todayRes.body.tasks[0].subtasks).toHaveLength(1);

    const doneRes = await request(app)
      .patch(`/api/tasks/${parentId}`)
      .send({ status: 'completed' })
      .expect(200);
    expect(doneRes.body.task.completedAt).toBeTruthy();

    const completedView = await request(app)
      .get('/api/tasks?view=completed')
      .expect(200);
    expect(completedView.body.tasks).toHaveLength(1);

    const globalSearch = await request(app)
      .get('/api/search?q=DSA')
      .expect(200);
    expect(globalSearch.body.tasks).toHaveLength(1);

    db.close();
  });

  it('returns a clear 503 error when AI_API_KEY is missing (never fakes AI)', async () => {
    const db = createDatabase(':memory:');
    const unconfiguredProvider = new OpenAiCompatibleProvider({
      apiKey: '',
      baseUrl: 'https://api.example.test/v1',
      model: 'test-model',
    });
    const app = createApp({ db, aiProvider: unconfiguredProvider });

    const res = await request(app)
      .post('/api/ai/furnish')
      .send({
        line: 'had meeting with team today everyone finish by friday',
        blockType: 'paragraph',
      })
      .expect(503);

    expect(res.body.code).toBe('MISSING_API_KEY');
    expect(res.body.error).toContain('AI_API_KEY');
    db.close();
  });

  it('reports provider-neutral AI status without exposing configuration', async () => {
    const db = createDatabase(':memory:');
    const unconfiguredProvider = new OpenAiCompatibleProvider({
      apiKey: '',
      baseUrl: 'https://api.example.test/v1',
      model: 'test-model',
    });
    const app = createApp({ db, aiProvider: unconfiguredProvider });

    const res = await request(app).get('/api/ai/status').expect(200);

    expect(res.body).toMatchObject({
      configured: false,
      connected: false,
      provider: 'OpenAI-compatible',
      model: 'test-model',
      baseUrl: 'https://api.example.test/v1',
    });
    expect(res.body.error).toContain('AI_API_KEY');
    expect(JSON.stringify(res.body)).not.toContain('apiKey');
    db.close();
  });

  it('does not grant arbitrary browser origins access to the local API', async () => {
    const db = createDatabase(':memory:');
    const app = createApp({
      db,
      aiProvider: new MockAiProvider(async () => '{}'),
    });

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted.example')
      .expect(403);

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.body.error).toBe('Origin is not allowed.');
    db.close();
  });

  it('allows the known local development origin', async () => {
    const db = createDatabase(':memory:');
    const app = createApp({
      db,
      aiProvider: new MockAiProvider(async () => '{}'),
    });

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    db.close();
  });

  it('furnishes lines with structured JSON validation and strips <think> tags', async () => {
    const db = createDatabase(':memory:');
    const provider = new MockAiProvider(async () =>
      `<think>Fixing grammar while preserving Friday deadline.</think>
      {"changed": true, "furnishedText": "Had a meeting with the team today. Everyone agreed to finish their tasks by Friday.", "blockType": "paragraph"}`
    );
    const app = createApp({ db, aiProvider: provider });

    const res = await request(app)
      .post('/api/ai/furnish')
      .send({
        line: 'had meeting with team today everyone should finish there parts by friday',
        blockType: 'paragraph',
        noteTitle: 'Weekly Sync',
      })
      .expect(200);

    expect(res.body.changed).toBe(true);
    expect(res.body.furnishedText).toContain('Friday');
    db.close();
  });

  it('AI Task Assistant saves single task immediately and requires confirmation for multi-task plans', async () => {
    const db = createDatabase(':memory:');
    let mode: 'single' | 'multi' = 'single';

    const provider = new MockAiProvider(async () => {
      if (mode === 'single') {
        return JSON.stringify({
          intent: 'create_single',
          message: 'Created task.',
          creates: [
            {
              title: 'Submit project report',
              description: '',
              priority: 'high',
              status: 'todo',
              dueDate: '2026-12-18',
              category: 'Work',
              subtasks: [],
            },
          ],
          updates: [],
          deletes: [],
          highlights: [],
        });
      }
      return JSON.stringify({
        intent: 'create_multiple',
        message: 'Prepared 2 tasks for placement prep. Confirm to save.',
        creates: [
          {
            title: 'Revise Data Structures',
            priority: 'high',
            status: 'todo',
            dueDate: '2026-12-16',
            category: 'Study',
            subtasks: [{ title: 'Practice trees and graphs' }],
          },
          {
            title: 'Mock technical interview',
            priority: 'medium',
            status: 'todo',
            dueDate: '2026-12-19',
            category: 'Study',
            subtasks: [],
          },
        ],
        updates: [],
        deletes: [],
        highlights: [],
      });
    });

    const app = createApp({ db, aiProvider: provider });

    const singleRes = await request(app)
      .post('/api/ai/task-assist')
      .send({ prompt: 'Create a task to submit project report by Friday' })
      .expect(200);

    expect(singleRes.body.requiresConfirmation).toBe(false);
    expect(singleRes.body.createdTask.title).toBe('Submit project report');

    const listAfterSingle = await request(app).get('/api/tasks').expect(200);
    expect(listAfterSingle.body.tasks).toHaveLength(1);

    mode = 'multi';
    const multiRes = await request(app)
      .post('/api/ai/task-assist')
      .send({ prompt: 'Break placement preparation into smaller tasks' })
      .expect(200);

    expect(multiRes.body.requiresConfirmation).toBe(true);
    expect(multiRes.body.proposedCreates).toHaveLength(2);

    const listBeforeConfirm = await request(app).get('/api/tasks').expect(200);
    expect(listBeforeConfirm.body.tasks).toHaveLength(1);

    await request(app)
      .post('/api/tasks/batch')
      .send({ creates: multiRes.body.proposedCreates })
      .expect(200);

    const listAfterConfirm = await request(app).get('/api/tasks').expect(200);
    expect(listAfterConfirm.body.tasks).toHaveLength(3);

    db.close();
  });

  it('propagates AI provider errors cleanly', async () => {
    const db = createDatabase(':memory:');
    const failingProvider = new MockAiProvider(async () => {
      throw new AIProviderError('RATE_LIMITED', 'Rate limit hit', 429);
    });
    const app = createApp({ db, aiProvider: failingProvider });

    const res = await request(app)
      .post('/api/ai/furnish')
      .send({ line: 'test line to refine', blockType: 'paragraph' })
      .expect(429);

    expect(res.body.code).toBe('RATE_LIMITED');
    db.close();
  });
});
