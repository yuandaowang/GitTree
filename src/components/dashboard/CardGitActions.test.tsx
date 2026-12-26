import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import i18n from '../../i18n';
import { useRepoStore } from '../../stores/useRepoStore';
import { useTransferStore } from '../../stores/useTransferStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Project } from '../../types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ProjectCard } from './ProjectCard';

const git = {
  isRepo: true, currentBranch: 'work', upstream: 'fork/topic/one',
  lastCommitShortId: 'abc1234', unpushedCommits: 1, behindCommits: 0,
  uncommittedFiles: 0, hasRemote: true, remoteUrl: null, lastChecked: '',
};
const project: Project = {
  id: 'test', name: 'demo', localPath: '/repo', remoteUrl: null, remoteHost: 'custom',
  projectStatus: 'needs_push', gitStatus: git, createdAt: '', lastSynced: null,
  lastActivity: null, favorite: false, archived: false, trusted: true, labels: [],
};
const renderCard = (data = project) => render(<><ProjectCard project={data} /><ConfirmDialog /></>);
const button = (name: RegExp) => screen.getByRole('button', { name });
const push = () => button(/^Push to fork/);
const pull = () => button(/^Pull from fork/);
const changes = () => button(/^View working changes/);
const result = { success: true, code: 0, stdout: '', stderr: '' };

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  vi.mocked(invoke).mockReset().mockResolvedValue(result);
  useRepoStore.setState(useRepoStore.getInitialState(), true);
  useTransferStore.setState({ tasks: [] });
  useWorkspaceStore.setState((s) => ({
    projects: [project], tabs: [{ id: 'home', type: 'home', title: 'Projects' }], activeTabId: 'home',
    density: 'simple', settings: { ...s.settings, defaultPullRebase: false },
  }));
  vi.spyOn(useWorkspaceStore.getState(), 'refreshSingleProjectByPath').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(['simple', 'detail'] as const)('confirms and pushes the displayed branch in %s mode without opening a tab', async (density) => {
  useWorkspaceStore.setState({ density });
  renderCard();
  fireEvent.doubleClick(push());
  fireEvent.click(push());
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/work → fork\/topic\/one/)).toHaveTextContent('Push 1 commit.');
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Push' }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('git_card_sync', expect.objectContaining({
    repoPath: '/repo',
    cardSync: { mode: 'push', upstream: 'fork/topic/one', localBranch: 'work', head: 'abc1234' },
  })));
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(useWorkspaceStore.getState().activeTabId).toBe('home');
  expect(useWorkspaceStore.getState().refreshSingleProjectByPath).toHaveBeenCalledWith('/repo');
});

it('allows pulling with zero incoming commits and supports cancel and rebase', async () => {
  renderCard();
  fireEvent.click(pull());
  expect(screen.getByRole('dialog')).toHaveTextContent('fork/topic/one → work');
  fireEvent.click(button(/^Cancel$/));
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(pull());
  fireEvent.click(button(/^Pull with rebase/));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('git_card_sync', expect.objectContaining({
    cardSync: expect.objectContaining({ mode: 'rebase', upstream: git.upstream }),
  })));
});

it('shows local work and offers only a fast-forward for dirty, behind branches', async () => {
  useWorkspaceStore.setState((s) => ({ settings: { ...s.settings, defaultPullRebase: true } }));
  renderCard({ ...project, gitStatus: { ...git, behindCommits: 3, uncommittedFiles: 2 } });
  expect(push()).toBeDisabled();
  fireEvent.click(pull());
  expect(screen.getByRole('dialog')).toHaveTextContent('3 incoming commits');
  expect(screen.queryByRole('button', { name: 'Pull with rebase' })).toBeNull();
  fireEvent.click(button(/^Pull \(fast-forward only\)/));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('git_card_sync', expect.objectContaining({
    cardSync: expect.objectContaining({ mode: 'ffOnly' }),
  })));
});

it('keeps the dashboard responsive and refreshes after a failed fast-forward', async () => {
  let finish!: (r: typeof result) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  renderCard();
  fireEvent.click(pull());
  fireEvent.click(button(/^Pull \(fast-forward only\)/));
  await waitFor(() => expect(push()).toBeDisabled());
  expect(pull()).toBeDisabled();
  expect(changes()).toBeEnabled();
  expect(invoke).toHaveBeenCalledWith('git_card_sync', expect.objectContaining({
    cardSync: expect.objectContaining({ mode: 'ffOnly' }),
  }));
  finish({ ...result, success: false, stderr: 'Not possible to fast-forward' });
  await waitFor(() => expect(pull()).toBeEnabled());
  expect(useWorkspaceStore.getState().refreshSingleProjectByPath).toHaveBeenCalledTimes(1);
});

it('opens the selected working changes even when an existing tab was in history mode', () => {
  const ws = useWorkspaceStore.getState();
  ws.openRepoTab(project);
  ws.setActiveTab('home');
  useRepoStore.setState({ currentRepoPath: '/repo', viewMode: 'history', commitSummary: 'draft' });
  renderCard();
  fireEvent.click(changes());
  expect(useWorkspaceStore.getState().activeTabId).toBe('test');
  expect(useWorkspaceStore.getState().tabs).toHaveLength(2);
  expect(useRepoStore.getState()).toMatchObject({ viewMode: 'status', currentRepoPath: '/repo', commitSummary: 'draft' });
  expect(invoke).not.toHaveBeenCalled();
});

it('opens another repository on the status view and leaves the previous draft intact', () => {
  vi.spyOn(useRepoStore.getState(), 'loadRepoData').mockResolvedValue(undefined);
  useRepoStore.setState({ currentRepoPath: '/previous', viewMode: 'history', commitSummary: 'draft' });
  renderCard({ ...project, gitStatus: { ...git, upstream: null, hasRemote: false, uncommittedFiles: 3 } });
  expect(screen.queryByRole('button', { name: /^Push to/ })).toBeNull();
  fireEvent.click(changes());
  expect(useRepoStore.getState()).toMatchObject({ currentRepoPath: '/repo', viewMode: 'status' });
  expect(useRepoStore.getState().sessions['/previous'].commitSummary).toBe('draft');
});

it('explains a stale branch and refreshes the card without retrying', async () => {
  const error = vi.spyOn(toast, 'error');
  vi.mocked(invoke).mockRejectedValueOnce('CARD_SYNC_CHANGED');
  renderCard();
  fireEvent.click(push());
  fireEvent.click(button(/^Push$/));
  await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('upstream changed')));
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(useWorkspaceStore.getState().refreshSingleProjectByPath).toHaveBeenCalledTimes(1);
});

it('respects trust, unfinished Git operations and rewritten upstreams', () => {
  for (const data of [
    { ...project, trusted: false },
    { ...project, gitStatus: { ...git, repoState: 'merge' } },
    { ...project, gitStatus: { ...git, upstreamRewrite: { previousTip: 'old', localCommits: 1 } } },
  ]) {
    renderCard(data);
    expect(push()).toBeDisabled();
    expect(pull()).toBeDisabled();
    expect(changes()).toBeEnabled();
    cleanup();
  }
  expect(invoke).not.toHaveBeenCalled();
});
