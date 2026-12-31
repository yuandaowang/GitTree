import { create } from 'zustand';
import type {
  AppSettings,
  LanguagePreference,
  Project,
  ScanIssue,
  UpdateCheckResult,
  WorktreeInfo,
} from '../types';
import { tauriApi } from '../lib/tauri';
import { removeProjectWithRecovery } from '../lib/projectRemoval';
import {
  isUpdateVersionSkipped,
  readSkippedUpdateVersion,
  recordUpdateCheckTimestamp,
  shouldRunAutoUpdateCheck,
  writeSkippedUpdateVersion,
} from '../lib/updater';
import {
  DEFAULT_APP_SETTINGS,
  applyAccentColor,
  normalizeAppSettings,
  readStoredAccentColor,
} from '../lib/settings';
import i18n, {
  applyLanguagePreference,
  readStoredLanguagePreference,
  resolveLocale,
} from '../i18n';
import {
  pruneSelectedProjectIds,
  readDashboardView,
  writeDashboardView,
  readWorkspaceSession,
  writeWorkspaceSession,
  reconcileRepoTabs,
  sortProjects,
  submoduleTabTarget,
  type BoardDensity,
  type BoardGroupBy,
  type BoardLayout,
  type BoardSortBy,
  type DashboardSubView,
  type DashboardViewPreference,
  type LabelMatchMode,
  type SyncFilter,
  type WorktreeFilter,
} from '../lib/dashboardView';
import { resolveProjectRemote } from '../lib/gitRemote';
import { canUseGit, isNonRepo } from '../lib/projectStatus';
import toast from 'react-hot-toast';

export interface WorkspaceTab {
  id: string; // 'home' or projectId
  title: string;
  type: 'home' | 'repo';
  repoPath?: string;
  projectId?: string;
  pinned?: boolean;
}

export interface BulkResultItem {
  projectId: string;
  name: string;
  success: boolean;
  message: string;
}

export type { DashboardSubView };

interface WorkspaceState {
  // Tabs
  tabs: WorkspaceTab[];
  activeTabId: string;
  openRepoTab: (project: Project) => void;
  openWorktreeTab: (parentProject: Project, worktree: WorktreeInfo) => void;
  /** Returns false when no tracked project owns `parentRepoPath`. */
  openSubmoduleTab: (parentRepoPath: string, submodulePath: string, title: string) => boolean;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeTabsToRight: (tabId: string) => void;
  closeTabsToLeft: (tabId: string) => void;
  closeUnpinnedTabs: () => void;
  togglePinTab: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;

  // Dashboard Sub-view
  dashboardView: DashboardSubView;
  setDashboardView: (view: DashboardSubView) => void;

  // Projects
  projects: Project[];
  removingProjectIds: Set<string>;
  sparklines: Record<string, number[]>;
  worktreesMap: Record<string, WorktreeInfo[]>;
  loading: boolean;
  isRefreshingAll: boolean;
  isAutoFetching: boolean;
  loadProjects: () => Promise<void>;
  loadSparklines: () => Promise<void>;
  loadWorktrees: () => Promise<void>;
  refreshAllProjects: (silent?: boolean) => Promise<void>;
  autoFetchProjects: () => Promise<void>;
  refreshSingleProject: (projectId: string, silent?: boolean) => Promise<void>;
  refreshSingleProjectByPath: (localPath: string) => Promise<void>;

  // Selection
  selectedProjectIds: Set<string>;
  toggleSelectProject: (projectId: string) => void;
  selectAll: (projectIds: string[]) => void;
  clearSelection: () => void;

  // Filters & Layout
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  worktreeFilter: WorktreeFilter;
  setWorktreeFilter: (filter: WorktreeFilter) => void;
  syncFilter: SyncFilter;
  setSyncFilter: (filter: SyncFilter) => void;
  setStatusFilters: (worktreeFilter: WorktreeFilter, syncFilter: SyncFilter) => void;
  resetStatusFilters: () => void;
  selectedLabels: string[];
  setSelectedLabels: (labels: string[]) => void;
  labelMatchMode: LabelMatchMode;
  setLabelMatchMode: (mode: LabelMatchMode) => void;
  favoritesOnly: boolean;
  setFavoritesOnly: (fav: boolean) => void;
  showArchived: boolean;
  setShowArchived: (archived: boolean) => void;
  sortBy: BoardSortBy;
  setSortBy: (sort: BoardSortBy) => void;
  density: BoardDensity;
  setDensity: (density: BoardDensity) => void;
  layout: BoardLayout;
  setLayout: (layout: BoardLayout) => void;
  groupBy: BoardGroupBy;
  setGroupBy: (groupBy: BoardGroupBy) => void;

  // Drag-and-drop card reordering
  draggingProjectId: string | null;
  dragCursor: {
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    title: string;
  } | null;
  dragRollback: { projects: Project[]; sortBy: BoardSortBy } | null;
  beginCardDrag: (
    projectId: string,
    cursor: {
      x: number;
      y: number;
      offsetX: number;
      offsetY: number;
      width: number;
      height: number;
      title: string;
    }
  ) => void;
  previewReorderCards: (sourceId: string, targetId: string) => void;
  commitCardDrag: () => Promise<void>;
  cancelCardDrag: () => void;
  reorderProjectCards: (sourceId: string, targetId: string) => Promise<void>;

  // Operations
  setProjectLabels: (projectId: string, labels: string[]) => Promise<void>;
  setProjectDescription: (projectId: string, description: string | null) => Promise<void>;
  toggleFavorite: (projectId: string) => Promise<void>;
  toggleArchive: (projectId: string) => Promise<void>;
  setProjectTrust: (projectId: string, trusted: boolean) => Promise<void>;
  deleteProject: (projectId: string, deleteLocalFiles?: boolean, removalTarget?: number) => Promise<void>;

  // Bulk dock
  bulkRunning: boolean;
  bulkResults: BulkResultItem[] | null;
  clearBulkResults: () => void;
  runBulkFetch: () => Promise<void>;
  runBulkPull: () => Promise<void>;
  runBulkPush: () => Promise<void>;

  // Settings, Language & Theme
  settings: AppSettings;
  settingsLoaded: boolean;
  loadSettings: () => Promise<void>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  scanConfiguredDirectories: (
    directories: string[],
    depth: number,
    silent?: boolean
  ) => Promise<{ added: number; issues: ScanIssue[] }>;
  toggleLanguage: () => void;
  isDark: boolean;
  toggleTheme: () => void;

  // App Update Check
  appVersion: string | null;
  updateInfo: UpdateCheckResult | null;
  skippedUpdateVersion: string | null;
  isCheckingUpdate: boolean;
  isUpdateModalOpen: boolean;
  loadAppVersion: () => Promise<void>;
  checkForUpdates: (options?: { manual?: boolean }) => Promise<UpdateCheckResult | null>;
  skipUpdateVersion: (version: string) => void;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
}

function applyThemeMode(mode: 'light' | 'dark' | 'system') {
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const shouldDark = mode === 'dark' || (mode === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldDark);
  document.documentElement.style.colorScheme = shouldDark ? 'dark' : 'light';
  return shouldDark;
}

const initialView = readDashboardView();
const HOME_TAB: WorkspaceTab = { id: 'home', title: 'Projects', type: 'home' };
let workspaceSessionHydrated = false;
let removalRevision = 0;

// Refresh results can arrive after the list has changed. Only an explicit
// list load can add cards, and a pending removal keeps its last known status.
function mergeProjectStatuses(state: WorkspaceState, updates: Project[]): Project[] {
  const byId = new Map(updates.map((p) => [p.id, p]));
  return state.projects.map((project) => {
    const update = byId.get(project.id);
    if (
      !update ||
      state.removingProjectIds.has(project.id) ||
      project.localPath !== update.localPath ||
      project.createdAt !== update.createdAt
    ) {
      return project;
    }
    const { remoteUrl, remoteHost, lastActivity, projectStatus, gitStatus } = update;
    return { ...project, remoteUrl, remoteHost, lastActivity, projectStatus, gitStatus };
  });
}

// A drag can finish or be cancelled while a slow removal is in progress.
function applyProjectOrder(current: Project[], order: Project[]): Project[] {
  const ranks = new Map(order.map((project, index) => [project.id, index]));
  return [...current].sort((a, b) => (ranks.get(a.id) ?? order.length) - (ranks.get(b.id) ?? order.length));
}

function normalizeTabOrder(tabs: WorkspaceTab[]): WorkspaceTab[] {
  const home = tabs.filter((tab) => tab.type === 'home');
  const pinned = tabs.filter((tab) => tab.type === 'repo' && tab.pinned);
  const unpinned = tabs.filter((tab) => tab.type === 'repo' && !tab.pinned);
  return [...home, ...pinned, ...unpinned];
}

function tabsFromSession(session: {
  activeTabId: string;
  tabs: { id: string; title: string; repoPath: string; projectId: string; pinned?: boolean }[];
}): {
  tabs: WorkspaceTab[];
  activeTabId: string;
} {
  return {
    activeTabId: session.activeTabId,
    tabs: normalizeTabOrder([
      HOME_TAB,
      ...session.tabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        type: 'repo' as const,
        repoPath: tab.repoPath,
        projectId: tab.projectId,
        ...(tab.pinned ? { pinned: true } : {}),
      })),
    ]),
  };
}

function dashboardPreferenceFrom(state: {
  density: BoardDensity;
  layout: BoardLayout;
  groupBy: BoardGroupBy;
  sortBy: BoardSortBy;
  worktreeFilter: WorktreeFilter;
  syncFilter: SyncFilter;
  selectedLabels: string[];
  labelMatchMode: LabelMatchMode;
  favoritesOnly: boolean;
  showArchived: boolean;
  searchQuery: string;
  dashboardView: DashboardSubView;
}): DashboardViewPreference {
  return {
    density: state.density,
    layout: state.layout,
    groupBy: state.groupBy,
    sortBy: state.sortBy,
    worktreeFilter: state.worktreeFilter,
    syncFilter: state.syncFilter,
    selectedLabels: state.selectedLabels,
    labelMatchMode: state.labelMatchMode,
    favoritesOnly: state.favoritesOnly,
    showArchived: state.showArchived,
    searchQuery: state.searchQuery,
    dashboardView: state.dashboardView,
  };
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  tabs: [HOME_TAB],
  activeTabId: 'home',

  openRepoTab: (project: Project) => {
    if (!canUseGit(project)) return;
    const { tabs } = get();
    const existing = tabs.find((t) => t.id === project.id);
    if (existing) {
      set({ activeTabId: project.id });
      return;
    }
    const newTab: WorkspaceTab = {
      id: project.id,
      title: project.name,
      type: 'repo',
      repoPath: project.localPath,
      projectId: project.id,
    };
    set({
      tabs: [...tabs, newTab],
      activeTabId: project.id,
    });
  },

  openSubmoduleTab: (parentRepoPath, submodulePath, title) => {
    const { tabs, projects } = get();
    const parentTab = tabs.find((tab) => tab.type === 'repo' && tab.repoPath === parentRepoPath);
    const owner =
      projects.find((project) => project.id === parentTab?.projectId) ??
      projects.find((project) => project.localPath === parentRepoPath);
    if (!owner) return false;
    const target = submoduleTabTarget(owner, parentRepoPath, submodulePath);
    if (tabs.some((tab) => tab.id === target.id)) {
      set({ activeTabId: target.id });
      return true;
    }
    set({
      tabs: [
        ...tabs,
        {
          id: target.id,
          title: `${owner.name} · ${title}`,
          type: 'repo',
          repoPath: target.repoPath,
          projectId: owner.id,
        },
      ],
      activeTabId: target.id,
    });
    return true;
  },

  openWorktreeTab: (parentProject: Project, worktree: WorktreeInfo) => {
    const { tabs } = get();
    const tabId = `wt:${worktree.path}`;
    const existing = tabs.find((t) => t.id === tabId || t.repoPath === worktree.path);
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }
    const label = worktree.branch || worktree.name;
    const newTab: WorkspaceTab = {
      id: tabId,
      title: `${parentProject.name} · ${label}`,
      type: 'repo',
      repoPath: worktree.path,
      projectId: parentProject.id,
    };
    set({
      tabs: [...tabs, newTab],
      activeTabId: tabId,
    });
  },

  closeTab: (tabId: string) => {
    if (tabId === 'home') return;
    const { tabs, activeTabId } = get();
    const newTabs = tabs.filter((t) => t.id !== tabId);
    let nextActive = activeTabId;
    if (activeTabId === tabId) {
      const idx = tabs.findIndex((t) => t.id === tabId);
      nextActive = newTabs[Math.max(0, idx - 1)]?.id || 'home';
    }
    set({ tabs: newTabs, activeTabId: nextActive });
  },

  closeOtherTabs: (tabId: string) => {
    const { tabs, activeTabId } = get();
    const newTabs = tabs.filter((t) => t.type === 'home' || t.id === tabId || t.pinned);
    const activeStillOpen = newTabs.some((t) => t.id === activeTabId);
    const nextActive = activeStillOpen
      ? activeTabId
      : newTabs.find((t) => t.id === tabId)?.id || 'home';
    set({ tabs: newTabs, activeTabId: nextActive });
  },

  closeTabsToRight: (tabId: string) => {
    const { tabs, activeTabId } = get();
    const targetIdx = tabs.findIndex((t) => t.id === tabId);
    if (targetIdx === -1) return;
    const newTabs = tabs.filter(
      (t, idx) => idx <= targetIdx || t.type === 'home' || Boolean(t.pinned)
    );
    const activeStillOpen = newTabs.some((t) => t.id === activeTabId);
    set({ tabs: newTabs, activeTabId: activeStillOpen ? activeTabId : tabId });
  },

  closeTabsToLeft: (tabId: string) => {
    const { tabs, activeTabId } = get();
    const targetIdx = tabs.findIndex((t) => t.id === tabId);
    if (targetIdx === -1) return;
    const newTabs = tabs.filter(
      (t, idx) => idx >= targetIdx || t.type === 'home' || Boolean(t.pinned)
    );
    const activeStillOpen = newTabs.some((t) => t.id === activeTabId);
    set({ tabs: newTabs, activeTabId: activeStillOpen ? activeTabId : tabId });
  },

  closeUnpinnedTabs: () => {
    const { tabs, activeTabId } = get();
    const newTabs = tabs.filter((t) => t.type === 'home' || Boolean(t.pinned));
    const activeStillOpen = newTabs.some((t) => t.id === activeTabId);
    const nextActive = activeStillOpen ? activeTabId : newTabs[newTabs.length - 1]?.id || 'home';
    set({ tabs: newTabs, activeTabId: nextActive });
  },

  togglePinTab: (tabId: string) => {
    if (tabId === 'home') return;
    const { tabs } = get();
    if (!tabs.some((t) => t.id === tabId)) return;
    const updated = tabs.map((t) => {
      if (t.id !== tabId) return t;
      if (t.pinned) {
        const next = { ...t };
        delete next.pinned;
        return next;
      }
      return { ...t, pinned: true };
    });
    set({ tabs: normalizeTabOrder(updated) });
  },

  setActiveTab: (tabId: string) => set({ activeTabId: tabId }),

  dashboardView: initialView.dashboardView,
  setDashboardView: (dashboardView) => set({ dashboardView }),

  projects: [],
  removingProjectIds: new Set<string>(),
  sparklines: {},
  worktreesMap: {},
  loading: false,
  isRefreshingAll: false,
  isAutoFetching: false,

  loadProjects: async () => {
    set({ loading: true });
    try {
      const revision = removalRevision;
      const list = await tauriApi.listProjects();
      if (revision !== removalRevision) return get().loadProjects();
      if (!workspaceSessionHydrated) {
        const restored = tabsFromSession(reconcileRepoTabs(readWorkspaceSession(), list));
        workspaceSessionHydrated = true;
        set({ projects: list, loading: false, ...restored });
      } else {
        set({ projects: list, loading: false });
      }
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.loadFailed', { error: String(e) }));
      set({ loading: false });
    }
  },

  loadSparklines: async () => {
    try {
      const map = await tauriApi.getProjectSparklines(14);
      set({ sparklines: map });
    } catch {
      // Sparkline loading is best-effort and never blocks dashboard status.
    }
  },

  loadWorktrees: async () => {
    try {
      const map = await tauriApi.getProjectWorktrees();
      set({ worktreesMap: map });
    } catch {
      // Worktree discovery is best-effort and never blocks dashboard status.
    }
  },

  refreshAllProjects: async (silent = false) => {
    set({ isRefreshingAll: true });
    try {
      const updated = await tauriApi.refreshAllProjects();
      set((state) => ({ projects: mergeProjectStatuses(state, updated), isRefreshingAll: false }));
      void get().loadSparklines();
      void get().loadWorktrees();
      if (!silent) {
        toast.success(i18n.t('dashboard:toast.refreshed', { count: updated.length }));
      }
    } catch (e: unknown) {
      if (!silent) {
        toast.error(i18n.t('dashboard:toast.refreshFailed', { error: String(e) }));
      }
      set({ isRefreshingAll: false });
    }
  },

  autoFetchProjects: async () => {
    if (get().isAutoFetching || get().bulkRunning) return;
    set({ isAutoFetching: true });
    try {
      const updated = await tauriApi.autoFetchProjects();
      set((state) => ({ projects: mergeProjectStatuses(state, updated), isAutoFetching: false }));
    } catch {
      set({ isAutoFetching: false });
    }
  },

  refreshSingleProject: async (projectId: string, silent = false) => {
    const isActive = () => !get().removingProjectIds.has(projectId) && get().projects.some((p) => p.id === projectId);
    if (!isActive()) return;
    try {
      const updated = await tauriApi.refreshProjectStatus(projectId);
      if (!isActive()) return;
      set((state) => ({ projects: mergeProjectStatuses(state, [updated]) }));
      if (!silent) {
        toast.success(i18n.t('dashboard:toast.statusUpdated'));
      }
    } catch (e: unknown) {
      if (!silent && isActive()) {
        toast.error(i18n.t('dashboard:toast.statusFailed', { error: String(e) }));
      }
    }
  },

  refreshSingleProjectByPath: async (localPath: string) => {
    const match = get().projects.find((p) => p.localPath === localPath);
    if (!match) return;
    await get().refreshSingleProject(match.id, true);
  },

  selectedProjectIds: new Set<string>(),

  toggleSelectProject: (projectId: string) => {
    set((state) => {
      const next = new Set(state.selectedProjectIds);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return { selectedProjectIds: next };
    });
  },

  selectAll: (projectIds: string[]) => {
    set({ selectedProjectIds: new Set(projectIds) });
  },

  clearSelection: () => {
    set({ selectedProjectIds: new Set() });
  },

  searchQuery: initialView.searchQuery,
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  worktreeFilter: initialView.worktreeFilter,
  setWorktreeFilter: (worktreeFilter) => set({ worktreeFilter }),
  syncFilter: initialView.syncFilter,
  setSyncFilter: (syncFilter) => set({ syncFilter }),
  setStatusFilters: (worktreeFilter, syncFilter) => set({ worktreeFilter, syncFilter }),
  resetStatusFilters: () => set({ worktreeFilter: 'all', syncFilter: 'all' }),
  selectedLabels: initialView.selectedLabels,
  setSelectedLabels: (selectedLabels) => set({ selectedLabels }),
  labelMatchMode: initialView.labelMatchMode,
  setLabelMatchMode: (labelMatchMode) => set({ labelMatchMode }),
  favoritesOnly: initialView.favoritesOnly,
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  showArchived: initialView.showArchived,
  setShowArchived: (showArchived) => set({ showArchived }),
  sortBy: initialView.sortBy,
  setSortBy: (sortBy) => set({ sortBy }),
  density: initialView.density,
  setDensity: (density) => set({ density }),
  layout: initialView.layout,
  setLayout: (layout) => set({ layout }),
  groupBy: initialView.groupBy,
  setGroupBy: (groupBy) => set({ groupBy }),

  draggingProjectId: null,
  dragCursor: null,
  dragRollback: null,
  beginCardDrag: (draggingProjectId, dragCursor) => {
    const { projects, sortBy } = get();
    set({
      draggingProjectId,
      dragCursor,
      dragRollback: { projects, sortBy },
    });
  },

  previewReorderCards: (sourceId: string, targetId: string) => {
    const { projects, sortBy } = get();
    const baseList = sortBy === 'custom' ? [...projects] : sortProjects(projects, sortBy);
    const fromIdx = baseList.findIndex((p) => p.id === sourceId);
    const toIdx = baseList.findIndex((p) => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const [moved] = baseList.splice(fromIdx, 1);
    baseList.splice(toIdx, 0, moved);
    set({ projects: baseList, sortBy: 'custom' });
  },

  commitCardDrag: async () => {
    const { projects, dragRollback, sortBy } = get();
    set({ draggingProjectId: null, dragCursor: null, dragRollback: null });
    if (!dragRollback) return;

    const orderChanged =
      dragRollback.projects.length !== projects.length ||
      dragRollback.projects.some((p, i) => p.id !== projects[i]?.id);

    if (!orderChanged) {
      if (sortBy !== dragRollback.sortBy) {
        set({ sortBy: dragRollback.sortBy });
      }
      return;
    }

    try {
      const saved = await tauriApi.reorderProjects(projects.map((p) => p.id));
      set((state) => ({ projects: applyProjectOrder(state.projects, saved) }));
    } catch (e: unknown) {
      set({ projects: applyProjectOrder(get().projects, dragRollback.projects), sortBy: dragRollback.sortBy });
      toast.error(i18n.t('dashboard:toast.reorderFailed', { error: String(e) }));
    }
  },

  cancelCardDrag: () => {
    const { dragRollback } = get();
    if (dragRollback) {
      set({
        projects: applyProjectOrder(get().projects, dragRollback.projects),
        sortBy: dragRollback.sortBy,
        draggingProjectId: null,
        dragCursor: null,
        dragRollback: null,
      });
    } else {
      set({ draggingProjectId: null, dragCursor: null, dragRollback: null });
    }
  },

  reorderProjectCards: async (sourceId: string, targetId: string) => {
    const { projects, sortBy } = get();
    const baseList = sortBy === 'custom' ? [...projects] : sortProjects(projects, sortBy);
    const fromIdx = baseList.findIndex((p) => p.id === sourceId);
    const toIdx = baseList.findIndex((p) => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const [moved] = baseList.splice(fromIdx, 1);
    baseList.splice(toIdx, 0, moved);

    const prevProjects = projects;
    const prevSortBy = sortBy;

    set({ projects: baseList, sortBy: 'custom' });

    try {
      const saved = await tauriApi.reorderProjects(baseList.map((p) => p.id));
      set((state) => ({ projects: applyProjectOrder(state.projects, saved) }));
    } catch (e: unknown) {
      set({ projects: applyProjectOrder(get().projects, prevProjects), sortBy: prevSortBy });
      toast.error(i18n.t('dashboard:toast.reorderFailed', { error: String(e) }));
    }
  },

  setProjectLabels: async (projectId: string, labels: string[]) => {
    try {
      await tauriApi.setProjectLabels(projectId, labels);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, labels } : p)),
      }));
      toast.success(i18n.t('dashboard:toast.labelsUpdated'));
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.labelsFailed', { error: String(e) }));
    }
  },

  setProjectDescription: async (projectId: string, description: string | null) => {
    const trimmed = description?.trim() ? description.trim().slice(0, 240) : undefined;
    try {
      await tauriApi.setProjectDescription(projectId, trimmed ?? null);
      set((state) => ({
        projects: state.projects.map((p) =>
          p.id === projectId ? { ...p, description: trimmed } : p
        ),
      }));
      toast.success(i18n.t('dashboard:toast.descriptionUpdated'));
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.descriptionFailed', { error: String(e) }));
    }
  },

  toggleFavorite: async (projectId: string) => {
    try {
      const fav = await tauriApi.toggleFavorite(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, favorite: fav } : p)),
      }));
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.favoriteFailed', { error: String(e) }));
    }
  },

  setProjectTrust: async (projectId: string, trusted: boolean) => {
    try {
      const value = await tauriApi.setProjectTrust(projectId, trusted);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, trusted: value } : p)),
      }));
      toast.success(
        value ? i18n.t('repo:trust.trusted') : i18n.t('repo:trust.untrusted')
      );
    } catch (e: unknown) {
      toast.error(i18n.t('repo:trust.failed', { error: String(e) }));
    }
  },

  toggleArchive: async (projectId: string) => {
    try {
      const arch = await tauriApi.toggleArchive(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, archived: arch } : p)),
      }));
      toast.success(
        arch ? i18n.t('dashboard:toast.archived') : i18n.t('dashboard:toast.unarchived')
      );
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.archiveFailed', { error: String(e) }));
    }
  },

  deleteProject: async (projectId, deleteLocalFiles = false, removalTarget) => {
    if (get().removingProjectIds.has(projectId)) return;
    const project = get().projects.find((p) => p.id === projectId);
    if (!project) return;
    set((state) => ({ removingProjectIds: new Set(state.removingProjectIds).add(projectId) }));
    let incomplete = false;
    try {
      const outcome = await removeProjectWithRecovery(projectId, project.localPath, deleteLocalFiles, removalTarget);
      if (outcome === 'cancelled') return;
      if (outcome === 'incomplete') {
        incomplete = true;
        return;
      }
      removalRevision += 1;
      set((state) => {
        const nextSelected = new Set(state.selectedProjectIds);
        nextSelected.delete(projectId);
        const tabBelongs = (tab: { id: string; projectId?: string }) =>
          tab.id === projectId || tab.projectId === projectId;
        const closingActive = state.tabs.some(
          (tab) => tab.id === state.activeTabId && tabBelongs(tab)
        );
        return {
          projects: state.projects.filter((p) => p.id !== projectId),
          tabs: state.tabs.filter((t) => !tabBelongs(t)),
          selectedProjectIds: nextSelected,
          activeTabId: closingActive ? 'home' : state.activeTabId,
        };
      });
      toast.success(i18n.t(`dashboard:toast.${outcome}`));
    } catch (e: unknown) {
      toast.error(i18n.t('dashboard:toast.removeFailed', { error: String(e) }));
    } finally {
      set((state) => {
        const removingProjectIds = new Set(state.removingProjectIds);
        removingProjectIds.delete(projectId);
        return { removingProjectIds };
      });
      if (incomplete) void get().refreshSingleProject(projectId, true);
    }
  },

  bulkRunning: false,
  bulkResults: null,
  clearBulkResults: () => set({ bulkResults: null }),

  runBulkFetch: async () => {
    const { selectedProjectIds, projects } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];

    for (const p of targets) {
      if (!p.trusted) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.skippedUntrusted'),
        });
        continue;
      }
      try {
        const res = await tauriApi.gitFetch(p.localPath);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success
            ? i18n.t('dashboard:bulk.fetchSuccess')
            : res.stderr || i18n.t('dashboard:bulk.fetchFailed'),
        });
      } catch (err: unknown) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    void get().refreshAllProjects(true);
  },

  runBulkPull: async () => {
    const { selectedProjectIds, projects, settings } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];
    const useRebase = settings.defaultPullRebase;
    const useFfOnly = !useRebase;

    for (const p of targets) {
      if (p.gitStatus?.upstreamRewrite) {
        results.push({ projectId: p.id, name: p.name, success: false, message: i18n.t('repo:remoteReset.skipped') });
        continue;
      }
      if (!p.trusted) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.skippedUntrusted'),
        });
        continue;
      }
      if ((p.gitStatus?.uncommittedFiles ?? 0) > 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.pullSkippedDirty'),
        });
        continue;
      }
      const remote = await resolveProjectRemote(p, (path) => tauriApi.getRemotes(path));
      if (!remote) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.noRemote'),
        });
        continue;
      }
      try {
        const res = await tauriApi.gitPull(p.localPath, remote, undefined, useRebase, useFfOnly);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success
            ? i18n.t('dashboard:bulk.pullSuccess')
            : res.stderr || i18n.t('dashboard:bulk.pullFailed'),
        });
      } catch (err: unknown) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    void get().refreshAllProjects(true);
  },

  runBulkPush: async () => {
    const { selectedProjectIds, projects } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];

    for (const p of targets) {
      if (p.gitStatus?.upstreamRewrite) {
        results.push({ projectId: p.id, name: p.name, success: false, message: i18n.t('repo:remoteReset.skipped') });
        continue;
      }
      if (!p.trusted) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.skippedUntrusted'),
        });
        continue;
      }
      if ((p.gitStatus?.uncommittedFiles ?? 0) > 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.pushSkippedDirty'),
        });
        continue;
      }
      if ((p.gitStatus?.unpushedCommits ?? 0) === 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: true,
          message: i18n.t('dashboard:bulk.pushUpToDate'),
        });
        continue;
      }
      const remote = await resolveProjectRemote(p, (path) => tauriApi.getRemotes(path));
      if (!remote) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: i18n.t('dashboard:bulk.noRemote'),
        });
        continue;
      }
      try {
        const res = await tauriApi.gitPush(p.localPath, remote);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success
            ? i18n.t('dashboard:bulk.pushSuccess')
            : res.stderr || i18n.t('dashboard:bulk.pushFailed'),
        });
      } catch (err: unknown) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    void get().refreshAllProjects(true);
  },

  settings: normalizeAppSettings(
    { ...DEFAULT_APP_SETTINGS, accentColor: applyAccentColor(readStoredAccentColor(), false) },
    readStoredLanguagePreference()
  ),
  settingsLoaded: false,

  loadSettings: async () => {
    try {
      const loaded = await tauriApi.getSettings();
      const normalized = normalizeAppSettings(loaded);
      const isDark = applyThemeMode(normalized.theme);
      applyLanguagePreference(normalized.language ?? 'system');
      applyAccentColor(normalized.accentColor);
      set({ settings: normalized, settingsLoaded: true, isDark });
    } catch {
      set({ settingsLoaded: true });
    }
  },

  saveSettings: async (settings: AppSettings) => {
    try {
      const normalized = normalizeAppSettings(settings);
      await tauriApi.saveSettings(normalized);
      const isDark = applyThemeMode(normalized.theme);
      applyLanguagePreference(normalized.language ?? 'system');
      applyAccentColor(normalized.accentColor);
      set({ settings: normalized, isDark });
      toast.success(i18n.t('settings:toast.saved'));
    } catch (e: unknown) {
      toast.error(i18n.t('settings:toast.saveFailed', { error: String(e) }));
    }
  },

  scanConfiguredDirectories: async (directories: string[], depth: number, silent = false) => {
    const issues: ScanIssue[] = [];
    if (directories.length === 0) return { added: 0, issues };
    const latestProjects = await tauriApi.listProjects();
    const existingPaths = new Set(latestProjects.map((p) => p.localPath));
    let added = 0;
    for (const dir of directories) {
      const trimmed = dir.trim();
      if (!trimmed) continue;
      const report = await tauriApi.scanDirectory(trimmed, depth);
      issues.push(...report.issues);
      for (const p of report.projects) {
        if (!existingPaths.has(p.localPath)) {
          await tauriApi.upsertProject(p);
          existingPaths.add(p.localPath);
          added += 1;
        }
      }
    }
    if (added > 0 || !silent) {
      await get().loadProjects();
      void get().refreshAllProjects(true);
    }
    return { added, issues };
  },

  toggleLanguage: () => {
    const currentResolved = resolveLocale(get().settings.language ?? i18n.language);
    const nextLang: LanguagePreference = currentResolved === 'zh-CN' ? 'en-US' : 'zh-CN';
    const nextSettings: AppSettings = { ...get().settings, language: nextLang };
    applyLanguagePreference(nextLang);
    set({ settings: nextSettings });
    void tauriApi.saveSettings(nextSettings).catch(() => undefined);
  },

  isDark: document.documentElement.classList.contains('dark'),
  toggleTheme: () => {
    const current = document.documentElement.classList.contains('dark');
    const nextDark = !current;
    document.documentElement.classList.toggle('dark', nextDark);
    document.documentElement.style.colorScheme = nextDark ? 'dark' : 'light';
    const nextTheme = nextDark ? 'dark' : 'light';
    const nextSettings = { ...get().settings, theme: nextTheme as 'light' | 'dark' };
    set({ isDark: nextDark, settings: nextSettings });
    void tauriApi.saveSettings(nextSettings).catch(() => undefined);
  },

  appVersion: null,
  updateInfo: null,
  skippedUpdateVersion: readSkippedUpdateVersion(),
  isCheckingUpdate: false,
  isUpdateModalOpen: false,

  loadAppVersion: async () => {
    if (get().appVersion) return;
    try {
      const version = await tauriApi.getAppVersion();
      if (version) {
        set({ appVersion: version });
      }
    } catch {
      // ignore in non-Tauri test environments
    }
  },

  checkForUpdates: async (options) => {
    const manual = Boolean(options?.manual);
    if (!manual && !shouldRunAutoUpdateCheck(get().settings.checkUpdatesOnStartup)) {
      return null;
    }
    if (get().isCheckingUpdate) {
      return null;
    }

    set({ isCheckingUpdate: true });
    recordUpdateCheckTimestamp();
    try {
      const res = await tauriApi.checkForUpdates();
      const nextSkipped =
        manual && res.hasUpdate && isUpdateVersionSkipped(res.latestVersion, get().skippedUpdateVersion)
          ? writeSkippedUpdateVersion(null)
          : get().skippedUpdateVersion;

      set({
        appVersion: res.currentVersion,
        updateInfo: res,
        skippedUpdateVersion: nextSkipped,
        isCheckingUpdate: false,
        ...(manual && res.hasUpdate ? { isUpdateModalOpen: true } : {}),
      });

      if (manual && !res.hasUpdate) {
        toast.success(i18n.t('settings:update.upToDate', { version: res.currentVersion }));
      }
      return res;
    } catch (e: unknown) {
      set({ isCheckingUpdate: false });
      if (manual) {
        toast.error(i18n.t('settings:update.checkFailed', { error: String(e) }));
      }
      return null;
    }
  },

  skipUpdateVersion: (version: string) => {
    const persisted = writeSkippedUpdateVersion(version);
    set({ skippedUpdateVersion: persisted, isUpdateModalOpen: false });
  },

  openUpdateModal: () => set({ isUpdateModalOpen: true }),
  closeUpdateModal: () => set({ isUpdateModalOpen: false }),
}));

useWorkspaceStore.subscribe((state, prev) => {
  const selectionScopeChanged =
    state.projects !== prev.projects ||
    state.searchQuery !== prev.searchQuery ||
    state.worktreeFilter !== prev.worktreeFilter ||
    state.syncFilter !== prev.syncFilter ||
    state.selectedLabels !== prev.selectedLabels ||
    state.labelMatchMode !== prev.labelMatchMode ||
    state.favoritesOnly !== prev.favoritesOnly ||
    state.showArchived !== prev.showArchived ||
    state.selectedProjectIds !== prev.selectedProjectIds;
  if (selectionScopeChanged && state.selectedProjectIds.size > 0) {
    const kept = pruneSelectedProjectIds(state.selectedProjectIds, state.projects, {
      searchQuery: state.searchQuery,
      worktreeFilter: state.worktreeFilter,
      syncFilter: state.syncFilter,
      selectedLabels: state.selectedLabels,
      labelMatchMode: state.labelMatchMode,
      favoritesOnly: state.favoritesOnly,
      showArchived: state.showArchived,
    });
    if (kept.length !== state.selectedProjectIds.size) {
      useWorkspaceStore.setState({ selectedProjectIds: new Set(kept) });
    }
  }

  const nextPref = dashboardPreferenceFrom(state);
  const prevPref = dashboardPreferenceFrom(prev);
  if (JSON.stringify(nextPref) !== JSON.stringify(prevPref)) {
    writeDashboardView(nextPref);
  }
  if (state.projects !== prev.projects && state.tabs.length > 1) {
    const folders = new Set(state.projects.filter(isNonRepo).map((p) => p.localPath));
    const tabs = state.tabs.filter((tab) => !tab.repoPath || !folders.has(tab.repoPath));
    if (tabs.length !== state.tabs.length) {
      const activeTabId = tabs.some((tab) => tab.id === state.activeTabId) ? state.activeTabId : 'home';
      useWorkspaceStore.setState({ tabs, activeTabId });
      return;
    }
  }
  if (!workspaceSessionHydrated) return;
  if (state.tabs === prev.tabs && state.activeTabId === prev.activeTabId) return;
  writeWorkspaceSession({
    activeTabId: state.activeTabId,
    tabs: state.tabs.flatMap((tab) => {
      if (tab.type !== 'repo' || !tab.projectId || !tab.repoPath) return [];
      return [
        {
          id: tab.id,
          title: tab.title,
          repoPath: tab.repoPath,
          projectId: tab.projectId,
          ...(tab.pinned ? { pinned: true } : {}),
        },
      ];
    }),
  });
});
