import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  Pin,
  PinOff,
  X,
  ArrowLeftToLine,
  ArrowRightToLine,
  CircleX,
  Trash2,
  RefreshCw,
  Copy,
  FolderOpen,
  Code2,
  Terminal,
} from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { tauriApi } from '../../lib/tauri';
import { copyText } from '../../lib/clipboard';

export interface TabContextTarget {
  tabId: string;
  x: number;
  y: number;
}

interface TabContextMenuProps {
  target: TabContextTarget | null;
  onClose: () => void;
}

export function TabContextMenu({ target, onClose }: TabContextMenuProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const {
    tabs,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeTabsToLeft,
    closeUnpinnedTabs,
    togglePinTab,
    refreshSingleProject,
  } = useWorkspaceStore(
    useShallow((s) => ({
      tabs: s.tabs,
      closeTab: s.closeTab,
      closeOtherTabs: s.closeOtherTabs,
      closeTabsToRight: s.closeTabsToRight,
      closeTabsToLeft: s.closeTabsToLeft,
      closeUnpinnedTabs: s.closeUnpinnedTabs,
      togglePinTab: s.togglePinTab,
      refreshSingleProject: s.refreshSingleProject,
    }))
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  const tabIndex = target ? tabs.findIndex((item) => item.id === target.tabId) : -1;
  const tab = tabIndex >= 0 ? tabs[tabIndex] : null;

  useLayoutEffect(() => {
    if (!target || !tab || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    setPosition({
      left: Math.min(Math.max(margin, target.x), maxLeft),
      top: Math.min(Math.max(margin, target.y), maxTop),
    });
  }, [target, tab]);

  useEffect(() => {
    if (!target || !tab) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [target, tab, onClose]);

  if (!target || !tab) return null;

  const isHome = tab.type === 'home';
  const isPinned = Boolean(tab.pinned);
  const hasPinnedTabs = tabs.some((item) => item.type === 'repo' && item.pinned);
  const isClosableRepo = (item: (typeof tabs)[number]) => item.type === 'repo' && !item.pinned;

  const closableLeftCount = tabs.slice(0, tabIndex).filter(isClosableRepo).length;
  const closableRightCount = tabs.slice(tabIndex + 1).filter(isClosableRepo).length;
  const closableOtherCount = tabs.filter((item) => item.id !== tab.id && isClosableRepo(item)).length;
  const closableAllCount = tabs.filter(isClosableRepo).length;

  const repoPath = tab.repoPath;
  const projectId = tab.projectId;

  const copyRepoPath = async (path: string) => {
    try {
      await copyText(path);
      toast.success(t('dashboard:toast.pathCopied'));
    } catch {
      toast.error(t('common:actions.copyFailed'));
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      className="fixed z-50 min-w-52 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
    >
      {!isHome && (
        <>
          <TabMenuItem
            icon={
              isPinned ? (
                <PinOff className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Pin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              )
            }
            label={isPinned ? t('dashboard:tabs.menu.unpin') : t('dashboard:tabs.menu.pin')}
            onClick={() => {
              onClose();
              togglePinTab(tab.id);
            }}
          />
          <TabMenuSeparator />
        </>
      )}

      <TabMenuItem
        icon={<X className="w-3.5 h-3.5 text-gray-500" />}
        label={t('dashboard:tabs.menu.close')}
        disabled={isHome}
        onClick={() => {
          onClose();
          closeTab(tab.id);
        }}
      />
      <TabMenuItem
        icon={<ArrowLeftToLine className="w-3.5 h-3.5 text-gray-500" />}
        label={t('dashboard:tabs.menu.closeLeft')}
        disabled={closableLeftCount === 0}
        onClick={() => {
          onClose();
          closeTabsToLeft(tab.id);
        }}
      />
      <TabMenuItem
        icon={<ArrowRightToLine className="w-3.5 h-3.5 text-gray-500" />}
        label={t('dashboard:tabs.menu.closeRight')}
        disabled={closableRightCount === 0}
        onClick={() => {
          onClose();
          closeTabsToRight(tab.id);
        }}
      />
      <TabMenuItem
        icon={<CircleX className="w-3.5 h-3.5 text-gray-500" />}
        label={t('dashboard:tabs.menu.closeOthers')}
        disabled={closableOtherCount === 0}
        onClick={() => {
          onClose();
          closeOtherTabs(tab.id);
        }}
      />
      <TabMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
        label={
          hasPinnedTabs
            ? t('dashboard:tabs.menu.closeUnpinned')
            : t('dashboard:tabs.menu.closeAll')
        }
        disabled={closableAllCount === 0}
        onClick={() => {
          onClose();
          closeUnpinnedTabs();
        }}
      />

      {!isHome && repoPath && (
        <>
          <TabMenuSeparator />
          {projectId && (
            <TabMenuItem
              icon={<RefreshCw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
              label={t('dashboard:tabs.menu.refresh')}
              onClick={() => {
                onClose();
                void refreshSingleProject(projectId);
              }}
            />
          )}
          <TabMenuItem
            icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
            label={t('dashboard:tabs.menu.copyPath')}
            onClick={() => {
              onClose();
              void copyRepoPath(repoPath);
            }}
          />
          <TabMenuItem
            icon={<FolderOpen className="w-3.5 h-3.5 text-gray-500" />}
            label={t('dashboard:tabs.menu.openFinder')}
            onClick={() => {
              onClose();
              void tauriApi.openInFinder(repoPath).catch((err) => {
                toast.error(t('dashboard:toast.folderOpenFailed', { error: String(err) }));
              });
            }}
          />
          <TabMenuItem
            icon={<Code2 className="w-3.5 h-3.5 text-blue-500" />}
            label={t('dashboard:tabs.menu.openEditor')}
            onClick={() => {
              onClose();
              void tauriApi.openInEditor(repoPath).catch((err) => {
                toast.error(t('dashboard:toast.editorFailed', { error: String(err) }));
              });
            }}
          />
          <TabMenuItem
            icon={<Terminal className="w-3.5 h-3.5 text-gray-500" />}
            label={t('dashboard:tabs.menu.openTerminal')}
            onClick={() => {
              onClose();
              void tauriApi.openInTerminal(repoPath).catch((err) => {
                toast.error(t('dashboard:toast.terminalFailed', { error: String(err) }));
              });
            }}
          />
        </>
      )}
    </div>,
    document.body
  );
}

function TabMenuItem({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
        disabled
          ? 'opacity-40 cursor-not-allowed text-gray-400 dark:text-gray-500'
          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
    </button>
  );
}

function TabMenuSeparator() {
  return <div className="my-1 border-t border-gray-100 dark:border-gray-800" />;
}
