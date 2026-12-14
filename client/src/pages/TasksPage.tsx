import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  Task,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '../../../shared/types';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TaskAssistantBar } from '../components/TaskAssistantBar';
import { useApp } from '../context/AppContext';

const VIEWS: Array<{ id: TaskView; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Completed' },
];

const PRIORITY_STYLES: Record<TaskPriority, string> = {
  low: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400',
  medium:
    'bg-stone-100 text-stone-700 dark:bg-neutral-800 dark:text-neutral-300',
  high: 'bg-blush-50 text-blush-600 dark:bg-blush-600/20 dark:text-blush-200',
  urgent: 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300',
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  completed: 'Completed',
};

interface TasksPageProps {
  externalCreateTrigger: number;
}

export function TasksPage({ externalCreateTrigger }: TasksPageProps) {
  const { pushToast, refreshSignal, triggerRefresh } = useApp();

  const [view, setView] = useState<TaskView>('all');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<string[]>([
    'General',
    'Work',
    'Personal',
    'Study',
  ]);
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority' | 'createdAt'>(
    'dueDate'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>(
    {}
  );

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formPriority, setFormPriority] = useState<TaskPriority>('medium');
  const [formStatus, setFormStatus] = useState<TaskStatus>('todo');
  const [formDueDate, setFormDueDate] = useState('');
  const [formCategory, setFormCategory] = useState('General');

  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);

  const loadTasks = useCallback(async () => {
    try {
      const [fetched, meta] = await Promise.all([
        api.listTasks({
          view,
          priority: (priorityFilter || undefined) as TaskPriority | undefined,
          status: (statusFilter || undefined) as TaskStatus | undefined,
          category: categoryFilter,
          search: searchQuery || undefined,
          sortBy,
        }),
        api.getTaskSummary(),
      ]);
      setTasks(fetched);
      setCategories(meta.categories);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not load tasks.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [
    view,
    priorityFilter,
    statusFilter,
    categoryFilter,
    searchQuery,
    sortBy,
    pushToast,
  ]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks, refreshSignal]);

  const openCreateModal = useCallback(() => {
    setEditingTask(null);
    setFormTitle('');
    setFormDesc('');
    setFormPriority('medium');
    setFormStatus('todo');
    setFormDueDate('');
    setFormCategory('General');
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreateModal();
    }
  }, [externalCreateTrigger, openCreateModal]);

  const openEditModal = (task: Task) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDesc(task.description);
    setFormPriority(task.priority);
    setFormStatus(task.status);
    setFormDueDate(task.dueDate ? task.dueDate.slice(0, 10) : '');
    setFormCategory(task.category);
    setModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;

    try {
      if (editingTask) {
        await api.updateTask(editingTask.id, {
          title: formTitle.trim(),
          description: formDesc.trim(),
          priority: formPriority,
          status: formStatus,
          dueDate: formDueDate || null,
          category: formCategory.trim() || 'General',
        });
        pushToast('Task updated.', 'success');
      } else {
        await api.createTask({
          title: formTitle.trim(),
          description: formDesc.trim(),
          priority: formPriority,
          status: formStatus,
          dueDate: formDueDate || null,
          category: formCategory.trim() || 'General',
        });
        pushToast('Task created.', 'success');
      }
      setModalOpen(false);
      triggerRefresh();
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not save task.',
        'error'
      );
    }
  };

  const handleToggleComplete = async (task: Task) => {
    const nextStatus: TaskStatus =
      task.status === 'completed' ? 'todo' : 'completed';
    try {
      await api.updateTask(task.id, { status: nextStatus });
      triggerRefresh();
    } catch {
      pushToast('Could not update task.', 'error');
    }
  };

  const handleStatusChange = async (task: Task, status: TaskStatus) => {
    try {
      await api.updateTask(task.id, { status });
      triggerRefresh();
    } catch {
      pushToast('Could not update status.', 'error');
    }
  };

  const handleAddSubtask = async (parentTask: Task) => {
    const title = (subtaskDrafts[parentTask.id] ?? '').trim();
    if (!title) return;
    try {
      await api.createTask({
        title,
        priority: parentTask.priority,
        category: parentTask.category,
        parentId: parentTask.id,
      });
      setSubtaskDrafts((prev) => ({ ...prev, [parentTask.id]: '' }));
      triggerRefresh();
    } catch {
      pushToast('Could not add subtask.', 'error');
    }
  };

  const handleDeleteTask = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteTask(deleteTarget.id);
      setDeleteTarget(null);
      pushToast('Task deleted.', 'info');
      triggerRefresh();
    } catch {
      pushToast('Could not delete task.', 'error');
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Tasks
          </h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            Describe tasks naturally or manage them directly below.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blush-500 hover:bg-blush-600 text-white text-sm font-medium shadow-soft transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Task
        </button>
      </header>

      {/* Natural Language AI Task Assistant */}
      <TaskAssistantBar onTasksMutated={triggerRefresh} />

      {/* Views & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-subtle/80 dark:bg-subtle-dark">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                view === v.id
                  ? 'bg-surface dark:bg-surface-dark text-neutral-900 dark:text-neutral-100 shadow-soft'
                  : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800">
            <Search className="w-3.5 h-3.5 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter…"
              className="w-28 bg-transparent text-xs outline-none text-neutral-800 dark:text-neutral-200"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 outline-none"
          >
            <option value="">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 outline-none"
          >
            <option value="">All Statuses</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 outline-none"
          >
            <option value="All">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as 'dueDate' | 'priority' | 'createdAt'
              )
            }
            className="text-xs px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 outline-none"
          >
            <option value="dueDate">Sort: Due Date</option>
            <option value="priority">Sort: Priority</option>
            <option value="createdAt">Sort: Newest</option>
          </select>
        </div>
      </div>

      {/* Task List */}
      {loading ? (
        <div className="text-sm text-neutral-400 py-12 text-center">
          Loading tasks…
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 py-14 text-center">
          <p className="text-sm text-neutral-400 mb-3">
            No tasks in this view yet.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="text-xs font-medium text-blush-600 dark:text-blush-300 hover:underline"
          >
            Create a task manually
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {tasks.map((task) => {
            const expanded = expandedIds.has(task.id);
            const subtasks = task.subtasks ?? [];
            const doneSubtasks = subtasks.filter(
              (st) => st.status === 'completed'
            ).length;
            const isOverdue =
              task.status !== 'completed' &&
              task.dueDate !== null &&
              task.dueDate.slice(0, 10) < todayIso;

            return (
              <div
                key={task.id}
                className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-soft transition-colors"
              >
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleComplete(task)}
                    className="mt-0.5 text-neutral-400 hover:text-blush-500 transition-colors shrink-0"
                    title={
                      task.status === 'completed'
                        ? 'Mark incomplete'
                        : 'Mark complete'
                    }
                  >
                    {task.status === 'completed' ? (
                      <CheckCircle2 className="w-5 h-5 text-blush-500" />
                    ) : (
                      <Circle className="w-5 h-5" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          task.status === 'completed'
                            ? 'line-through text-neutral-400'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {task.title}
                      </span>
                      <span
                        className={`text-[10.5px] font-medium capitalize px-2 py-0.5 rounded-full ${PRIORITY_STYLES[task.priority]}`}
                      >
                        {task.priority}
                      </span>
                      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-subtle dark:bg-subtle-dark text-neutral-500 dark:text-neutral-400">
                        {task.category}
                      </span>
                    </div>

                    {task.description && (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                        {task.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-neutral-400">
                      {task.dueDate && (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            isOverdue ? 'text-red-500 font-medium' : ''
                          }`}
                        >
                          <Calendar className="w-3 h-3" />
                          {task.dueDate.slice(0, 10)}
                          {isOverdue ? ' (Overdue)' : ''}
                        </span>
                      )}

                      <select
                        value={task.status}
                        onChange={(e) =>
                          void handleStatusChange(
                            task,
                            e.target.value as TaskStatus
                          )
                        }
                        className="bg-transparent text-neutral-500 dark:text-neutral-400 outline-none cursor-pointer"
                      >
                        {(Object.keys(STATUS_LABELS) as TaskStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          )
                        )}
                      </select>

                      <button
                        type="button"
                        onClick={() => toggleExpanded(task.id)}
                        className="inline-flex items-center gap-1 hover:text-neutral-700 dark:hover:text-neutral-200"
                      >
                        {expanded ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                        {subtasks.length > 0
                          ? `Subtasks (${doneSubtasks}/${subtasks.length})`
                          : 'Add subtasks'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(task)}
                      title="Edit task"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-subtle dark:hover:bg-subtle-dark"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(task)}
                      title="Delete task"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Subtasks Drawer */}
                {expanded && (
                  <div className="px-12 pb-4 pt-1 border-t border-neutral-100 dark:border-neutral-800/80 space-y-2">
                    {subtasks.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between gap-2 text-xs py-1"
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleComplete(st)}
                          className="flex items-center gap-2 text-left flex-1 min-w-0"
                        >
                          {st.status === 'completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blush-500 shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          )}
                          <span
                            className={
                              st.status === 'completed'
                                ? 'line-through text-neutral-400'
                                : 'text-neutral-700 dark:text-neutral-300'
                            }
                          >
                            {st.title}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(st)}
                          className="text-neutral-400 hover:text-red-500"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleAddSubtask(task);
                      }}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={subtaskDrafts[task.id] ?? ''}
                        onChange={(e) =>
                          setSubtaskDrafts((prev) => ({
                            ...prev,
                            [task.id]: e.target.value,
                          }))
                        }
                        placeholder="Add a subtask…"
                        className="flex-1 text-xs px-2.5 py-1.5 rounded-lg bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 outline-none"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 rounded-lg bg-subtle dark:bg-subtle-dark hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-200"
                      >
                        Add
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] px-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveTask(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 shadow-popover p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {editingTask ? 'Edit Task' : 'New Task'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-neutral-400 hover:text-neutral-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-neutral-500 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="What needs to be done?"
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none focus:border-blush-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-500 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Optional details…"
                  className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none focus:border-blush-400 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1">
                    Priority
                  </label>
                  <select
                    value={formPriority}
                    onChange={(e) =>
                      setFormPriority(e.target.value as TaskPriority)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as TaskStatus)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="General"
                    className="w-full px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 text-sm outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 rounded-xl text-sm text-neutral-500 hover:bg-subtle dark:hover:bg-subtle-dark"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blush-500 hover:bg-blush-600 text-white text-sm font-medium transition-colors"
              >
                {editingTask ? 'Save Changes' : 'Create Task'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this task?"
        description={`"${deleteTarget?.title}" and any subtasks will be permanently deleted.`}
        confirmLabel="Delete"
        onConfirm={() => void handleDeleteTask()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
