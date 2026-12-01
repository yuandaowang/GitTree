import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { tauriApi } from '../../lib/tauri';
import type { Project, WorkspaceActivitySummary } from '../../types';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { ActivityDashboard } from './ActivityDashboard';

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

function makeSummary(overrides?: Partial<WorkspaceActivitySummary>): WorkspaceActivitySummary {
  return {
    totalCommits365d: 12,
    totalCommits30d: 0,
    totalCommits7d: 0,
    activeRepos30d: 0,
    totalRepos: 1,
    currentStreakDays: 0,
    longestStreakDays: 4,
    dailyCounts: [{ date: '2026-06-01', count: 12, repoCount: 1 }],
    hourlyHistogram: Array<number>(24).fill(0),
    weekdayHistogram: Array<number>(7).fill(0),
    topProjects: [
      {
        projectId: 'p1',
        projectName: 'RepoA',
        localPath: '/repos/RepoA',
        branch: 'main',
        commitCount30d: 0,
        commitCount365d: 12,
        lastTimestamp: 1780272000,
        uncommittedFiles: 0,
        unpushedCommits: 0,
      },
    ],
    topAuthors: [{ name: 'Alice', email: 'alice@example.com', commitCount: 12 }],
    recentCommits: [
      {
        projectId: 'p1',
        projectName: 'RepoA',
        branch: 'main',
        commitId: 'abcdef1234567890',
        shortId: 'abcdef1',
        summary: 'Initial commit',
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        timestamp: 1780272000,
        dateKey: '2026-06-01',
      },
    ],
    ...overrides,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ActivityDashboard', () => {
  it('transitions from loading state to loaded summary without hook-order crash', async () => {
    let resolveActivity!: (value: WorkspaceActivitySummary) => void;
    const pendingPromise = new Promise<WorkspaceActivitySummary>((resolve) => {
      resolveActivity = resolve;
    });
    const spy = vi.spyOn(tauriApi, 'getWorkspaceActivity').mockReturnValue(pendingPromise);

    render(
      <ActivityDashboard
        filteredProjects={[makeProject({ id: 'p1', name: 'RepoA' })]}
        onOpenProject={vi.fn()}
      />
    );

    // Second render enters loading && !summary early return; must not crash React hooks
    expect(await screen.findByText('正在并发汇总全部仓库提交动态...')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(['p1']);

    resolveActivity(makeSummary());

    await waitFor(() => {
      expect(screen.getByText('仓库活跃度排行 (近 1 年)')).toBeInTheDocument();
    });
    expect(screen.getByText('Initial commit')).toBeInTheDocument();
  });

  it('recovers gracefully when activity request fails', async () => {
    vi.spyOn(tauriApi, 'getWorkspaceActivity').mockRejectedValue(new Error('git error'));

    render(
      <ActivityDashboard
        filteredProjects={[makeProject({ id: 'p1', name: 'RepoA' })]}
        onOpenProject={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('暂无活跃仓库提交记录。')).toBeInTheDocument();
    });
  });
});

describe('ErrorBoundary', () => {
  it('catches render errors and triggers recovery callback instead of crashing to blank screen', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onRecover = vi.fn();

    function Boom(): never {
      throw new Error('render explosion');
    }

    render(
      <ErrorBoundary onRecover={onRecover}>
        <Boom />
      </ErrorBoundary>
    );

    expect(screen.getByText('页面渲染遇到异常')).toBeInTheDocument();
    expect(screen.getByText('render explosion')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '返回项目列表' }));
    expect(onRecover).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
