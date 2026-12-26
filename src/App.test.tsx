import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import toast from 'react-hot-toast';
import * as foregroundRepaint from './lib/foregroundRepaint';
import { DEFAULT_APP_SETTINGS } from './lib/settings';
import { tauriApi } from './lib/tauri';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import App from './App';

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  isTauri: () => true,
}));

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }));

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

describe('App', () => {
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
    vi.useRealTimers();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    cleanup();
    toast.remove();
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

  it.each([
    { succeeds: true, feedback: 'Copied' },
    { succeeds: false, feedback: 'Copy failed' },
  ])('shows $feedback after the native clipboard returns', async ({ succeeds, feedback }) => {
    const message = 'Could not open editor: program not found';
    const nativeWriteText = vi.mocked(writeText).mockReset();
    if (succeeds) nativeWriteText.mockResolvedValue(undefined);
    else nativeWriteText.mockRejectedValue(new Error('clipboard unavailable'));

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));
    act(() => { toast.error(message); });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy error log' }));

    expect(await screen.findByText(feedback)).toBeInTheDocument();
    expect(nativeWriteText).toHaveBeenCalledWith(message);
  });

  it('defers periodic refresh while hidden and triggers repaint + refresh on foreground', async () => {
    vi.useFakeTimers();
    const listeners = new Map<string, () => void>();
    vi.mocked(listen).mockImplementation(async (event, cb) => {
      listeners.set(event, () => (cb as (arg: unknown) => void)({ payload: undefined }));
      return () => {
        listeners.delete(event);
      };
    });
    const repaintSpy = vi.spyOn(foregroundRepaint, 'scheduleForegroundRepaint');
    const refreshSpy = vi
      .spyOn(useWorkspaceStore.getState(), 'refreshAllProjects')
      .mockResolvedValue(undefined);
    useWorkspaceStore.setState((s) => ({
      settings: { ...s.settings, refreshInterval: 10 },
    }));

    render(<App />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useWorkspaceStore.getState().settingsLoaded).toBe(true);
    refreshSpy.mockClear();

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    act(() => {
      vi.advanceTimersByTime(useWorkspaceStore.getState().settings.refreshInterval * 1000);
    });
    expect(refreshSpy).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    act(() => {
      listeners.get('gittree://window-foreground')?.();
    });
    expect(repaintSpy).toHaveBeenCalledTimes(1);
    expect(refreshSpy).toHaveBeenCalledWith(true);

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    vi.useRealTimers();
  });

  it('syncs document colorScheme when toggling theme', async () => {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';

    render(<App />);
    await waitFor(() => expect(useWorkspaceStore.getState().settingsLoaded).toBe(true));

    act(() => {
      useWorkspaceStore.getState().toggleTheme();
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');

    act(() => {
      useWorkspaceStore.getState().toggleTheme();
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });
});
