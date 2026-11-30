import type { Project } from '../types';

export type BoardDensity = 'detail' | 'simple';
export type BoardLayout = 'list' | 'grid';
export type BoardGroupBy = 'none' | 'label' | 'folder' | 'host';
export type BoardSortBy = 'favorite' | 'activity' | 'name' | 'dirty' | 'custom';

export interface DashboardViewPreference {
  density: BoardDensity;
  layout: BoardLayout;
  groupBy: BoardGroupBy;
  sortBy: BoardSortBy;
}

const DASHBOARD_VIEW_KEY = 'gittree.dashboard.view';

export const DEFAULT_VIEW_PREF: DashboardViewPreference = {
  density: 'simple',
  layout: 'grid',
  groupBy: 'none',
  sortBy: 'favorite',
};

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
    };
  } catch {
    return DEFAULT_VIEW_PREF;
  }
}

export function writeDashboardView(pref: DashboardViewPreference) {
  localStorage.setItem(DASHBOARD_VIEW_KEY, JSON.stringify(pref));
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
