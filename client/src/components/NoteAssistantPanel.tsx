import {
  Check,
  Loader2,
  Plus,
  Sparkles,
  StopCircle,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { NoteAssistCommand } from '../../../shared/types';
import { api } from '../api/client';
import { markdownToTipTapHtml } from '../editor/markdownToHtml';

const NOTE_COMMANDS: Array<{
  id: NoteAssistCommand;
  label: string;
  hint: string;
}> = [
  { id: 'summarize', label: 'Summarize note', hint: 'Concise overview of key points' },
  { id: 'organize', label: 'Organize notes', hint: 'Clean headings and logical flow' },
  { id: 'revision_notes', label: 'Revision notes', hint: 'Structured study format' },
  { id: 'explain', label: 'Explain concepts', hint: 'Clarify complex ideas simply' },
  { id: 'key_takeaways', label: 'Key takeaways', hint: 'Prioritized highlights' },
  { id: 'action_items', label: 'Generate action items', hint: 'Extract tasks and next steps' },
  { id: 'checklist', label: 'Turn into checklist', hint: 'Convert into checkable items' },
  { id: 'meeting_minutes', label: 'Meeting minutes', hint: 'Summary, decisions & actions' },
  { id: 'professional', label: 'Make professional', hint: 'Polished workplace tone' },
  { id: 'simplify', label: 'Simplify writing', hint: 'Shorter, clearer phrasing' },
];

interface NoteAssistantPanelProps {
  open: boolean;
  noteTitle: string;
  notePlainText: string;
  onClose: () => void;
  onReplaceNote: (html: string, plainText: string) => void;
  onAppendToNote: (html: string, plainText: string) => void;
}

export function NoteAssistantPanel({
  open,
  noteTitle,
  notePlainText,
  onClose,
  onReplaceNote,
  onAppendToNote,
}: NoteAssistantPanelProps) {
  const [activeCommand, setActiveCommand] = useState<NoteAssistCommand | null>(
    null
  );
  const [output, setOutput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const outputCanBeApplied = Boolean(output.trim()) && !error;

  const runCommand = async (command: NoteAssistCommand) => {
    if (!notePlainText.trim()) {
      setError('Write some content in your note first.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveCommand(command);
    setOutput('');
    setError(null);
    setStreaming(true);

    try {
      await api.streamNoteAssist(
        {
          command,
          noteTitle,
          noteContent: notePlainText,
        },
        (chunk) => {
          setOutput((prev) => prev + chunk);
        },
        controller.signal
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error ? err.message : 'AI Note Assistant failed.'
        );
      }
    } finally {
      setStreaming(false);
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const handleApplyReplace = () => {
    if (!outputCanBeApplied) return;
    const html = markdownToTipTapHtml(output);
    onReplaceNote(html, output);
    setOutput('');
    setActiveCommand(null);
    onClose();
  };

  const handleApplyAppend = () => {
    if (!outputCanBeApplied) return;
    const html = markdownToTipTapHtml(output);
    onAppendToNote(html, output);
    setOutput('');
    setActiveCommand(null);
    onClose();
  };

  return (
    <aside className="w-80 shrink-0 border-l border-neutral-200/80 dark:border-neutral-800 bg-surface dark:bg-surface-dark flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-neutral-200/70 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blush-500" />
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Note Assistant
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            stopStreaming();
            onClose();
          }}
          className="p-1 rounded-md text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 gap-1.5">
          {NOTE_COMMANDS.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              disabled={streaming}
              onClick={() => void runCommand(cmd.id)}
              className={`w-full text-left px-3 py-2 rounded-xl border transition-colors ${
                activeCommand === cmd.id
                  ? 'border-blush-300 bg-blush-50/70 dark:border-blush-600/50 dark:bg-blush-600/15'
                  : 'border-neutral-200/70 dark:border-neutral-800 hover:bg-subtle dark:hover:bg-subtle-dark'
              } disabled:opacity-50`}
            >
              <div className="text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
                {cmd.label}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {cmd.hint}
              </div>
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/80 dark:border-red-900/50 text-xs text-red-600 dark:text-red-300">
            {error}
          </div>
        )}

        {(streaming || output) && (
          <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-canvas dark:bg-canvas-dark p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                Preview
              </span>
              {streaming && (
                <button
                  type="button"
                  onClick={stopStreaming}
                  className="inline-flex items-center gap-1 text-[11px] text-blush-600 hover:underline"
                >
                  <StopCircle className="w-3 h-3" />
                  Stop
                </button>
              )}
            </div>

            {streaming && !output ? (
              <div className="flex items-center gap-2 text-xs text-neutral-400 py-4">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blush-500" />
                Thinking…
              </div>
            ) : (
              <div className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                {output}
              </div>
            )}

            {!streaming && output && (
              <div className="pt-2 border-t border-neutral-200/70 dark:border-neutral-800 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!outputCanBeApplied}
                  onClick={handleApplyReplace}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blush-500 hover:bg-blush-600 text-white text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  Replace
                </button>
                <button
                  type="button"
                  disabled={!outputCanBeApplied}
                  onClick={handleApplyAppend}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-surface dark:bg-surface-dark hover:bg-subtle dark:hover:bg-subtle-dark text-xs font-medium text-neutral-700 dark:text-neutral-200 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Append
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOutput('');
                    setActiveCommand(null);
                  }}
                  className="px-2 py-1.5 rounded-lg text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                >
                  Discard
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
