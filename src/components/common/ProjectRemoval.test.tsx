import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import i18n from '../../i18n';
import { tauriApi } from '../../lib/tauri';
import { confirmProjectRemoval, removeProjectWithRecovery } from '../../lib/projectRemoval';
import { ConfirmDialog } from './ConfirmDialog';

const path = '/repos/demo';
const mockedInvoke = vi.mocked(invoke);

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  mockedInvoke.mockReset().mockResolvedValue(undefined);
  vi.spyOn(tauriApi, 'releaseRemovalTarget').mockResolvedValue(undefined);
  render(<ConfirmDialog />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  ['repository', 'Also delete the local Git repository'],
  ['folder', 'Also delete the local folder'],
])('uses the current %s target and changes the action only after opt-in', async (kind, label) => {
  const remove = vi.fn().mockResolvedValue(undefined);
  mockedInvoke.mockResolvedValueOnce({ kind, rid: 22, path });
  const pending = confirmProjectRemoval({ id: 'demo', name: 'Demo', localPath: path }, remove);
  const checkbox = await screen.findByRole('checkbox');
  expect(checkbox).not.toBeChecked();
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.getByText(/Remove “Demo”/)).toHaveTextContent(path);
  expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'Remove and delete' }));
  await pending;
  expect(remove).toHaveBeenCalledWith('demo', true, 22);
  expect(tauriApi.releaseRemovalTarget).toHaveBeenCalledWith(22);
});

it.each(['missing', 'unavailable'])('allows list-only removal for a %s path', async (kind) => {
  const remove = vi.fn().mockResolvedValue(undefined);
  mockedInvoke.mockResolvedValueOnce({ kind, message: 'Access denied' });
  const pending = confirmProjectRemoval({ id: 'demo', name: 'Demo', localPath: path }, remove);
  const button = await screen.findByRole('button', { name: 'Remove' });
  if (kind === 'missing') {
    expect(screen.queryByRole('checkbox')).toBeNull();
  } else {
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText(/Access denied/)).toBeVisible();
  }
  fireEvent.click(button);
  await pending;
  expect(remove).toHaveBeenCalledWith('demo', false, undefined);
});

it('releases the target when a checked removal is cancelled', async () => {
  const remove = vi.fn();
  mockedInvoke.mockResolvedValueOnce({ kind: 'folder', rid: 9, path });
  const pending = confirmProjectRemoval({ id: 'demo', name: 'Demo', localPath: path }, remove);
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await pending;
  expect(remove).not.toHaveBeenCalled();
  expect(tauriApi.releaseRemovalTarget).toHaveBeenCalledWith(9);
});

it('shows a blocking lock notice and waits for explicit retry', async () => {
  mockedInvoke.mockRejectedValueOnce({ kind: 'inUse' });
  const removal = removeProjectWithRecovery('demo', path, true, 42);
  expect(await screen.findByText('Folder in use')).toBeInTheDocument();
  expect(screen.getByText(/No files were deleted/)).toHaveTextContent(path);
  expect(mockedInvoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry deletion' }));
  await expect(removal).resolves.toBe('removedWithFiles');
  expect(mockedInvoke).toHaveBeenCalledTimes(2);
  expect(mockedInvoke).toHaveBeenLastCalledWith('delete_project', {
    projectId: 'demo', deleteLocalFiles: true, removalTarget: 42,
  });
});

it('cancels a locked deletion without a second attempt', async () => {
  mockedInvoke.mockRejectedValueOnce({ kind: 'inUse' });
  const removal = removeProjectWithRecovery('demo', path, true);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await expect(removal).resolves.toBe('cancelled');
  expect(mockedInvoke).toHaveBeenCalledTimes(1);
});

it.each([
  ['Delete empty folder', 'removedWithFiles'],
  ['Remove from list only', 'removed'],
  ['Cancel', 'incomplete'],
])('handles an empty directory with “%s” and releases the reference', async (action, result) => {
  mockedInvoke.mockRejectedValueOnce({ kind: 'emptyFolder', rid: 7, message: 'folder busy' });
  const removal = removeProjectWithRecovery('demo', path, true);
  fireEvent.click(await screen.findByRole('button', { name: action }));
  await expect(removal).resolves.toBe(result);
  expect(tauriApi.releaseRemovalTarget).toHaveBeenCalledWith(7);
  if (result === 'incomplete') {
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  } else {
    expect(mockedInvoke).toHaveBeenLastCalledWith('delete_project', {
      projectId: 'demo',
      deleteLocalFiles: result === 'removedWithFiles',
      removalTarget: result === 'removedWithFiles' ? 7 : undefined,
    });
  }
});

it('keeps a visible warning if files remain and does not retry automatically', async () => {
  const showError = vi.spyOn(toast, 'error').mockReturnValue('warning');
  mockedInvoke.mockRejectedValueOnce({ kind: 'incomplete', message: 'Access denied' });
  await expect(removeProjectWithRecovery('demo', path, true)).resolves.toBe('incomplete');
  expect(showError).toHaveBeenCalledWith(expect.stringContaining('Access denied'), { duration: Infinity });
  expect(mockedInvoke).toHaveBeenCalledTimes(1);
});
