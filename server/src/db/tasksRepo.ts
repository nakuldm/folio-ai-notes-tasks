import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import type {
  CreateTaskInput,
  Task,
  TaskPriority,
  TaskStatus,
  TaskView,
  UpdateTaskInput,
} from '../../../shared/types.js';

interface TaskRow {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  due_date: string | null;
  category: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    dueDate: row.due_date,
    category: row.category,
    parentId: row.parent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface ListTasksFilter {
  view?: TaskView;
  priority?: TaskPriority;
  status?: TaskStatus;
  category?: string;
  search?: string;
  sortBy?: 'dueDate' | 'priority' | 'createdAt' | 'updatedAt';
  includeSubtasksNested?: boolean;
}

export class TasksRepository {
  constructor(private readonly db: Database.Database) {}

  list(filter: ListTasksFilter = {}): Task[] {
    const rows = this.db
      .prepare('SELECT * FROM tasks ORDER BY created_at DESC')
      .all() as TaskRow[];

    const allTasks = rows.map(rowToTask);
    const subtasksByParent = new Map<string, Task[]>();

    for (const task of allTasks) {
      if (task.parentId) {
        const list = subtasksByParent.get(task.parentId) ?? [];
        list.push(task);
        subtasksByParent.set(task.parentId, list);
      }
    }

    // Attach subtasks to top-level tasks
    let topLevel = allTasks
      .filter((t) => !t.parentId)
      .map((t) => ({
        ...t,
        subtasks: (subtasksByParent.get(t.id) ?? []).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        ),
      }));

    const today = getTodayDateString();

    if (filter.view) {
      switch (filter.view) {
        case 'today':
          topLevel = topLevel.filter(
            (t) =>
              t.status !== 'completed' &&
              t.dueDate !== null &&
              t.dueDate.slice(0, 10) === today
          );
          break;
        case 'upcoming':
          topLevel = topLevel.filter(
            (t) =>
              t.status !== 'completed' &&
              t.dueDate !== null &&
              t.dueDate.slice(0, 10) > today
          );
          break;
        case 'overdue':
          topLevel = topLevel.filter(
            (t) =>
              t.status !== 'completed' &&
              t.dueDate !== null &&
              t.dueDate.slice(0, 10) < today
          );
          break;
        case 'completed':
          topLevel = topLevel.filter((t) => t.status === 'completed');
          break;
        case 'all':
        default:
          break;
      }
    }

    if (filter.priority) {
      topLevel = topLevel.filter((t) => t.priority === filter.priority);
    }

    if (filter.status) {
      topLevel = topLevel.filter((t) => t.status === filter.status);
    }

    if (filter.category && filter.category !== 'All') {
      topLevel = topLevel.filter(
        (t) => t.category.toLowerCase() === filter.category!.toLowerCase()
      );
    }

    if (filter.search && filter.search.trim()) {
      const q = filter.search.trim().toLowerCase();
      topLevel = topLevel.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.subtasks ?? []).some((st) => st.title.toLowerCase().includes(q))
      );
    }

    const sortBy = filter.sortBy ?? 'dueDate';
    topLevel.sort((a, b) => {
      // Completed tasks sink to bottom in 'all' view
      if (filter.view !== 'completed') {
        const aDone = a.status === 'completed' ? 1 : 0;
        const bDone = b.status === 'completed' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
      }

      if (sortBy === 'priority') {
        const diff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
        if (diff !== 0) return diff;
      } else if (sortBy === 'dueDate') {
        if (a.dueDate && b.dueDate) {
          const cmp = a.dueDate.localeCompare(b.dueDate);
          if (cmp !== 0) return cmp;
        } else if (a.dueDate) {
          return -1;
        } else if (b.dueDate) {
          return 1;
        }
      } else if (sortBy === 'updatedAt') {
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

    return topLevel;
  }

  listFlat(): Task[] {
    const rows = this.db
      .prepare('SELECT * FROM tasks ORDER BY created_at DESC')
      .all() as TaskRow[];
    return rows.map(rowToTask);
  }

  getById(id: string): Task | null {
    const row = this.db
      .prepare('SELECT * FROM tasks WHERE id = ?')
      .get(id) as TaskRow | undefined;
    if (!row) return null;

    const task = rowToTask(row);
    const subRows = this.db
      .prepare('SELECT * FROM tasks WHERE parent_id = ? ORDER BY created_at ASC')
      .all(id) as TaskRow[];
    task.subtasks = subRows.map(rowToTask);
    return task;
  }

  create(input: CreateTaskInput): Task {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const status: TaskStatus = input.status ?? 'todo';
    const completedAt = status === 'completed' ? now : null;

    this.db
      .prepare(
        `INSERT INTO tasks (id, title, description, priority, status, due_date, category, parent_id, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title.trim(),
        input.description?.trim() ?? '',
        input.priority ?? 'medium',
        status,
        input.dueDate ? input.dueDate.trim() : null,
        (input.category || 'General').trim() || 'General',
        input.parentId ?? null,
        now,
        now,
        completedAt
      );

    return this.getById(id)!;
  }

  update(id: string, input: UpdateTaskInput): Task | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextStatus = input.status ?? existing.status;
    let nextCompletedAt = existing.completedAt;

    if (nextStatus === 'completed' && existing.status !== 'completed') {
      nextCompletedAt = now;
    } else if (nextStatus !== 'completed') {
      nextCompletedAt = null;
    }

    this.db
      .prepare(
        `UPDATE tasks
         SET title = ?, description = ?, priority = ?, status = ?, due_date = ?, category = ?, parent_id = ?, updated_at = ?, completed_at = ?
         WHERE id = ?`
      )
      .run(
        input.title !== undefined ? input.title.trim() : existing.title,
        input.description !== undefined
          ? input.description.trim()
          : existing.description,
        input.priority ?? existing.priority,
        nextStatus,
        input.dueDate !== undefined
          ? input.dueDate
            ? input.dueDate.trim()
            : null
          : existing.dueDate,
        input.category !== undefined
          ? input.category.trim() || 'General'
          : existing.category,
        input.parentId !== undefined ? input.parentId : existing.parentId,
        now,
        nextCompletedAt,
        id
      );

    return this.getById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return result.changes > 0;
  }

  listCategories(): string[] {
    const rows = this.db
      .prepare(
        'SELECT DISTINCT category FROM tasks WHERE parent_id IS NULL ORDER BY category ASC'
      )
      .all() as Array<{ category: string }>;
    const defaults = new Set(['General', 'Work', 'Personal', 'Study']);
    for (const r of rows) {
      if (r.category) defaults.add(r.category);
    }
    return Array.from(defaults).sort((a, b) => a.localeCompare(b));
  }

  getSummary(): {
    total: number;
    completed: number;
    inProgress: number;
    todo: number;
    dueToday: number;
    overdue: number;
  } {
    const tasks = this.list({ view: 'all' });
    const today = getTodayDateString();
    let completed = 0;
    let inProgress = 0;
    let todo = 0;
    let dueToday = 0;
    let overdue = 0;

    for (const t of tasks) {
      if (t.status === 'completed') completed++;
      else if (t.status === 'in_progress') inProgress++;
      else todo++;

      if (t.status !== 'completed' && t.dueDate) {
        const d = t.dueDate.slice(0, 10);
        if (d === today) dueToday++;
        else if (d < today) overdue++;
      }
    }

    return {
      total: tasks.length,
      completed,
      inProgress,
      todo,
      dueToday,
      overdue,
    };
  }
}
