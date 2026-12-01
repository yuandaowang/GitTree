import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { DEFAULT_APP_SETTINGS } from './lib/settings';
import { tauriApi } from './lib/tauri';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import App from './App';

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock('./components/dashboard/Dashboard', () => ({
  Dashboard: () => <div data-testid="dashboard-mock" />,
}));

vi.mock('./components/repo/RepoWorkspace', () => ({
  RepoWorkspace: () => <div data-testid="repo-workspace-mock" />,
}));

const mockedInvoke = vi.mocked(invoke);
const originalUserAgent = navigator.userAgent;

function setNavigatorUserAgent(value: string) {
  Object.defineProperty(window.navigator, 'userAgent', {
    value,
    configurable: true,
  });
}

describe('App window close shortcut (Cmd+W / Ctrl+W)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockedInvoke.mockReset();
    mockedInvoke.mockImplementation(async (cmd) => {
      switch (cmd) {
        case 'get_app_version':
          return '1.1.1';
        case 'get_settings':
          return { ...DEFAULT_APP_SETTINGS, checkUpdatesOnStartup: false };
        case 'list_projects':
        case 'refresh_all_projects':
          return [];
        case 'get_project_sparklines':
        case 'get_project_worktrees':
          return {};
        default:
          return undefined;
      }
    });
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }
    useWorkspaceStore.setState({
      tabs: [{ id: 'home', title: 'Projects', type: 'home' }],
      activeTabId: 'home',
      projects: [],
      selectedProjectIds: new Set(),
      settings: { ...DEFAULT_APP_SETTINGS, checkUpdatesOnStartup: false },
      settingsLoaded: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setNavigatorUserAgent(originalUserAgent);
  });

  it('hides the main window on Cmd+W when on Home tab on macOS', async () => {
    setNavigatorUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    const hideSpy = vi.spyOn(tauriApi, 'hideMainWindow').mockResolvedValue(undefined);

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));

    const event = new KeyboardEvent('keydown', {
      key: 'w',
      metaKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(hideSpy).toHaveBeenCalledTimes(1);
  });

  it('hides the main window on Ctrl+W when on Home tab on Windows/Linux', async () => {
    setNavigatorUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    const hideSpy = vi.spyOn(tauriApi, 'hideMainWindow').mockResolvedValue(undefined);

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));

    const event = new KeyboardEvent('keydown', {
      key: 'W',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(hideSpy).toHaveBeenCalledTimes(1);
  });

  it('closes only the active repo tab on Cmd+W without hiding the window', async () => {
    setNavigatorUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    const hideSpy = vi.spyOn(tauriApi, 'hideMainWindow').mockResolvedValue(undefined);
    useWorkspaceStore.setState({
      tabs: [
        { id: 'home', title: 'Projects', type: 'home' },
        { id: 'repo-1', title: 'demo', type: 'repo', projectId: 'p1', repoPath: '/tmp/demo' },
      ],
      activeTabId: 'repo-1',
    });

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));

    const event = new KeyboardEvent('keydown', {
      key: 'w',
      metaKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(hideSpy).not.toHaveBeenCalled();
    expect(useWorkspaceStore.getState().activeTabId).toBe('home');
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1);
  });

  it('ignores Cmd+Shift+W so modified shortcuts do not hide the window', async () => {
    setNavigatorUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    const hideSpy = vi.spyOn(tauriApi, 'hideMainWindow').mockResolvedValue(undefined);

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));

    const event = new KeyboardEvent('keydown', {
      key: 'w',
      metaKey: true,
      shiftKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(false);
    expect(hideSpy).not.toHaveBeenCalled();
  });
});
