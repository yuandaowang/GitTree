import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import * as clipboard from '../../lib/clipboard';
import { DEFAULT_APP_SETTINGS } from '../../lib/settings';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { AddProjectModal } from './AddProjectModal';

const mockedInvoke = vi.mocked(invoke);

function makeProject(overrides: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    localPath: `/repos/${overrides.name}`,
    remoteUrl: null,
    remoteHost: 'local',
    projectStatus: 'ready',
    gitStatus: null,
    createdAt: '2026-01-01T00:00:00Z',
    lastSynced: null,
    lastActivity: null,
    favorite: false,
    archived: false,
    trusted: false,
    labels: [],
    ...overrides,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  mockedInvoke.mockReset();
  window.localStorage.removeItem('gittree.scanIncludeWorktrees');
  useWorkspaceStore.setState({
    projects: [
      makeProject({
        id: 'existing-1',
        name: 'ExistingRepo',
        localPath: '/repos/ExistingRepo',
        favorite: true,
        trusted: true,
        labels: ['Work'],
      }),
      makeProject({
        id: 'existing-2',
        name: 'OtherRepo',
        localPath: '/repos/OtherRepo',
        labels: ['Backend'],
      }),
    ],
    settings: { ...DEFAULT_APP_SETTINGS },
    loadProjects: vi.fn().mockResolvedValue(undefined),
    refreshAllProjects: vi.fn().mockResolvedValue(undefined),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('repository scan issues', () => {
  const ownership = {
    path: '/repos/Shared App',
    reason: 'ownership',
    safeDirectory: '/repos/Shared App',
    retryDepth: 0,
  };
  const denied = { path: '/repos/closed', reason: 'permissionDenied', retryDepth: 2 };

  function startScan() {
    render(<AddProjectModal isOpen onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('/Users/.../Coding'), { target: { value: '/repos' } });
    fireEvent.click(screen.getByRole('button', { name: '开始扫描' }));
  }

  it('keeps healthy results selectable and retries only the affected path without reselecting other rows', async () => {
    const existing = makeProject({ id: 'a', name: 'App' });
    const recovered = makeProject({ id: 'b', name: 'Shared App' });
    mockedInvoke
      .mockResolvedValueOnce({ projects: [existing], issues: [ownership, denied] })
      .mockResolvedValueOnce({ projects: [recovered], issues: [] });
    startScan();
    expect(await screen.findByText('1 个仓库无法打开')).toBeVisible();
    expect(screen.getByText('1 个目录无法扫描')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '取消全选' }));
    fireEvent.click(screen.getByText('查看详情'));
    const row = screen.getByText(ownership.path).parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '重试' }));

    expect(await screen.findByText('已发现仓库 (2)')).toBeVisible();
    expect(mockedInvoke).toHaveBeenLastCalledWith('scan_directory', {
      path: ownership.path, maxDepth: 0, includeWorktrees: true,
    });
    expect(screen.queryByText('1 个仓库无法打开')).toBeNull();
    expect(screen.getByText('1 个目录无法扫描')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /^App / })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Shared App / })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '添加所选 (1)' }));
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledWith('upsert_project', { project: recovered }));
    expect(mockedInvoke.mock.calls.filter(([cmd]) => cmd === 'upsert_project')).toHaveLength(1);
  });

  it('shows issues even without projects and respects the remaining depth on directory retry', async () => {
    mockedInvoke
      .mockResolvedValueOnce({ projects: [], issues: [denied] })
      .mockResolvedValueOnce({ projects: [makeProject({ id: 'a', name: 'App' })], issues: [] });
    startScan();
    expect(await screen.findByText(denied.path)).toBeVisible();
    expect(screen.queryByText(/添加所选/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('已发现仓库 (1)')).toBeVisible();
    expect(mockedInvoke).toHaveBeenLastCalledWith('scan_directory', {
      path: denied.path, maxDepth: 2, includeWorktrees: true,
    });
    expect(screen.queryByText(denied.path)).toBeNull();
  });

  it('keeps the ownership error inline, offers copy only, and retries the exact local folder', async () => {
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(undefined);
    const project = makeProject({ id: 'a', name: 'Shared App' });
    mockedInvoke
      .mockResolvedValueOnce({ projects: [], issues: [ownership] })
      .mockResolvedValueOnce({ projects: [project], issues: [] });
    render(<AddProjectModal isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '本地路径' }));
    fireEvent.change(screen.getByPlaceholderText('/Users/username/Projects/my-app'), {
      target: { value: ownership.path },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加仓库' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Git 已阻止访问');
    fireEvent.click(screen.getByText('查看解决方法'));
    fireEvent.click(screen.getByRole('button', { name: '复制本地路径' }));
    expect(copy).toHaveBeenLastCalledWith(ownership.path);
    fireEvent.click(screen.getByRole('button', { name: '复制命令' }));
    expect(copy).toHaveBeenLastCalledWith("git config --global --add safe.directory '/repos/Shared App'");
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledWith('upsert_project', { project }));
    expect(mockedInvoke).toHaveBeenNthCalledWith(2, 'scan_directory', {
      path: ownership.path, maxDepth: 0, includeWorktrees: true,
    });
  });

  it('clears a plain folder error when the local path changes', async () => {
    mockedInvoke.mockResolvedValueOnce({ projects: [], issues: [] });
    render(<AddProjectModal isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '本地路径' }));
    const input = screen.getByPlaceholderText('/Users/username/Projects/my-app');
    fireEvent.change(input, { target: { value: '/repos' } });
    fireEvent.click(screen.getByRole('button', { name: '添加仓库' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('所选路径不是有效的 Git 仓库');
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: '/repos/child' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('AddProjectModal label binding on import', () => {
  it('binds typed and suggested labels when importing scanned repositories and merges existing project labels', async () => {
    const scannedA = makeProject({
      id: 'existing-1',
      name: 'ExistingRepo',
      localPath: '/repos/ExistingRepo',
    });
    const scannedB = makeProject({
      id: 'new-1',
      name: 'NewRepo',
      localPath: '/repos/NewRepo',
    });

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'scan_directory') return { projects: [scannedA, scannedB], issues: [] };
      if (cmd === 'upsert_project') return undefined;
      return undefined;
    });

    const onClose = vi.fn();
    render(<AddProjectModal isOpen onClose={onClose} />);

    // Enter scan path and run scan
    const dirInput = screen.getByPlaceholderText('/Users/.../Coding');
    fireEvent.change(dirInput, { target: { value: '/repos' } });
    fireEvent.click(screen.getByRole('button', { name: '开始扫描' }));

    await waitFor(() => {
      expect(screen.getByText('已发现仓库 (2)')).toBeInTheDocument();
    });

    // Type a custom label and press Enter
    const labelInput = screen.getByPlaceholderText('输入标签名并按回车添加，例如 Backend、Work');
    fireEvent.change(labelInput, { target: { value: '  Quant   Core  ' } });
    fireEvent.keyDown(labelInput, { key: 'Enter' });

    // Click an existing workspace label suggestion
    fireEvent.click(screen.getByRole('button', { name: 'Backend' }));

    // Save selected repositories
    fireEvent.click(screen.getByRole('button', { name: '添加所选 (2)' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    const upsertCalls = mockedInvoke.mock.calls.filter(([cmd]) => cmd === 'upsert_project');
    expect(upsertCalls).toHaveLength(2);

    const firstUpserted = (upsertCalls[0][1] as { project: Project }).project;
    expect(firstUpserted.localPath).toBe('/repos/ExistingRepo');
    expect(firstUpserted.favorite).toBe(true);
    expect(firstUpserted.labels).toEqual(['Work', 'Quant Core', 'Backend']);

    const secondUpserted = (upsertCalls[1][1] as { project: Project }).project;
    expect(secondUpserted.localPath).toBe('/repos/NewRepo');
    expect(secondUpserted.labels).toEqual(['Quant Core', 'Backend']);
  });

  it('supports adding labels on Local Repo tab without premature form submission on Enter and commits pending input on submit', async () => {
    const scannedLocal = makeProject({
      id: 'local-1',
      name: 'MyLocalApp',
      localPath: '/repos/MyLocalApp',
    });

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'scan_directory') return { projects: [scannedLocal], issues: [] };
      if (cmd === 'upsert_project') return undefined;
      return undefined;
    });

    const onClose = vi.fn();
    render(<AddProjectModal isOpen onClose={onClose} />);

    // Switch to Local Repo tab
    fireEvent.click(screen.getByRole('button', { name: '本地路径' }));

    const pathInput = screen.getByPlaceholderText('/Users/username/Projects/my-app');
    fireEvent.change(pathInput, { target: { value: '/repos/MyLocalApp' } });

    // Pressing Enter in the label input adds the label without submitting the form
    const labelInput = screen.getByPlaceholderText('输入标签名并按回车添加，例如 Backend、Work');
    fireEvent.change(labelInput, { target: { value: 'Frontend' } });
    fireEvent.keyDown(labelInput, { key: 'Enter' });

    expect(mockedInvoke).not.toHaveBeenCalled();

    // Leave another label in the input box and click submit directly
    fireEvent.change(labelInput, { target: { value: 'React' } });
    fireEvent.click(screen.getByRole('button', { name: '添加仓库' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    const upsertCall = mockedInvoke.mock.calls.find(([cmd]) => cmd === 'upsert_project');
    expect(upsertCall).toBeDefined();
    const saved = (upsertCall![1] as { project: Project }).project;
    expect(saved.labels).toEqual(['Frontend', 'React']);
  });

  it('rejects invalid label characters inline and blocks submitting invalid pending label', async () => {
    render(<AddProjectModal isOpen onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '本地路径' }));
    fireEvent.change(screen.getByPlaceholderText('/Users/username/Projects/my-app'), {
      target: { value: '/repos/BadLabelRepo' },
    });

    const labelInput = screen.getByPlaceholderText('输入标签名并按回车添加，例如 Backend、Work');
    fireEvent.change(labelInput, { target: { value: 'bad#tag' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      '标签仅支持字母、数字、中文、空格和连字符 (-)'
    );

    fireEvent.click(screen.getByRole('button', { name: '添加仓库' }));
    await Promise.resolve();
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('passes includeWorktrees toggle from scan tab and always enables worktrees on local tab', async () => {
    const wtProject = makeProject({
      id: 'wt-1',
      name: 'combine-pay-api',
      localPath: '/repos/reqs/req-1/combine-pay-api',
    });

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'scan_directory') return { projects: [wtProject], issues: [] };
      return undefined;
    });

    render(<AddProjectModal isOpen onClose={vi.fn()} />);

    const dirInput = screen.getByPlaceholderText('/Users/.../Coding');
    fireEvent.change(dirInput, { target: { value: '/repos/reqs/req-1' } });
    fireEvent.click(screen.getByRole('button', { name: '开始扫描' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('scan_directory', {
        path: '/repos/reqs/req-1',
        maxDepth: 3,
        includeWorktrees: true,
      });
    });

    const wtCheckbox = screen.getByLabelText(
      '包含 Git Worktree（将独立 worktree 工作目录作为仓库扫出）'
    );
    fireEvent.click(wtCheckbox);
    fireEvent.click(screen.getByRole('button', { name: '开始扫描' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('scan_directory', {
        path: '/repos/reqs/req-1',
        maxDepth: 3,
        includeWorktrees: false,
      });
    });
    expect(window.localStorage.getItem('gittree.scanIncludeWorktrees')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: '本地路径' }));
    fireEvent.change(screen.getByPlaceholderText('/Users/username/Projects/my-app'), {
      target: { value: '/repos/reqs/req-1/combine-pay-api' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加仓库' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('scan_directory', {
        path: '/repos/reqs/req-1/combine-pay-api',
        maxDepth: 0,
        includeWorktrees: true,
      });
    });
  });
});
