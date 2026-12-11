import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import type { Project, RemoteInfo } from '../types';
import { useWorkspaceStore } from './useWorkspaceStore';
import { useRepoStore } from './useRepoStore';

const mockedInvoke = vi.mocked(invoke);

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'demo',
    localPath: '/repos/demo',
    remoteUrl: 'https://example.com/demo.git',
    remoteHost: 'custom',
    projectStatus: 'ready',
    gitStatus: null,
    createdAt: '2026-01-01T00:00:00Z',
    lastSynced: null,
    lastActivity: null,
    favorite: false,
    archived: false,
    labels: [],
    trusted: true,
    ...overrides,
  };
}

function mockRepoInvoke(opts: {
  remotes?: RemoteInfo[];
  fetchSuccess?: boolean;
  fetchReject?: boolean;
} = {}) {
  const {
    remotes = [{ name: 'origin', url: 'https://example.com/demo.git' }],
    fetchSuccess = true,
    fetchReject = false,
  } = opts;

  mockedInvoke.mockImplementation(async (cmd) => {
    switch (cmd) {
      case 'get_status_files':
      case 'get_branches':
      case 'get_tags':
      case 'get_stashes':
      case 'get_worktrees':
      case 'get_reflog':
      case 'get_commit_graph':
        return [];
      case 'get_remotes':
        return remotes;
      case 'get_bisect_state':
        return { active: false };
      case 'git_fetch':
        if (fetchReject) {
          throw new Error('offline');
        }
        return {
          success: fetchSuccess,
          stdout: '',
          stderr: fetchSuccess ? '' : 'network error',
          code: fetchSuccess ? 0 : 1,
        };
      case 'refresh_project_status':
        return makeProject();
      default:
        return undefined;
    }
  });
}

describe('useRepoStore auto-fetch on opening a project tab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockedInvoke.mockReset();
    useWorkspaceStore.setState({
      tabs: [{ id: 'home', title: 'Projects', type: 'home' }],
      activeTabId: 'home',
      projects: [],
    });
    useRepoStore.setState({
      currentRepoPath: null,
      sessions: {},
      files: [],
      branches: [],
      remotes: [],
      tags: [],
      stashes: [],
      worktrees: [],
      bisectState: null,
      quickUndoCandidate: null,
      graphNodes: [],
      loaded: false,
      lastFetchedAt: 0,
      loadingFiles: false,
      executingCmd: false,
      lastCmdResult: null,
    });
  });

  it('immediately runs a silent fetch when opening a trusted project tab with a remote', async () => {
    const project = makeProject();
    useWorkspaceStore.setState({
      projects: [project],
      tabs: [
        { id: 'home', title: 'Projects', type: 'home' },
        { id: project.id, title: project.name, type: 'repo', projectId: project.id, repoPath: project.localPath },
      ],
      activeTabId: project.id,
    });
    mockRepoInvoke();

    useRepoStore.getState().setRepoPath(project.localPath);

    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', {
        repoPath: project.localPath,
        remote: 'origin',
        prune: undefined,
      });
    });

    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('refresh_project_status', {
        projectId: project.id,
      });
    });

    // Silent background fetch should not lock toolbar or open the command log drawer
    expect(useRepoStore.getState().executingCmd).toBe(false);
    expect(useRepoStore.getState().lastCmdResult).toBeNull();
  });

  it('uses the first configured remote when origin is absent', async () => {
    const project = makeProject();
    useWorkspaceStore.setState({ projects: [project] });
    mockRepoInvoke({
      remotes: [{ name: 'upstream', url: 'https://example.com/upstream.git' }],
    });

    useRepoStore.getState().setRepoPath(project.localPath);

    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', {
        repoPath: project.localPath,
        remote: 'upstream',
        prune: undefined,
      });
    });
  });

  it('skips auto-fetch for untrusted repositories and local-only repositories', async () => {
    const untrusted = makeProject({ id: 'p-untrusted', localPath: '/repos/untrusted', trusted: false });
    const localOnly = makeProject({ id: 'p-local', localPath: '/repos/local', trusted: true, remoteUrl: null });
    useWorkspaceStore.setState({ projects: [untrusted, localOnly] });

    mockRepoInvoke();
    useRepoStore.getState().setRepoPath(untrusted.localPath);
    await vi.waitFor(() => expect(useRepoStore.getState().loaded).toBe(true));

    mockRepoInvoke({ remotes: [] });
    useRepoStore.getState().setRepoPath(localOnly.localPath);
    await vi.waitFor(() => expect(useRepoStore.getState().loaded).toBe(true));

    expect(mockedInvoke).not.toHaveBeenCalledWith('git_fetch', expect.anything());
  });

  it('does not re-fetch when switching back to an already-loaded tab', async () => {
    const project = makeProject();
    useWorkspaceStore.setState({ projects: [project] });
    useRepoStore.setState({
      sessions: {
        [project.localPath]: {
          ...useRepoStore.getState(),
          loaded: true,
          lastFetchedAt: Date.now(),
          remotes: [{ name: 'origin', url: 'https://example.com/demo.git' }],
        },
      },
    });
    mockRepoInvoke();

    useRepoStore.getState().setRepoPath(project.localPath);
    await Promise.resolve();

    expect(mockedInvoke).not.toHaveBeenCalledWith('git_fetch', expect.anything());
  });

  it('swallows fetch errors silently without showing error toasts', async () => {
    const project = makeProject();
    const errorToastSpy = vi.spyOn(toast, 'error');
    useWorkspaceStore.setState({ projects: [project] });
    mockRepoInvoke({ fetchReject: true });

    useRepoStore.getState().setRepoPath(project.localPath);

    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', expect.anything());
    });
    await Promise.resolve();

    expect(errorToastSpy).not.toHaveBeenCalled();
    expect(useRepoStore.getState().executingCmd).toBe(false);
  });
});
