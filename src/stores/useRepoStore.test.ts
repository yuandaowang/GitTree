import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import type { DiffFile, Project, RemoteInfo } from '../types';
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
      case 'git_fetch_interactive':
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

  it('fetches the upstream on tab open and all remotes for a manual fetch', async () => {
    const project = makeProject();
    const remotes = ['origin', 'fork'].map((name) => ({ name, url: name }));
    useWorkspaceStore.setState({ projects: [project] });
    useRepoStore.setState({
      currentRepoPath: project.localPath,
      remotes,
      branches: [{ name: 'work', isCurrent: true, isRemote: false, upstream: 'fork/topic',
        commitId: 'a', commitSummary: '', commitTime: 1 }],
    });
    mockRepoInvoke({ remotes });
    await useRepoStore.getState().silentFetchRepo(project.localPath);
    expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', expect.objectContaining({ remote: 'fork' }));
    await useRepoStore.getState().doFetch();
    expect(mockedInvoke).toHaveBeenCalledWith('git_fetch_interactive', expect.objectContaining({ remote: undefined }));
    await useRepoStore.getState().doFetch('fork');
    expect(mockedInvoke).toHaveBeenCalledWith('git_fetch_interactive', expect.objectContaining({ remote: 'fork' }));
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

describe('useRepoStore background refresh', () => {
  const repoPath = '/repos/images';
  const pngPath = 'docs/promo.png';
  const sampleDiff: DiffFile = {
    oldPath: pngPath,
    newPath: pngPath,
    isBinary: true,
    hunks: [],
    addedLines: 0,
    deletedLines: 0,
  };

  beforeEach(() => {
    useRepoStore.setState({
      currentRepoPath: repoPath,
      viewMode: 'history',
      sessions: {},
      loaded: true,
      graphNodes: [],
      files: [],
      selectedCommitId: null,
      selectedCommitFiles: null,
      selectedCommitFilePath: null,
      selectedCommitDiff: null,
      selectedFilePath: null,
      selectedFileStaged: false,
      activeDiff: null,
      loadingDiff: false,
    });
  });

  it('keeps the selected image diff without rereading the commit on refresh', async () => {
    mockRepoInvoke();
    const defaultInvoke = mockedInvoke.getMockImplementation()!;
    const commitFiles = [
      { path: 'README.md', oldPath: null, status: 'modified' },
      { path: pngPath, oldPath: null, status: 'added' },
    ];
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === 'get_commit_files') return Promise.resolve(commitFiles);
      if (cmd === 'get_commit_file_diff') return Promise.resolve(sampleDiff);
      return defaultInvoke(cmd, args);
    });

    const { setSelectedCommitId, selectCommitFile, loadRepoData } = useRepoStore.getState();
    await setSelectedCommitId('commit-1');
    await selectCommitFile(pngPath);
    mockedInvoke.mockClear();

    await loadRepoData({ silent: true });

    expect(useRepoStore.getState().selectedCommitFilePath).toBe(pngPath);
    expect(useRepoStore.getState().selectedCommitDiff).toBe(sampleDiff);
    expect(mockedInvoke.mock.calls.map(([cmd]) => cmd)).not.toContain('get_commit_files');
    expect(mockedInvoke.mock.calls.map(([cmd]) => cmd)).not.toContain('get_commit_file_diff');
  });

  it('keeps a working-tree preview visible while loading an updated diff', async () => {
    mockRepoInvoke();
    const defaultInvoke = mockedInvoke.getMockImplementation()!;
    let resolveDiff!: (value: DiffFile) => void;
    const nextDiff = new Promise<DiffFile>((resolve) => { resolveDiff = resolve; });
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === 'get_status_files') {
        return Promise.resolve([{ path: pngPath, status: 'modified', isStaged: false }]);
      }
      if (cmd === 'get_file_diff') return nextDiff;
      return defaultInvoke(cmd, args);
    });
    useRepoStore.setState({ viewMode: 'status', selectedFilePath: pngPath, activeDiff: sampleDiff });

    await useRepoStore.getState().loadRepoData({ silent: true });

    expect(useRepoStore.getState().loadingDiff).toBe(false);
    expect(useRepoStore.getState().activeDiff).toBe(sampleDiff);
    const updated = { ...sampleDiff };
    resolveDiff(updated);
    await vi.waitFor(() => expect(useRepoStore.getState().activeDiff).toBe(updated));
  });
});
