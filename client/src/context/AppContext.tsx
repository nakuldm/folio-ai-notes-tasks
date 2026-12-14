import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { Preferences } from '../../../shared/types';
import { api } from '../api/client';

export type NavSection = 'home' | 'notes' | 'tasks' | 'settings';

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
}

interface AppContextValue {
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  selectedNoteId: string | null;
  setSelectedNoteId: (id: string | null) => void;
  preferences: Preferences;
  updatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  toasts: ToastItem[];
  pushToast: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  refreshSignal: number;
  triggerRefresh: () => void;
  openNote: (noteId: string) => void;
  createQuickNote: () => Promise<void>;
}

const DEFAULT_PREFS: Preferences = {
  theme: 'light',
  autoFurnishEnabled: true,
  furnishDebounceMs: 380,
  furnishStyle: 'balanced',
  intelligentFormatting: true,
  editorFontSize: 'medium',
  editorLineHeight: 'comfortable',
  spellcheckEnabled: true,
  autosaveIntervalMs: 1200,
  defaultView: 'home',
  remindersEnabled: true,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFS);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const pushToast = useCallback(
    (message: string, type: ToastItem['type'] = 'info') => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshSignal((s) => s + 1);
  }, []);

  // Load persisted preferences on mount
  useEffect(() => {
    api
      .getPreferences()
      .then((prefs) => {
        setPreferences(prefs);
        setActiveSection(prefs.defaultView);
      })
      .catch(() => {
        // Keep defaults if offline
      });
  }, []);

  // Apply light/dark theme class cleanly
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const prefersDark =
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        preferences.theme === 'dark' ||
        (preferences.theme === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);
    };

    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [preferences.theme]);

  const updatePreferences = useCallback(
    async (patch: Partial<Preferences>) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
      try {
        const saved = await api.updatePreferences(patch);
        setPreferences(saved);
      } catch (err) {
        pushToast(
          err instanceof Error ? err.message : 'Failed to save preferences.',
          'error'
        );
      }
    },
    [pushToast]
  );

  const openNote = useCallback((noteId: string) => {
    setSelectedNoteId(noteId);
    setActiveSection('notes');
  }, []);

  const createQuickNote = useCallback(async () => {
    try {
      const note = await api.createNote({
        title: '',
        content: '',
        plainText: '',
        folder: 'Personal',
      });
      setSelectedNoteId(note.id);
      setActiveSection('notes');
      triggerRefresh();
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not create note.',
        'error'
      );
    }
  }, [pushToast, triggerRefresh]);

  return (
    <AppContext.Provider
      value={{
        activeSection,
        setActiveSection,
        selectedNoteId,
        setSelectedNoteId,
        preferences,
        updatePreferences,
        toasts,
        pushToast,
        dismissToast,
        searchOpen,
        setSearchOpen,
        refreshSignal,
        triggerRefresh,
        openNote,
        createQuickNote,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
