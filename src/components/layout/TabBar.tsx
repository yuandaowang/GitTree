import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { getVisibleAvailableUpdate } from '../../lib/updater';
import { Tooltip } from '../common/Tooltip';
import { TabContextMenu, type TabContextTarget } from './TabContextMenu';
import {
  X,
  Pin,
  Plus,
  RefreshCw,
  Sun,
  Moon,
  Settings,
  Languages,
  Command,
  ArrowUpCircle,
} from 'lucide-react';

interface TabBarProps {
  onAddProject: () => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
}

const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';
const ICON_BUTTON_CLASS =
  'p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors';

export function TabBar({ onAddProject, onOpenSettings, onOpenCommandPalette }: TabBarProps) {
  const { t } = useTranslation(['dashboard', 'common', 'settings']);
  const {
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    togglePinTab,
    projects,
    refreshAllProjects,
    isRefreshingAll,
    isDark,
    toggleTheme,
    toggleLanguage,
    updateInfo,
    skippedUpdateVersion,
    openUpdateModal,
  } = useWorkspaceStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      closeTab: s.closeTab,
      togglePinTab: s.togglePinTab,
      projects: s.projects,
      refreshAllProjects: s.refreshAllProjects,
      isRefreshingAll: s.isRefreshingAll,
      isDark: s.isDark,
      toggleTheme: s.toggleTheme,
      toggleLanguage: s.toggleLanguage,
      updateInfo: s.updateInfo,
      skippedUpdateVersion: s.skippedUpdateVersion,
      openUpdateModal: s.openUpdateModal,
    }))
  );

  const visibleUpdate = getVisibleAvailableUpdate(updateInfo, skippedUpdateVersion);

  const activeTabRef = useRef<HTMLDivElement | null>(null);
  const [contextTarget, setContextTarget] = useState<TabContextTarget | null>(null);

  useEffect(() => {
    activeTabRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId]);

  const handleAuxClick = (e: React.MouseEvent, tabId: string) => {
    if (e.button === 1 && tabId !== 'home') {
      e.preventDefault();
      closeTab(tabId);
    }
  };

  return (
    <header className="h-11 border-b border-gray-200 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-950 flex items-center justify-between gap-2 px-2 select-none z-20">
      {/* Left Tabs Area */}
      <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto overflow-y-hidden no-scrollbar h-full pt-1.5">
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const isHome = tab.type === 'home';
          const isPinned = Boolean(tab.pinned && !isHome);
          const nextTab = tabs[index + 1];
          const showPinnedDivider =
            isPinned && nextTab && nextTab.type === 'repo' && !nextTab.pinned;
          const project = tab.projectId
            ? projects.find((p) => p.id === tab.projectId)
            : null;

          const hasDirty = (project?.gitStatus?.uncommittedFiles ?? 0) > 0;
          const hasAhead = (project?.gitStatus?.unpushedCommits ?? 0) > 0;
          const statusDot =
            project?.projectStatus === 'error'
              ? { color: 'bg-rose-500', title: t('dashboard:tabs.repoErrorTooltip') }
              : hasDirty || hasAhead
                ? { color: 'bg-amber-500', title: t('dashboard:tabs.repoPendingTooltip') }
                : { color: 'bg-emerald-500/70', title: t('common:status.clean') };

          return (
            <React.Fragment key={tab.id}>
              <div
                ref={isActive ? activeTabRef : undefined}
                onClick={() => setActiveTab(tab.id)}
                onAuxClick={(e) => handleAuxClick(e, tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextTarget({ tabId: tab.id, x: e.clientX, y: e.clientY });
                }}
                data-pinned={isPinned ? 'true' : undefined}
                className={`group flex items-center py-1.5 rounded-t-lg text-xs font-medium cursor-pointer transition-colors border-t border-x whitespace-nowrap ${
                  isHome
                    ? 'shrink-0 gap-2 px-3'
                    : isPinned
                      ? 'shrink-0 max-w-[148px] overflow-hidden gap-1.5 px-2.5'
                      : 'flex-[0_1_auto] min-w-[72px] max-w-[168px] overflow-hidden gap-1.5 px-2.5'
                } ${
                  isActive
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-200 dark:border-gray-800 shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border-transparent hover:bg-gray-200/60 dark:hover:bg-gray-900/40'
                }`}
                title={
                  isHome
                    ? t('dashboard:tabs.homeTooltip')
                    : `${tab.title} (${tab.repoPath})`
                }
              >
                {isHome ? (
                  <>
                    <img src="/logo.png" alt="GitTree" className="w-4 h-4 rounded-sm shrink-0" />
                    <span className="whitespace-nowrap">{t('dashboard:tabs.projects')}</span>
                    <span className="shrink-0 text-[10px] px-1.5 py-0.2 rounded-full bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono">
                      {projects.length}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot.color}`}
                      title={statusDot.title}
                    />
                    <span className="min-w-0 flex-1 truncate">{tab.title}</span>
                    {isPinned ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinTab(tab.id);
                        }}
                        aria-label={t('dashboard:tabs.unpinTabTooltip')}
                        title={t('dashboard:tabs.unpinTabTooltip')}
                        className="shrink-0 p-0.5 rounded-md hover:bg-gray-200 dark:hover:bg-gray-800 text-teal-600 dark:text-teal-400 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
                      >
                        <Pin className="w-3 h-3 rotate-45" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id);
                        }}
                        className="shrink-0 p-0.5 rounded-md hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 opacity-60 group-hover:opacity-100 transition-opacity"
                        title={t('dashboard:tabs.closeTabTooltip')}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
              </div>
              {showPinnedDivider && (
                <div
                  aria-hidden="true"
                  className="h-4 w-px bg-gray-300/80 dark:bg-gray-700/80 shrink-0 mx-0.5"
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Right Quick Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {visibleUpdate ? (
          <Tooltip
            content={t('settings:update.availableTooltip', {
              version: visibleUpdate.latestVersion,
            })}
            placement="bottom"
          >
            <button
              type="button"
              onClick={openUpdateModal}
              aria-label={t('settings:update.availableTooltip', {
                version: visibleUpdate.latestVersion,
              })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/70 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('settings:update.availableBadge', { version: visibleUpdate.latestVersion })}
              </span>
            </button>
          </Tooltip>
        ) : null}

        <Tooltip content={t('common:commandPalette.triggerTooltip', { mod: MOD })} placement="bottom">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label={t('common:commandPalette.triggerTooltip', { mod: MOD })}
            className={ICON_BUTTON_CLASS}
          >
            <Command className="w-4 h-4" />
          </button>
        </Tooltip>

        <Tooltip content={t('common:language.switchTooltip')} placement="bottom">
          <button
            type="button"
            onClick={toggleLanguage}
            aria-label={t('common:language.switchTooltip')}
            className={ICON_BUTTON_CLASS}
          >
            <Languages className="w-4 h-4" />
          </button>
        </Tooltip>

        <Tooltip
          content={t('common:theme.toggleTooltip', {
            mode: isDark ? t('common:theme.dark') : t('common:theme.light'),
          })}
          placement="bottom"
        >
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t('common:theme.toggleTooltip', {
              mode: isDark ? t('common:theme.dark') : t('common:theme.light'),
            })}
            className={ICON_BUTTON_CLASS}
          >
            {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </Tooltip>

        <Tooltip content={t('dashboard:tabs.refreshAllTooltip')} placement="bottom">
          <button
            type="button"
            onClick={() => void refreshAllProjects()}
            disabled={isRefreshingAll}
            aria-label={t('dashboard:tabs.refreshAllTooltip')}
            className={`${ICON_BUTTON_CLASS} disabled:opacity-50`}
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshingAll ? 'animate-spin text-teal-600' : ''}`} />
          </button>
        </Tooltip>

        <Tooltip content={t('dashboard:tabs.addProjectTooltip')} placement="bottom">
          <button
            type="button"
            onClick={onAddProject}
            aria-label={t('dashboard:tabs.addProjectTooltip')}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-600 dark:bg-teal-700 hover:bg-teal-700 dark:hover:bg-teal-800 rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('dashboard:tabs.addProject')}</span>
          </button>
        </Tooltip>

        <Tooltip content={t('dashboard:tabs.settingsTooltip')} placement="bottom">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={t('dashboard:tabs.settingsTooltip')}
            className={ICON_BUTTON_CLASS}
          >
            <Settings className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>
      <TabContextMenu target={contextTarget} onClose={() => setContextTarget(null)} />
    </header>
  );
}
