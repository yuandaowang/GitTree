import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import {
  Search,
  GitBranch,
  GitFork,
  RotateCcw,
  FolderGit2,
  Activity,
  RefreshCw,
  Plus,
  Sun,
  Moon,
  Languages,
  Settings,
  Terminal,
  Code2,
  FolderOpen,
  Download,
  Upload,
  History,
  FileText,
  Tag,
  Archive,
  ShieldCheck,
  CheckSquare,
  MinusSquare,
  CornerDownLeft,
  BarChart3,
  GitCompare,
  Layers,
  SearchCode,
  Palette,
  ArrowUpCircle,
} from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useRepoStore } from '../../stores/useRepoStore';
import { tauriApi } from '../../lib/tauri';
import { canUseGit } from '../../lib/projectStatus';
import toast from 'react-hot-toast';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onAddProject: () => void;
  onOpenSettings: () => void;
  onOpenHygiene: () => void;
  onOpenStatusLegend: () => void;
}

interface CommandItem {
  id: string;
  group: 'currentRepo' | 'repositories' | 'workspace';
  title: string;
  subtitle?: string;
  shortcut?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
}

const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

export function CommandPalette({
  isOpen,
  onClose,
  onAddProject,
  onOpenSettings,
  onOpenHygiene,
  onOpenStatusLegend,
}: CommandPaletteProps) {
  const { t } = useTranslation('common');
  const {
    projects,
    activeTabId,
    setActiveTab,
    openRepoTab,
    setDashboardView,
    refreshAllProjects,
    isDark,
    toggleTheme,
    toggleLanguage,
  } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      openRepoTab: s.openRepoTab,
      setDashboardView: s.setDashboardView,
      refreshAllProjects: s.refreshAllProjects,
      isDark: s.isDark,
      toggleTheme: s.toggleTheme,
      toggleLanguage: s.toggleLanguage,
    }))
  );

  const currentRepoPath = useRepoStore((s) => s.currentRepoPath);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const commands = useMemo<CommandItem[]>(() => {
    if (!isOpen) return [];
    const items: CommandItem[] = [];

    if (activeTabId !== 'home' && currentRepoPath) {
      const repoPath = currentRepoPath;
      items.push(
        {
          id: 'repo-status',
          group: 'currentRepo',
          title: t('commandPalette.items.repoStatus'),
          keywords: 'status commit diff stage',
          icon: <FileText className="w-4 h-4 text-teal-600" />,
          run: () => useRepoStore.getState().setViewMode('status'),
        },
        {
          id: 'repo-history',
          group: 'currentRepo',
          title: t('commandPalette.items.repoHistory'),
          keywords: 'history graph log commits',
          icon: <History className="w-4 h-4 text-teal-600" />,
          run: () => useRepoStore.getState().setViewMode('history'),
        },
        {
          id: 'repo-insights',
          group: 'currentRepo',
          title: t('commandPalette.items.repoInsights'),
          keywords: 'insights treemap hotspot ownership bus factor radar charts',
          icon: <BarChart3 className="w-4 h-4 text-teal-600" />,
          run: () => useRepoStore.getState().setViewMode('insights'),
        },
        {
          id: 'repo-compare',
          group: 'currentRepo',
          title: t('commandPalette.items.repoCompare'),
          keywords: 'compare diff changelog release notes tag branch',
          icon: <GitCompare className="w-4 h-4 text-indigo-600" />,
          run: () => useRepoStore.getState().setActiveModal('compare'),
        },
        {
          id: 'repo-fetch',
          group: 'currentRepo',
          title: t('commandPalette.items.repoFetch'),
          keywords: 'fetch remote sync',
          icon: <RefreshCw className="w-4 h-4 text-sky-600" />,
          run: () => void useRepoStore.getState().doFetch(),
        },
        {
          id: 'repo-pull',
          group: 'currentRepo',
          title: t('commandPalette.items.repoPull'),
          keywords: 'pull rebase merge',
          icon: <Download className="w-4 h-4 text-blue-600" />,
          run: () => useRepoStore.getState().setActiveModal('pull'),
        },
        {
          id: 'repo-push',
          group: 'currentRepo',
          title: t('commandPalette.items.repoPush'),
          keywords: 'push upload remote',
          icon: <Upload className="w-4 h-4 text-emerald-600" />,
          run: () => useRepoStore.getState().openPushModal(),
        },
        {
          id: 'repo-stage-all',
          group: 'currentRepo',
          title: t('commandPalette.items.repoStageAll'),
          keywords: 'stage add all',
          icon: <CheckSquare className="w-4 h-4 text-teal-600" />,
          run: () => void useRepoStore.getState().stageAll(),
        },
        {
          id: 'repo-unstage-all',
          group: 'currentRepo',
          title: t('commandPalette.items.repoUnstageAll'),
          keywords: 'unstage reset',
          icon: <MinusSquare className="w-4 h-4 text-amber-600" />,
          run: () => void useRepoStore.getState().unstageAll(),
        },
        {
          id: 'repo-branch',
          group: 'currentRepo',
          title: t('commandPalette.items.repoBranch'),
          keywords: 'branch checkout create',
          icon: <GitBranch className="w-4 h-4 text-violet-600" />,
          run: () => useRepoStore.getState().setActiveModal('branch'),
        },
        {
          id: 'repo-tag',
          group: 'currentRepo',
          title: t('commandPalette.items.repoTag'),
          keywords: 'tag release version',
          icon: <Tag className="w-4 h-4 text-amber-600" />,
          run: () => useRepoStore.getState().setActiveModal('tag'),
        },
        {
          id: 'repo-stash',
          group: 'currentRepo',
          title: t('commandPalette.items.repoStash'),
          keywords: 'stash pop apply',
          icon: <Archive className="w-4 h-4 text-orange-600" />,
          run: () => useRepoStore.getState().openStashModal(),
        },
        {
          id: 'repo-worktree',
          group: 'currentRepo',
          title: t('commandPalette.items.repoWorktree'),
          keywords: 'worktree parallel branch folder',
          icon: <GitFork className="w-4 h-4 text-teal-600" />,
          run: () => useRepoStore.getState().setActiveModal('worktree'),
        },
        {
          id: 'repo-reflog',
          group: 'currentRepo',
          title: t('commandPalette.items.repoReflog'),
          keywords: 'reflog time machine undo reset rescue',
          icon: <RotateCcw className="w-4 h-4 text-amber-600" />,
          run: () => useRepoStore.getState().setActiveModal('reflog'),
        },
        {
          id: 'repo-interactive-rebase',
          group: 'currentRepo',
          title: t('commandPalette.items.repoInteractiveRebase'),
          keywords: 'rebase interactive squash fixup reword reorder',
          icon: <Layers className="w-4 h-4 text-teal-600" />,
          run: () => useRepoStore.getState().openInteractiveRebase(),
        },
        {
          id: 'repo-bisect',
          group: 'currentRepo',
          title: t('commandPalette.items.repoBisect'),
          keywords: 'bisect binary search bug good bad',
          icon: <SearchCode className="w-4 h-4 text-amber-600" />,
          run: () => useRepoStore.getState().openBisectModal(),
        },
        {
          id: 'repo-editor',
          group: 'currentRepo',
          title: t('commandPalette.items.repoOpenEditor'),
          keywords: 'editor vscode cursor zed idea',
          icon: <Code2 className="w-4 h-4 text-gray-500" />,
          run: () => void tauriApi.openInEditor(repoPath).catch((e) => toast.error(String(e))),
        },
        {
          id: 'repo-terminal',
          group: 'currentRepo',
          title: t('commandPalette.items.repoOpenTerminal'),
          keywords: 'terminal shell iterm warp',
          icon: <Terminal className="w-4 h-4 text-gray-500" />,
          run: () => void tauriApi.openInTerminal(repoPath).catch((e) => toast.error(String(e))),
        },
        {
          id: 'repo-finder',
          group: 'currentRepo',
          title: t('commandPalette.items.repoOpenFinder'),
          keywords: 'finder explorer folder path',
          icon: <FolderOpen className="w-4 h-4 text-gray-500" />,
          run: () => void tauriApi.openInFinder(repoPath).catch((e) => toast.error(String(e))),
        }
      );
    }

    const sortedProjects = projects.filter(canUseGit).sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const p of sortedProjects) {
      const branch = p.gitStatus?.currentBranch ?? '—';
      items.push({
        id: `open-repo-${p.id}`,
        group: 'repositories',
        title: p.name,
        subtitle: t('commandPalette.items.openRepoSubtitle', { branch }),
        keywords: `${p.name} ${branch} ${p.localPath} ${p.labels.join(' ')}`,
        icon: <FolderGit2 className="w-4 h-4 text-teal-600" />,
        run: () => openRepoTab(p),
      });
    }

    items.push(
      {
        id: 'ws-projects',
        group: 'workspace',
        title: t('commandPalette.items.goProjects'),
        keywords: 'home dashboard board projects',
        icon: <FolderGit2 className="w-4 h-4 text-gray-500" />,
        run: () => {
          setActiveTab('home');
          setDashboardView('projects');
        },
      },
      {
        id: 'ws-activity',
        group: 'workspace',
        title: t('commandPalette.items.goActivity'),
        keywords: 'activity heatmap stats chart timeline',
        icon: <Activity className="w-4 h-4 text-teal-600" />,
        run: () => {
          setActiveTab('home');
          setDashboardView('activity');
        },
      },
      {
        id: 'ws-hygiene',
        group: 'workspace',
        title: t('commandPalette.items.openHygiene'),
        subtitle: t('commandPalette.items.openHygieneSubtitle'),
        keywords: 'hygiene health gc email identity branch cleanup',
        icon: <ShieldCheck className="w-4 h-4 text-emerald-600" />,
        run: onOpenHygiene,
      },
      {
        id: 'ws-status-legend',
        group: 'workspace',
        title: t('commandPalette.items.openStatusLegend'),
        subtitle: t('commandPalette.items.openStatusLegendSubtitle'),
        keywords: 'color status legend badge dot border orange red yellow green',
        icon: <Palette className="w-4 h-4 text-teal-600" />,
        run: onOpenStatusLegend,
      },
      {
        id: 'ws-refresh-all',
        group: 'workspace',
        title: t('commandPalette.items.refreshAll'),
        shortcut: `${MOD}R`,
        keywords: 'refresh reload sync all',
        icon: <RefreshCw className="w-4 h-4 text-gray-500" />,
        run: () => void refreshAllProjects(),
      },
      {
        id: 'ws-add-project',
        group: 'workspace',
        title: t('commandPalette.items.addProject'),
        shortcut: `${MOD}N`,
        keywords: 'add scan clone import sourcetree',
        icon: <Plus className="w-4 h-4 text-teal-600" />,
        run: () => {
          setActiveTab('home');
          onAddProject();
        },
      },
      {
        id: 'ws-theme',
        group: 'workspace',
        title: t('commandPalette.items.toggleTheme'),
        shortcut: `${MOD}D`,
        keywords: 'theme dark light mode',
        icon: isDark ? (
          <Moon className="w-4 h-4 text-indigo-400" />
        ) : (
          <Sun className="w-4 h-4 text-amber-500" />
        ),
        run: toggleTheme,
      },
      {
        id: 'ws-language',
        group: 'workspace',
        title: t('commandPalette.items.toggleLanguage'),
        keywords: 'language zh en chinese english',
        icon: <Languages className="w-4 h-4 text-gray-500" />,
        run: toggleLanguage,
      },
      {
        id: 'ws-check-updates',
        group: 'workspace',
        title: t('commandPalette.items.checkUpdates'),
        subtitle: t('commandPalette.items.checkUpdatesSubtitle'),
        keywords: 'update release version github check',
        icon: <ArrowUpCircle className="w-4 h-4 text-teal-600" />,
        run: () => void useWorkspaceStore.getState().checkForUpdates({ manual: true }),
      },
      {
        id: 'ws-settings',
        group: 'workspace',
        title: t('commandPalette.items.openSettings'),
        shortcut: `${MOD},`,
        keywords: 'settings preferences config',
        icon: <Settings className="w-4 h-4 text-gray-500" />,
        run: onOpenSettings,
      }
    );

    return items;
  }, [
    isOpen,
    activeTabId,
    currentRepoPath,
    projects,
    isDark,
    t,
    openRepoTab,
    setActiveTab,
    setDashboardView,
    onOpenHygiene,
    onOpenStatusLegend,
    refreshAllProjects,
    onAddProject,
    toggleTheme,
    toggleLanguage,
    onOpenSettings,
  ]);

  const filtered = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return commands;
    return commands.filter((item) => {
      const haystack = `${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-cmd-index="${selectedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, isOpen]);

  if (!isOpen) return null;

  const executeItem = (item: CommandItem) => {
    onClose();
    item.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const target = filtered[selectedIndex];
      if (target) {
        executeItem(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup: CommandItem['group'] | null = null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[68vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-gray-200 dark:border-gray-800">
          <Search className="w-4 h-4 text-teal-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('commandPalette.placeholder')}
            className="flex-1 bg-transparent text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-500 font-mono">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400">
              {t('commandPalette.empty')}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroupHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = idx === selectedIndex;

              return (
                <div key={item.id}>
                  {showGroupHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                      {t(`commandPalette.groups.${item.group}`)}
                    </div>
                  )}
                  <button
                    type="button"
                    data-cmd-index={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100'
                        : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{item.title}</div>
                        {item.subtitle && (
                          <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.shortcut && (
                        <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-500 font-mono">
                          {item.shortcut}
                        </kbd>
                      )}
                      {isSelected && (
                        <CornerDownLeft className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      )}
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-950/50 flex items-center justify-between text-[11px] text-gray-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">
                ↑↓
              </kbd>
              {t('commandPalette.hintNavigate')}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">
                ↵
              </kbd>
              {t('commandPalette.hintRun')}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">
                ESC
              </kbd>
              {t('commandPalette.hintClose')}
            </span>
          </div>
          <span className="font-mono text-[10px] text-gray-400">{MOD}K</span>
        </div>
      </div>
    </div>
  );
}
