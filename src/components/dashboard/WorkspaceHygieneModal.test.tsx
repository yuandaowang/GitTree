import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import * as clipboard from '../../lib/clipboard';
import { tauriApi } from '../../lib/tauri';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { summarize, useHygieneStore } from '../../stores/useHygieneStore';
import type { HygieneBranch, HygieneOutcome, IntegrityReport, RepoHygieneReport } from '../../types';
import { WorkspaceHygieneModal } from './WorkspaceHygieneModal';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class { id = 47; } }));

const merged: HygieneBranch = { name: 'topic/old', tip: 'ab123456', upstreamGone: true, state: 'merged' };
const busy: HygieneBranch = { name: 'topic/active', tip: 'cf123456', upstreamGone: true, state: 'checkedOut', path: '/work/linked' };
const app: RepoHygieneReport = {
  projectId: 'app', projectName: 'app', localPath: '/app', trusted: true,
  localUserName: null, localUserEmail: null, identityMismatch: false, baseBranch: 'main',
  gitDirSizeBytes: 120 * 1024 ** 2, largeGitDir: true, branches: [], error: null,
};
const other = { ...app, projectId: 'other', projectName: 'other', localPath: '/repos/other' };
const outcome = (report: RepoHygieneReport, extra?: Partial<HygieneOutcome>): HygieneOutcome =>
  ({ report, error: null, deleted: [], failures: [], ...extra });
const modal = () => render(<WorkspaceHygieneModal isOpen onClose={vi.fn()} />);
function show(...reports: RepoHygieneReport[]) {
  vi.spyOn(tauriApi, 'scanWorkspaceHygiene').mockResolvedValue({ globalName: '', globalEmail: '', skippedFolders: 0, reports });
  modal();
}

beforeEach(async () => {
  await i18n.changeLanguage('en-US');
  useHygieneStore.setState(useHygieneStore.getInitialState(), true);
  vi.spyOn(useConfirmStore.getState(), 'openConfirm').mockResolvedValue({ confirmed: true, checked: false });
  vi.spyOn(useWorkspaceStore.getState(), 'refreshSingleProject').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('counts only scanned repositories and keeps unavailable paths in findings', async () => {
  vi.spyOn(tauriApi, 'scanWorkspaceHygiene').mockResolvedValue({
    globalName: '', globalEmail: '', skippedFolders: 1,
    reports: [
      { ...app, largeGitDir: false, trusted: false },
      { ...other, largeGitDir: false, gitDirSizeBytes: 0, pathIssue: 'missing', error: 'NotFound' },
    ],
  });
  modal();
  const scanned = await screen.findByTitle('Skipped 1 folder without a Git repository.');
  expect(within(scanned).getByText('1')).toBeVisible();
  expect(screen.getByText('Findings (1)')).toBeVisible();
  expect(screen.getByText('The saved folder no longer exists.')).toBeVisible();
  expect(screen.queryByText('Run git gc')).toBeNull();
  fireEvent.click(screen.getByText('All Repositories (2)'));
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Run git gc' })).toBeDisabled();
});

it('drops a project that became a plain folder during an in-place refresh', async () => {
  vi.spyOn(tauriApi, 'runHygieneAction').mockResolvedValue({ ...outcome(app), report: null });
  show(app);
  fireEvent.click(await screen.findByRole('button', { name: 'Run git gc' }));
  expect(await screen.findByText('All Repositories (0)')).toBeVisible();
  expect(screen.getByText('Findings (0)')).toBeVisible();
  expect(screen.getByTitle('Skipped 1 folder without a Git repository.')).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
});

it('explains skipped folders without adding a finding in Chinese', async () => {
  await i18n.changeLanguage('zh-CN');
  vi.spyOn(tauriApi, 'scanWorkspaceHygiene').mockResolvedValue({
    globalName: '', globalEmail: '', skippedFolders: 2, reports: [],
  });
  modal();
  const scanned = await screen.findByTitle('已跳过 2 个普通目录。');
  expect(within(scanned).getByText('0')).toBeVisible();
  expect(screen.getByText('体检发现 (0)')).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
});

it('explains worktree and merge blockers without offering to force-delete a branch', async () => {
  const report = { ...app, branches: [busy, { ...merged, name: 'private', state: 'unmerged' as const },
    { ...merged, name: 'unknown', state: 'unknown' as const }] };
  show(report);
  expect(await screen.findByText(/\/work\/linked/)).toBeVisible();
  expect(screen.getByText('Not merged')).toBeVisible();
  expect(screen.getByText('Merge status unknown')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Delete selected/ })).toBeNull();
  expect(summarize([report]).staleBranchRepoCount).toBe(0);
  for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
});

it('confirms only selected merged tips and replaces one report in place', async () => {
  const second = { ...merged, name: 'other-feature', tip: 'de123456', upstreamGone: false };
  const run = vi.spyOn(tauriApi, 'runHygieneAction').mockResolvedValue(outcome(
    { ...app, branches: [busy, second] }, { deleted: [merged.name] }
  ));
  show({ ...app, branches: [busy, merged, second] }, other);
  fireEvent.click(await screen.findByRole('button', { name: 'Deselect all' }));
  expect(screen.getByRole('button', { name: 'Delete selected (0)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Select eligible' }));
  expect(screen.getByRole('checkbox', { name: busy.name })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: second.name }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete selected (1)' }));
  expect(await screen.findByText('1 deleted · 0 skipped')).toBeVisible();
  const confirm = vi.mocked(useConfirmStore.getState().openConfirm).mock.calls[0][0];
  expect(confirm.message).toContain(merged.name);
  expect(confirm.message).not.toContain(busy.name);
  expect(confirm.message).not.toContain(second.name);
  expect(run).toHaveBeenCalledWith('app', '/app', { kind: 'branches', base: 'main', branches: [merged] });
  expect(tauriApi.scanWorkspaceHygiene).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('checkbox', { name: second.name })).not.toBeChecked();
  expect(screen.getAllByRole('article').map((el) => el.getAttribute('aria-label'))).toEqual(['app', 'other']);
});

it('keeps per-branch failures alongside successful deletions', async () => {
  vi.spyOn(tauriApi, 'runHygieneAction').mockResolvedValue(outcome(app, {
    deleted: ['old'], failures: [{ name: 'changed', reason: 'BRANCH_CLEANUP_CHANGED' },
      { name: 'locked', reason: 'cannot lock ref' }],
  }));
  show({ ...app, branches: [merged] });
  fireEvent.click(await screen.findByRole('button', { name: /Delete selected/ }));
  const message = await screen.findByRole('alert');
  expect(message).toHaveTextContent('1 deleted · 2 skipped');
  expect(message).toHaveTextContent('Branch status changed');
  expect(message).toHaveTextContent('cannot lock ref');
});

it('summarizes repeated GC errors, keeps all output for copy and clears the failure on retry', async () => {
  const sha = 'a'.repeat(40);
  const output = (`error: commit ${sha} exists in commit-graph but not in the object database\n`).repeat(3);
  const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(undefined);
  vi.spyOn(tauriApi, 'runHygieneAction')
    .mockResolvedValueOnce(outcome(app, { error: output }))
    .mockResolvedValueOnce(outcome({ ...app, largeGitDir: false, gitDirSizeBytes: 1024 }));
  show(app);
  fireEvent.click(await screen.findByRole('button', { name: 'Run git gc' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Git cannot read commit aaaaaaaaaa');
  expect(screen.getByText('Show Git output').closest('details')).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('Show Git output'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy error log' }));
  expect(copy).toHaveBeenCalledWith(output);
  cleanup();
  modal();
  const retry = await screen.findByRole('button', { name: 'Retry git gc' });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  expect(await screen.findByText(/git gc completed/)).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('article')).toBeVisible();
  expect(summarize(useHygieneStore.getState().scan!.reports).largeRepoCount).toBe(0);
});

it('keeps another repo responsive without allowing duplicate work or a stale full scan', async () => {
  let finish!: (res: HygieneOutcome) => void;
  const run = vi.spyOn(tauriApi, 'runHygieneAction')
    .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce('repository busy');
  show(app, other);
  const rows = await screen.findAllByRole('article');
  const first = within(rows[0]).getByRole('button', { name: 'Run git gc' });
  fireEvent.click(first);
  expect(first).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Re-scan' })).toBeDisabled();
  fireEvent.click(within(rows[1]).getByRole('button', { name: 'Run git gc' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('repository busy');
  finish(outcome(app));
  await screen.findByText(/git gc completed/);
  expect(screen.getByRole('alert')).toHaveTextContent('repository busy');
  expect(run).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '/REPOS/' } });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article', { name: 'other' })).toBeVisible();
});

const integrity: IntegrityReport = {
  status: 'clean', elapsedMs: 75000, exitCode: 0, partialClone: false, missingCommits: 0,
  missingOther: 0, referenceErrors: false, packsWithoutIndex: [], diagnostics: [], truncated: false,
};

it('runs integrity checks only on demand and never as part of a scan', async () => {
  const check = vi.spyOn(tauriApi, 'checkIntegrity').mockResolvedValue(integrity);
  show(app);
  fireEvent.click(await screen.findByTitle('More actions'));
  expect(check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check integrity' }));
  expect(await screen.findByText('Integrity check passed')).toBeVisible();
  expect(screen.getByText('01:15')).toBeVisible();
  expect(check).toHaveBeenCalledTimes(1);
  expect(tauriApi.scanWorkspaceHygiene).toHaveBeenCalledTimes(1);
});

it('promotes the check on object errors and copies a categorized report without rerunning GC', async () => {
  const sha = 'a'.repeat(40);
  const gc = vi.spyOn(tauriApi, 'runHygieneAction').mockResolvedValue(outcome(app, {
    error: `error: commit ${sha} exists in commit-graph but not in the object database`,
  }));
  vi.spyOn(tauriApi, 'checkIntegrity').mockResolvedValue({
    ...integrity, status: 'issues', partialClone: true, exitCode: 2,
    missingCommits: 1, packsWithoutIndex: ['pack-example.pack'], diagnostics: [`missing commit ${sha}`],
  });
  const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(undefined);
  show(app);
  fireEvent.click(await screen.findByRole('button', { name: 'Run git gc' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Check integrity' }));
  expect(await screen.findByText('Repository integrity issues found')).toBeVisible();
  expect(screen.getByText(/The previous git gc/)).toBeVisible();
  expect(screen.queryByText(/Check repository integrity before retrying/)).toBeNull();
  expect(screen.getByText(/Missing commits · 1/)).toHaveTextContent('Packs without indexes · 1');
  expect(screen.getByText(/Partial clone/)).toBeVisible();
  fireEvent.click(screen.getByText('View report'));
  expect(screen.getByText(/pack-example.pack/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
  expect(copy).toHaveBeenCalledWith(expect.stringContaining(`missing commit ${sha}`));
  expect(copy).toHaveBeenCalledWith(expect.stringContaining('pack-example.pack'));
  expect(gc).toHaveBeenCalledTimes(1);
});

it('keeps progress across close, cancels the right task and ignores late events', async () => {
  let finish!: (outcome: IntegrityReport) => void;
  const check = vi.spyOn(tauriApi, 'checkIntegrity').mockImplementation((_id, _path, channel) => {
    channel.onmessage('Checking objects:  35% (35/100)');
    return new Promise((resolve) => { finish = resolve; });
  });
  const cancel = vi.spyOn(tauriApi, 'cancelIntegrity').mockResolvedValue(true);
  show(app);
  fireEvent.click(await screen.findByTitle('More actions'));
  fireEvent.click(screen.getByRole('button', { name: 'Check integrity' }));
  const channel = check.mock.calls[0][2];
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '35');
  expect(screen.getByRole('button', { name: 'Run git gc' })).toBeDisabled();
  cleanup();
  modal();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(cancel).toHaveBeenCalledWith(channel.id);
  finish({ ...integrity, status: 'cancelled', exitCode: -2 });
  expect(await screen.findByText('Integrity check cancelled')).toBeVisible();
  channel.onmessage('Checking objects: 100% (100/100)');
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByRole('button', { name: 'Run git gc' })).toBeEnabled();
  expect(screen.queryByText('Integrity check passed')).toBeNull();
});
