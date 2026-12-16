import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import type { Project } from '../types';
import { useWorkspaceStore } from './useWorkspaceStore';

const project: Project = {
  id: 'a',
  name: 'demo',
  localPath: '/repos/demo',
  remoteUrl: null,
  remoteHost: 'local',
  projectStatus: 'ready',
  gitStatus: null,
  createdAt: '2026-01-01',
  lastSynced: null,
  lastActivity: null,
  favorite: false,
  archived: false,
  labels: [],
  trusted: false,
};
const other = { ...project, id: 'b', localPath: '/repos/other' };
const get = useWorkspaceStore.getState;
const mockedInvoke = vi.mocked(invoke);

describe('project removal', () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    useWorkspaceStore.setState({
      projects: [project, other],
      tabs: [
        { id: 'home', type: 'home', title: 'Projects' },
        { id: 'a', type: 'repo', title: 'demo', projectId: 'a', repoPath: project.localPath },
        { id: 'wt', type: 'repo', title: 'worktree', projectId: 'a', repoPath: '/repos/wt' },
      ],
      activeTabId: 'wt',
      selectedProjectIds: new Set(['a']),
    });
  });

  it('keeps the last status while removing and ignores duplicate requests and watcher events', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'delete_project') return pending;
      if (cmd === 'refresh_all_projects') {
        return [{ ...project, projectStatus: 'error' }, { ...other, projectStatus: 'dirty' }];
      }
      return {};
    });
    const removal = get().deleteProject('a', true);
    await get().deleteProject('a', true);
    await get().refreshSingleProjectByPath(project.localPath);
    await get().refreshAllProjects(true);
    expect(mockedInvoke.mock.calls.filter(([cmd]) => cmd === 'delete_project')).toHaveLength(1);
    expect(mockedInvoke).not.toHaveBeenCalledWith('refresh_project_status', expect.anything());
    expect(get().removingProjectIds.has('a')).toBe(true);
    expect(get().projects.map((p) => p.projectStatus)).toEqual(['ready', 'dirty']);

    finish();
    await removal;
    expect(get().projects.map((p) => p.id)).toEqual(['b']);
    expect(get().removingProjectIds.size).toBe(0);
    expect(get().tabs.map((tab) => tab.id)).toEqual(['home']);
    expect(get().activeTabId).toBe('home');
    expect(get().selectedProjectIds.size).toBe(0);
  });

  it.each(['refreshAllProjects', 'autoFetchProjects'] as const)(
    'ignores a stale %s response after removal',
    async (action) => {
      let finish!: (projects: Project[]) => void;
      mockedInvoke.mockReturnValueOnce(new Promise<Project[]>((resolve) => { finish = resolve; }));
      const refresh = get()[action]();
      await get().deleteProject('a');
      expect(mockedInvoke).toHaveBeenCalledWith('delete_project', { projectId: 'a', deleteLocalFiles: false });
      finish([project, other]);
      await refresh;
      expect(get().projects).toEqual([other]);
    }
  );

  it('keeps tabs and allows a retry after a file deletion fails', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('access denied'));
    await get().deleteProject('a', true);
    expect(get().removingProjectIds.size).toBe(0);
    expect(get().projects).toEqual([project, other]);
    expect(get().activeTabId).toBe('wt');
    await get().deleteProject('a', false);
    expect(get().projects).toEqual([other]);
  });

  it('does not restore a removed card when a concurrent reorder fails', async () => {
    let rejectReorder!: (error: Error) => void;
    mockedInvoke.mockReturnValueOnce(new Promise((_, reject) => { rejectReorder = reject; }));
    const reorder = get().reorderProjectCards('b', 'a');
    await get().deleteProject('a');
    rejectReorder(new Error('could not save order'));
    await reorder;
    expect(get().projects).toEqual([other]);
  });

  it('reloads the list if removal finished while the old list was in flight', async () => {
    let finish!: (projects: Project[]) => void;
    mockedInvoke.mockReturnValueOnce(new Promise<Project[]>((resolve) => { finish = resolve; }));
    const load = get().loadProjects();
    await get().deleteProject('a');
    mockedInvoke.mockResolvedValueOnce([other]);
    finish([project, other]);
    await load;
    expect(get().projects).toEqual([other]);
    expect(get().loading).toBe(false);
  });
});
