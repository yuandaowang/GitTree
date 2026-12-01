import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import i18n from '../i18n';
import { DEFAULT_APP_SETTINGS } from '../lib/settings';
import { UPDATE_LAST_CHECK_KEY } from '../lib/updater';
import { useWorkspaceStore } from './useWorkspaceStore';

const mockedInvoke = vi.mocked(invoke);

describe('useWorkspaceStore update checks', () => {
  beforeEach(async () => {
    localStorage.clear();
    mockedInvoke.mockReset();
    await i18n.changeLanguage('zh-CN');
    useWorkspaceStore.setState({
      settings: { ...DEFAULT_APP_SETTINGS, checkUpdatesOnStartup: true },
      appVersion: null,
      updateInfo: null,
      skippedUpdateVersion: null,
      isCheckingUpdate: false,
      isUpdateModalOpen: false,
    });
  });

  it('respects checkUpdatesOnStartup and cooldown for automatic checks', async () => {
    useWorkspaceStore.setState({
      settings: { ...DEFAULT_APP_SETTINGS, checkUpdatesOnStartup: false },
    });
    expect(await useWorkspaceStore.getState().checkForUpdates({ manual: false })).toBeNull();
    expect(mockedInvoke).not.toHaveBeenCalled();

    useWorkspaceStore.setState({
      settings: { ...DEFAULT_APP_SETTINGS, checkUpdatesOnStartup: true },
    });
    localStorage.setItem(UPDATE_LAST_CHECK_KEY, String(Date.now()));
    expect(await useWorkspaceStore.getState().checkForUpdates({ manual: false })).toBeNull();
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('silently ignores network failures during automatic check', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('network down'));
    const res = await useWorkspaceStore.getState().checkForUpdates({ manual: false });
    expect(res).toBeNull();
    expect(useWorkspaceStore.getState().isCheckingUpdate).toBe(false);
    expect(useWorkspaceStore.getState().isUpdateModalOpen).toBe(false);
  });

  it('opens modal and clears skipped version when manual check finds an update', async () => {
    useWorkspaceStore.setState({ skippedUpdateVersion: '1.1.2' });
    const payload = {
      hasUpdate: true,
      currentVersion: '1.1.1',
      latestVersion: '1.1.2',
      releaseUrl: 'https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2',
    };
    mockedInvoke.mockResolvedValueOnce(payload);

    const res = await useWorkspaceStore.getState().checkForUpdates({ manual: true });
    expect(res).toEqual(payload);
    expect(useWorkspaceStore.getState().appVersion).toBe('1.1.1');
    expect(useWorkspaceStore.getState().skippedUpdateVersion).toBeNull();
    expect(useWorkspaceStore.getState().isUpdateModalOpen).toBe(true);
  });
});
