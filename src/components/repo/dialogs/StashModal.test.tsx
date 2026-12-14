import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, expect, it, vi } from 'vitest';
import { useRepoStore } from '../../../stores/useRepoStore';
import type { DiffFile } from '../../../types';
import { StashModal } from './StashModal';

afterEach(() => {
  cleanup();
  vi.mocked(invoke).mockReset();
});

it('opens an untracked-only stash on its saved file diff', async () => {
  const emptyDiff: DiffFile = {
    oldPath: null,
    newPath: null,
    isBinary: false,
    totalLines: 0,
    hunks: [],
    addedLines: 0,
    deletedLines: 0,
  };
  vi.mocked(invoke).mockResolvedValue({
    tracked: emptyDiff,
    untracked: {
      ...emptyDiff,
      newPath: 'draft.txt',
      totalLines: 1,
      addedLines: 1,
      hunks: [{
        header: '@@ -0,0 +1 @@',
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 1,
        lines: [{ origin: '+', oldLineno: null, newLineno: 1, content: 'Saved untracked draft' }],
      }],
    },
  });
  useRepoStore.setState({
    activeModal: 'stash',
    currentRepoPath: '/repos/example',
    stashPresetIndex: null,
    stashes: [{ index: 0, commitId: 'stash-id', message: 'Draft', timestamp: 0 }],
  });

  render(<StashModal />);
  fireEvent.click(screen.getByText('Draft'));

  expect(await screen.findByText('Saved untracked draft')).toBeInTheDocument();
  expect(screen.getByText('Untracked files')).toBeInTheDocument();
});
