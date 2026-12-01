import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { TabBar } from './TabBar';

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  vi.useFakeTimers();
  useWorkspaceStore.setState({
    tabs: [{ id: 'home', title: 'Projects', type: 'home' }],
    activeTabId: 'home',
    projects: [],
    isRefreshingAll: false,
    isDark: false,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TabBar quick controls tooltips', () => {
  it('shows fast custom tooltips on hover and glides across adjacent buttons immediately', () => {
    render(
      <TabBar
        onAddProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );

    const commandButton = screen.getByRole('button', { name: /全局命令面板/ });
    const langButton = screen.getByRole('button', { name: '切换语言 (中文 / English)' });
    const refreshButton = screen.getByRole('button', { name: '刷新全部仓库 (⌘R)' });
    const settingsButton = screen.getByRole('button', { name: '设置 (⌘,)' });

    // Consistent square icon-only controls without inline text labels
    expect(commandButton).toHaveTextContent('');
    expect(langButton).toHaveTextContent('');
    expect(commandButton.className).toBe(langButton.className);
    expect(langButton.className).toBe(settingsButton.className);

    // No slow native browser title attributes on quick control buttons
    expect(commandButton).not.toHaveAttribute('title');
    expect(langButton).not.toHaveAttribute('title');
    expect(refreshButton).not.toHaveAttribute('title');
    expect(settingsButton).not.toHaveAttribute('title');

    // Hovering shows the custom tooltip quickly (100ms)
    fireEvent.mouseEnter(langButton);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('切换语言 (中文 / English)');

    // Moving to adjacent button within warm-glide window shows immediately (0ms)
    fireEvent.mouseLeave(langButton);
    fireEvent.mouseEnter(refreshButton);
    expect(screen.getByRole('tooltip')).toHaveTextContent('刷新全部仓库 (⌘R)');

    fireEvent.mouseLeave(refreshButton);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
