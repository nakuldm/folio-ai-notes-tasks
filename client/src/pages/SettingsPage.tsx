import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AIStatusResponse,
  FurnishingStyle,
  ThemeMode,
} from '../../../shared/types';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';

export function SettingsPage() {
  const { preferences, updatePreferences, pushToast } = useApp();
  const [aiStatus, setAiStatus] = useState<AIStatusResponse | null>(null);
  const [testingAi, setTestingAi] = useState(false);

  const checkAi = async (verify: boolean) => {
    setTestingAi(true);
    try {
      const status = await api.getAiStatus(verify);
      setAiStatus(status);
      if (verify) {
        pushToast(
          status.connected
            ? `Connected to ${status.provider} (${status.model}, ${status.latencyMs}ms).`
            : status.error || 'Could not verify the AI endpoint connection.',
          status.connected ? 'success' : 'error'
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Status check failed.',
        'error'
      );
    } finally {
      setTestingAi(false);
    }
  };

  useEffect(() => {
    void checkAi(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="h-full overflow-y-auto px-8 py-8 max-w-3xl mx-auto space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          Settings
        </h1>
        <p className="text-xs text-neutral-400 mt-1">
          Customize appearance, real-time AI furnishing, and editor behavior.
        </p>
      </header>

      {/* AI Connection Status */}
      <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              AI Connection
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              Configured server-side via <code>AI_API_KEY</code> or a supported provider alias.
            </p>
          </div>
          <button
            type="button"
            disabled={testingAi}
            onClick={() => void checkAi(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-canvas dark:bg-canvas-dark hover:bg-subtle dark:hover:bg-subtle-dark text-xs font-medium text-neutral-700 dark:text-neutral-200 transition-colors disabled:opacity-50"
          >
            {testingAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Test Connection
          </button>
        </div>

        {aiStatus && (
          <div className="rounded-xl bg-canvas dark:bg-canvas-dark p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2">
              {aiStatus.connected ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : aiStatus.configured ? (
                <CheckCircle2 className="w-4 h-4 text-blush-500" />
              ) : (
                <XCircle className="w-4 h-4 text-red-500" />
              )}
              <span className="font-medium text-neutral-800 dark:text-neutral-200">
                {aiStatus.connected
                  ? `Live connection verified (${aiStatus.latencyMs}ms)`
                  : aiStatus.configured
                    ? 'API key detected (click Test Connection to verify live)'
                    : 'API key not configured'}
              </span>
            </div>
            <div className="text-neutral-500 dark:text-neutral-400 space-y-0.5 pl-6">
              <div>Provider: {aiStatus.provider}</div>
              <div>Model: {aiStatus.model}</div>
              <div>Endpoint: {aiStatus.baseUrl}</div>
              {aiStatus.error && (
                <div className="text-red-500 pt-1">{aiStatus.error}</div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* AI Furnishing Preferences */}
      <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-6 space-y-5">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Automatic AI Furnishing
        </h2>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Enable automatic furnishing
            </div>
            <div className="text-xs text-neutral-400">
              Quietly refine completed lines after you press Enter.
            </div>
          </div>
          <input
            type="checkbox"
            checked={preferences.autoFurnishEnabled}
            onChange={(e) =>
              void updatePreferences({ autoFurnishEnabled: e.target.checked })
            }
            className="w-4 h-4 accent-blush-500 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Intelligent formatting
            </div>
            <div className="text-xs text-neutral-400">
              Detect headings, lists, and checklists automatically when helpful.
            </div>
          </div>
          <input
            type="checkbox"
            checked={preferences.intelligentFormatting}
            onChange={(e) =>
              void updatePreferences({
                intelligentFormatting: e.target.checked,
              })
            }
            className="w-4 h-4 accent-blush-500 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Refinement style
            </div>
            <div className="text-xs text-neutral-400">
              How Folio polishes your prose.
            </div>
          </div>
          <select
            value={preferences.furnishStyle}
            onChange={(e) =>
              void updatePreferences({
                furnishStyle: e.target.value as FurnishingStyle,
              })
            }
            className="text-xs px-3 py-1.5 rounded-lg bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 outline-none"
          >
            <option value="balanced">Balanced</option>
            <option value="concise">Concise</option>
            <option value="professional">Professional</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Processing delay ({preferences.furnishDebounceMs} ms)
            </div>
            <div className="text-xs text-neutral-400">
              Short debounce after pressing Enter before sending a line.
            </div>
          </div>
          <input
            type="range"
            min={300}
            max={600}
            step={20}
            value={preferences.furnishDebounceMs}
            onChange={(e) =>
              void updatePreferences({
                furnishDebounceMs: Number(e.target.value),
              })
            }
            className="w-36 accent-blush-500"
          />
        </div>
      </section>

      {/* Appearance & Editor */}
      <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-6 space-y-5">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Appearance & Editor
        </h2>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Theme
            </div>
            <div className="text-xs text-neutral-400">
              Choose light, dark, or match your system.
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-subtle dark:bg-subtle-dark">
            {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void updatePreferences({ theme: t })}
                className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                  preferences.theme === t
                    ? 'bg-surface dark:bg-surface-dark text-neutral-900 dark:text-neutral-100 shadow-soft'
                    : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            Editor font size
          </div>
          <select
            value={preferences.editorFontSize}
            onChange={(e) =>
              void updatePreferences({
                editorFontSize: e.target.value as 'small' | 'medium' | 'large',
              })
            }
            className="text-xs px-3 py-1.5 rounded-lg bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 outline-none"
          >
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            Editor line spacing
          </div>
          <select
            value={preferences.editorLineHeight}
            onChange={(e) =>
              void updatePreferences({
                editorLineHeight: e.target.value as
                  | 'compact'
                  | 'comfortable'
                  | 'relaxed',
              })
            }
            className="text-xs px-3 py-1.5 rounded-lg bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 outline-none"
          >
            <option value="compact">Compact</option>
            <option value="comfortable">Comfortable</option>
            <option value="relaxed">Relaxed</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            Browser spellcheck
          </div>
          <input
            type="checkbox"
            checked={preferences.spellcheckEnabled}
            onChange={(e) =>
              void updatePreferences({ spellcheckEnabled: e.target.checked })
            }
            className="w-4 h-4 accent-blush-500 cursor-pointer"
          />
        </div>
      </section>

      {/* Application Preferences */}
      <section className="rounded-2xl bg-surface dark:bg-surface-dark border border-neutral-200/75 dark:border-neutral-800 shadow-card p-6 space-y-5">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Application
        </h2>

        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            Default starting view
          </div>
          <select
            value={preferences.defaultView}
            onChange={(e) =>
              void updatePreferences({
                defaultView: e.target.value as 'home' | 'notes' | 'tasks',
              })
            }
            className="text-xs px-3 py-1.5 rounded-lg bg-canvas dark:bg-canvas-dark border border-neutral-200/80 dark:border-neutral-800 outline-none"
          >
            <option value="home">Home</option>
            <option value="notes">Notes</option>
            <option value="tasks">Tasks</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              In-app deadline reminders
            </div>
            <div className="text-xs text-neutral-400">
              Show a subtle reminder banner for due-today and overdue tasks while
              Folio is open.
            </div>
          </div>
          <input
            type="checkbox"
            checked={preferences.remindersEnabled}
            onChange={(e) =>
              void updatePreferences({ remindersEnabled: e.target.checked })
            }
            className="w-4 h-4 accent-blush-500 cursor-pointer"
          />
        </div>
      </section>
    </div>
  );
}
