import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { UpdateModal } from './UpdateModal';

const mockedInvoke = vi.mocked(invoke);

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  localStorage.clear();
  mockedInvoke.mockReset();
  useWorkspaceStore.setState({
    updateInfo: {
      hasUpdate: true,
      currentVersion: '1.1.1',
      latestVersion: '1.1.2',
      releaseName: 'GitTree v1.1.2',
      releaseUrl: 'https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2',
      releaseNotes: '- Added update notification',
      publishedAt: '2026-12-01T08:00:00Z',
    },
    skippedUpdateVersion: null,
    isUpdateModalOpen: true,
  });
});

afterEach(() => {
  cleanup();
});

describe('UpdateModal', () => {
  it('renders release details, opens external release URL, and skips version cleanly', async () => {
    mockedInvoke.mockResolvedValueOnce(undefined);

    render(<UpdateModal />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('当前版本 v1.1.1 → 最新版本 v1.1.2')).toBeInTheDocument();
    expect(screen.getByText('- Added update notification')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '前往 GitHub 下载' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2',
      });
    });
    expect(useWorkspaceStore.getState().isUpdateModalOpen).toBe(false);

    // Re-open and test skipping the version
    act(() => {
      useWorkspaceStore.setState({ isUpdateModalOpen: true });
    });
    fireEvent.click(screen.getByRole('button', { name: '跳过此版本' }));
    expect(useWorkspaceStore.getState().skippedUpdateVersion).toBe('1.1.2');
    expect(useWorkspaceStore.getState().isUpdateModalOpen).toBe(false);
  });
});
