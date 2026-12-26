import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { X, Copy, Check } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { useRepoStore } from './stores/useRepoStore';
import { hasActiveTransfer } from './stores/useTransferStore';
import { filterProjects } from './lib/dashboardView';
import { cancelForegroundRepaint, scheduleForegroundRepaint } from './lib/foregroundRepaint';
import { tauriApi } from './lib/tauri';
import { copyText } from './lib/clipboard';
import { TabBar } from './components/layout/TabBar';
import { Dashboard } from './components/dashboard/Dashboard';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { ErrorBoundary } from './components/common/ErrorBoundary';

const RepoWorkspace = lazy(() =>
  import('./components/repo/RepoWorkspace').then((m) => ({ default: m.RepoWorkspace }))
);
const SettingsModal = lazy(() =>
  import('./components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const CommandPalette = lazy(() =>
  import('./components/common/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const WorkspaceHygieneModal = lazy(() =>
  import('./components/dashboard/WorkspaceHygieneModal').then((m) => ({
    default: m.WorkspaceHygieneModal,
  }))
);
const StatusLegendModal = lazy(() =>
  import('./components/dashboard/StatusLegendModal').then((m) => ({
    default: m.StatusLegendModal,
  }))
);
const UpdateModal = lazy(() =>
  import('./components/common/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);
import toast, {
  Toaster,
  ToastBar,
  resolveValue,
  type Toast,
  type Renderable,
} from 'react-hot-toast';

function canRefreshRepo(path: string) {
  const { tabs, removingProjectIds } = useWorkspaceStore.getState();
  return tabs.some((tab) =>
    tab.repoPath === path && tab.projectId && !removingProjectIds.has(tab.projectId)
  );
}

export default function App() {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    setDashboardView,
    closeTab,
    projects,
    loadProjects,
    loadSettings,
    settings,
    settingsLoaded,
    refreshAllProjects,
    autoFetchProjects,
    refreshSingleProjectByPath,
    scanConfiguredDirectories,
    toggleTheme,
    selectAll,
    clearSelection,
    selectedProjectIds,
    loadAppVersion,
    checkForUpdates,
    isUpdateModalOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      setDashboardView: s.setDashboardView,
      closeTab: s.closeTab,
      projects: s.projects,
      loadProjects: s.loadProjects,
      loadSettings: s.loadSettings,
      settings: s.settings,
      settingsLoaded: s.settingsLoaded,
      refreshAllProjects: s.refreshAllProjects,
      autoFetchProjects: s.autoFetchProjects,
      refreshSingleProjectByPath: s.refreshSingleProjectByPath,
      scanConfiguredDirectories: s.scanConfiguredDirectories,
      toggleTheme: s.toggleTheme,
      selectAll: s.selectAll,
      clearSelection: s.clearSelection,
      selectedProjectIds: s.selectedProjectIds,
      loadAppVersion: s.loadAppVersion,
      checkForUpdates: s.checkForUpdates,
      isUpdateModalOpen: s.isUpdateModalOpen,
    }))
  );

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isHygieneOpen, setIsHygieneOpen] = useState(false);
  const [isStatusLegendOpen, setIsStatusLegendOpen] = useState(false);
  const startupScanDoneRef = useRef(false);
  const startupUpdateCheckDoneRef = useRef(false);
  const pendingRefreshOnForegroundRef = useRef(false);
  const pendingRepoReloadOnForegroundRef = useRef(false);
  const wasBackgroundRef = useRef(false);
  const wasHomeActiveRef = useRef(activeTabId === 'home');

  // Initial load + settings
  useEffect(() => {
    void loadAppVersion();
    void loadSettings();
    void loadProjects().then(() => refreshAllProjects(true));
  }, [loadAppVersion, loadProjects, loadSettings, refreshAllProjects]);

  // Optional one-shot silent GitHub Release check on startup
  useEffect(() => {
    if (!settingsLoaded || startupUpdateCheckDoneRef.current) return;
    startupUpdateCheckDoneRef.current = true;
    if (!settings.checkUpdatesOnStartup) return;
    const timer = window.setTimeout(() => {
      void checkForUpdates({ manual: false });
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [settingsLoaded, settings.checkUpdatesOnStartup, checkForUpdates]);

  // Optional one-shot auto-scan of configured directories on startup
  useEffect(() => {
    if (!settingsLoaded || startupScanDoneRef.current) return;
    startupScanDoneRef.current = true;
    if (!settings.autoScanOnStartup || settings.scanDirectories.length === 0) return;
    const timer = window.setTimeout(() => {
      void scanConfiguredDirectories(settings.scanDirectories, settings.scanDepth, true).catch(
        () => undefined
      );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    settingsLoaded,
    settings.autoScanOnStartup,
    settings.scanDirectories,
    settings.scanDepth,
    scanConfiguredDirectories,
  ]);

  // FSEvents realtime watcher listener
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<string>('repo-changed', (event) => {
      const changedPath = event.payload;
      if (document.hidden) {
        pendingRefreshOnForegroundRef.current = true;
        if (canRefreshRepo(changedPath)) {
          pendingRepoReloadOnForegroundRef.current = true;
          const repoState = useRepoStore.getState();
          if (repoState.sessions[changedPath]) {
            useRepoStore.setState((s) => ({
              sessions: {
                ...s.sessions,
                [changedPath]: { ...s.sessions[changedPath], lastFetchedAt: 0 },
              },
            }));
          }
        }
        return;
      }
      void refreshSingleProjectByPath(changedPath);
      if (!canRefreshRepo(changedPath)) return;
      const repoState = useRepoStore.getState();
      if (repoState.currentRepoPath === changedPath) {
        void repoState.loadRepoData({ silent: true });
      } else if (repoState.sessions[changedPath]) {
        useRepoStore.setState((s) => ({
          sessions: {
            ...s.sessions,
            [changedPath]: { ...s.sessions[changedPath], lastFetchedAt: 0 },
          },
        }));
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
      if (document.hidden) {
        pendingRefreshOnForegroundRef.current = true;
        return;
      }
      void refreshAllProjects(true);
    }, settings.refreshInterval * 1000);
    return () => window.clearInterval(timer);
  }, [settings.refreshInterval, refreshAllProjects]);

  // Periodic background remote fetch based on settings.autoFetchInterval
  useEffect(() => {
    if (!settings.autoFetchInterval || settings.autoFetchInterval <= 0) return;
    const timer = window.setInterval(() => {
      void autoFetchProjects().then(() => {
        const repoState = useRepoStore.getState();
        if (Object.keys(repoState.sessions).length > 0) {
          useRepoStore.setState((s) => {
            const nextSessions: typeof s.sessions = {};
            for (const [k, snap] of Object.entries(s.sessions)) {
              nextSessions[k] = { ...snap, lastFetchedAt: 0 };
            }
            return { sessions: nextSessions };
          });
        }
        if (
          repoState.currentRepoPath &&
          !repoState.executingCmd &&
          !hasActiveTransfer(repoState.currentRepoPath) &&
          canRefreshRepo(repoState.currentRepoPath)
        ) {
          if (document.hidden) {
            pendingRepoReloadOnForegroundRef.current = true;
          } else {
            void repoState.loadRepoData({ silent: true });
          }
        }
      });
    }, settings.autoFetchInterval * 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoFetchInterval, autoFetchProjects]);

  // Repaint WKWebView layers and flush deferred refreshes when returning to foreground
  useEffect(() => {
    let disposed = false;
    let unlistenForeground: (() => void) | undefined;

    const handleForegroundRestore = () => {
      if (document.hidden) return;
      wasBackgroundRef.current = false;
      scheduleForegroundRepaint();

      if (pendingRefreshOnForegroundRef.current) {
        pendingRefreshOnForegroundRef.current = false;
        void refreshAllProjects(true);
      }
      if (pendingRepoReloadOnForegroundRef.current) {
        pendingRepoReloadOnForegroundRef.current = false;
        const repoState = useRepoStore.getState();
        if (
          repoState.currentRepoPath &&
          !repoState.executingCmd &&
          !hasActiveTransfer(repoState.currentRepoPath) &&
          canRefreshRepo(repoState.currentRepoPath)
        ) {
          void repoState.loadRepoData({ silent: true });
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        wasBackgroundRef.current = true;
      } else {
        handleForegroundRestore();
      }
    };

    const handleWindowBlur = () => {
      wasBackgroundRef.current = true;
    };

    const handleWindowFocus = () => {
      if (wasBackgroundRef.current) {
        handleForegroundRestore();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    void listen('gittree://window-foreground', () => {
      handleForegroundRestore();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenForeground = fn;
      }
    });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      if (unlistenForeground) unlistenForeground();
      cancelForegroundRepaint();
    };
  }, [refreshAllProjects]);

  useEffect(() => {
    const homeActive = activeTabId === 'home';
    if (homeActive && !wasHomeActiveRef.current) {
      scheduleForegroundRepaint();
    }
    wasHomeActiveRef.current = homeActive;
  }, [activeTabId]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';

      const isMac = navigator.userAgent.includes('Mac');
      const mod = isMac ? e.metaKey : e.ctrlKey;

      // ⌘K / Ctrl+K: Command Palette
      if (mod && e.key.toLowerCase() === 'k' && !e.isComposing) {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      // ⌘R / Ctrl+R: Refresh All Repos
      if (mod && e.key === 'r') {
        e.preventDefault();
        void refreshAllProjects();
        return;
      }

      // ⌘N: Add/Scan/Clone Project
      if (mod && e.key === 'n') {
        e.preventDefault();
        setActiveTab('home');
        setIsAddModalOpen(true);
        return;
      }

      // ⌘,: Open Settings
      if (mod && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(true);
        return;
      }

      // ⌘W / Ctrl+W: Close current Repo Tab, or hide main window on Home tab
      if (mod && e.key.toLowerCase() === 'w' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (activeTabId !== 'home') {
          closeTab(activeTabId);
        } else {
          void tauriApi.hideMainWindow();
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

      // ⌘A: Select All visible filtered projects
      if (mod && e.key === 'a' && !isInput && activeTabId === 'home') {
        e.preventDefault();
        const wsState = useWorkspaceStore.getState();
        const visibleIds = filterProjects(wsState.projects, {
          searchQuery: wsState.searchQuery,
          worktreeFilter: wsState.worktreeFilter,
          syncFilter: wsState.syncFilter,
          selectedLabels: wsState.selectedLabels,
          labelMatchMode: wsState.labelMatchMode,
          favoritesOnly: wsState.favoritesOnly,
          showArchived: wsState.showArchived,
        }).map((p) => p.id);
        selectAll(visibleIds);
        return;
      }

      // Esc: Close modals or clear selection
      if (e.key === 'Escape' && !e.isComposing) {
        const ws = useWorkspaceStore.getState();
        if (ws.isUpdateModalOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          ws.closeUpdateModal();
          return;
        }
        if (isCommandPaletteOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setIsCommandPaletteOpen(false);
          return;
        }
        if (isHygieneOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setIsHygieneOpen(false);
          return;
        }
        if (isStatusLegendOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setIsStatusLegendOpen(false);
          return;
        }
        if (isSettingsOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setIsSettingsOpen(false);
          return;
        }
        if (isAddModalOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setIsAddModalOpen(false);
          return;
        }
        if (activeTabId === 'home' && selectedProjectIds.size > 0) {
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
    isCommandPaletteOpen,
    isHygieneOpen,
    isSettingsOpen,
    isStatusLegendOpen,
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

  // Prune cached repo session snapshots when tabs are closed
  useEffect(() => {
    const openPaths = tabs
      .filter((t): t is typeof t & { repoPath: string } => Boolean(t.repoPath))
      .map((t) => t.repoPath);
    useRepoStore.getState().pruneSessions(openPaths);
  }, [tabs]);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeProject = activeTab?.projectId
    ? projects.find((p) => p.id === activeTab.projectId)
    : null;
  const isHomeActive = activeTabId === 'home' || !activeProject;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 font-sans">
      <Toaster
        position="bottom-right"
        toastOptions={{
          error: { duration: 6000 },
        }}
      >
        {(toastItem) => (
          <ToastBar
            toast={toastItem}
            style={{
              padding: 0,
              background: 'transparent',
              boxShadow: 'none',
              maxWidth: 'min(440px, calc(100vw - 2rem))',
            }}
          >
            {({ icon }) => <ToastCard toastItem={toastItem} icon={icon} />}
          </ToastBar>
        )}
      </Toaster>

      {/* Top Multi-Tab Bar */}
      <TabBar
        onAddProject={() => {
          setActiveTab('home');
          setIsAddModalOpen(true);
        }}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
      />

      {/* Keep Dashboard mounted across tab switches to eliminate 40+ card / heatmap teardown */}
      <div className={isHomeActive ? 'flex-1 flex flex-col min-h-0' : 'hidden'}>
        <ErrorBoundary onRecover={() => setDashboardView('projects')}>
          <Dashboard
            isAddModalOpen={isAddModalOpen}
            setIsAddModalOpen={setIsAddModalOpen}
            onOpenHygiene={() => setIsHygieneOpen(true)}
            onOpenStatusLegend={() => setIsStatusLegendOpen(true)}
          />
        </ErrorBoundary>
      </div>

      {!isHomeActive && activeProject && (
        <ErrorBoundary resetKey={activeTabId} onRecover={() => setActiveTab('home')}>
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-white dark:bg-gray-900" />
            }
          >
            <RepoWorkspace
              project={activeProject}
              repoPath={activeTab?.repoPath || activeProject.localPath}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Global Command Palette (⌘K) */}
      {isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            onAddProject={() => setIsAddModalOpen(true)}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenHygiene={() => setIsHygieneOpen(true)}
            onOpenStatusLegend={() => setIsStatusLegendOpen(true)}
          />
        </Suspense>
      )}

      {/* Workspace Health Check Modal */}
      {isHygieneOpen && (
        <Suspense fallback={null}>
          <WorkspaceHygieneModal
            isOpen={isHygieneOpen}
            onClose={() => setIsHygieneOpen(false)}
          />
        </Suspense>
      )}

      {/* Project Card Status Color Legend Modal */}
      {isStatusLegendOpen && (
        <Suspense fallback={null}>
          <StatusLegendModal
            isOpen={isStatusLegendOpen}
            onClose={() => setIsStatusLegendOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Settings Modal */}
      {isSettingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
        </Suspense>
      )}

      {/* App Update Details Modal */}
      {isUpdateModalOpen && (
        <Suspense fallback={null}>
          <UpdateModal />
        </Suspense>
      )}

      {/* Global Confirmation Modal */}
      <ConfirmDialog />
    </div>
  );
}

function ToastCard({ toastItem, icon }: { toastItem: Toast; icon: Renderable }) {
  const { t } = useTranslation('common');
  const [copyStatus, setCopyStatus] = useState<'copied' | 'copyFailed' | null>(null);
  const msgRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const renderedMessage = resolveValue(toastItem.message, toastItem);

  const handleCopy = async () => {
    const rawText =
      typeof renderedMessage === 'string'
        ? renderedMessage
        : msgRef.current?.innerText?.trim() || '';
    if (!rawText) return;

    try {
      await copyText(rawText);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('copyFailed');
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopyStatus(null), 1800);
  };

  return (
    <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-200 dark:border-gray-700 shadow-lg text-xs leading-relaxed w-full max-w-[min(440px,calc(100vw-2rem))] overflow-hidden">
      <div className="shrink-0 mt-0.5">{icon}</div>
      <div
        ref={msgRef}
        className="flex-1 min-w-0 max-h-36 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap select-text"
      >
        {renderedMessage}
      </div>
      <div className="flex items-center gap-1 shrink-0 mt-0.5">
        {toastItem.type === 'error' && (
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={t('actions.copyError')}
            title={t('actions.copyError')}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
              copyStatus === 'copied'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-gray-800'
            }`}
          >
            {copyStatus === 'copied' ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
            <span aria-live="polite">{t(`actions.${copyStatus ?? 'copy'}`)}</span>
          </button>
        )}
        {toastItem.type !== 'loading' && (
          <button
            type="button"
            onClick={() => toast.dismiss(toastItem.id)}
            aria-label={t('actions.close')}
            title={t('actions.close')}
            className="p-0.5 rounded text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
