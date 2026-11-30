import { useState, useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { useRepoStore } from './stores/useRepoStore';
import { TabBar } from './components/layout/TabBar';
import { Dashboard } from './components/dashboard/Dashboard';
import { RepoWorkspace } from './components/repo/RepoWorkspace';
import { SettingsModal } from './components/settings/SettingsModal';
import { Toaster } from 'react-hot-toast';

export default function App() {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    projects,
    loadProjects,
    loadSettings,
    settings,
    refreshAllProjects,
    refreshSingleProjectByPath,
    toggleTheme,
    selectAll,
    clearSelection,
    selectedProjectIds,
  } = useWorkspaceStore();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Initial load + settings
  useEffect(() => {
    void loadSettings();
    void loadProjects().then(() => refreshAllProjects(true));
  }, [loadProjects, loadSettings, refreshAllProjects]);

  // FSEvents realtime watcher listener
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<string>('repo-changed', (event) => {
      const changedPath = event.payload;
      void refreshSingleProjectByPath(changedPath);
      const repoState = useRepoStore.getState();
      if (repoState.currentRepoPath === changedPath) {
        void repoState.loadRepoData();
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [refreshSingleProjectByPath]);

  // Periodic background status refresh based on settings.refreshInterval
  useEffect(() => {
    if (!settings.refreshInterval || settings.refreshInterval <= 0) return;
    const timer = window.setInterval(() => {
      void refreshAllProjects(true);
    }, settings.refreshInterval * 1000);
    return () => window.clearInterval(timer);
  }, [settings.refreshInterval, refreshAllProjects]);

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

      // ⌘N: Add/Scan/Clone Project
      if (mod && e.key === 'n') {
        e.preventDefault();
        setIsAddModalOpen(true);
        return;
      }

      // ⌘,: Open Settings
      if (mod && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(true);
        return;
      }

      // ⌘W: Close current Repo Tab
      if (mod && e.key === 'w') {
        if (activeTabId !== 'home') {
          e.preventDefault();
          closeTab(activeTabId);
        }
        return;
      }

      // ⌘1~9: Switch Tab by index
      if (mod && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (tabs[idx]) {
          e.preventDefault();
          setActiveTab(tabs[idx].id);
        }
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

      // Esc: Close modals or clear selection
      if (e.key === 'Escape') {
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (isAddModalOpen) {
          setIsAddModalOpen(false);
          return;
        }
        if (selectedProjectIds.size > 0) {
          clearSelection();
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTabId,
    clearSelection,
    closeTab,
    isAddModalOpen,
    isSettingsOpen,
    projects,
    refreshAllProjects,
    selectAll,
    selectedProjectIds.size,
    setActiveTab,
    tabs,
    toggleTheme,
  ]);

  // Prevent unlocalized native WKWebView context menu outside editable inputs / text selections
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const selectedText = window.getSelection()?.toString();
      if (selectedText && selectedText.length > 0) {
        return;
      }
      e.preventDefault();
    };

    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeProject = activeTab?.projectId
    ? projects.find((p) => p.id === activeTab.projectId)
    : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 font-sans">
      <Toaster position="bottom-right" />

      {/* Top Multi-Tab Bar */}
      <TabBar
        onAddProject={() => setIsAddModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {/* Tab Views */}
      {activeTabId === 'home' || !activeProject ? (
        <Dashboard
          isAddModalOpen={isAddModalOpen}
          setIsAddModalOpen={setIsAddModalOpen}
        />
      ) : (
        <RepoWorkspace project={activeProject} />
      )}

      {/* Global Settings Modal */}
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </div>
  );
}
