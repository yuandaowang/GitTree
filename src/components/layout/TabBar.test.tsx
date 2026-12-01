import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { TabBar } from './TabBar';

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  vi.useFakeTimers();
  useWorkspaceStore.setState({
    tabs: [{ id: 'home', title: 'Projects', type: 'home' }],
    activeTabId: 'home',
    projects: [],
    isRefreshingAll: false,
    isDark: false,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TabBar quick controls tooltips', () => {
  it('shows fast custom tooltips on hover and glides across adjacent buttons immediately', () => {
    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    const commandButton = screen.getByRole('button', { name: /全局命令面板/ });
    const langButton = screen.getByRole('button', { name: '切换语言 (中文 / English)' });
    const refreshButton = screen.getByRole('button', { name: '刷新全部仓库 (⌘R)' });
    const settingsButton = screen.getByRole('button', { name: '设置 (⌘,)' });

    // Consistent square icon-only controls without inline text labels
    expect(commandButton).toHaveTextContent('');
    expect(langButton).toHaveTextContent('');
    expect(commandButton.className).toBe(langButton.className);
    expect(langButton.className).toBe(settingsButton.className);

    // No slow native browser title attributes on quick control buttons
    expect(commandButton).not.toHaveAttribute('title');
    expect(langButton).not.toHaveAttribute('title');
    expect(refreshButton).not.toHaveAttribute('title');
    expect(settingsButton).not.toHaveAttribute('title');

    // Hovering shows the custom tooltip quickly (100ms)
    fireEvent.mouseEnter(langButton);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('切换语言 (中文 / English)');

    // Moving to adjacent button within warm-glide window shows immediately (0ms)
    fireEvent.mouseLeave(langButton);
    fireEvent.mouseEnter(refreshButton);
    expect(screen.getByRole('tooltip')).toHaveTextContent('刷新全部仓库 (⌘R)');

    fireEvent.mouseLeave(refreshButton);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});

describe('TabBar tab layout and compression', () => {
  it('keeps home tab single-row, puts status dot first without branch icon, and allows repo tabs to compress', () => {
    useWorkspaceStore.setState({
      tabs: [
        { id: 'home', title: 'Projects', type: 'home' },
        { id: 'repo-1', title: 'GitTree', type: 'repo', projectId: 'p1', repoPath: '/repos/gittree' },
        { id: 'repo-2', title: '宜收宝需求迭代', type: 'repo', projectId: 'p2', repoPath: '/repos/ysb' },
        { id: 'repo-3', title: '收银通商户端', type: 'repo', projectId: 'p3', repoPath: '/repos/syt' },
      ],
      activeTabId: 'repo-1',
      projects: [
        {
          id: 'p1',
          name: 'GitTree',
          localPath: '/repos/gittree',
          remoteUrl: null,
          remoteHost: 'local',
          projectStatus: 'needs_sync',
          gitStatus: {
            isRepo: true,
            currentBranch: 'main',
            uncommittedFiles: 2,
            unpushedCommits: 0,
            behindCommits: 0,
            hasRemote: true,
            upstream: 'origin/main',
            remoteUrl: null,
            lastChecked: '2026-01-01T00:00:00Z',
          },
          createdAt: '2026-01-01T00:00:00Z',
          lastSynced: null,
          lastActivity: null,
          favorite: false,
          archived: false,
          trusted: true,
          labels: [],
        },
        {
          id: 'p2',
          name: '宜收宝需求迭代',
          localPath: '/repos/ysb',
          remoteUrl: null,
          remoteHost: 'local',
          projectStatus: 'error',
          gitStatus: null,
          createdAt: '2026-01-01T00:00:00Z',
          lastSynced: null,
          lastActivity: null,
          favorite: false,
          archived: false,
          trusted: true,
          labels: [],
        },
        {
          id: 'p3',
          name: '收银通商户端',
          localPath: '/repos/syt',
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
        },
      ],
    });

    const { container } = render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    const homeLabel = screen.getByText('项目总览');
    const homeTab = homeLabel.parentElement as HTMLElement;
    expect(homeTab).toHaveClass('shrink-0', 'whitespace-nowrap');
    expect(homeLabel).toHaveClass('whitespace-nowrap');

    // Tab strip occupies remaining width and right controls never shrink
    const tabStrip = homeTab.parentElement as HTMLElement;
    expect(tabStrip).toHaveClass('flex-1', 'min-w-0', 'overflow-x-auto', 'overflow-y-hidden');
    const addProjectButton = screen.getByRole('button', { name: '添加、扫描、克隆或导入仓库 (⌘N)' });
    expect(addProjectButton).toHaveClass('whitespace-nowrap', 'shrink-0');
    expect(container.querySelector('header')?.lastElementChild).toHaveClass('shrink-0');

    // Repo tab: no GitBranch icon, status dot is first child, title compresses via truncate
    const repoTitle = screen.getByText('GitTree');
    const repoTab = repoTitle.parentElement as HTMLElement;
    expect(repoTab).toHaveClass('flex-[0_1_auto]', 'min-w-[72px]', 'max-w-[168px]', 'overflow-hidden', 'whitespace-nowrap');
    expect(repoTitle).toHaveClass('min-w-0', 'flex-1', 'truncate');

    const children = Array.from(repoTab.children);
    expect(children[0]).toHaveClass('rounded-full', 'shrink-0', 'bg-amber-500');
    expect(children[1]).toBe(repoTitle);
    expect(children[2].tagName).toBe('BUTTON');
    expect(repoTab.querySelector('svg.lucide-git-branch')).toBeNull();

    // Error and clean dot colors also appear in first position
    expect(screen.getByText('宜收宝需求迭代').parentElement?.firstElementChild).toHaveClass('bg-rose-500');
    expect(screen.getByText('收银通商户端').parentElement?.firstElementChild).toHaveClass('bg-emerald-500/70');
    expect(container.querySelectorAll('svg.lucide-git-branch')).toHaveLength(0);
  });
});
