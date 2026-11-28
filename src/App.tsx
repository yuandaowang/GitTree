import { useState, useEffect } from 'react';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { TabBar } from './components/layout/TabBar';
import { Dashboard } from './components/dashboard/Dashboard';
import { RepoWorkspace } from './components/repo/RepoWorkspace';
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
        <RepoWorkspace project={activeProject} />
      )}
    </div>
  );
}
