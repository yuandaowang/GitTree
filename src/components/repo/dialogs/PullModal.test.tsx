import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { useRepoStore } from '../../../stores/useRepoStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { PullModal } from './PullModal';

const pull = vi.fn().mockResolvedValue(false);
const local = {
  name: 'work', isCurrent: true, isRemote: false, upstream: 'fork/topic/one',
  commitId: 'a', commitSummary: '', commitTime: 1,
};

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  pull.mockClear();
  useRepoStore.setState({
    activeModal: 'pull',
    currentRepoPath: '/repos/app',
    doPull: pull,
    remotes: [{ name: 'origin', url: 'a' }, { name: 'fork', url: 'b' }],
    branches: [local, ...['origin/main', 'fork/topic/one', 'fork/topic/two'].map((name) => ({
      ...local, name, isCurrent: false, isRemote: true, upstream: null,
    }))],
  });
});

afterEach(cleanup);

it('uses the tracked remote and branch, filters by remote and accepts a typed branch', () => {
  render(<PullModal />);
  const branch = screen.getByRole('combobox', { name: 'Remote branch' });
  expect(branch).toHaveValue('topic/one');
  expect(screen.getByText('work')).toBeVisible();
  fireEvent.focus(branch);
  expect(screen.getByRole('option', { name: 'topic/two' })).toBeVisible();
  fireEvent.change(branch, { target: { value: 'two' } });
  expect(screen.queryByRole('option', { name: 'topic/one' })).toBeNull();
  fireEvent.keyDown(branch, { key: 'ArrowDown' });
  fireEvent.keyDown(branch, { key: 'Enter' });
  expect(branch).toHaveValue('topic/two');
  const remote = screen.getByLabelText('Remote');
  expect(remote).toHaveValue('fork');
  fireEvent.change(remote, { target: { value: 'origin' } });
  const next = screen.getByRole('combobox', { name: 'Remote branch' });
  fireEvent.focus(next);
  expect(screen.getByRole('option', { name: 'main' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'topic/two' })).toBeNull();
  fireEvent.change(next, { target: { value: 'release/new' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
  expect(pull).toHaveBeenCalledWith('origin', 'release/new', false, true);
});

it('honors the rebase preference and supports an explicit merge', () => {
  useWorkspaceStore.setState((s) => ({ settings: { ...s.settings, defaultPullRebase: true } }));
  render(<PullModal />);
  const method = screen.getByLabelText('Integration method');
  expect(method).toHaveValue('rebase');
  fireEvent.change(method, { target: { value: 'merge' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
  expect(pull).toHaveBeenCalledWith('fork', 'topic/one', false, false);
});
