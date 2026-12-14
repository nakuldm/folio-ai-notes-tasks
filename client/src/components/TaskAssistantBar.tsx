import {
  ArrowRight,
  Check,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { TaskAssistResponse } from '../../../shared/types';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';

interface TaskAssistantBarProps {
  onTasksMutated: () => void;
}

const EXAMPLE_PROMPTS = [
  'Remind me to finish my DSA assignment tomorrow',
  'Break placement preparation into smaller tasks',
  'Prioritize my pending tasks',
  'Create a study plan for the next seven days',
];

export function TaskAssistantBar({ onTasksMutated }: TaskAssistantBarProps) {
  const { pushToast } = useApp();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<TaskAssistResponse | null>(null);
  const [selectedCreates, setSelectedCreates] = useState<Set<string>>(
    new Set()
  );

  const handleSubmit = async (e?: React.FormEvent, overridePrompt?: string) => {
    e?.preventDefault();
    const input = (overridePrompt ?? prompt).trim();
    if (!input || loading) return;

    setLoading(true);
    setResult(null);

    try {
      const res = await api.taskAssist(input);
      setResult(res);

      if (res.createdTask) {
        pushToast(res.message, 'success');
        setPrompt('');
        onTasksMutated();
      } else if (res.proposedCreates) {
        setSelectedCreates(new Set(res.proposedCreates.map((c) => c.tempId)));
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Task assistant request failed.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleProposedCreate = (tempId: string) => {
    setSelectedCreates((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  };

  const handleConfirmApply = async () => {
    if (!result || applying) return;
    setApplying(true);
    try {
      const creates = (result.proposedCreates ?? [])
        .filter((c) => selectedCreates.has(c.tempId))
        .map((c) => ({
          title: c.title,
          description: c.description,
          priority: c.priority,
          status: c.status,
          dueDate: c.dueDate,
          category: c.category,
          parentId: c.parentTaskId ?? null,
          subtasks: c.subtasks,
        }));

      const updates = (result.proposedUpdates ?? []).map((u) => ({
        taskId: u.taskId,
        changes: u.changes,
      }));

      const deletes = (result.proposedDeletes ?? []).map((d) => d.taskId);

      const applied = await api.applyTaskBatch({ creates, updates, deletes });
      const totalChanges =
        applied.created.length +
        applied.updated.length +
        applied.deleted.length;

      pushToast(
        `Saved ${totalChanges} ${totalChanges === 1 ? 'change' : 'changes'} to your tasks.`,
        'success'
      );
      setResult(null);
      setPrompt('');
      onTasksMutated();
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to apply task changes.',
        'error'
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 shadow-soft focus-within:border-blush-400 dark:focus-within:border-blush-500 transition-colors"
      >
        <Sparkles className="w-4 h-4 text-blush-500 shrink-0" />
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='Describe a task or plan naturally… e.g. "Finish project report by Friday"'
          className="flex-1 bg-transparent text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 outline-none"
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blush-500 hover:bg-blush-600 disabled:opacity-40 text-white text-xs font-medium transition-colors"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <>
              <span>Run</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </form>

      {/* Subtle quick examples when idle */}
      {!result && !loading && (
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setPrompt(ex);
                void handleSubmit(undefined, ex);
              }}
              className="text-[11px] px-2.5 py-1 rounded-full bg-subtle/80 dark:bg-subtle-dark text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {/* Preview / Result Card */}
      {result && (
        <div className="rounded-2xl bg-surface dark:bg-surface-dark border border-blush-200/80 dark:border-blush-600/40 shadow-card p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-blush-600 dark:text-blush-300 mb-0.5">
                AI Task Assistant
              </div>
              <p className="text-sm text-neutral-800 dark:text-neutral-200">
                {result.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Highlights (summarize / prioritize) */}
          {result.highlights && result.highlights.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {result.highlights.map((h) => (
                <div
                  key={`${h.taskId}-${h.title}`}
                  className="px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark text-xs"
                >
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                    {h.title}
                  </span>
                  <span className="text-neutral-500 dark:text-neutral-400">
                    {' — '}
                    {h.reason}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Proposed Creates */}
          {result.proposedCreates && result.proposedCreates.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                Proposed Tasks ({selectedCreates.size}/
                {result.proposedCreates.length})
              </div>
              {result.proposedCreates.map((item) => {
                const checked = selectedCreates.has(item.tempId);
                return (
                  <label
                    key={item.tempId}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-canvas dark:bg-canvas-dark cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleProposedCreate(item.tempId)}
                      className="mt-0.5 accent-blush-500"
                    />
                    <div className="flex-1 min-w-0 text-xs">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">
                        {item.title}
                      </div>
                      {item.description && (
                        <div className="text-neutral-500 mt-0.5">
                          {item.description}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 mt-1 text-[11px] text-neutral-500">
                        <span>Priority: {item.priority}</span>
                        <span>Category: {item.category}</span>
                        {item.dueDate && <span>Due: {item.dueDate}</span>}
                      </div>
                      {item.subtasks && item.subtasks.length > 0 && (
                        <ul className="mt-1.5 pl-3 border-l border-neutral-200 dark:border-neutral-700 space-y-0.5 text-[11px] text-neutral-500">
                          {item.subtasks.map((st, idx) => (
                            <li key={idx}>• {st.title}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          {/* Proposed Updates */}
          {result.proposedUpdates && result.proposedUpdates.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                Proposed Updates
              </div>
              {result.proposedUpdates.map((u) => (
                <div
                  key={u.taskId}
                  className="px-3 py-2 rounded-xl bg-canvas dark:bg-canvas-dark text-xs text-neutral-700 dark:text-neutral-300"
                >
                  <span className="font-medium">{u.taskTitle}</span> →{' '}
                  {Object.entries(u.changes)
                    .map(([k, v]) => `${k}: ${String(v)}`)
                    .join(', ')}
                </div>
              ))}
            </div>
          )}

          {/* Proposed Deletes */}
          {result.proposedDeletes && result.proposedDeletes.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-red-500">
                Proposed Deletions
              </div>
              {result.proposedDeletes.map((d) => (
                <div
                  key={d.taskId}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50/70 dark:bg-red-950/30 text-xs text-red-600 dark:text-red-300"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{d.taskTitle}</span>
                </div>
              ))}
            </div>
          )}

          {result.requiresConfirmation && (
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-neutral-500 hover:bg-subtle dark:hover:bg-subtle-dark"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleConfirmApply()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blush-500 hover:bg-blush-600 text-white text-xs font-medium transition-colors disabled:opacity-50"
              >
                {applying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Confirm & Save
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
