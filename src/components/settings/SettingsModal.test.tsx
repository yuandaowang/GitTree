import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { DEFAULT_APP_SETTINGS } from '../../lib/settings';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { SettingsModal } from './SettingsModal';

afterEach(() => {
  cleanup();
  vi.mocked(invoke).mockReset();
});

it('imports healthy projects from configured folders and retries a failed repo without scanning its children', async () => {
  await i18n.changeLanguage('en-US');
  const project = { localPath: '/work/healthy', id: 'a' };
  const recovered = { localPath: '/work/repaired', id: 'b' };
  const issue = { path: recovered.localPath, reason: 'invalidMetadata', retryDepth: 0 };
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'list_projects') return [];
    if (cmd === 'scan_directory') {
      return (args as { path: string }).path === '/work'
        ? { projects: [project], issues: [issue] }
        : { projects: [recovered], issues: [] };
    }
  });
  useWorkspaceStore.setState({
    settings: { ...DEFAULT_APP_SETTINGS, scanDirectories: ['/work'] },
    loadProjects: vi.fn(),
    refreshAllProjects: vi.fn(),
  });
  render(<SettingsModal isOpen onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('settings:tabs.tools') }));
  fireEvent.click(screen.getByRole('button', { name: i18n.t('settings:scanAllNow') }));
  fireEvent.click(await screen.findByText('1 repository could not be opened'));
  expect(invoke).toHaveBeenCalledWith('upsert_project', { project });
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByText(issue.path)).toBeNull());
  expect(invoke).toHaveBeenCalledWith('scan_directory', {
    path: issue.path, maxDepth: 0, includeWorktrees: false,
  });
  expect(invoke).toHaveBeenCalledWith('upsert_project', { project: recovered });
});
