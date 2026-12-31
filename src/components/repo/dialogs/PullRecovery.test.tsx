import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import i18n from '../../../i18n';
import { useConfirmStore } from '../../../stores/useConfirmStore';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useTransferStore } from '../../../stores/useTransferStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { PullModal } from './PullModal';

const path = '/work/app';
const file = { path: 'my file', untracked: false, flags: null, replacesSymlink: false, incomingDeletion: false };
const failed = { success: false, code: 1, stdout: '', stderr: 'local changes' };
const stash = { head: 'abc', includeUntracked: true };
const mocked = vi.mocked(invoke);
const button = (name: string) => screen.getByRole('button', { name });
const submit = () => fireEvent.click(button('Pull'));

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  mocked.mockReset().mockResolvedValue(undefined);
  vi.spyOn(toast, 'error');
  useTransferStore.setState({ tasks: [] });
  useWorkspaceStore.setState({ refreshSingleProjectByPath: vi.fn() });
  useRepoStore.setState({
    activeModal: 'pull', currentRepoPath: path, files: [],
    branches: [{
      name: 'main', isCurrent: true, isRemote: false, upstream: 'origin/main',
      commitId: 'abc', commitSummary: '', commitTime: 1,
    }],
    remotes: [{ name: 'origin', url: 'a' }, { name: 'fork', url: 'b' }],
    loadRepoData: vi.fn(), selectFile: vi.fn(),
  });
  render(<PullModal />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps manual pull choices through progress and confirms the scope before stashing and retrying', async () => {
  let finish!: (value: unknown) => void;
  mocked.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.change(screen.getByLabelText('Remote'), { target: { value: 'fork' } });
  fireEvent.change(screen.getByLabelText('Remote branch'), { target: { value: 'topic/new' } });
  fireEvent.change(screen.getByLabelText('Integration method'), { target: { value: 'merge' } });
  submit();
  expect(screen.queryByLabelText('Remote')).toBeNull();
  finish({ ...failed, blockage: { files: [{ ...file, untracked: true }], stash } });
  expect(await screen.findByText('Untracked file')).toBeVisible();
  expect(screen.getByLabelText('Remote')).toHaveValue('fork');
  expect(screen.getByLabelText('Remote branch')).toHaveValue('topic/new');
  expect(screen.getByLabelText('Integration method')).toHaveValue('merge');
  expect(toast.error).not.toHaveBeenCalled();
  fireEvent.click(button('Stash and pull'));
  expect(useConfirmStore.getState().pending?.message).toContain('all untracked files');
  await act(async () => useConfirmStore.getState().closeConfirm(false));
  expect(mocked).toHaveBeenCalledTimes(1);
  mocked.mockResolvedValueOnce({ success: true, code: 0, stdout: '', stderr: '', savedStash: '12345678' });
  fireEvent.click(button('Stash and pull'));
  await act(async () => useConfirmStore.getState().closeConfirm(true));
  expect(mocked).toHaveBeenLastCalledWith('git_pull', expect.objectContaining({
    repoPath: path, expectedBranch: 'main', remote: 'fork', branch: 'topic/new',
    ffOnly: false, rebase: false, stashBeforePull: stash,
  }));
  expect(useRepoStore.getState().activeModal).toBeNull();
});

it('explains a hidden type change even when Git status is empty and never offers a blind stash', async () => {
  const flags = { path: file.path, oid: 'abc', skipWorktree: true, assumeUnchanged: false };
  mocked.mockResolvedValueOnce({ ...failed, blockage: {
    files: [{ ...file, flags, replacesSymlink: true, incomingDeletion: true }], stash: null,
  } });
  submit();
  expect(await screen.findByText('my file')).toBeVisible();
  expect(screen.getByText(/symbolic link/)).toBeVisible();
  expect(screen.getByText(/incoming commit removes/)).toBeVisible();
  expect(screen.queryByText('Stash and pull')).toBeNull();
  fireEvent.click(button('Open file'));
  expect(mocked).toHaveBeenCalledWith('open_repo_file', { repoPath: path, filePath: file.path });
  fireEvent.click(button('Clear skip-worktree'));
  await act(async () => useConfirmStore.getState().closeConfirm(true));
  expect(screen.queryByText('skip-worktree')).toBeNull();
  expect(mocked.mock.calls.filter(([cmd]) => cmd === 'git_pull')).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('Remote branch'), { target: { value: 'other' } });
  expect(screen.queryByText('my file')).toBeNull();
});

it('opens the indicated diff and leaves unrelated pull failures in the Git log', async () => {
  mocked.mockResolvedValueOnce({ ...failed, stderr: 'network timeout' });
  submit();
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(useRepoStore.getState().lastCmdResult?.stderr).toBe('network timeout');
  act(() => useRepoStore.setState({
    files: [{ path: file.path, oldPath: null, status: 'modified', isStaged: false }],
  }));
  mocked.mockResolvedValueOnce({ ...failed, blockage: { files: [file], stash: null } });
  submit();
  fireEvent.click(await screen.findByRole('button', { name: 'View diff' }));
  expect(useRepoStore.getState().viewMode).toBe('status');
  expect(useRepoStore.getState().selectFile).toHaveBeenCalledWith(file.path, false);
});
