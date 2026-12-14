import {
  Archive,
  ArchiveRestore,
  FolderPlus,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '../../../shared/types';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { NoteAssistantPanel } from '../components/NoteAssistantPanel';
import { useApp } from '../context/AppContext';
import { RichTextEditor } from '../editor/RichTextEditor';

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function NotesPage() {
  const {
    selectedNoteId,
    setSelectedNoteId,
    preferences,
    pushToast,
    refreshSignal,
    triggerRefresh,
  } = useApp();

  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<string[]>(['Personal']);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('All');
  const [activeTag, setActiveTag] = useState<string>('');
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<'updatedAt' | 'createdAt'>('updatedAt');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Active editor state
  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftPlainText, setDraftPlainText] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>(
    'saved'
  );
  const [manualMode, setManualMode] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [newFolderInput, setNewFolderInput] = useState('');
  const [addingFolder, setAddingFolder] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{
    id: string;
    title: string;
    content: string;
    plainText: string;
  } | null>(null);

  const flushSave = useCallback(async () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    setSaveState('saving');
    try {
      const updated = await api.updateNote(pending.id, {
        title: pending.title,
        content: pending.content,
        plainText: pending.plainText,
      });
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      setActiveNote((prev) => (prev?.id === updated.id ? updated : prev));
      setSaveState('saved');
    } catch (err) {
      setSaveState('unsaved');
      pushToast(
        err instanceof Error ? err.message : 'Autosave failed.',
        'error'
      );
    }
  }, [pushToast]);

  // Flush unsaved changes before browser unload or page unmount
  useEffect(() => {
    const onBeforeUnload = () => {
      if (pendingSaveRef.current) {
        void flushSave();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      void flushSave();
    };
  }, [flushSave]);

  // Ctrl/Cmd + S immediate save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (pendingSaveRef.current) {
          void flushSave();
          pushToast('Note saved.', 'success');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSave, pushToast]);

  const fetchNotes = useCallback(async () => {
    try {
      const [fetchedNotes, meta] = await Promise.all([
        api.listNotes({
          folder: activeFolder,
          tag: activeTag || undefined,
          search: searchQuery || undefined,
          archived: showArchived,
          sortBy,
        }),
        api.getNotesMeta(),
      ]);
      setNotes(fetchedNotes);
      setFolders(meta.folders);
      setAllTags(meta.tags);

      if (selectedNoteId) {
        const match = fetchedNotes.find((n) => n.id === selectedNoteId);
        if (match) {
          setActiveNote(match);
          setDraftTitle(match.title);
          setDraftContent(match.content);
          setDraftPlainText(match.plainText);
        }
      } else if (fetchedNotes.length > 0 && !activeNote) {
        const first = fetchedNotes[0];
        setSelectedNoteId(first.id);
        setActiveNote(first);
        setDraftTitle(first.title);
        setDraftContent(first.content);
        setDraftPlainText(first.plainText);
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not load notes.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [
    activeFolder,
    activeTag,
    searchQuery,
    showArchived,
    sortBy,
    selectedNoteId,
    setSelectedNoteId,
    pushToast,
    activeNote,
  ]);

  useEffect(() => {
    void fetchNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeFolder,
    activeTag,
    searchQuery,
    showArchived,
    sortBy,
    refreshSignal,
  ]);

  const selectNote = async (note: Note) => {
    if (activeNote?.id === note.id) return;
    await flushSave();
    setSelectedNoteId(note.id);
    setActiveNote(note);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftPlainText(note.plainText);
    setSaveState('saved');
  };

  const scheduleAutosave = (
    id: string,
    title: string,
    content: string,
    plainText: string
  ) => {
    pendingSaveRef.current = { id, title, content, plainText };
    setSaveState('unsaved');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void flushSave();
    }, preferences.autosaveIntervalMs);
  };

  const handleCreateNote = async () => {
    await flushSave();
    try {
      const created = await api.createNote({
        title: '',
        content: '',
        plainText: '',
        folder: activeFolder === 'All' ? 'Personal' : activeFolder,
      });
      setNotes((prev) => [created, ...prev]);
      setSelectedNoteId(created.id);
      setActiveNote(created);
      setDraftTitle('');
      setDraftContent('');
      setDraftPlainText('');
      setSaveState('saved');
      triggerRefresh();
    } catch {
      pushToast('Failed to create note.', 'error');
    }
  };

  const handleTogglePin = async () => {
    if (!activeNote) return;
    await flushSave();
    try {
      const updated = await api.updateNote(activeNote.id, {
        pinned: !activeNote.pinned,
      });
      setActiveNote(updated);
      triggerRefresh();
    } catch {
      pushToast('Could not update pin status.', 'error');
    }
  };

  const handleToggleArchive = async () => {
    if (!activeNote) return;
    await flushSave();
    try {
      await api.updateNote(activeNote.id, {
        archived: !activeNote.archived,
      });
      pushToast(
        activeNote.archived ? 'Note restored from archive.' : 'Note archived.',
        'info'
      );
      setActiveNote(null);
      setSelectedNoteId(null);
      triggerRefresh();
    } catch {
      pushToast('Could not update archive status.', 'error');
    }
  };

  const handleDeleteNote = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteNote(deleteTarget.id);
      setNotes((prev) => prev.filter((n) => n.id !== deleteTarget.id));
      if (activeNote?.id === deleteTarget.id) {
        setActiveNote(null);
        setSelectedNoteId(null);
      }
      setDeleteTarget(null);
      pushToast('Note deleted.', 'info');
      triggerRefresh();
    } catch {
      pushToast('Failed to delete note.', 'error');
    }
  };

  const handleFolderChange = async (folder: string) => {
    if (!activeNote) return;
    try {
      const updated = await api.updateNote(activeNote.id, { folder });
      setActiveNote(updated);
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    } catch {
      pushToast('Failed to move note.', 'error');
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !newTagInput.trim()) return;
    const nextTags = Array.from(
      new Set([...activeNote.tags, newTagInput.trim()])
    );
    try {
      const updated = await api.updateNote(activeNote.id, { tags: nextTags });
      setActiveNote(updated);
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      setNewTagInput('');
      triggerRefresh();
    } catch {
      pushToast('Failed to add tag.', 'error');
    }
  };

  const handleRemoveTag = async (tag: string) => {
    if (!activeNote) return;
    const nextTags = activeNote.tags.filter((t) => t !== tag);
    try {
      const updated = await api.updateNote(activeNote.id, { tags: nextTags });
      setActiveNote(updated);
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      triggerRefresh();
    } catch {
      pushToast('Failed to remove tag.', 'error');
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderInput.trim()) return;
    try {
      const updatedFolders = await api.createFolder(newFolderInput.trim());
      setFolders(updatedFolders);
      setActiveFolder(newFolderInput.trim());
      setNewFolderInput('');
      setAddingFolder(false);
    } catch {
      pushToast('Could not create folder.', 'error');
    }
  };

  const handleReplaceFromAssistant = async (
    html: string,
    plainText: string
  ) => {
    if (!activeNote) return;
    setDraftContent(html);
    setDraftPlainText(plainText);
    const updated = await api.updateNote(activeNote.id, {
      content: html,
      plainText,
    });
    setActiveNote(updated);
    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    pushToast('Applied AI transformation to note.', 'success');
  };

  const handleAppendFromAssistant = async (html: string, plainText: string) => {
    if (!activeNote) return;
    const combinedHtml = `${draftContent}${html}`;
    const combinedPlain = `${draftPlainText}\n\n${plainText}`.trim();
    setDraftContent(combinedHtml);
    setDraftPlainText(combinedPlain);
    const updated = await api.updateNote(activeNote.id, {
      content: combinedHtml,
      plainText: combinedPlain,
    });
    setActiveNote(updated);
    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    pushToast('Appended AI output to note.', 'success');
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Notes List Sidebar */}
      <div className="w-72 shrink-0 border-r border-neutral-200/80 dark:border-neutral-800 bg-canvas dark:bg-canvas-dark flex flex-col">
        <div className="p-4 space-y-3 border-b border-neutral-200/70 dark:border-neutral-800">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {showArchived ? 'Archived' : 'Notes'}
            </h2>
            <button
              type="button"
              onClick={() => void handleCreateNote()}
              title="New Note (Ctrl/Cmd+N)"
              className="p-1.5 rounded-lg bg-blush-500 hover:bg-blush-600 text-white transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Search Notes */}
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800">
            <Search className="w-3.5 h-3.5 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes…"
              className="flex-1 bg-transparent text-xs text-neutral-800 dark:text-neutral-200 placeholder:text-neutral-400 outline-none"
            />
          </div>

          {/* Folders & Sort */}
          <div className="flex items-center gap-1.5">
            <select
              value={activeFolder}
              onChange={(e) => setActiveFolder(e.target.value)}
              className="flex-1 text-xs px-2 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 outline-none"
            >
              <option value="All">All Folders</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAddingFolder((v) => !v)}
              title="New Folder"
              className="p-1.5 rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-surface dark:bg-surface-dark text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {addingFolder && (
            <form onSubmit={(e) => void handleCreateFolder(e)} className="flex gap-1.5">
              <input
                type="text"
                value={newFolderInput}
                onChange={(e) => setNewFolderInput(e.target.value)}
                placeholder="Folder name…"
                className="flex-1 text-xs px-2.5 py-1.5 rounded-lg bg-surface dark:bg-surface-dark border border-neutral-200 dark:border-neutral-700 outline-none"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg bg-blush-500 text-white text-xs font-medium"
              >
                Add
              </button>
            </form>
          )}

          {/* Filter Row */}
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className={`px-2 py-0.5 rounded-md ${
                  !showArchived
                    ? 'bg-blush-100 text-blush-600 dark:bg-blush-600/20 dark:text-blush-200 font-medium'
                    : 'text-neutral-500 hover:text-neutral-800'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className={`px-2 py-0.5 rounded-md ${
                  showArchived
                    ? 'bg-blush-100 text-blush-600 dark:bg-blush-600/20 dark:text-blush-200 font-medium'
                    : 'text-neutral-500 hover:text-neutral-800'
                }`}
              >
                Archived
              </button>
            </div>
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'updatedAt' | 'createdAt')
              }
              className="bg-transparent text-neutral-500 dark:text-neutral-400 outline-none cursor-pointer"
            >
              <option value="updatedAt">Last edited</option>
              <option value="createdAt">Created</option>
            </select>
          </div>

          {/* Tag Filter */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {allTags.slice(0, 8).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(activeTag === tag ? '' : tag)}
                  className={`text-[10.5px] px-2 py-0.5 rounded-full transition-colors ${
                    activeTag === tag
                      ? 'bg-blush-500 text-white'
                      : 'bg-subtle dark:bg-subtle-dark text-neutral-500 dark:text-neutral-400 hover:text-neutral-900'
                  }`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Notes List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loading ? (
            <p className="text-xs text-neutral-400 text-center py-8">Loading…</p>
          ) : notes.length === 0 ? (
            <div className="text-center py-10 px-4">
              <p className="text-xs text-neutral-400 mb-2">
                {showArchived ? 'No archived notes.' : 'No notes match this view.'}
              </p>
              {!showArchived && (
                <button
                  type="button"
                  onClick={() => void handleCreateNote()}
                  className="text-xs font-medium text-blush-600 dark:text-blush-300 hover:underline"
                >
                  Create a note
                </button>
              )}
            </div>
          ) : (
            notes.map((note) => {
              const selected = activeNote?.id === note.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => void selectNote(note)}
                  className={`w-full text-left p-3 rounded-xl transition-colors ${
                    selected
                      ? 'bg-surface dark:bg-surface-dark shadow-soft border border-blush-200/80 dark:border-blush-600/40'
                      : 'hover:bg-surface/60 dark:hover:bg-surface-dark/60 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {note.title || 'Untitled Note'}
                    </span>
                    {note.pinned && (
                      <Pin className="w-3 h-3 text-blush-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 mt-1 leading-relaxed">
                    {note.plainText?.trim() || 'Start typing…'}
                  </p>
                  <div className="flex items-center justify-between mt-2 text-[10.5px] text-neutral-400">
                    <span>{note.folder}</span>
                    <span>{formatTimestamp(note.updatedAt)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Editor Main Workspace */}
      <div className="flex-1 flex flex-col bg-surface dark:bg-surface-dark min-w-0">
        {!activeNote ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
            <h3 className="text-lg font-medium text-neutral-800 dark:text-neutral-200">
              Select a note or start a new one
            </h3>
            <p className="text-sm text-neutral-400 mt-1 max-w-sm">
              Write naturally without worrying about polish—press Enter and Folio
              quietly refines each line in the background.
            </p>
            <button
              type="button"
              onClick={() => void handleCreateNote()}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blush-500 hover:bg-blush-600 text-white text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Note
            </button>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 px-8 lg:px-14 py-6 max-w-4xl w-full mx-auto">
            {/* Top Note Meta & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2 text-xs text-neutral-400">
                <select
                  value={activeNote.folder}
                  onChange={(e) => void handleFolderChange(e.target.value)}
                  className="bg-subtle dark:bg-subtle-dark text-neutral-700 dark:text-neutral-300 px-2.5 py-1 rounded-lg outline-none cursor-pointer"
                >
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <span>·</span>
                <span>
                  {saveState === 'saving'
                    ? 'Saving…'
                    : saveState === 'unsaved'
                      ? 'Unsaved changes'
                      : `Edited ${formatTimestamp(activeNote.updatedAt)}`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAssistantOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    assistantOpen
                      ? 'bg-blush-500 text-white'
                      : 'bg-blush-50 text-blush-600 hover:bg-blush-100 dark:bg-blush-600/20 dark:text-blush-200'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Assistant
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                  title={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-subtle dark:hover:bg-subtle-dark"
                >
                  {activeNote.pinned ? (
                    <PinOff className="w-4 h-4 text-blush-500" />
                  ) : (
                    <Pin className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleArchive()}
                  title={activeNote.archived ? 'Restore note' : 'Archive note'}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-subtle dark:hover:bg-subtle-dark"
                >
                  {activeNote.archived ? (
                    <ArchiveRestore className="w-4 h-4" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeNote)}
                  title="Delete note"
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Title Input */}
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => {
                const nextTitle = e.target.value;
                setDraftTitle(nextTitle);
                scheduleAutosave(
                  activeNote.id,
                  nextTitle,
                  draftContent,
                  draftPlainText
                );
              }}
              placeholder="Note title"
              className="text-3xl font-semibold tracking-tight bg-transparent text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-300 dark:placeholder:text-neutral-700 outline-none mb-3"
            />

            {/* Tags Bar */}
            <div className="flex flex-wrap items-center gap-1.5 mb-5">
              <Tag className="w-3.5 h-3.5 text-neutral-400 mr-0.5" />
              {activeNote.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-subtle dark:bg-subtle-dark text-neutral-600 dark:text-neutral-300"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => void handleRemoveTag(tag)}
                    className="text-neutral-400 hover:text-neutral-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <form onSubmit={(e) => void handleAddTag(e)} className="inline-flex">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  placeholder="Add tag…"
                  className="text-xs bg-transparent text-neutral-600 dark:text-neutral-300 placeholder:text-neutral-400 outline-none w-24"
                />
              </form>
            </div>

            {/* TipTap Editor with Real-Time AI Furnishing */}
            <div className="flex-1 min-h-0">
              <RichTextEditor
                noteId={activeNote.id}
                noteTitle={draftTitle}
                content={draftContent}
                preferences={preferences}
                manualMode={manualMode}
                onToggleManualMode={() => setManualMode((v) => !v)}
                onChange={(html, plainText) => {
                  setDraftContent(html);
                  setDraftPlainText(plainText);
                  scheduleAutosave(activeNote.id, draftTitle, html, plainText);
                }}
                onFurnishError={(msg) => pushToast(msg, 'error')}
              />
            </div>
          </div>
        )}
      </div>

      {/* AI Note Assistant Slide-Over */}
      {activeNote && (
        <NoteAssistantPanel
          open={assistantOpen}
          noteTitle={draftTitle}
          notePlainText={draftPlainText}
          onClose={() => setAssistantOpen(false)}
          onReplaceNote={(html, plain) =>
            void handleReplaceFromAssistant(html, plain)
          }
          onAppendToNote={(html, plain) =>
            void handleAppendFromAssistant(html, plain)
          }
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this note?"
        description={`"${deleteTarget?.title || 'Untitled Note'}" will be permanently removed.`}
        confirmLabel="Delete"
        onConfirm={() => void handleDeleteNote()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
