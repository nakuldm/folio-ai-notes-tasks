import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import type {
  CreateNoteInput,
  Note,
  UpdateNoteInput,
} from '../../../shared/types.js';

interface NoteRow {
  id: string;
  title: string;
  content: string;
  plain_text: string;
  folder: string;
  tags: string;
  pinned: number;
  archived: number;
  created_at: string;
  updated_at: string;
}

function rowToNote(row: NoteRow): Note {
  let parsedTags: string[] = [];
  try {
    const raw = JSON.parse(row.tags);
    if (Array.isArray(raw)) {
      parsedTags = raw.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    parsedTags = [];
  }

  return {
    id: row.id,
    title: row.title,
    content: row.content,
    plainText: row.plain_text,
    folder: row.folder,
    tags: parsedTags,
    pinned: Boolean(row.pinned),
    archived: Boolean(row.archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ListNotesFilter {
  folder?: string;
  tag?: string;
  search?: string;
  archived?: boolean;
  pinned?: boolean;
  sortBy?: 'updatedAt' | 'createdAt';
  limit?: number;
}

export class NotesRepository {
  constructor(private readonly db: Database.Database) {}

  list(filter: ListNotesFilter = {}): Note[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (typeof filter.archived === 'boolean') {
      conditions.push('archived = ?');
      params.push(filter.archived ? 1 : 0);
    }

    if (typeof filter.pinned === 'boolean') {
      conditions.push('pinned = ?');
      params.push(filter.pinned ? 1 : 0);
    }

    if (filter.folder && filter.folder !== 'All') {
      conditions.push('folder = ?');
      params.push(filter.folder);
    }

    if (filter.search && filter.search.trim()) {
      const pattern = `%${filter.search.trim()}%`;
      conditions.push(
        '(title LIKE ? COLLATE NOCASE OR plain_text LIKE ? COLLATE NOCASE OR tags LIKE ? COLLATE NOCASE)'
      );
      params.push(pattern, pattern, pattern);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortColumn =
      filter.sortBy === 'createdAt' ? 'created_at' : 'updated_at';
    const limitClause =
      typeof filter.limit === 'number' && filter.limit > 0
        ? `LIMIT ${Math.floor(filter.limit)}`
        : '';

    const sql = `
      SELECT * FROM notes
      ${whereClause}
      ORDER BY pinned DESC, ${sortColumn} DESC
      ${limitClause}
    `;

    const rows = this.db.prepare(sql).all(...params) as NoteRow[];
    let notes = rows.map(rowToNote);

    if (filter.tag && filter.tag.trim()) {
      const target = filter.tag.trim().toLowerCase();
      notes = notes.filter((n) =>
        n.tags.some((t) => t.toLowerCase() === target)
      );
    }

    return notes;
  }

  getById(id: string): Note | null {
    const row = this.db
      .prepare('SELECT * FROM notes WHERE id = ?')
      .get(id) as NoteRow | undefined;
    return row ? rowToNote(row) : null;
  }

  create(input: CreateNoteInput): Note {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const folder = (input.folder || 'Personal').trim() || 'Personal';
    const tags = Array.isArray(input.tags)
      ? Array.from(new Set(input.tags.map((t) => t.trim()).filter(Boolean)))
      : [];

    this.ensureFolder(folder);

    this.db
      .prepare(
        `INSERT INTO notes (id, title, content, plain_text, folder, tags, pinned, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title ?? '',
        input.content ?? '',
        input.plainText ?? '',
        folder,
        JSON.stringify(tags),
        input.pinned ? 1 : 0,
        input.archived ? 1 : 0,
        now,
        now
      );

    return this.getById(id)!;
  }

  update(id: string, input: UpdateNoteInput): Note | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextFolder =
      input.folder !== undefined
        ? input.folder.trim() || 'Personal'
        : existing.folder;
    const nextTags =
      input.tags !== undefined
        ? Array.from(new Set(input.tags.map((t) => t.trim()).filter(Boolean)))
        : existing.tags;

    this.ensureFolder(nextFolder);

    this.db
      .prepare(
        `UPDATE notes
         SET title = ?, content = ?, plain_text = ?, folder = ?, tags = ?, pinned = ?, archived = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.title !== undefined ? input.title : existing.title,
        input.content !== undefined ? input.content : existing.content,
        input.plainText !== undefined ? input.plainText : existing.plainText,
        nextFolder,
        JSON.stringify(nextTags),
        input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing.pinned ? 1 : 0,
        input.archived !== undefined
          ? input.archived
            ? 1
            : 0
          : existing.archived
            ? 1
            : 0,
        now,
        id
      );

    return this.getById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM notes WHERE id = ?').run(id);
    return result.changes > 0;
  }

  listFolders(): string[] {
    const rows = this.db
      .prepare('SELECT name FROM folders ORDER BY name ASC')
      .all() as Array<{ name: string }>;
    return rows.map((r) => r.name);
  }

  ensureFolder(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.db
      .prepare('INSERT OR IGNORE INTO folders (name, created_at) VALUES (?, ?)')
      .run(clean, new Date().toISOString());
  }

  deleteFolder(name: string): boolean {
    const clean = name.trim();
    if (!clean || clean === 'Personal') return false;
    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE notes SET folder = ? WHERE folder = ?')
        .run('Personal', clean);
      const res = this.db
        .prepare('DELETE FROM folders WHERE name = ?')
        .run(clean);
      return res.changes > 0;
    });
    return tx();
  }

  listAllTags(): string[] {
    const rows = this.db
      .prepare('SELECT tags FROM notes WHERE archived = 0')
      .all() as Array<{ tags: string }>;
    const tagSet = new Set<string>();
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.tags);
        if (Array.isArray(parsed)) {
          for (const t of parsed) {
            if (typeof t === 'string' && t.trim()) {
              tagSet.add(t.trim());
            }
          }
        }
      } catch {
        // ignore malformed json
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }
}
