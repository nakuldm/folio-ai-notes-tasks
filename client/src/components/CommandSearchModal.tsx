import { CheckSquare, FileText, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GlobalSearchResults } from '../../../shared/types';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';

export function CommandSearchModal() {
  const { searchOpen, setSearchOpen, openNote, setActiveSection } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResults>({
    notes: [],
    tasks: [],
  });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      setQuery('');
      setResults({ notes: [], tasks: [] });
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ notes: [], tasks: [] });
      return;
    }

    const timer = setTimeout(() => {
      setLoading(true);
      api
        .globalSearch(trimmed)
        .then(setResults)
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 180);

    return () => clearTimeout(timer);
  }, [query, searchOpen]);

  if (!searchOpen) return null;

  const hasResults = results.notes.length > 0 || results.tasks.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/25 backdrop-blur-[2px] px-4"
      onClick={() => setSearchOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 shadow-popover overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-neutral-200/70 dark:border-neutral-800">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes and tasks…"
            className="flex-1 bg-transparent text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {!query.trim() ? (
            <p className="text-xs text-neutral-400 text-center py-8">
              Type to search across note titles, content, tags, and tasks.
            </p>
          ) : loading ? (
            <p className="text-xs text-neutral-400 text-center py-8">
              Searching…
            </p>
          ) : !hasResults ? (
            <p className="text-xs text-neutral-400 text-center py-8">
              No matching notes or tasks found.
            </p>
          ) : (
            <div className="space-y-3 p-1">
              {results.notes.length > 0 && (
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 px-2.5 mb-1">
                    Notes
                  </div>
                  <div className="space-y-0.5">
                    {results.notes.map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          openNote(note.id);
                          setSearchOpen(false);
                        }}
                        className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-subtle dark:hover:bg-subtle-dark transition-colors"
                      >
                        <FileText className="w-4 h-4 text-blush-500 mt-0.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {note.title || 'Untitled Note'}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {note.folder}
                            {note.plainText ? ` · ${note.plainText.slice(0, 80)}` : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.tasks.length > 0 && (
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 px-2.5 mb-1">
                    Tasks
                  </div>
                  <div className="space-y-0.5">
                    {results.tasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => {
                          setActiveSection('tasks');
                          setSearchOpen(false);
                        }}
                        className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-subtle dark:hover:bg-subtle-dark transition-colors"
                      >
                        <CheckSquare className="w-4 h-4 text-neutral-400 mt-0.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {task.title}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {task.category} · {task.priority}
                            {task.dueDate ? ` · Due ${task.dueDate.slice(0, 10)}` : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
