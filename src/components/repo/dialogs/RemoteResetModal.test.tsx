import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import type { Project, ResetPreview } from '../../../types';
import { RemoteResetModal } from './RemoteResetModal';

const project = { id: 'repo', localPath: '/repo', trusted: true } as Project;
const preview: ResetPreview = {
  snapshot: {
    localBranch: 'main', localOid: 'a'.repeat(40), remoteBranch: 'origin/main',
    remoteOid: 'b'.repeat(40), dirty: 0,
  },
  ahead: 230, behind: 540, inProgress: false, untrackedConflict: null,
  rewrite: { previousTip: 'c'.repeat(40), localCommits: 2 },
};

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  useWorkspaceStore.setState((s) => ({
    projects: [project], settings: { ...s.settings, protectedBranches: ['main'] },
  }));
  useRepoStore.setState({
    currentRepoPath: project.localPath, remotes: [{ name: 'origin', url: 'a' }],
  });
  useRepoStore.getState().openRemoteReset('origin/main');
});

afterEach(() => {
  cleanup();
  vi.mocked(invoke).mockReset();
});

it('pins both revisions, defaults to Keep with a backup and requires a fresh review on change', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(preview).mockRejectedValueOnce('RESET_TARGET_CHANGED')
    .mockResolvedValueOnce({ ...preview, snapshot: { ...preview.snapshot, remoteOid: 'd'.repeat(40) } });
  render(<RemoteResetModal />);
  const confirm = await screen.findByRole('textbox');
  expect(invoke).toHaveBeenCalledWith('preview_remote_reset', { repoPath: '/repo', remoteBranch: 'origin/main' });
  expect(screen.getByRole('combobox')).toHaveValue('keep');
  expect(screen.getByRole('checkbox')).toBeChecked();
  const reset = screen.getByRole('button', { name: 'Reset local branch' });
  expect(reset).toBeDisabled();
  fireEvent.change(confirm, { target: { value: 'main' } });
  fireEvent.click(reset);
  expect(invoke).toHaveBeenCalledWith('git_reset_to_remote', {
    repoPath: '/repo', snapshot: preview.snapshot, mode: 'keep', backup: true, confirmBranch: 'main',
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Repository state changed');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('dddddddd')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('compares the pre-rewrite remote with local HEAD when reviewing local commits', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(preview);
  render(<RemoteResetModal />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review local commits' }));
  expect(useRepoStore.getState()).toMatchObject({
    activeModal: 'compare', resetTarget: 'origin/main',
    resetComparison: { base: 'c'.repeat(40), head: preview.snapshot.localOid, showCommits: true },
  });
  expect(invoke).toHaveBeenCalledTimes(1);
});

it('blocks Hard with local changes and requires confirmation to skip backup', async () => {
  vi.mocked(invoke).mockResolvedValueOnce({
    ...preview, snapshot: { ...preview.snapshot, localBranch: 'topic', dirty: 2 }, rewrite: null,
  });
  render(<RemoteResetModal />);
  expect(await screen.findByRole('option', { name: /^Hard/ })).toBeDisabled();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('button', { name: 'Reset local branch' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'topic' } });
  expect(screen.getByRole('button', { name: 'Reset local branch' })).toBeEnabled();
});

it('shows an ignored collision discovered at execution and blocks only modes that write files', async () => {
  const clean = { ...preview, snapshot: { ...preview.snapshot, localBranch: 'topic' } };
  vi.mocked(invoke).mockResolvedValueOnce(clean).mockRejectedValueOnce('RESET_UNTRACKED:.env')
    .mockResolvedValueOnce({ ...clean, untrackedConflict: '.env' }).mockResolvedValueOnce(clean);
  render(<RemoteResetModal />);
  await screen.findByRole('combobox');
  const reset = () => screen.getByRole('button', { name: 'Reset local branch' });
  fireEvent.click(reset());
  expect(await screen.findByRole('alert')).toHaveTextContent('.env');
  const mode = screen.getByRole('combobox');
  expect(reset()).toBeDisabled();
  fireEvent.change(mode, { target: { value: 'hard' } });
  expect(reset()).toBeDisabled();
  for (const value of ['mixed', 'soft']) {
    fireEvent.change(mode, { target: { value } });
    expect(reset()).toBeEnabled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('combobox')).toHaveValue('keep');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(reset()).toBeEnabled();
});

it('allows inspection but prevents changes in an untrusted repository', async () => {
  useWorkspaceStore.setState({ projects: [{ ...project, trusted: false }] });
  vi.mocked(invoke).mockResolvedValueOnce(preview);
  render(<RemoteResetModal />);
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'main' } });
  expect(screen.getByRole('button', { name: 'Reset local branch' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Fetch from origin' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Compare' })).toBeEnabled();
});
