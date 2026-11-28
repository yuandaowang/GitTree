export type BoardDensity = 'detail' | 'simple';
export type BoardLayout = 'list' | 'grid';
export type BoardGroupBy = 'none' | 'label' | 'folder' | 'host';

export interface DashboardViewPreference {
  density: BoardDensity;
  layout: BoardLayout;
  groupBy: BoardGroupBy;
}

const DASHBOARD_VIEW_KEY = 'gittree.dashboard.view';

export const DEFAULT_VIEW_PREF: DashboardViewPreference = {
  density: 'simple',
  layout: 'grid',
  groupBy: 'none',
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
    };
  } catch {
    return DEFAULT_VIEW_PREF;
  }
}

export function writeDashboardView(pref: DashboardViewPreference) {
  localStorage.setItem(DASHBOARD_VIEW_KEY, JSON.stringify(pref));
}
