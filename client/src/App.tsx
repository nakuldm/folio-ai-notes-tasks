import { useEffect, useState } from 'react';
import { CommandSearchModal } from './components/CommandSearchModal';
import { ReminderBanner } from './components/ReminderBanner';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { AppProvider, useApp } from './context/AppContext';
import { HomePage } from './pages/HomePage';
import { NotesPage } from './pages/NotesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TasksPage } from './pages/TasksPage';

function WorkspaceShell() {
  const {
    activeSection,
    setActiveSection,
    setSearchOpen,
    createQuickNote,
  } = useApp();
  const [taskCreateTrigger, setTaskCreateTrigger] = useState(0);

  const openQuickTask = () => {
    setActiveSection('tasks');
    setTaskCreateTrigger((n) => n + 1);
  };

  // Global keyboard shortcuts (non-interfering with editor typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if (e.key === 'Escape') {
        setSearchOpen(false);
        return;
      }

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openQuickTask();
        return;
      }

      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void createQuickNote();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createQuickNote, setSearchOpen]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas dark:bg-canvas-dark text-neutral-900 dark:text-neutral-100">
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <ReminderBanner />
        <div className="flex-1 min-h-0 overflow-hidden">
          {activeSection === 'home' && (
            <HomePage onQuickCreateTask={openQuickTask} />
          )}
          {activeSection === 'notes' && <NotesPage />}
          {activeSection === 'tasks' && (
            <TasksPage externalCreateTrigger={taskCreateTrigger} />
          )}
          {activeSection === 'settings' && <SettingsPage />}
        </div>
      </main>
      <CommandSearchModal />
      <ToastContainer />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <WorkspaceShell />
    </AppProvider>
  );
}
