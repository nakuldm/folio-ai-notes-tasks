import { Router } from 'express';
import { z } from 'zod';
import type { NotesRepository } from '../db/notesRepo.js';

const CreateNoteSchema = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  plainText: z.string().optional(),
  folder: z.string().optional(),
  tags: z.array(z.string()).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
});

const UpdateNoteSchema = CreateNoteSchema;

export function createNotesRouter(notesRepo: NotesRepository): Router {
  const router = Router();

  router.get('/meta', (_req, res) => {
    res.json({
      folders: notesRepo.listFolders(),
      tags: notesRepo.listAllTags(),
    });
  });

  router.post('/folders', (req, res) => {
    const parsed = z.object({ name: z.string().min(1).max(60) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Folder name is required.' });
      return;
    }
    notesRepo.ensureFolder(parsed.data.name);
    res.status(201).json({ folders: notesRepo.listFolders() });
  });

  router.delete('/folders/:name', (req, res) => {
    const name = decodeURIComponent(req.params.name);
    if (name === 'Personal') {
      res.status(400).json({ error: 'The default Personal folder cannot be deleted.' });
      return;
    }
    const deleted = notesRepo.deleteFolder(name);
    if (!deleted) {
      res.status(404).json({ error: 'Folder not found.' });
      return;
    }
    res.json({ folders: notesRepo.listFolders() });
  });

  router.get('/', (req, res) => {
    const { folder, tag, search, archived, pinned, sortBy, limit } = req.query;
    const notes = notesRepo.list({
      folder: typeof folder === 'string' ? folder : undefined,
      tag: typeof tag === 'string' ? tag : undefined,
      search: typeof search === 'string' ? search : undefined,
      archived:
        archived === 'true' ? true : archived === 'false' ? false : undefined,
      pinned: pinned === 'true' ? true : pinned === 'false' ? false : undefined,
      sortBy: sortBy === 'createdAt' ? 'createdAt' : 'updatedAt',
      limit: typeof limit === 'string' && !Number.isNaN(Number(limit)) ? Number(limit) : undefined,
    });
    res.json({ notes });
  });

  router.get('/:id', (req, res) => {
    const note = notesRepo.getById(req.params.id);
    if (!note) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ note });
  });

  router.post('/', (req, res) => {
    const parsed = CreateNoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid note payload.', details: parsed.error.flatten() });
      return;
    }
    const note = notesRepo.create(parsed.data);
    res.status(201).json({ note });
  });

  router.patch('/:id', (req, res) => {
    const parsed = UpdateNoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid note update payload.', details: parsed.error.flatten() });
      return;
    }
    const updated = notesRepo.update(req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ note: updated });
  });

  router.delete('/:id', (req, res) => {
    const deleted = notesRepo.delete(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.status(204).send();
  });

  return router;
}
