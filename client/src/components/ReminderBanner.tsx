import { Bell, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Task } from '../../../shared/types';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';

/**
 * Honest in-app deadline reminder banner that checks due-today and overdue
 * tasks while Folio is open (no fake background OS notifications).
 */
export function ReminderBanner() {
  const { preferences, setActiveSection, refreshSignal } = useApp();
  const [overdueTasks, setOverdueTasks] = useState<Task[]>([]);
  const [todayTasks, setTodayTasks] = useState<Task[]>([]);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!preferences.remindersEnabled) return;

    const checkDeadlines = async () => {
      try {
        const [overdue, today] = await Promise.all([
          api.listTasks({ view: 'overdue' }),
          api.listTasks({ view: 'today' }),
        ]);
        setOverdueTasks(overdue);
        setTodayTasks(today);
      } catch {
        // Ignore transient network errors
      }
    };

    void checkDeadlines();
    const interval = setInterval(checkDeadlines, 60_000 * 5);
    return () => clearInterval(interval);
  }, [preferences.remindersEnabled, refreshSignal]);

  if (
    !preferences.remindersEnabled ||
    dismissed ||
    (overdueTasks.length === 0 && todayTasks.length === 0)
  ) {
    return null;
  }

  const parts: string[] = [];
  if (overdueTasks.length > 0) {
    parts.push(
      `${overdueTasks.length} overdue ${overdueTasks.length === 1 ? 'task' : 'tasks'}`
    );
  }
  if (todayTasks.length > 0) {
    parts.push(
      `${todayTasks.length} due today`
    );
  }

  return (
    <div className="mx-6 mt-4 mb-1 flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-blush-50/90 dark:bg-blush-600/15 border border-blush-200/70 dark:border-blush-600/30 text-xs text-neutral-800 dark:text-neutral-200">
      <div className="flex items-center gap-2.5">
        <Bell className="w-3.5 h-3.5 text-blush-600 dark:text-blush-300 shrink-0" />
        <span>
          <strong className="font-medium">Deadline reminder:</strong>{' '}
          {parts.join(' and ')}.
        </span>
        <button
          type="button"
          onClick={() => setActiveSection('tasks')}
          className="font-medium text-blush-600 dark:text-blush-300 hover:underline"
        >
          View tasks
        </button>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
        title="Dismiss reminder"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
