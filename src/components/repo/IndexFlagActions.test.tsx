import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import i18n from '../../i18n';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { IndexFlagActions } from './IndexFlagActions';

const file = { path: 'two flags', oid: 'abc', skipWorktree: true, assumeUnchanged: true };
const cleared = vi.fn();

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  vi.mocked(invoke).mockReset();
  cleared.mockReset();
  useRepoStore.setState({ currentRepoPath: '/app', loadRepoData: vi.fn() });
  useWorkspaceStore.setState({ refreshSingleProjectByPath: vi.fn() });
  render(<IndexFlagActions file={file} repoPath="/app" onCleared={cleared} />);
});

afterEach(cleanup);

it('confirms a single flag and sends the reviewed blob id', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Clear skip-worktree' }));
  expect(invoke).not.toHaveBeenCalled();
  expect(useConfirmStore.getState().pending?.message).toContain(file.path);
  useConfirmStore.getState().closeConfirm(true);
  await waitFor(() => expect(cleared).toHaveBeenCalledWith('skipWorktree'));
  expect(invoke).toHaveBeenCalledWith('set_index_flag', {
    repoPath: '/app', filePath: file.path, flag: 'skipWorktree', enabled: false, expectedOid: 'abc',
  });
  expect(useRepoStore.getState().loadRepoData).toHaveBeenCalled();
});

it('does not change a different repository after confirmation', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Clear assume-unchanged' }));
  useRepoStore.setState({ currentRepoPath: '/other' });
  useConfirmStore.getState().closeConfirm(true);
  await Promise.resolve();
  expect(invoke).not.toHaveBeenCalled();
});
