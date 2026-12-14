import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/database.js';
import { NotesRepository } from '../src/db/notesRepo.js';
import { PreferencesRepository } from '../src/db/preferencesRepo.js';
import { TasksRepository } from '../src/db/tasksRepo.js';

const tempFiles: string[] = [];

afterEach(() => {
  for (const file of tempFiles.splice(0)) {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(file + suffix)) fs.unlinkSync(file + suffix);
      } catch {
        // ignore cleanup error
      }
    }
  }
});

describe('SQLite Persistence Across Restarts', () => {
  it('persists notes, tasks, subtasks, and preferences after closing and reopening DB', () => {
    const dbPath = path.join(
      os.tmpdir(),
      `folio-restart-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    tempFiles.push(dbPath);

    // Session 1: Create data
    const db1 = createDatabase(dbPath);
    const notes1 = new NotesRepository(db1);
    const tasks1 = new TasksRepository(db1);
    const prefs1 = new PreferencesRepository(db1);

    const createdNote = notes1.create({
      title: 'Sprint Planning',
      content: '<p>Finalize roadmap by Friday.</p>',
      plainText: 'Finalize roadmap by Friday.',
      folder: 'Work',
      tags: ['sprint', 'q4'],
      pinned: true,
    });

    const parentTask = tasks1.create({
      title: 'Prepare presentation',
      priority: 'high',
      status: 'in_progress',
      dueDate: '2026-12-20',
      category: 'Work',
    });

    const subtask = tasks1.create({
      title: 'Export charts',
      parentId: parentTask.id,
      priority: 'medium',
    });

    prefs1.update({
      theme: 'dark',
      autoFurnishEnabled: false,
      furnishDebounceMs: 420,
    });

    db1.close();

    // Session 2: Reopen DB (simulates app restart)
    const db2 = createDatabase(dbPath);
    const notes2 = new NotesRepository(db2);
    const tasks2 = new TasksRepository(db2);
    const prefs2 = new PreferencesRepository(db2);

    const fetchedNote = notes2.getById(createdNote.id);
    expect(fetchedNote).not.toBeNull();
    expect(fetchedNote?.title).toBe('Sprint Planning');
    expect(fetchedNote?.pinned).toBe(true);
    expect(fetchedNote?.tags).toEqual(['sprint', 'q4']);

    const fetchedTask = tasks2.getById(parentTask.id);
    expect(fetchedTask).not.toBeNull();
    expect(fetchedTask?.status).toBe('in_progress');
    expect(fetchedTask?.subtasks).toHaveLength(1);
    expect(fetchedTask?.subtasks?.[0].id).toBe(subtask.id);

    const fetchedPrefs = prefs2.get();
    expect(fetchedPrefs.theme).toBe('dark');
    expect(fetchedPrefs.autoFurnishEnabled).toBe(false);
    expect(fetchedPrefs.furnishDebounceMs).toBe(420);

    db2.close();
  });
});
