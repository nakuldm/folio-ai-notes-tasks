import {
  CheckSquare,
  Feather,
  FileText,
  Home,
  Search,
  Settings,
} from 'lucide-react';
import { type NavSection, useApp } from '../context/AppContext';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'notes', label: 'Notes', icon: FileText },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const { activeSection, setActiveSection, setSearchOpen } = useApp();

  return (
    <aside className="w-56 shrink-0 border-r border-neutral-200/80 dark:border-neutral-800/80 bg-surface/80 dark:bg-surface-dark/90 backdrop-blur-sm flex flex-col justify-between px-3 py-5 select-none">
      <div>
        {/* Brand */}
        <div className="flex items-center gap-2.5 px-2.5 mb-6">
          <div className="w-7 h-7 rounded-lg bg-blush-100 dark:bg-blush-600/25 flex items-center justify-center text-blush-600 dark:text-blush-200">
            <Feather className="w-4 h-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Folio
          </span>
        </div>

        {/* Global Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 mb-4 rounded-lg text-xs text-neutral-500 dark:text-neutral-400 bg-subtle/80 dark:bg-subtle-dark hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5" />
            Search…
          </span>
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-surface-dark border border-neutral-200/80 dark:border-neutral-700 text-neutral-400">
            ⌘K
          </kbd>
        </button>

        {/* Navigation */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] font-medium transition-colors ${
                  active
                    ? 'bg-blush-50 text-blush-600 dark:bg-blush-600/20 dark:text-blush-200'
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-subtle/70 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-subtle-dark'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Subtle Shortcuts Reference */}
      <div className="px-2.5 pt-4 border-t border-neutral-200/60 dark:border-neutral-800/80 space-y-1.5 text-[11px] text-neutral-400 dark:text-neutral-500">
        <div className="flex justify-between">
          <span>New Note</span>
          <span className="font-mono">⌘N</span>
        </div>
        <div className="flex justify-between">
          <span>New Task</span>
          <span className="font-mono">⌘⇧N</span>
        </div>
        <div className="flex justify-between">
          <span>Save Now</span>
          <span className="font-mono">⌘S</span>
        </div>
      </div>
    </aside>
  );
}
