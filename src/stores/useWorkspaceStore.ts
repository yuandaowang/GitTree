import { create } from 'zustand';
import type { Project, ProjectStatus } from '../types';
import { tauriApi } from '../lib/tauri';
import {
  readDashboardView,
  writeDashboardView,
  type BoardDensity,
  type BoardGroupBy,
  type BoardLayout,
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

interface WorkspaceState {
  // Tabs
  tabs: WorkspaceTab[];
  activeTabId: string;
  openRepoTab: (project: Project) => void;
  closeTab: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;

  // Projects
  projects: Project[];
  loading: boolean;
  isRefreshingAll: boolean;
  loadProjects: () => Promise<void>;
  refreshAllProjects: () => Promise<void>;
  refreshSingleProject: (projectId: string) => Promise<void>;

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
  sortBy: 'favorite' | 'activity' | 'name' | 'dirty';
  setSortBy: (sort: 'favorite' | 'activity' | 'name' | 'dirty') => void;
  density: BoardDensity;
  setDensity: (density: BoardDensity) => void;
  layout: BoardLayout;
  setLayout: (layout: BoardLayout) => void;
  groupBy: BoardGroupBy;
  setGroupBy: (groupBy: BoardGroupBy) => void;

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

  // Theme
  isDark: boolean;
  toggleTheme: () => void;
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
    if (tabId === 'home') return; // Cannot close home tab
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

  projects: [],
  loading: false,
  isRefreshingAll: false,

  loadProjects: async () => {
    set({ loading: true });
    try {
      const list = await tauriApi.listProjects();
      set({ projects: list, loading: false });
    } catch (e: any) {
      toast.error(`Failed to load projects: ${e}`);
      set({ loading: false });
    }
  },

  refreshAllProjects: async () => {
    set({ isRefreshingAll: true });
    try {
      const updated = await tauriApi.refreshAllProjects();
      set({ projects: updated, isRefreshingAll: false });
      toast.success(`Refreshed ${updated.length} repositories`);
    } catch (e: any) {
      toast.error(`Refresh failed: ${e}`);
      set({ isRefreshingAll: false });
    }
  },

  refreshSingleProject: async (projectId: string) => {
    try {
      const updated = await tauriApi.refreshProjectStatus(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
      toast.success('Status updated');
    } catch (e: any) {
      toast.error(`Status check failed: ${e}`);
    }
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
  sortBy: 'favorite',
  setSortBy: (sortBy) => set({ sortBy }),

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

  setProjectLabels: async (projectId: string, labels: string[]) => {
    try {
      await tauriApi.setProjectLabels(projectId, labels);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, labels } : p)),
      }));
      toast.success('Labels updated');
    } catch (e: any) {
      toast.error(`Failed to update labels: ${e}`);
    }
  },

  toggleFavorite: async (projectId: string) => {
    try {
      const fav = await tauriApi.toggleFavorite(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, favorite: fav } : p)),
      }));
    } catch (e: any) {
      toast.error(`Toggle favorite failed: ${e}`);
    }
  },

  toggleArchive: async (projectId: string) => {
    try {
      const arch = await tauriApi.toggleArchive(projectId);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === projectId ? { ...p, archived: arch } : p)),
      }));
    } catch (e: any) {
      toast.error(`Toggle archive failed: ${e}`);
    }
  },

  deleteProject: async (projectId: string) => {
    try {
      await tauriApi.deleteProject(projectId);
      set((state) => ({
        projects: state.projects.filter((p) => p.id !== projectId),
        tabs: state.tabs.filter((t) => t.id !== projectId),
      }));
      toast.success('Project removed');
    } catch (e: any) {
      toast.error(`Failed to remove project: ${e}`);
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
      } catch (err: any) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    // Re-check statuses
    void get().refreshAllProjects();
  },

  runBulkPull: async () => {
    const { selectedProjectIds, projects } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];

    for (const p of targets) {
      // Safety preflight: only pull if clean uncommitted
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
      } catch (err: any) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    void get().refreshAllProjects();
  },

  runBulkPush: async () => {
    const { selectedProjectIds, projects } = get();
    const targets = projects.filter((p) => selectedProjectIds.has(p.id));
    if (targets.length === 0) return;

    set({ bulkRunning: true, bulkResults: null });
    const results: BulkResultItem[] = [];

    for (const p of targets) {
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
      } catch (err: any) {
        results.push({
          projectId: p.id,
          name: p.name,
          success: false,
          message: String(err),
        });
      }
    }

    set({ bulkRunning: false, bulkResults: results });
    void get().refreshAllProjects();
  },

  isDark: document.documentElement.classList.contains('dark'),
  toggleTheme: () => {
    const current = document.documentElement.classList.contains('dark');
    if (current) {
      document.documentElement.classList.remove('dark');
      set({ isDark: false });
    } else {
      document.documentElement.classList.add('dark');
      set({ isDark: true });
    }
  },
}));
