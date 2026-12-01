import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { FilterToolbar } from './FilterToolbar';

function makeProject(overrides: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    localPath: `/repos/${overrides.name}`,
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
    ...overrides,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  localStorage.clear();
  useWorkspaceStore.setState({
    projects: [
      makeProject({ id: '1', name: 'RepoA', labels: ['ASM'] }),
      makeProject({ id: '2', name: 'RepoB', labels: ['Yeahka'] }),
      makeProject({ id: '3', name: 'RepoC', labels: ['ASM', 'AI'] }),
    ],
    selectedLabels: [],
    labelMatchMode: 'any',
    searchQuery: '',
    statusFilter: 'all',
    favoritesOnly: false,
    showArchived: false,
  });
});

afterEach(() => {
  cleanup();
});

describe('FilterToolbar label filtering', () => {
  it('supports multi-label selection, match mode toggle, and clearing via toolbar tab', () => {
    render(<FilterToolbar filteredCount={3} totalCount={3} />);

    // Open label dropdown
    fireEvent.click(screen.getByRole('button', { name: /标签/ }));

    // Top "All Labels" tab is rendered and active initially
    const allLabelsTab = screen.getByRole('button', { name: /全部标签（清空已选）/ });
    expect(allLabelsTab).toHaveAttribute('aria-pressed', 'true');

    // Select two labels
    fireEvent.click(screen.getByRole('button', { name: /ASM/ }));
    fireEvent.click(screen.getByRole('button', { name: /Yeahka/ }));
    expect(useWorkspaceStore.getState().selectedLabels).toEqual(['ASM', 'Yeahka']);

    // Switch match mode from Any (OR) to All (AND)
    fireEvent.click(screen.getByRole('button', { name: '全部' }));
    expect(useWorkspaceStore.getState().labelMatchMode).toBe('all');

    // Active filter bar shows individual chips and "清空全部标签" tab
    fireEvent.click(screen.getByRole('button', { name: '移除标签筛选 ASM' }));
    expect(useWorkspaceStore.getState().selectedLabels).toEqual(['Yeahka']);

    fireEvent.click(screen.getByRole('button', { name: '清空全部标签' }));
    expect(useWorkspaceStore.getState().selectedLabels).toEqual([]);
  });

  it('clears all selected labels when clicking the top All Labels tab inside dropdown', () => {
    useWorkspaceStore.setState({ selectedLabels: ['ASM', 'AI'] });
    render(<FilterToolbar filteredCount={2} totalCount={3} />);

    fireEvent.click(screen.getByRole('button', { name: /^标签/ }));
    const allLabelsTab = screen.getByRole('button', { name: /全部标签（清空已选）/ });
    expect(allLabelsTab).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(allLabelsTab);
    expect(useWorkspaceStore.getState().selectedLabels).toEqual([]);
  });
});
