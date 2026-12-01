import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { ErrorBoundary } from './ErrorBoundary';

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary root recovery', () => {
  it('renders fullScreen fallback and resets persisted workspace view on recover', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useWorkspaceStore.setState({
      dashboardView: 'activity',
      groupBy: 'host',
      activeTabId: 'broken-tab',
    });

    function MaybeCrash() {
      const view = useWorkspaceStore((s) => s.dashboardView);
      if (view === 'activity') {
        throw new Error('root modal crash');
      }
      return <div>Recovered Home</div>;
    }

    const { container } = render(
      <ErrorBoundary
        fullScreen
        onRecover={() =>
          useWorkspaceStore.setState({
            dashboardView: 'projects',
            groupBy: 'none',
            activeTabId: 'home',
          })
        }
      >
        <MaybeCrash />
      </ErrorBoundary>
    );

    expect(container.firstElementChild?.className).toContain('min-h-screen');
    expect(screen.getByText('root modal crash')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '返回项目列表' }));
    expect(screen.getByText('Recovered Home')).toBeInTheDocument();
    expect(useWorkspaceStore.getState().dashboardView).toBe('projects');
    expect(useWorkspaceStore.getState().activeTabId).toBe('home');

    errSpy.mockRestore();
  });
});
