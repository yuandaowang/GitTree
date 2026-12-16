import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import i18n from '../../i18n';
import { tauriApi } from '../../lib/tauri';
import { removeProjectWithRecovery } from '../../lib/projectRemoval';
import { ConfirmDialog } from './ConfirmDialog';

const path = '/repos/demo';
const mockedInvoke = vi.mocked(invoke);

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  mockedInvoke.mockReset().mockResolvedValue(undefined);
  vi.spyOn(tauriApi, 'releaseEmptyFolder').mockResolvedValue(undefined);
  render(<ConfirmDialog />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows a blocking lock notice and waits for explicit retry', async () => {
  mockedInvoke.mockRejectedValueOnce({ kind: 'inUse' });
  const removal = removeProjectWithRecovery('demo', path, true);
  expect(await screen.findByText('Folder in use')).toBeInTheDocument();
  expect(screen.getByText(/No files were deleted/)).toHaveTextContent(path);
  expect(mockedInvoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry deletion' }));
  await expect(removal).resolves.toBe('removedWithFiles');
  expect(mockedInvoke).toHaveBeenCalledTimes(2);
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
  expect(tauriApi.releaseEmptyFolder).toHaveBeenCalledWith(7);
  if (result === 'incomplete') {
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  } else {
    expect(mockedInvoke).toHaveBeenLastCalledWith('delete_project', {
      projectId: 'demo',
      deleteLocalFiles: result === 'removedWithFiles',
      retryEmptyFolder: result === 'removedWithFiles' ? 7 : undefined,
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
