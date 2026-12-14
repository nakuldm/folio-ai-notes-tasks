import type Database from 'better-sqlite3';
import type { Preferences } from '../../../shared/types.js';

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'light',
  autoFurnishEnabled: true,
  furnishDebounceMs: 380,
  furnishStyle: 'balanced',
  intelligentFormatting: true,
  editorFontSize: 'medium',
  editorLineHeight: 'comfortable',
  spellcheckEnabled: true,
  autosaveIntervalMs: 1200,
  defaultView: 'home',
  remindersEnabled: true,
};

export class PreferencesRepository {
  constructor(private readonly db: Database.Database) {}

  get(): Preferences {
    const row = this.db
      .prepare('SELECT data FROM preferences WHERE id = 1')
      .get() as { data: string } | undefined;

    if (!row) {
      this.save(DEFAULT_PREFERENCES);
      return { ...DEFAULT_PREFERENCES };
    }

    try {
      const parsed = JSON.parse(row.data) as Partial<Preferences>;
      return {
        ...DEFAULT_PREFERENCES,
        ...parsed,
      };
    } catch {
      return { ...DEFAULT_PREFERENCES };
    }
  }

  update(patch: Partial<Preferences>): Preferences {
    const current = this.get();
    const next: Preferences = {
      ...current,
      ...patch,
    };
    this.save(next);
    return next;
  }

  private save(prefs: Preferences): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO preferences (id, data, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(prefs), now);
  }
}
