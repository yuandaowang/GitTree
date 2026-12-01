import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { STATUS_LEGEND_GROUPS } from '../../lib/projectStatus';
import type { Project } from '../../types';
import { StatusLegendModal } from './StatusLegendModal';

function makeProject(overrides: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    localPath: `/repos/${overrides.name}`,
    remoteUrl: null,
    remoteHost: 'local',
    projectStatus: 'synced',
    gitStatus: null,
    createdAt: '2026-01-01T00:00:00Z',
    lastSynced: null,
    lastActivity: null,
    favorite: false,
    archived: false,
    trusted: true,
    labels: [],
    ...overrides,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

beforeEach(() => {
  localStorage.clear();
  useWorkspaceStore.setState({
    projects: [],
    statusFilter: 'all',
    dashboardView: 'projects',
  });
});

afterEach(() => {
  cleanup();
});

describe('StatusLegendModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<StatusLegendModal isOpen={false} onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders all status legend items and live counts when open', () => {
    useWorkspaceStore.setState({
      projects: [
        makeProject({ id: '1', name: 'A', projectStatus: 'diverged' }),
        makeProject({ id: '2', name: 'B', projectStatus: 'needs_sync' }),
        makeProject({ id: '3', name: 'C', projectStatus: 'needs_sync' }),
      ],
    });

    render(<StatusLegendModal isOpen onClose={vi.fn()} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('卡片状态颜色说明')).toBeInTheDocument();

    const expectedTones = STATUS_LEGEND_GROUPS.flatMap((g) => g.tones);
    expect(expectedTones).toHaveLength(10);
    expect(screen.getByText('已分叉 (Diverged)')).toBeInTheDocument();
    expect(screen.getByText('需同步 (改动 + 提交差异)')).toBeInTheDocument();
    expect(screen.getByText('待拉取 (Behind)')).toBeInTheDocument();
    expect(screen.getByText('未配置 / 非 Git 仓库')).toBeInTheDocument();
    expect(screen.getByText('1 个')).toBeInTheDocument();
    expect(screen.getByText('2 个')).toBeInTheDocument();
  });

  it('filters projects to the clicked status and closes', () => {
    const onClose = vi.fn();
    useWorkspaceStore.setState({ dashboardView: 'activity', statusFilter: 'all' });

    render(<StatusLegendModal isOpen onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /已分叉 \(Diverged\)/ }));

    expect(useWorkspaceStore.getState().statusFilter).toBe('diverged');
    expect(useWorkspaceStore.getState().dashboardView).toBe('projects');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape key and backdrop click', () => {
    const onClose = vi.fn();
    render(<StatusLegendModal isOpen onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
