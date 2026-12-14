import { Router } from 'express';
import { z } from 'zod';
import type { PreferencesRepository } from '../db/preferencesRepo.js';

const UpdatePreferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  autoFurnishEnabled: z.boolean().optional(),
  furnishDebounceMs: z.number().int().min(200).max(1500).optional(),
  furnishStyle: z.enum(['balanced', 'concise', 'professional']).optional(),
  intelligentFormatting: z.boolean().optional(),
  editorFontSize: z.enum(['small', 'medium', 'large']).optional(),
  editorLineHeight: z.enum(['compact', 'comfortable', 'relaxed']).optional(),
  spellcheckEnabled: z.boolean().optional(),
  autosaveIntervalMs: z.number().int().min(500).max(10000).optional(),
  defaultView: z.enum(['home', 'notes', 'tasks']).optional(),
  remindersEnabled: z.boolean().optional(),
});

export function createPreferencesRouter(
  prefsRepo: PreferencesRepository
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ preferences: prefsRepo.get() });
  });

  router.patch('/', (req, res) => {
    const parsed = UpdatePreferencesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preferences update.', details: parsed.error.flatten() });
      return;
    }
    const preferences = prefsRepo.update(parsed.data);
    res.json({ preferences });
  });

  return router;
}
