import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { tauriApi } from '../../lib/tauri';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ProjectCard } from './ProjectCard';

const checkout: Project = {
  id: 'child',
  name: 'child',
  localPath: '/repos/parent/child',
  remoteUrl: 'https://example.com/child.git',
  remoteHost: 'custom',
  projectStatus: 'dirty',
  gitStatus: {
    isRepo: true,
    currentBranch: 'main',
    unpushedCommits: 0,
    behindCommits: 1,
    uncommittedFiles: 43,
    hasRemote: true,
    upstream: 'origin/main',
    remoteUrl: 'https://example.com/child.git',
    lastChecked: '',
  },
  createdAt: '2026-01-01',
  lastSynced: null,
  lastActivity: null,
  favorite: false,
  archived: false,
  trusted: false,
  labels: ['Books'],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(invoke).mockReset();
});

it('opens the affected upstream for review and skips it during bulk sync', async () => {
  await i18n.changeLanguage('en-US');
  const project: Project = {
    ...checkout, trusted: true, projectStatus: 'diverged',
    gitStatus: {
      ...checkout.gitStatus!, unpushedCommits: 120, uncommittedFiles: 0,
      upstreamRewrite: { previousTip: 'a'.repeat(40), localCommits: 0 },
    },
  };
  const store = useWorkspaceStore.getState();
  vi.spyOn(store, 'refreshAllProjects').mockResolvedValue(undefined);
  vi.spyOn(useRepoStore.getState(), 'loadRepoData').mockResolvedValue(undefined);
  useWorkspaceStore.setState({ projects: [project], selectedProjectIds: new Set([project.id]) });
  for (const run of [store.runBulkPull, store.runBulkPush]) {
    await run();
    expect(useWorkspaceStore.getState().bulkResults).toEqual([
      expect.objectContaining({ projectId: project.id, success: false, message: expect.stringContaining('rewritten') }),
    ]);
  }
  expect(invoke).not.toHaveBeenCalled();
  render(<ProjectCard project={project} />);
  fireEvent.click(screen.getByText('Review'));
  expect(useRepoStore.getState()).toMatchObject({
    currentRepoPath: project.localPath, activeModal: 'remoteReset', resetTarget: 'origin/main',
  });
  useRepoStore.getState().setActiveModal(null);
  useWorkspaceStore.setState({ selectedProjectIds: new Set() });
});

it('keeps folder actions, hides stale Git data and defaults to removing only the saved entry', async () => {
  await i18n.changeLanguage('en-US');
  const folder: Project = { ...checkout, projectStatus: 'not_configured' };
  const store = useWorkspaceStore.getState();
  useWorkspaceStore.setState({ projects: [checkout] });
  store.openRepoTab(checkout);
  store.toggleSelectProject(checkout.id);
  useWorkspaceStore.setState({ projects: [folder] });
  expect(useWorkspaceStore.getState().activeTabId).toBe('home');
  expect(useWorkspaceStore.getState().selectedProjectIds.size).toBe(0);
  render(<><ProjectCard project={folder} /><ConfirmDialog /></>);

  expect(screen.getByText('Not a Git repository')).toBeVisible();
  expect(screen.getByText('Books')).toBeVisible();
  expect(screen.queryByText('main')).not.toBeInTheDocument();
  expect(screen.queryByText('43')).not.toBeInTheDocument();
  expect(screen.queryByText('Untrusted')).not.toBeInTheDocument();
  expect(screen.queryByText('example.com/child.git')).not.toBeInTheDocument();
  fireEvent.doubleClick(screen.getByText('child'));
  expect(useWorkspaceStore.getState().activeTabId).toBe('home');
  vi.mocked(invoke).mockResolvedValue(undefined);
  fireEvent.click(screen.getByText(folder.localPath));
  expect(invoke).toHaveBeenCalledWith('open_in_finder', { path: folder.localPath });
  fireEvent.click(screen.getByTitle('More actions'));
  expect(screen.getByText('Copy Local Path')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open Workspace Tab' })).toBeNull();
  vi.mocked(invoke).mockResolvedValueOnce({ kind: 'folder', rid: 12, path: folder.localPath });
  const release = vi.spyOn(tauriApi, 'releaseRemovalTarget').mockResolvedValue(undefined);
  fireEvent.click(screen.getByTitle('Remove from project list'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('checkbox', { name: /Also delete the local folder/ })).not.toBeChecked();
  fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('delete_project', {
    projectId: folder.id,
    deleteLocalFiles: false,
  }));
  await waitFor(() => expect(release).toHaveBeenCalledWith(12));
});
