import { create } from 'zustand';
import type { AppSettings, Project, ProjectStatus } from '../types';
import { tauriApi } from '../lib/tauri';
import {
  readDashboardView,
  writeDashboardView,
  sortProjects,
  type BoardDensity,
  type BoardGroupBy,
  type BoardLayout,
  type BoardSortBy,
} from '../lib/dashboardView';
import toast from 'react-hot-toast';

export interface WorkspaceTab {
  id: string; // 'home' or projectId
  title: string;
  type: 'home' | 'repo';
  repoPath?: string;
  projectId?: string;
}

export interface BulkResultItem {
  projectId: string;
  name: string;
  success: boolean;
  message: string;
}

export type DashboardSubView = 'projects' | 'activity';

interface WorkspaceState {
  // Tabs
  tabs: WorkspaceTab[];
  activeTabId: string;
  openRepoTab: (project: Project) => void;
  closeTab: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;

  // Dashboard Sub-view
  dashboardView: DashboardSubView;
  setDashboardView: (view: DashboardSubView) => void;

  // Projects
  projects: Project[];
  loading: boolean;
  isRefreshingAll: boolean;
  loadProjects: () => Promise<void>;
  refreshAllProjects: (silent?: boolean) => Promise<void>;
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
  statusFilter: ProjectStatus | 'all';
  setStatusFilter: (status: ProjectStatus | 'all') => void;
  selectedLabels: string[];
  setSelectedLabels: (labels: string[]) => void;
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
  dragOverProjectId: string | null;
  dragCursor: { x: number; y: number; title: string } | null;
  setDragState: (
    draggingId: string | null,
    overId: string | null,
    cursor: { x: number; y: number; title: string } | null
  ) => void;
  reorderProjectCards: (sourceId: string, targetId: string) => Promise<void>;

  // Operations
  setProjectLabels: (projectId: string, labels: string[]) => Promise<void>;
  toggleFavorite: (projectId: string) => Promise<void>;
  toggleArchive: (projectId: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;

  // Bulk dock
  bulkRunning: boolean;
  bulkResults: BulkResultItem[] | null;
  clearBulkResults: () => void;
  runBulkFetch: () => Promise<void>;
  runBulkPull: () => Promise<void>;
  runBulkPush: () => Promise<void>;

  // Settings & Theme
  settings: AppSettings;
  loadSettings: () => Promise<void>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  isDark: boolean;
  toggleTheme: () => void;
}

function applyThemeMode(mode: 'light' | 'dark' | 'system') {
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const shouldDark = mode === 'dark' || (mode === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldDark);
  return shouldDark;
}

const initialView = readDashboardView();

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  tabs: [{ id: 'home', title: 'Projects', type: 'home' }],
  activeTabId: 'home',

  openRepoTab: (project: Project) => {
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

  setActiveTab: (tabId: string) => set({ activeTabId: tabId }),

  dashboardView: 'projects',
  setDashboardView: (dashboardView) => set({ dashboardView }),

  projects: [],
  loading: false,
  isRefreshingAll: false,

  loadProjects: async () => {
    set({ loading: true });
    try {
      const list = await tauriApi.listProjects();
      set({ projects: list, loading: false });
    } catch (e: unknown) {
      toast.error(`Failed to load projects: ${String(e)}`);
      set({ loading: false });
    }
  },

  refreshAllProjects: async (silent = false) => {
    set({ isRefreshingAll: true });
    try {
      const updated = await tauriApi.refreshAllProjects();
      set({ projects: updated, isRefreshingAll: false });
      if (!silent) {
        toast.success(`Refreshed ${updated.length} repositories`);
      }
    } catch (e: unknown) {
      if (!silent) {
        toast.error(`Refresh failed: ${String(e)}`);
      }
      set({ isRefreshingAll: false });
    }
  },

  refreshSingleProject: async (projectId: string, silent = false) => {
    try {
      const updated = await tauriApi.refreshProjectStatus(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
      if (!silent) {
        toast.success('Status updated');
      }
    } catch (e: unknown) {
      if (!silent) {
        toast.error(`Status check failed: ${String(e)}`);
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

  searchQuery: '',
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  statusFilter: 'all',
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  selectedLabels: [],
  setSelectedLabels: (selectedLabels) => set({ selectedLabels }),
  favoritesOnly: false,
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  showArchived: false,
  setShowArchived: (showArchived) => set({ showArchived }),
  sortBy: initialView.sortBy,
  setSortBy: (sortBy) => {
    set({ sortBy });
    writeDashboardView({ ...get(), sortBy });
  },
  density: initialView.density,
  setDensity: (density) => {
    set({ density });
    writeDashboardView({ ...get(), density });
  },
  layout: initialView.layout,
  setLayout: (layout) => {
    set({ layout });
    writeDashboardView({ ...get(), layout });
  },
  groupBy: initialView.groupBy,
  setGroupBy: (groupBy) => {
    set({ groupBy });
    writeDashboardView({ ...get(), groupBy });
  },

  draggingProjectId: null,
  dragOverProjectId: null,
  dragCursor: null,
  setDragState: (draggingProjectId, dragOverProjectId, dragCursor) =>
    set({ draggingProjectId, dragOverProjectId, dragCursor }),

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
    writeDashboardView({ ...get(), sortBy: 'custom' });

    try {
      const saved = await tauriApi.reorderProjects(baseList.map((p) => p.id));
      set({ projects: saved });
    } catch (e: unknown) {
      set({ projects: prevProjects, sortBy: prevSortBy });
      writeDashboardView({ ...get(), sortBy: prevSortBy });
      toast.error(`Failed to save order: ${String(e)}`);
    }
  },

  setProjectLabels: async (projectId: string, labels: string[]) => {
    try {
      await tauriApi.setProjectLabels(projectId, labels);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, labels } : p)),
      }));
      toast.success('Labels updated');
    } catch (e: unknown) {
      toast.error(`Failed to update labels: ${String(e)}`);
    }
  },

  toggleFavorite: async (projectId: string) => {
    try {
      const fav = await tauriApi.toggleFavorite(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, favorite: fav } : p)),
      }));
    } catch (e: unknown) {
      toast.error(`Toggle favorite failed: ${String(e)}`);
    }
  },

  toggleArchive: async (projectId: string) => {
    try {
      const arch = await tauriApi.toggleArchive(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, archived: arch } : p)),
      }));
      toast.success(arch ? 'Project archived' : 'Project unarchived');
    } catch (e: unknown) {
      toast.error(`Toggle archive failed: ${String(e)}`);
    }
  },

  deleteProject: async (projectId: string) => {
    try {
      await tauriApi.deleteProject(projectId);
      set((state) => ({
        projects: state.projects.filter((p) => p.id !== projectId),
        tabs: state.tabs.filter((t) => t.id !== projectId),
        activeTabId: state.activeTabId === projectId ? 'home' : state.activeTabId,
      }));
      toast.success('Project removed');
    } catch (e: unknown) {
      toast.error(`Failed to remove project: ${String(e)}`);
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
      try {
        const res = await tauriApi.gitFetch(p.localPath);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success ? 'Fetch successful' : res.stderr || 'Fetch failed',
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
    const { selectedProjectIds, projects } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];

    for (const p of targets) {
      if ((p.gitStatus?.uncommittedFiles ?? 0) > 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: 'Skipped: Working directory has uncommitted changes',
        });
        continue;
      }
      try {
        const res = await tauriApi.gitPull(p.localPath);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success ? 'Pull successful' : res.stderr || 'Pull failed',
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
      // Safety rule per PLAN.md: only push committed repos with clean working tree
      if ((p.gitStatus?.uncommittedFiles ?? 0) > 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: 'Skipped: Working tree has uncommitted changes',
        });
        continue;
      }
      if ((p.gitStatus?.unpushedCommits ?? 0) === 0) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: true,
          message: 'Up to date: No unpushed commits',
        });
        continue;
      }
      try {
        const res = await tauriApi.gitPush(p.localPath);
        results.push({
          projectId: p.id,
          name: p.name,
          success: res.success,
          message: res.success ? 'Push successful' : res.stderr || 'Push failed',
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

  settings: {
    refreshInterval: 60,
    scanDirectories: [],
    defaultTerminal: 'default',
    theme: 'system',
  },

  loadSettings: async () => {
    try {
      const settings = await tauriApi.getSettings();
      const isDark = applyThemeMode(settings.theme);
      set({ settings, isDark });
    } catch {
      // keep defaults
    }
  },

  saveSettings: async (settings: AppSettings) => {
    try {
      await tauriApi.saveSettings(settings);
      const isDark = applyThemeMode(settings.theme);
      set({ settings, isDark });
      toast.success('Settings saved');
    } catch (e: unknown) {
      toast.error(`Failed to save settings: ${String(e)}`);
    }
  },

  isDark: document.documentElement.classList.contains('dark'),
  toggleTheme: () => {
    const current = document.documentElement.classList.contains('dark');
    const nextDark = !current;
    document.documentElement.classList.toggle('dark', nextDark);
    const nextTheme = nextDark ? 'dark' : 'light';
    const nextSettings = { ...get().settings, theme: nextTheme as 'light' | 'dark' };
    set({ isDark: nextDark, settings: nextSettings });
    void tauriApi.saveSettings(nextSettings).catch(() => undefined);
  },
}));
