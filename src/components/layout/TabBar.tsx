import React from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { resolveLocale } from '../../i18n';
import { Tooltip } from '../common/Tooltip';
import {
  X,
  Plus,
  RefreshCw,
  Sun,
  Moon,
  GitBranch,
  Settings,
  Languages,
  Command,
} from 'lucide-react';

interface TabBarProps {
  onAddProject: () => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
}

const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

export function TabBar({ onAddProject, onOpenSettings, onOpenCommandPalette }: TabBarProps) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const {
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    projects,
    refreshAllProjects,
    isRefreshingAll,
    isDark,
    toggleTheme,
    toggleLanguage,
    settings,
  } = useWorkspaceStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      closeTab: s.closeTab,
      projects: s.projects,
      refreshAllProjects: s.refreshAllProjects,
      isRefreshingAll: s.isRefreshingAll,
      isDark: s.isDark,
      toggleTheme: s.toggleTheme,
      toggleLanguage: s.toggleLanguage,
      settings: s.settings,
    }))
  );

  const handleAuxClick = (e: React.MouseEvent, tabId: string) => {
    if (e.button === 1 && tabId !== 'home') {
      e.preventDefault();
      closeTab(tabId);
    }
  };

  const activeLocale = resolveLocale(settings.language ?? i18n.language);

  return (
    <header className="h-11 border-b border-gray-200 dark:border-gray-800 bg-gray-100/80 dark:bg-gray-950 flex items-center justify-between px-2 select-none z-20">
      {/* Left Tabs Area */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-[70%] h-full pt-1.5">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const project = tab.projectId
            ? projects.find((p) => p.id === tab.projectId)
            : null;

          const hasDirty = (project?.gitStatus?.uncommittedFiles ?? 0) > 0;
          const hasAhead = (project?.gitStatus?.unpushedCommits ?? 0) > 0;

          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              onAuxClick={(e) => handleAuxClick(e, tab.id)}
              className={`group flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs font-medium cursor-pointer transition-colors border-t border-x ${
                isActive
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 border-gray-200 dark:border-gray-800 shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border-transparent hover:bg-gray-200/60 dark:hover:bg-gray-900/40'
              }`}
              title={
                tab.type === 'home'
                  ? t('dashboard:tabs.homeTooltip')
                  : `${tab.title} (${tab.repoPath})`
              }
            >
              {tab.type === 'home' ? (
                <>
                  <img src="/logo.png" alt="GitTree" className="w-4 h-4 rounded-sm shrink-0" />
                  <span>{t('dashboard:tabs.projects')}</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono">
                    {projects.length}
                  </span>
                </>
              ) : (
                <>
                  <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span className="max-w-[120px] truncate">{tab.title}</span>
                  {project?.projectStatus === 'error' ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-rose-500"
                      title={t('dashboard:tabs.repoErrorTooltip')}
                    />
                  ) : hasDirty || hasAhead ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-amber-500"
                      title={t('dashboard:tabs.repoPendingTooltip')}
                    />
                  ) : (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-emerald-500/70"
                      title={t('common:status.clean')}
                    />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    className="p-0.5 rounded-md hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 opacity-60 group-hover:opacity-100 transition-opacity"
                    title={t('dashboard:tabs.closeTabTooltip')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Right Quick Controls */}
      <div className="flex items-center gap-1.5">
        <Tooltip content={t('common:commandPalette.triggerTooltip', { mod: MOD })} placement="bottom">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label={t('common:commandPalette.triggerTooltip', { mod: MOD })}
            className="px-2 py-1 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-white/70 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 hover:border-teal-400 transition-colors flex items-center gap-1 text-[11px] font-medium"
          >
            <Command className="w-3 h-3 text-teal-600 dark:text-teal-400" />
            <span className="hidden sm:inline">{t('common:commandPalette.trigger')}</span>
            <kbd className="text-[10px] font-mono text-gray-400">{MOD}K</kbd>
          </button>
        </Tooltip>

        <Tooltip content={t('common:language.switchTooltip')} placement="bottom">
          <button
            type="button"
            onClick={toggleLanguage}
            aria-label={t('common:language.switchTooltip')}
            className="px-2 py-1 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors flex items-center gap-1 text-[11px] font-semibold"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{activeLocale === 'zh-CN' ? '中' : 'EN'}</span>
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
            className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors"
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
            className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshingAll ? 'animate-spin text-teal-600' : ''}`} />
          </button>
        </Tooltip>

        <Tooltip content={t('dashboard:tabs.addProjectTooltip')} placement="bottom">
          <button
            type="button"
            onClick={onAddProject}
            aria-label={t('dashboard:tabs.addProjectTooltip')}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-600 dark:bg-teal-700 hover:bg-teal-700 dark:hover:bg-teal-800 rounded-md shadow-xs transition-colors"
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
            className="p-1.5 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>
    </header>
  );
}
