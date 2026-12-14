import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Underline from '@tiptap/extension-underline';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  CheckSquare,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RotateCcw,
  Sparkles,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Preferences } from '../../../shared/types';
import { api } from '../api/client';
import { BlockIdExtension } from './BlockIdExtension';
import {
  FurnishingExtension,
  applyFurnishedBlock,
  extractBlockContext,
  findBlockById,
  restoreOriginalBlock,
  setPendingFurnishDecorations,
} from './FurnishingExtension';
import { type FurnishRecord, FurnishingEngine } from './furnishingEngine';

interface RichTextEditorProps {
  noteId: string;
  noteTitle: string;
  content: string;
  preferences: Preferences;
  manualMode: boolean;
  onToggleManualMode: () => void;
  onChange: (html: string, plainText: string) => void;
  onFurnishError?: (message: string) => void;
}

export function RichTextEditor({
  noteId,
  noteTitle,
  content,
  preferences,
  manualMode,
  onToggleManualMode,
  onChange,
  onFurnishError,
}: RichTextEditorProps) {
  const [pendingCount, setPendingCount] = useState(0);
  const [lastRecord, setLastRecord] = useState<FurnishRecord | null>(null);

  const noteTitleRef = useRef(noteTitle);
  noteTitleRef.current = noteTitle;

  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;

  const manualModeRef = useRef(manualMode);
  manualModeRef.current = manualMode;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onFurnishErrorRef = useRef(onFurnishError);
  onFurnishErrorRef.current = onFurnishError;

  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  const engine = useMemo(
    () =>
      new FurnishingEngine(
        {
          furnishFn: (req, signal) => api.furnishLine(req, signal),
          getLiveBlockText: (blockId) => {
            const ed = editorRef.current;
            if (!ed || ed.isDestroyed) return null;
            const match = findBlockById(ed.state.doc, blockId);
            return match ? match.text : null;
          },
          applyFurnish: (blockId, expectedOriginalText, result) => {
            const ed = editorRef.current;
            if (!ed || ed.isDestroyed) return false;
            return applyFurnishedBlock(ed, blockId, expectedOriginalText, result);
          },
          onPendingChange: (pendingIds) => {
            setPendingCount(pendingIds.length);
            const ed = editorRef.current;
            if (ed && !ed.isDestroyed) {
              setPendingFurnishDecorations(ed, pendingIds);
            }
          },
          onFurnished: (record) => {
            setLastRecord(record);
          },
          onError: (_blockId, message) => {
            onFurnishErrorRef.current?.(message);
          },
        },
        preferences.furnishDebounceMs
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    engine.setDebounceMs(preferences.furnishDebounceMs);
  }, [engine, preferences.furnishDebounceMs]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder:
          'Write naturally… press Enter and Folio quietly refines your line as you keep going.',
      }),
      BlockIdExtension,
      FurnishingExtension.configure({
        onLineCompleted: (blockId) => {
          if (manualModeRef.current || !prefsRef.current.autoFurnishEnabled) {
            return;
          }
          const ed = editorRef.current;
          if (!ed || ed.isDestroyed) return;

          const match = findBlockById(ed.state.doc, blockId);
          if (!match || match.text.trim().length < 3) return;

          const { contextBefore, contextAfter } = extractBlockContext(
            ed.state.doc,
            blockId
          );

          engine.enqueue({
            blockId,
            text: match.text,
            blockType: match.blockType,
            noteTitle: noteTitleRef.current,
            contextBefore,
            contextAfter,
            style: prefsRef.current.furnishStyle,
            intelligentFormatting: prefsRef.current.intelligentFormatting,
          });
        },
      }),
    ],
    content,
    editorProps: {
      attributes: {
        spellcheck: String(preferences.spellcheckEnabled),
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChangeRef.current(ed.getHTML(), ed.getText({ blockSeparator: '\n' }));
    },
  });

  editorRef.current = editor;

  // Reset editor content cleanly when switching to a different note
  const prevNoteIdRef = useRef<string>(noteId);
  useEffect(() => {
    if (!editor) return;
    if (prevNoteIdRef.current !== noteId) {
      prevNoteIdRef.current = noteId;
      engine.reset();
      setLastRecord(null);
      setPendingCount(0);
      editor.commands.setContent(content || '', false);
    }
  }, [noteId, content, editor, engine]);

  // Also sync external content updates (e.g., applying AI Note Assistant output)
  useEffect(() => {
    if (!editor) return;
    if (content !== editor.getHTML() && prevNoteIdRef.current === noteId) {
      // Only overwrite when editor does not have focus (external programmatic apply)
      if (!editor.isFocused) {
        editor.commands.setContent(content || '', false);
      }
    }
  }, [content, editor, noteId]);

  useEffect(() => {
    return () => {
      engine.reset();
    };
  }, [engine]);

  const handleRestoreOriginal = () => {
    if (!editor || !lastRecord) return;
    const restored = restoreOriginalBlock(
      editor,
      lastRecord.blockId,
      lastRecord.originalText
    );
    if (restored) {
      engine.clearRecord(lastRecord.blockId);
      setLastRecord(null);
    }
  };

  const fontSizeClass =
    preferences.editorFontSize === 'small'
      ? 'text-[14px]'
      : preferences.editorFontSize === 'large'
        ? 'text-[17px]'
        : 'text-[15.5px]';

  const lineHeightClass =
    preferences.editorLineHeight === 'compact'
      ? 'leading-relaxed'
      : preferences.editorLineHeight === 'relaxed'
        ? 'leading-[1.9]'
        : 'leading-[1.75]';

  const autoActive = preferences.autoFurnishEnabled && !manualMode;

  if (!editor) return null;

  const ToolbarButton = ({
    onClick,
    active,
    title,
    children,
  }: {
    onClick: () => void;
    active?: boolean;
    title: string;
    children: React.ReactNode;
  }) => (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      title={title}
      className={`p-1.5 rounded-md transition-colors ${
        active
          ? 'bg-blush-100 text-blush-600 dark:bg-blush-600/25 dark:text-blush-200'
          : 'text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800'
      }`}
    >
      {children}
    </button>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Minimal Formatting & AI Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-neutral-200/70 dark:border-neutral-800">
        <div className="flex flex-wrap items-center gap-0.5">
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBold().run()}
            active={editor.isActive('bold')}
            title="Bold"
          >
            <Bold className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleItalic().run()}
            active={editor.isActive('italic')}
            title="Italic"
          >
            <Italic className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            active={editor.isActive('underline')}
            title="Underline"
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleStrike().run()}
            active={editor.isActive('strike')}
            title="Strikethrough"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHighlight().run()}
            active={editor.isActive('highlight')}
            title="Highlight"
          >
            <Highlighter className="w-3.5 h-3.5" />
          </ToolbarButton>

          <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          <ToolbarButton
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 1 }).run()
            }
            active={editor.isActive('heading', { level: 1 })}
            title="Heading 1"
          >
            <Heading1 className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
            active={editor.isActive('heading', { level: 2 })}
            title="Heading 2"
          >
            <Heading2 className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
            active={editor.isActive('heading', { level: 3 })}
            title="Heading 3"
          >
            <Heading3 className="w-3.5 h-3.5" />
          </ToolbarButton>

          <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            active={editor.isActive('bulletList')}
            title="Bullet List"
          >
            <List className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            active={editor.isActive('orderedList')}
            title="Numbered List"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleTaskList().run()}
            active={editor.isActive('taskList')}
            title="Checklist"
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            active={editor.isActive('blockquote')}
            title="Quote"
          >
            <Quote className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleCode().run()}
            active={editor.isActive('code')}
            title="Inline Code"
          >
            <Code className="w-3.5 h-3.5" />
          </ToolbarButton>

          <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-800 mx-1" />

          <ToolbarButton
            onClick={() => editor.chain().focus().undo().run()}
            title="Undo (Ctrl/Cmd+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().redo().run()}
            title="Redo"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </ToolbarButton>
        </div>

        {/* Auto-Furnishing Status & Controls */}
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-blush-600 dark:text-blush-400 px-2 py-1 rounded-full bg-blush-50 dark:bg-blush-600/15">
              <span className="w-1.5 h-1.5 rounded-full bg-blush-500 animate-pulse" />
              Refining{pendingCount > 1 ? ` (${pendingCount})` : '…'}
            </span>
          )}

          {lastRecord && (
            <button
              type="button"
              onClick={handleRestoreOriginal}
              title={`Restore original: "${lastRecord.originalText}"`}
              className="inline-flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300 hover:text-blush-600 dark:hover:text-blush-300 px-2.5 py-1 rounded-full border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-surface-dark transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Restore line
            </button>
          )}

          <button
            type="button"
            onClick={onToggleManualMode}
            title={
              autoActive
                ? 'Automatic AI furnishing is active. Click to switch to Manual writing mode.'
                : 'Manual writing mode is active. Click to enable automatic AI furnishing.'
            }
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
              autoActive
                ? 'border-blush-200 bg-blush-50 text-blush-600 dark:border-blush-600/40 dark:bg-blush-600/15 dark:text-blush-200'
                : 'border-neutral-200 bg-subtle text-neutral-600 dark:border-neutral-700 dark:bg-subtle-dark dark:text-neutral-400'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            {autoActive ? 'Auto-Furnish On' : 'Manual Mode'}
          </button>
        </div>
      </div>

      {/* Editor Surface */}
      <div
        className={`folio-editor flex-1 overflow-y-auto pr-1 ${fontSizeClass} ${lineHeightClass} text-neutral-800 dark:text-neutral-200`}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
