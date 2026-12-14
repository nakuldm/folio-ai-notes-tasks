import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Circle,
  FilePlus2,
  FileText,
  Plus,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { Note, Task } from '../../../shared/types';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

interface HomePageProps {
  onQuickCreateTask: () => void;
}

export function HomePage({ onQuickCreateTask }: HomePageProps) {
  const {
    openNote,
    createQuickNote,
    setActiveSection,
    refreshSignal,
    pushToast,
    triggerRefresh,
  } = useApp();

  const [recentNotes, setRecentNotes] = useState<Note[]>([]);
  const [todayTasks, setTodayTasks] = useState<Task[]>([]);
  const [upcomingTasks, setUpcomingTasks] = useState<Task[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    completed: 0,
    inProgress: 0,
    todo: 0,
    dueToday: 0,
    overdue: 0,
  });
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [notes, today, upcoming, taskMeta] = await Promise.all([
        api.listNotes({ archived: false, sortBy: 'updatedAt', limit: 5 }),
        api.listTasks({ view: 'today' }),
        api.listTasks({ view: 'upcoming' }),
        api.getTaskSummary(),
      ]);
      setRecentNotes(notes);
      setTodayTasks(today);
      setUpcomingTasks(upcoming.slice(0, 5));
      setSummary(taskMeta.summary);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not load overview.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const toggleTaskDone = async (task: Task) => {
    const nextStatus = task.status === 'completed' ? 'todo' : 'completed';
    try {
      await api.updateTask(task.id, { status: nextStatus });
      triggerRefresh();
    } catch {
      pushToast('Could not update task status.', 'error');
    }
  };

  const completionPct =
    summary.total > 0
      ? Math.round((summary.completed / summary.total) * 100)
      : 0;

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto">
      {/* Header & Quick Actions */}
      <header className="flex flex-wrap items-end justify-between gap-4 mb-10">
        <div>
          <p className="text-xs font-medium text-neutral-400 dark:text-neutral-500 mb-1">
            {new Date().toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            {getGreeting()}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void createQuickNote()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blush-500 hover:bg-blush-600 text-white text-sm font-medium shadow-soft transition-colors"
          >
            <FilePlus2 className="w-4 h-4" />
            New Note
          </button>
          <button
            type="button"
            onClick={onQuickCreateTask}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-surface dark:bg-surface-dark border border-neutral-200/90 dark:border-neutral-800 hover:bg-subtle dark:hover:bg-subtle-dark text-neutral-800 dark:text-neutral-100 text-sm font-medium shadow-soft transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Task
          </button>
        </div>
      </header>

      {loading ? (
        <div className="text-sm text-neutral-400 py-12">Loading workspace…</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Columns: Recent Notes & Today's Tasks */}
          <div className="lg:col-span-2 space-y-6">
            {/* Recently Edited Notes */}
            <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Recently Edited Notes
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('notes')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-blush-600 dark:hover:text-blush-300 transition-colors"
                >
                  All notes <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {recentNotes.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-sm text-neutral-400 mb-3">
                    No notes yet. Start writing and let Folio refine as you go.
                  </p>
                  <button
                    type="button"
                    onClick={() => void createQuickNote()}
                    className="text-xs font-medium text-blush-600 dark:text-blush-300 hover:underline"
                  >
                    Create your first note
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                  {recentNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => openNote(note.id)}
                      className="w-full py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4 text-left group"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <FileText className="w-4 h-4 text-neutral-400 group-hover:text-blush-500 mt-0.5 shrink-0 transition-colors" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 group-hover:text-blush-600 dark:group-hover:text-blush-300 truncate transition-colors">
                            {note.title || 'Untitled Note'}
                          </div>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                            {note.plainText?.trim() || 'Empty note'}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] text-neutral-400 shrink-0 mt-0.5">
                        {formatRelativeTime(note.updatedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Today's Tasks */}
            <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Today&apos;s Tasks
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('tasks')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-blush-600 dark:hover:text-blush-300 transition-colors"
                >
                  Open tasks <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {todayTasks.length === 0 ? (
                <p className="text-sm text-neutral-400 py-6 text-center">
                  Nothing due today. Enjoy the calm.
                </p>
              ) : (
                <div className="space-y-2">
                  {todayTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-canvas/80 dark:bg-canvas-dark/70"
                    >
                      <button
                        type="button"
                        onClick={() => void toggleTaskDone(task)}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                      >
                        {task.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-blush-500 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-neutral-400 hover:text-blush-500 shrink-0" />
                        )}
                        <span className="text-sm text-neutral-800 dark:text-neutral-200 truncate">
                          {task.title}
                        </span>
                      </button>
                      <span className="text-[11px] capitalize px-2 py-0.5 rounded-full bg-subtle dark:bg-subtle-dark text-neutral-500">
                        {task.priority}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Minimal Completion Overview & Upcoming Deadlines */}
          <div className="space-y-6">
            {/* Task Completion Overview */}
            <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Progress
                </h2>
                <span className="text-xs font-medium text-blush-600 dark:text-blush-300">
                  {completionPct}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-subtle dark:bg-subtle-dark overflow-hidden mb-3">
                <div
                  className="h-full rounded-full bg-blush-500 transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {summary.completed} of {summary.total} tasks completed
                {summary.overdue > 0 ? ` · ${summary.overdue} overdue` : ''}
              </p>
            </section>

            {/* Upcoming Deadlines */}
            <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-5">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-4">
                Upcoming Deadlines
              </h2>

              {upcomingTasks.length === 0 ? (
                <p className="text-xs text-neutral-400 py-4">
                  No upcoming deadlines scheduled.
                </p>
              ) : (
                <div className="space-y-3">
                  {upcomingTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm text-neutral-800 dark:text-neutral-200 truncate">
                          {task.title}
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          {task.category}
                        </div>
                      </div>
                      {task.dueDate && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                          <Calendar className="w-3 h-3" />
                          {task.dueDate.slice(0, 10)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
