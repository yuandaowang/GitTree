import type { Project, ProjectStatus } from '../types';
import { canUseGit, isNonRepo } from './projectStatus';

export type BoardDensity = 'detail' | 'simple';
export type BoardLayout = 'list' | 'grid';
export type BoardGroupBy = 'none' | 'label' | 'folder' | 'host';
export type BoardSortBy = 'favorite' | 'activity' | 'name' | 'dirty' | 'custom';
export type LabelMatchMode = 'any' | 'all';

export interface DashboardFilterCriteria {
  searchQuery: string;
  statusFilter: ProjectStatus | 'all';
  selectedLabels: string[];
  labelMatchMode?: LabelMatchMode;
  favoritesOnly: boolean;
  showArchived: boolean;
}

/** Apply active dashboard search, status, label, favorite, and archive filters consistently. */
export function filterProjects(
  projects: Project[],
  criteria: DashboardFilterCriteria
): Project[] {
  const {
    searchQuery,
    statusFilter,
    selectedLabels,
    labelMatchMode = 'any',
    favoritesOnly,
    showArchived,
  } = criteria;
  return projects.filter((p) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchesName = p.name.toLowerCase().includes(q);
      const matchesPath = p.localPath.toLowerCase().includes(q);
      const matchesRemote = (p.remoteUrl || '').toLowerCase().includes(q);
      const matchesBranch = canUseGit(p) && (p.gitStatus?.currentBranch || '').toLowerCase().includes(q);
      const matchesLabel = (p.labels || []).some((l) => l.toLowerCase().includes(q));
      if (!matchesName && !matchesPath && !matchesRemote && !matchesBranch && !matchesLabel) {
        return false;
      }
    }

    if (statusFilter !== 'all') {
      if (!canUseGit(p)) {
        const status = isNonRepo(p) ? 'not_configured' : 'error';
        if (statusFilter !== status) return false;
      } else if (statusFilter === 'dirty') {
        const hasDirty =
          p.projectStatus === 'dirty' ||
          p.projectStatus === 'needs_sync' ||
          (p.gitStatus?.uncommittedFiles ?? 0) > 0;
        if (!hasDirty) return false;
      } else if (statusFilter === 'local_only') {
        const isLocal = p.projectStatus === 'local_only' || p.gitStatus?.hasRemote === false;
        if (!isLocal) return false;
      } else if (p.projectStatus !== statusFilter) {
        return false;
      }
    }

    if (favoritesOnly && !p.favorite) return false;
    if (!showArchived && p.archived) return false;

    if (selectedLabels.length > 0) {
      const projectLabels = new Set((p.labels || []).map((l) => l.toLowerCase()));
      const matchesLabels =
        labelMatchMode === 'all'
          ? selectedLabels.every((sel) => projectLabels.has(sel.toLowerCase()))
          : selectedLabels.some((sel) => projectLabels.has(sel.toLowerCase()));
      if (!matchesLabels) return false;
    }

    return true;
  });
}

/** Keep only selected ids that are still visible under the active dashboard filters. */
export function pruneSelectedProjectIds(
  selectedIds: Iterable<string>,
  projects: Project[],
  criteria: DashboardFilterCriteria
): string[] {
  const visible = new Set(filterProjects(projects, criteria).filter(canUseGit).map((project) => project.id));
  const kept: string[] = [];
  for (const id of selectedIds) {
    if (visible.has(id)) kept.push(id);
  }
  return kept;
}

export type DashboardSubView = 'projects' | 'activity';

const STATUS_FILTERS = new Set<ProjectStatus>([
  'not_configured',
  'local_only',
  'ready',
  'synced',
  'dirty',
  'needs_push',
  'needs_pull',
  'needs_sync',
  'diverged',
  'error',
]);

export interface DashboardViewPreference {
  density: BoardDensity;
  layout: BoardLayout;
  groupBy: BoardGroupBy;
  sortBy: BoardSortBy;
  statusFilter: ProjectStatus | 'all';
  selectedLabels: string[];
  labelMatchMode: LabelMatchMode;
  favoritesOnly: boolean;
  showArchived: boolean;
  searchQuery: string;
  dashboardView: DashboardSubView;
}

const DASHBOARD_VIEW_KEY = 'gittree.dashboard.view';
const WORKSPACE_SESSION_KEY = 'gittree.workspace.session';

export const DEFAULT_VIEW_PREF: DashboardViewPreference = {
  density: 'simple',
  layout: 'grid',
  groupBy: 'none',
  sortBy: 'favorite',
  statusFilter: 'all',
  selectedLabels: [],
  labelMatchMode: 'any',
  favoritesOnly: false,
  showArchived: false,
  searchQuery: '',
  dashboardView: 'projects',
};

function readStatusFilter(value: unknown): ProjectStatus | 'all' {
  if (value === 'all') return 'all';
  if (typeof value === 'string' && STATUS_FILTERS.has(value as ProjectStatus)) {
    return value as ProjectStatus;
  }
  return 'all';
}

function readLabelList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const label = item.trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
    if (labels.length >= 40) break;
  }
  return labels;
}

export function readDashboardView(): DashboardViewPreference {
  try {
    const raw = localStorage.getItem(DASHBOARD_VIEW_KEY);
    if (!raw) return DEFAULT_VIEW_PREF;
    const parsed = JSON.parse(raw);
    return {
      density: parsed.density === 'detail' ? 'detail' : 'simple',
      layout: parsed.layout === 'list' ? 'list' : 'grid',
      groupBy: ['none', 'label', 'folder', 'host'].includes(parsed.groupBy)
        ? parsed.groupBy
        : 'none',
      sortBy: ['favorite', 'activity', 'name', 'dirty', 'custom'].includes(parsed.sortBy)
        ? parsed.sortBy
        : 'favorite',
      statusFilter: readStatusFilter(parsed.statusFilter),
      selectedLabels: readLabelList(parsed.selectedLabels),
      labelMatchMode: parsed.labelMatchMode === 'all' ? 'all' : 'any',
      favoritesOnly: parsed.favoritesOnly === true,
      showArchived: parsed.showArchived === true,
      searchQuery: typeof parsed.searchQuery === 'string' ? parsed.searchQuery.slice(0, 200) : '',
      dashboardView: parsed.dashboardView === 'activity' ? 'activity' : 'projects',
    };
  } catch {
    return DEFAULT_VIEW_PREF;
  }
}

export function writeDashboardView(pref: DashboardViewPreference) {
  try {
    localStorage.setItem(DASHBOARD_VIEW_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage quota/access errors
  }
}

export interface PersistedRepoTab {
  id: string;
  title: string;
  repoPath: string;
  projectId: string;
  pinned?: boolean;
}

export interface PersistedWorkspaceSession {
  activeTabId: string;
  tabs: PersistedRepoTab[];
}

export function readWorkspaceSession(): PersistedWorkspaceSession | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.tabs)) return null;
    const tabs: PersistedRepoTab[] = [];
    for (const item of parsed.tabs) {
      if (!item || typeof item.id !== 'string' || typeof item.projectId !== 'string') continue;
      if (typeof item.repoPath !== 'string' || !item.repoPath.trim()) continue;
      tabs.push({
        id: item.id,
        title: typeof item.title === 'string' ? item.title : '',
        repoPath: item.repoPath,
        projectId: item.projectId,
        ...(item.pinned === true ? { pinned: true } : {}),
      });
      if (tabs.length >= 30) break;
    }
    return {
      activeTabId: typeof parsed.activeTabId === 'string' ? parsed.activeTabId : 'home',
      tabs,
    };
  } catch {
    return null;
  }
}

export function writeWorkspaceSession(session: PersistedWorkspaceSession) {
  try {
    localStorage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota/access errors
  }
}

/** Drop tabs whose project was removed, and refresh paths from the current project list. */
export function reconcileRepoTabs(
  saved: PersistedWorkspaceSession | null,
  projects: Pick<Project, 'id' | 'name' | 'localPath'>[]
): PersistedWorkspaceSession {
  if (!saved) return { activeTabId: 'home', tabs: [] };
  const byId = new Map(projects.map((project) => [project.id, project]));
  const tabs: PersistedRepoTab[] = [];
  const seen = new Set<string>();
  for (const tab of saved.tabs) {
    const project = byId.get(tab.projectId);
    if (!project || seen.has(tab.id)) continue;
    seen.add(tab.id);
    const pinnedProp = tab.pinned ? { pinned: true } : {};
    const submodulePrefix = `sm:${project.id}:`;
    if (tab.id.startsWith(submodulePrefix)) {
      tabs.push({
        id: tab.id,
        title: tab.title || project.name,
        repoPath: joinRepoPath(project.localPath, tab.id.slice(submodulePrefix.length)),
        projectId: project.id,
        ...pinnedProp,
      });
      continue;
    }
    const keepsOwnPath = tab.id.startsWith('wt:') || tab.id.startsWith('sm:');
    tabs.push({
      id: keepsOwnPath ? tab.id : project.id,
      title: keepsOwnPath ? tab.title || project.name : project.name,
      repoPath: keepsOwnPath ? tab.repoPath : project.localPath,
      projectId: project.id,
      ...pinnedProp,
    });
  }
  const orderedTabs = [
    ...tabs.filter((tab) => tab.pinned),
    ...tabs.filter((tab) => !tab.pinned),
  ];
  const activeTabId = orderedTabs.some((tab) => tab.id === saved.activeTabId)
    ? saved.activeTabId
    : 'home';
  return { activeTabId, tabs: orderedTabs };
}

export function joinRepoPath(base: string, relative: string): string {
  return `${base.replace(/[\\/]+$/, '')}/${relative.replace(/^[\\/]+/, '')}`;
}

/**
 * Tab id and path for a submodule opened from `parentRepoPath`. The id is keyed by the path
 * relative to the owning project, so nested submodules get distinct tabs that survive a move.
 */
export function submoduleTabTarget(
  project: Pick<Project, 'id' | 'localPath'>,
  parentRepoPath: string,
  submodulePath: string
): { id: string; repoPath: string } {
  const repoPath = joinRepoPath(parentRepoPath, submodulePath);
  const root = project.localPath.replace(/[\\/]+$/, '');
  const insideRoot = repoPath.startsWith(`${root}/`) || repoPath.startsWith(`${root}\\`);
  const relative = insideRoot ? repoPath.slice(root.length + 1).replace(/\\/g, '/') : submodulePath;
  return { id: `sm:${project.id}:${relative}`, repoPath };
}

export function sortProjects(list: Project[], sortBy: BoardSortBy): Project[] {
  if (sortBy === 'custom') {
    return [...list];
  }
  return [...list].sort((a, b) => {
    if (sortBy === 'favorite') {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    } else if (sortBy === 'activity') {
      const aTime = a.lastActivity ? new Date(a.lastActivity).getTime() : 0;
      const bTime = b.lastActivity ? new Date(b.lastActivity).getTime() : 0;
      if (aTime !== bTime) return bTime - aTime;
    } else if (sortBy === 'dirty') {
      const aDirty = (a.gitStatus?.uncommittedFiles ?? 0) + (a.gitStatus?.unpushedCommits ?? 0);
      const bDirty = (b.gitStatus?.uncommittedFiles ?? 0) + (b.gitStatus?.unpushedCommits ?? 0);
      if (aDirty !== bDirty) return bDirty - aDirty;
    }
    return a.name.localeCompare(b.name);
  });
}

/** Group sorted projects by label, parent folder, or remote host while guarding missing metadata. */
export function groupProjects(
  projects: Project[],
  groupBy: BoardGroupBy,
  labels: { noLabel: string; root: string }
): Array<[string, Project[]]> | null {
  if (groupBy === 'none') return null;

  const map = new Map<string, Project[]>();
  const pushToGroup = (key: string, project: Project) => {
    const list = map.get(key) || [];
    list.push(project);
    map.set(key, list);
  };

  if (groupBy === 'label') {
    for (const p of projects) {
      if (!p.labels || p.labels.length === 0) {
        pushToGroup(labels.noLabel, p);
      } else {
        for (const l of p.labels) {
          pushToGroup(l, p);
        }
      }
    }
  } else if (groupBy === 'folder') {
    for (const p of projects) {
      const parts = (p.localPath || '').split(/[/\\]/).filter(Boolean);
      const parent = parts.length > 1 ? parts[parts.length - 2] : labels.root;
      pushToGroup(parent, p);
    }
  } else if (groupBy === 'host') {
    for (const p of projects) {
      const key = (p.remoteHost || 'local').toUpperCase();
      pushToGroup(key, p);
    }
  }

  return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
}
