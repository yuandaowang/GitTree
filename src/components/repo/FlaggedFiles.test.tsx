import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { FileStatusView } from './FileStatusView';
import { UncommittedGraphPanel } from './UncommittedGraphPanel';

vi.mock('./DiffViewer', () => ({ DiffViewer: () => null }));

const mocked = vi.mocked(invoke);
const title = 'Files with index flags';
const toggle = () => fireEvent.click(screen.getByRole('button', { name: title }));
const region = () => within(screen.getByRole('region', { name: title }));
const skipped = { path: 'config/local.yml', oid: 'a', skipWorktree: true, assumeUnchanged: false };
const assumed = { path: 'docs/用户.md', oid: 'b', skipWorktree: false, assumeUnchanged: true };
const modified = { path: 'site.ts', isStaged: false, status: 'modified', oldPath: null } as const;

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  mocked.mockReset().mockResolvedValue({ files: [skipped, assumed], sparseCheckout: false });
  useWorkspaceStore.setState({ refreshSingleProjectByPath: vi.fn() });
  useRepoStore.setState({
    currentRepoPath: '/app', files: [modified], selectFile: vi.fn(), loadRepoData: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([FileStatusView, UncommittedGraphPanel])('loads flags only on request and filters independently of ordinary changes in %s', async View => {
  render(<View />);
  expect(mocked).not.toHaveBeenCalledWith('get_index_flags', expect.anything());
  toggle();
  expect(await region().findByText(skipped.path)).toBeVisible();
  expect(region().getByText(assumed.path)).toBeVisible();
  expect(region().queryByRole('checkbox')).toBeNull();
  fireEvent.change(region().getByLabelText('Filter by flag'), { target: { value: 'assumeUnchanged' } });
  expect(region().getByText('1 / 2')).toBeVisible();
  expect(region().queryByText(skipped.path)).toBeNull();
  expect(region().getByText(assumed.path)).toBeVisible();
  fireEvent.change(region().getByLabelText('Filter paths'), { target: { value: 'other' } });
  expect(region().getByText('0 / 2')).toBeVisible();
  expect(region().getByText('No matching files')).toBeVisible();
  expect(screen.getByText(modified.path)).toBeVisible();
  toggle();
  expect(screen.getByRole('button', { name: title })).toHaveAttribute('aria-expanded', 'false');
});

it('keeps the visible changes separate and reloads after clearing a flag', async () => {
  render(<FileStatusView />);
  toggle();
  fireEvent.click(await region().findByRole('button', { name: 'Clear skip-worktree' }));
  mocked.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ files: [assumed], sparseCheckout: false });
  await act(async () => useConfirmStore.getState().closeConfirm(true));
  expect(mocked).toHaveBeenCalledWith('set_index_flag', {
    repoPath: '/app', filePath: skipped.path, flag: 'skipWorktree', enabled: false, expectedOid: 'a',
  });
  await waitFor(() => expect(region().queryByText(skipped.path)).toBeNull());
  expect(region().getByText(assumed.path)).toBeVisible();
});

it('requires confirmation to mark an unstaged file and opens its new group', async () => {
  render(<FileStatusView />);
  fireEvent.contextMenu(screen.getByText(modified.path));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Set index flag' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'assume-unchanged' }));
  expect(useConfirmStore.getState().pending?.message).toContain(modified.path);
  expect(mocked).not.toHaveBeenCalledWith('set_index_flag', expect.anything());
  mocked.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
    files: [{ ...assumed, path: modified.path }], sparseCheckout: false,
  });
  await act(async () => useConfirmStore.getState().closeConfirm(true));
  expect(mocked).toHaveBeenCalledWith('set_index_flag', {
    repoPath: '/app', filePath: modified.path, flag: 'assumeUnchanged', enabled: true, expectedOid: undefined,
  });
  expect(await region().findByText(modified.path)).toBeVisible();
});

it('keeps sparse checkouts read-only and discards stale responses across tabs', async () => {
  let finish!: (value: unknown) => void;
  mocked.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ files: [], sparseCheckout: true });
  render(<FileStatusView />);
  toggle();
  act(() => useRepoStore.setState({ currentRepoPath: '/other', files: [] }));
  toggle();
  await act(async () => finish({ files: [skipped], sparseCheckout: false }));
  expect(await region().findByText(/Sparse checkout/)).toBeVisible();
  expect(screen.queryByText(skipped.path)).toBeNull();
  expect(region().queryByRole('button', { name: /Clear/ })).toBeNull();
});

it('recovers from an index read error on refresh', async () => {
  mocked.mockRejectedValueOnce('index unavailable');
  render(<FileStatusView />);
  toggle();
  expect(await region().findByRole('alert')).toHaveTextContent('index unavailable');
  fireEvent.click(region().getByRole('button', { name: 'Refresh' }));
  expect(await region().findByText(assumed.path)).toBeVisible();
});
