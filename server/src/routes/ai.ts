import { Router } from 'express';
import { z } from 'zod';
import { FurnishingService } from '../ai/furnishingService.js';
import { NoteAssistantService } from '../ai/noteAssistantService.js';
import { type AIProvider, AIProviderError } from '../ai/provider.js';
import { TaskAssistantService } from '../ai/taskAssistantService.js';
import type { TasksRepository } from '../db/tasksRepo.js';

const FurnishSchema = z.object({
  line: z.string().max(4000),
  blockType: z
    .enum(['paragraph', 'heading', 'listItem', 'taskItem'])
    .default('paragraph'),
  noteTitle: z.string().max(300).optional(),
  contextBefore: z.array(z.string().max(1000)).max(5).optional(),
  contextAfter: z.array(z.string().max(1000)).max(5).optional(),
  style: z.enum(['balanced', 'concise', 'professional']).optional(),
  intelligentFormatting: z.boolean().optional(),
});

const NoteAssistSchema = z.object({
  command: z.enum([
    'summarize',
    'organize',
    'revision_notes',
    'explain',
    'key_takeaways',
    'action_items',
    'checklist',
    'meeting_minutes',
    'professional',
    'simplify',
  ]),
  noteTitle: z.string().max(300).default(''),
  noteContent: z.string().max(40000),
  customPrompt: z.string().max(1000).optional(),
});

const TaskAssistSchema = z.object({
  prompt: z.string().min(1).max(2000),
});

export function createAiRouter(
  provider: AIProvider,
  tasksRepo: TasksRepository
): Router {
  const router = Router();
  const furnishingService = new FurnishingService(provider);
  const noteAssistantService = new NoteAssistantService(provider);
  const taskAssistantService = new TaskAssistantService(provider, tasksRepo);

  router.get('/status', async (req, res) => {
    const verify = req.query.verify === 'true';
    if (!verify) {
      res.json({
        configured: provider.isConfigured(),
        connected: false,
        provider: provider.name,
        model: provider.model,
        baseUrl: provider.baseUrl,
        error: provider.isConfigured()
          ? undefined
          : 'AI_API_KEY is not configured. Set AI_API_KEY or a supported provider alias, then restart the server.',
      });
      return;
    }

    const status = await provider.checkStatus();
    res.json(status);
  });

  router.post('/furnish', async (req, res) => {
    const parsed = FurnishSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid furnishing request.' });
      return;
    }

    try {
      const result = await furnishingService.furnishLine(parsed.data);
      res.json(result);
    } catch (err) {
      if (err instanceof AIProviderError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Unexpected error while furnishing line.' });
    }
  });

  router.post('/note-assist', async (req, res) => {
    const parsed = NoteAssistSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid note assistant request.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      for await (const chunk of noteAssistantService.streamCommand(
        parsed.data,
        controller.signal
      )) {
        res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Note assistant failed.';
      const code = err instanceof AIProviderError ? err.code : 'API_ERROR';
      res.write(`data: ${JSON.stringify({ error: message, code })}\n\n`);
      res.end();
    }
  });

  router.post('/task-assist', async (req, res) => {
    const parsed = TaskAssistSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a task prompt.' });
      return;
    }

    try {
      const result = await taskAssistantService.processPrompt(parsed.data.prompt);
      res.json(result);
    } catch (err) {
      if (err instanceof AIProviderError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Unexpected error in AI task assistant.' });
    }
  });

  return router;
}
