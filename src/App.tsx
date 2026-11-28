import { useState, useEffect } from 'react';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { TabBar } from './components/layout/TabBar';
import { Dashboard } from './components/dashboard/Dashboard';
import { GitBranch, Folder, ArrowLeft } from 'lucide-react';
import { Toaster } from 'react-hot-toast';

export default function App() {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    projects,
    loadProjects,
    refreshAllProjects,
    toggleTheme,
    selectAll,
    clearSelection,
    selectedProjectIds,
  } = useWorkspaceStore();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';

      const isMac = navigator.userAgent.includes('Mac');
      const mod = isMac ? e.metaKey : e.ctrlKey;

      // ⌘R / Ctrl+R: Refresh All Repos
      if (mod && e.key === 'r') {
        e.preventDefault();
        void refreshAllProjects();
        return;
      }

      // ⌘N: Add/Scan Project
      if (mod && e.key === 'n') {
        e.preventDefault();
        setIsAddModalOpen(true);
        return;
      }

      // ⌘F: Focus Search
      if (mod && e.key === 'f' && !isInput) {
        e.preventDefault();
        setActiveTab('home');
        requestAnimationFrame(() => {
          document.getElementById('project-search')?.focus();
        });
        return;
      }

      // ⌘D: Toggle Theme
      if (mod && e.key === 'd') {
        e.preventDefault();
        toggleTheme();
        return;
      }

      // ⌘A: Select All
      if (mod && e.key === 'a' && !isInput && activeTabId === 'home') {
        e.preventDefault();
        selectAll(projects.map((p) => p.id));
        return;
      }

      // Esc: Clear selection
      if (e.key === 'Escape' && selectedProjectIds.size > 0) {
        clearSelection();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTabId,
    clearSelection,
    loadProjects,
    projects,
    refreshAllProjects,
    selectAll,
    selectedProjectIds.size,
    setActiveTab,
    toggleTheme,
  ]);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeProject = activeTab?.projectId
    ? projects.find((p) => p.id === activeTab.projectId)
    : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 font-sans">
      <Toaster position="bottom-right" />

      {/* Top Multi-Tab Bar */}
      <TabBar onAddProject={() => setIsAddModalOpen(true)} />

      {/* Tab Views */}
      {activeTabId === 'home' || !activeProject ? (
        <Dashboard
          isAddModalOpen={isAddModalOpen}
          setIsAddModalOpen={setIsAddModalOpen}
        />
      ) : (
        /* Single Repository Workspace (Placeholder ready for Phase 3) */
        <div className="flex-1 flex flex-col bg-white dark:bg-gray-900">
          <header className="h-10 border-b border-gray-200 dark:border-gray-800 px-4 flex items-center justify-between text-xs bg-gray-50/60 dark:bg-gray-950/40">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab('home')}
                className="flex items-center gap-1 text-teal-600 hover:text-teal-700 font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Dashboard</span>
              </button>
              <span className="text-gray-300 dark:text-gray-700">|</span>
              <span className="font-bold flex items-center gap-1">
                <GitBranch className="w-3.5 h-3.5 text-teal-600" />
                {activeProject.name}
              </span>
              <span className="text-gray-400 font-mono text-[11px] truncate max-w-sm flex items-center gap-1">
                <Folder className="w-3 h-3" />
                {activeProject.localPath}
              </span>
            </div>
          </header>

          <main className="flex-1 flex items-center justify-center p-6 text-center text-gray-400">
            <div className="space-y-2">
              <GitBranch className="w-10 h-10 text-teal-600 mx-auto" />
              <h2 className="text-sm font-bold text-gray-800 dark:text-gray-200">
                {activeProject.name} Workspace
              </h2>
              <p className="text-xs text-gray-500 max-w-sm">
                Ready for Phase 3: File Status / Stage / Diff / Commit / Push / Pull integration.
              </p>
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
