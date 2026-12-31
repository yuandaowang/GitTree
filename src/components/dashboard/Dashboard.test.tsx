import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { cancelForegroundRepaint, scheduleForegroundRepaint } from '../../lib/foregroundRepaint';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { Dashboard } from './Dashboard';

vi.mock('./FilterToolbar', () => ({ FilterToolbar: () => null }));
vi.mock('./BulkDock', () => ({ BulkDock: () => null }));
vi.mock('./ProjectCard', () => ({
  ProjectCard: ({ project }: { project: Project }) => (
    <div data-testid={`card-${project.id}`}>{project.name}</div>
  ),
}));

function makeProjects(count: number): Project[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx}`,
    name: `repo-${String(idx).padStart(2, '0')}`,
    localPath: `/repos/repo-${idx}`,
    remoteUrl: null,
    remoteHost: 'local',
    projectStatus: 'synced',
    gitStatus: null,
    createdAt: '2026-01-01T00:00:00Z',
    lastSynced: null,
    lastActivity: null,
    favorite: false,
    archived: false,
    trusted: true,
    labels: [],
  }));
}

describe('Dashboard virtualized row measurements', () => {
  let frames: FrameRequestCallback[] = [];
  let containerWidth = 1200;

  beforeEach(async () => {
    await i18n.changeLanguage('en-US');
    frames = [];
    containerWidth = 1200;
    document.documentElement.style.opacity = '';
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });

    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.dataset?.dashboardScroll === 'true' ? containerWidth : 1200;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return this.dataset?.dashboardScroll === 'true' ? 900 : 221;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        return this.dataset?.index !== undefined ? 221 : 0;
      },
    });
    HTMLElement.prototype.getClientRects = function () {
      return [new DOMRect(0, 0, 1200, 900)] as unknown as DOMRectList;
    };

    useWorkspaceStore.setState({
      projects: makeProjects(62),
      loading: false,
      dashboardView: 'projects',
      groupBy: 'none',
      layout: 'grid',
      density: 'simple',
      sortBy: 'name',
      searchQuery: '',
      worktreeFilter: 'all',
      syncFilter: 'all',
      selectedLabels: [],
      favoritesOnly: false,
      showArchived: false,
      draggingProjectId: null,
      dragCursor: null,
    });
  });

  afterEach(() => {
    cleanup();
    cancelForegroundRepaint();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('preserves measured row heights on foreground restore instead of falling back to estimateSize', () => {
    render(
      <Dashboard
        isAddModalOpen={false}
        setIsAddModalOpen={vi.fn()}
        onOpenHygiene={vi.fn()}
        onOpenStatusLegend={vi.fn()}
      />
    );

    const row1 = screen.getByTestId('card-p-3').closest('[data-index="1"]') as HTMLElement;
    expect(row1.style.transform).toBe('translateY(221px)');

    act(() => {
      scheduleForegroundRepaint();
      const first = frames.shift();
      first?.(performance.now());
      const second = frames.shift();
      second?.(performance.now());
    });

    expect(row1.style.transform).toBe('translateY(221px)');
    expect(document.documentElement.style.opacity).toBe('');
  });

  it('keeps measured row heights when grid layout re-measures without a height change', () => {
    render(
      <Dashboard
        isAddModalOpen={false}
        setIsAddModalOpen={vi.fn()}
        onOpenHygiene={vi.fn()}
        onOpenStatusLegend={vi.fn()}
      />
    );

    const row1 = screen.getByTestId('card-p-3').closest('[data-index="1"]') as HTMLElement;
    expect(row1.style.transform).toBe('translateY(221px)');

    act(() => {
      useWorkspaceStore.setState({ layout: 'list' });
    });

    const listRow1 = screen.getByTestId('card-p-1').closest('[data-index="1"]') as HTMLElement;
    expect(listRow1.style.transform).toBe('translateY(221px)');
  });
});
