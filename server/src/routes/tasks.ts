import { Router } from 'express';
import { z } from 'zod';
import type {
  Task,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '../../../shared/types.js';
import type { TasksRepository } from '../db/tasksRepo.js';

const PrioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
const StatusSchema = z.enum(['todo', 'in_progress', 'completed']);

const CreateTaskSchema = z.object({
  title: z.string().min(1, 'Task title is required').max(300),
  description: z.string().max(4000).optional(),
  priority: PrioritySchema.optional(),
  status: StatusSchema.optional(),
  dueDate: z.string().nullable().optional(),
  category: z.string().max(80).optional(),
  parentId: z.string().nullable().optional(),
});

const UpdateTaskSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  description: z.string().max(4000).optional(),
  priority: PrioritySchema.optional(),
  status: StatusSchema.optional(),
  dueDate: z.string().nullable().optional(),
  category: z.string().max(80).optional(),
  parentId: z.string().nullable().optional(),
});

const BatchApplySchema = z.object({
  creates: z
    .array(
      CreateTaskSchema.extend({
        subtasks: z
          .array(
            z.object({
              title: z.string().min(1).max(300),
              description: z.string().optional(),
              priority: PrioritySchema.optional(),
              dueDate: z.string().nullable().optional(),
            })
          )
          .optional(),
      })
    )
    .optional()
    .default([]),
  updates: z
    .array(
      z.object({
        taskId: z.string().min(1),
        changes: UpdateTaskSchema,
      })
    )
    .optional()
    .default([]),
  deletes: z.array(z.string().min(1)).optional().default([]),
});

export function createTasksRouter(tasksRepo: TasksRepository): Router {
  const router = Router();

  router.get('/summary', (_req, res) => {
    res.json({
      summary: tasksRepo.getSummary(),
      categories: tasksRepo.listCategories(),
    });
  });

  router.get('/', (req, res) => {
    const { view, priority, status, category, search, sortBy } = req.query;
    const validViews = new Set(['all', 'today', 'upcoming', 'overdue', 'completed']);
    const validPriorities = new Set(['low', 'medium', 'high', 'urgent']);
    const validStatuses = new Set(['todo', 'in_progress', 'completed']);
    const validSorts = new Set(['dueDate', 'priority', 'createdAt', 'updatedAt']);

    const tasks = tasksRepo.list({
      view:
        typeof view === 'string' && validViews.has(view)
          ? (view as TaskView)
          : 'all',
      priority:
        typeof priority === 'string' && validPriorities.has(priority)
          ? (priority as TaskPriority)
          : undefined,
      status:
        typeof status === 'string' && validStatuses.has(status)
          ? (status as TaskStatus)
          : undefined,
      category: typeof category === 'string' ? category : undefined,
      search: typeof search === 'string' ? search : undefined,
      sortBy:
        typeof sortBy === 'string' && validSorts.has(sortBy)
          ? (sortBy as 'dueDate' | 'priority' | 'createdAt' | 'updatedAt')
          : 'dueDate',
    });

    res.json({ tasks });
  });

  router.get('/:id', (req, res) => {
    const task = tasksRepo.getById(req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task });
  });

  router.post('/', (req, res) => {
    const parsed = CreateTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task payload.', details: parsed.error.flatten() });
      return;
    }
    const task = tasksRepo.create(parsed.data);
    res.status(201).json({ task });
  });

  router.post('/batch', (req, res) => {
    const parsed = BatchApplySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid batch task payload.', details: parsed.error.flatten() });
      return;
    }

    const created: Task[] = [];
    const updated: Task[] = [];
    const deleted: string[] = [];

    for (const item of parsed.data.creates) {
      const parent = tasksRepo.create({
        title: item.title,
        description: item.description,
        priority: item.priority,
        status: item.status,
        dueDate: item.dueDate,
        category: item.category,
        parentId: item.parentId ?? null,
      });

      if (item.subtasks && item.subtasks.length > 0) {
        for (const sub of item.subtasks) {
          tasksRepo.create({
            title: sub.title,
            description: sub.description,
            priority: sub.priority ?? parent.priority,
            status: 'todo',
            dueDate: sub.dueDate ?? parent.dueDate,
            category: parent.category,
            parentId: parent.id,
          });
        }
      }

      created.push(tasksRepo.getById(parent.id)!);
    }

    for (const upd of parsed.data.updates) {
      const resTask = tasksRepo.update(upd.taskId, upd.changes);
      if (resTask) updated.push(resTask);
    }

    for (const delId of parsed.data.deletes) {
      if (tasksRepo.delete(delId)) {
        deleted.push(delId);
      }
    }

    res.status(200).json({ created, updated, deleted });
  });

  router.patch('/:id', (req, res) => {
    const parsed = UpdateTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task update payload.', details: parsed.error.flatten() });
      return;
    }
    const task = tasksRepo.update(req.params.id, parsed.data);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task });
  });

  router.delete('/:id', (req, res) => {
    const deleted = tasksRepo.delete(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.status(204).send();
  });

  return router;
}
