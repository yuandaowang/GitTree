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
    updateInfo: null,
    skippedUpdateVersion: null,
    isUpdateModalOpen: false,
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

describe('TabBar context menu and pinning', () => {
  const setupRepoTabs = () => {
    useWorkspaceStore.setState({
      tabs: [
        { id: 'home', title: 'Projects', type: 'home' },
        { id: 'repo-1', title: 'Alpha', type: 'repo', projectId: 'repo-1', repoPath: '/repos/alpha' },
        { id: 'repo-2', title: 'Beta', type: 'repo', projectId: 'repo-2', repoPath: '/repos/beta' },
        { id: 'repo-3', title: 'Gamma', type: 'repo', projectId: 'repo-3', repoPath: '/repos/gamma' },
        { id: 'repo-4', title: 'Delta', type: 'repo', projectId: 'repo-4', repoPath: '/repos/delta' },
      ],
      activeTabId: 'repo-2',
      projects: [],
    });
  };

  it('pins and unpins a tab via context menu and pin button, keeping pinned tabs on the left', () => {
    setupRepoTabs();
    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    // Right-click Gamma (repo-3) and click Pin Tab
    fireEvent.contextMenu(screen.getByText('Gamma'), { clientX: 200, clientY: 20 });
    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: '固定标签页' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Gamma moved right after home, marked pinned, and shows unpin button instead of close button
    expect(useWorkspaceStore.getState().tabs.map((t) => [t.id, Boolean(t.pinned)])).toEqual([
      ['home', false],
      ['repo-3', true],
      ['repo-1', false],
      ['repo-2', false],
      ['repo-4', false],
    ]);
    const gammaTab = screen.getByText('Gamma').parentElement as HTMLElement;
    expect(gammaTab).toHaveAttribute('data-pinned', 'true');
    const unpinBtn = screen.getByRole('button', { name: '取消固定标签页' });
    expect(gammaTab).toContainElement(unpinBtn);

    // Clicking the pin icon button unpins Gamma back to start of unpinned group
    fireEvent.click(unpinBtn);
    expect(useWorkspaceStore.getState().tabs.map((t) => [t.id, Boolean(t.pinned)])).toEqual([
      ['home', false],
      ['repo-3', false],
      ['repo-1', false],
      ['repo-2', false],
      ['repo-4', false],
    ]);
  });

  it('closes left, right, others, and unpinned tabs while preserving home and pinned tabs', () => {
    useWorkspaceStore.setState({
      tabs: [
        { id: 'home', title: 'Projects', type: 'home' },
        { id: 'repo-1', title: 'PinnedOne', type: 'repo', projectId: 'repo-1', repoPath: '/repos/p1', pinned: true },
        { id: 'repo-2', title: 'LeftTab', type: 'repo', projectId: 'repo-2', repoPath: '/repos/left' },
        { id: 'repo-3', title: 'MiddleTab', type: 'repo', projectId: 'repo-3', repoPath: '/repos/mid' },
        { id: 'repo-4', title: 'RightTab', type: 'repo', projectId: 'repo-4', repoPath: '/repos/right' },
      ],
      activeTabId: 'repo-2',
      projects: [],
    });

    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    // Close Left from MiddleTab: closes LeftTab, preserves PinnedOne & home, switches active to MiddleTab
    fireEvent.contextMenu(screen.getByText('MiddleTab'), { clientX: 250, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭左侧标签页' }));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.id)).toEqual([
      'home',
      'repo-1',
      'repo-3',
      'repo-4',
    ]);
    expect(useWorkspaceStore.getState().activeTabId).toBe('repo-3');

    // Now on MiddleTab, Close Left should be disabled (only home & pinned tab are to its left)
    fireEvent.contextMenu(screen.getByText('MiddleTab'), { clientX: 250, clientY: 20 });
    expect(screen.getByRole('menuitem', { name: '关闭左侧标签页' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: '关闭右侧标签页' })).not.toBeDisabled();

    // Close Right from MiddleTab: closes RightTab
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭右侧标签页' }));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.id)).toEqual(['home', 'repo-1', 'repo-3']);

    // Close Unpinned Tabs: closes MiddleTab, keeps home & PinnedOne, activates PinnedOne
    fireEvent.contextMenu(screen.getByText('PinnedOne'), { clientX: 140, clientY: 20 });
    expect(screen.getByRole('menuitem', { name: '取消固定标签页' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭未固定标签页' }));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.id)).toEqual(['home', 'repo-1']);
    expect(useWorkspaceStore.getState().activeTabId).toBe('repo-1');
  });

  it('closes other unpinned tabs, disables Close Tab on home, and closes menu on Escape or outside click', () => {
    setupRepoTabs();
    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    // Right-click home tab: Close Tab is disabled, Pin is omitted, Escape closes menu
    fireEvent.contextMenu(screen.getByText('项目总览'), { clientX: 40, clientY: 20 });
    expect(screen.getByRole('menuitem', { name: '关闭标签页' })).toBeDisabled();
    expect(screen.queryByRole('menuitem', { name: '固定标签页' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Right-click Delta and Close Others
    fireEvent.contextMenu(screen.getByText('Delta'), { clientX: 300, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭其他标签页' }));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.id)).toEqual(['home', 'repo-4']);
    expect(useWorkspaceStore.getState().activeTabId).toBe('repo-4');

    // Right-click Delta and click outside to dismiss
    fireEvent.contextMenu(screen.getByText('Delta'), { clientX: 150, clientY: 20 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes individual tab via context menu', () => {
    setupRepoTabs();
    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    fireEvent.contextMenu(screen.getByText('Beta'), { clientX: 160, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭标签页' }));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.id)).toEqual([
      'home',
      'repo-1',
      'repo-3',
      'repo-4',
    ]);
    expect(useWorkspaceStore.getState().activeTabId).toBe('repo-1');
  });
});

describe('TabBar update badge', () => {
  it('shows update pill only when a non-skipped newer release is available and opens the modal on click', () => {
    useWorkspaceStore.setState({
      updateInfo: {
        hasUpdate: true,
        currentVersion: '1.1.1',
        latestVersion: '1.1.2',
        releaseUrl: 'https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2',
      },
      skippedUpdateVersion: null,
      isUpdateModalOpen: false,
    });

    const { rerender } = render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    const pill = screen.getByRole('button', { name: '发现新版本 v1.1.2，点击查看更新详情' });
    expect(pill).toHaveTextContent('v1.1.2 可用');
    fireEvent.click(pill);
    expect(useWorkspaceStore.getState().isUpdateModalOpen).toBe(true);

    // Skipping the version hides the badge
    act(() => {
      useWorkspaceStore.getState().skipUpdateVersion('1.1.2');
    });
    rerender(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );
    expect(screen.queryByText('v1.1.2 可用')).not.toBeInTheDocument();
  });
});
