import { Router } from 'express';
import type { NotesRepository } from '../db/notesRepo.js';
import type { TasksRepository } from '../db/tasksRepo.js';

export function createSearchRouter(
  notesRepo: NotesRepository,
  tasksRepo: TasksRepository
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ notes: [], tasks: [] });
      return;
    }

    const notes = notesRepo.list({ search: q, archived: false, limit: 15 });
    const tasks = tasksRepo.list({ view: 'all', search: q }).slice(0, 15);
    res.json({ notes, tasks });
  });

  return router;
}
