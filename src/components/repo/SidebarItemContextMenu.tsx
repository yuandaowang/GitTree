import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import toast from 'react-hot-toast';
import {
  GitCommit,
  RefreshCw,
  Upload,
  Trash2,
  Globe,
  Copy,
  Check,
  ArrowUpRight,
  Eye,
  ChevronRight,
} from 'lucide-react';
import type { StashInfo, TagInfo } from '../../types';
import { useRepoStore } from '../../stores/useRepoStore';
import { useRepoTransferring } from '../../stores/useTransferStore';
import { confirmDialog } from '../../stores/useConfirmStore';

export type SidebarItemContextTarget =
  | { kind: 'remote'; name: string; trusted: boolean; x: number; y: number }
  | { kind: 'tag'; tag: TagInfo; x: number; y: number }
  | { kind: 'stash'; stash: StashInfo; x: number; y: number };

interface SidebarItemContextMenuProps {
  target: SidebarItemContextTarget | null;
  onClose: () => void;
}

export function SidebarItemContextMenu({ target, onClose }: SidebarItemContextMenuProps) {
  const { t } = useTranslation(['repo', 'common']);
  const {
    remotes,
    pushTag,
    deleteTag,
    deleteRemoteTag,
    applyStash,
    popStash,
    dropStash,
    setViewMode,
    setSelectedCommitId,
    openStashModal,
    executingCmd: executingLocal,
    currentRepoPath,
  } = useRepoStore(
    useShallow((s) => ({
      remotes: s.remotes,
      pushTag: s.pushTag,
      deleteTag: s.deleteTag,
      deleteRemoteTag: s.deleteRemoteTag,
      applyStash: s.applyStash,
      popStash: s.popStash,
      dropStash: s.dropStash,
      setViewMode: s.setViewMode,
      setSelectedCommitId: s.setSelectedCommitId,
      openStashModal: s.openStashModal,
      executingCmd: s.executingCmd,
      currentRepoPath: s.currentRepoPath,
    }))
  );
  const transferring = useRepoTransferring(currentRepoPath);
  const executingCmd = executingLocal || transferring;

  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [openSubmenu, setOpenSubmenu] = useState<'pushTag' | 'deleteRemoteTag' | null>(null);

  useLayoutEffect(() => {
    if (!target || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    setPosition({
      left: Math.min(Math.max(margin, target.x), maxLeft),
      top: Math.min(Math.max(margin, target.y), maxTop),
    });
    setOpenSubmenu(null);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [target, onClose]);

  if (!target) return null;

  const primaryRemote =
    remotes.find((r) => r.name === 'origin')?.name ?? remotes[0]?.name ?? 'origin';
  const submenuOpenLeft =
    typeof window !== 'undefined' && position.left + 440 > window.innerWidth;
  const submenuAnchorClass = submenuOpenLeft ? 'right-full mr-1' : 'left-full ml-1';

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('repo:toast.copiedPath'));
    } catch (e: unknown) {
      toast.error(t('repo:toast.copyPathFailed', { error: String(e) }));
    }
  };

  if (target.kind === 'remote') {
    return createPortal(
      <div
        ref={menuRef}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
        style={{ left: position.left, top: position.top }}
        className="fixed z-50 min-w-44 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl text-xs"
      >
        <MenuItem
          icon={<RefreshCw className="w-3.5 h-3.5 text-teal-600" />}
          label={t('repo:sidebar.fetchRemote', { name: target.name })}
          disabled={!target.trusted || executingCmd}
          onClick={() => {
            onClose();
            void useRepoStore.getState().doFetch(target.name);
          }}
        />
      </div>,
      document.body
    );
  }

  if (target.kind === 'tag') {
    const { tag } = target;
    const handleConfirmPushTag = (remoteName: string) => {
      onClose();
      void confirmDialog({
        title: t('repo:dialogs.tag.push'),
        message: t('repo:sidebar.tagMenu.confirmPushTag', {
          name: tag.name,
          remote: remoteName,
        }),
      }).then((ok) => {
        if (ok) void pushTag(tag.name, remoteName);
      });
    };

    const handleConfirmDeleteRemoteTag = (remoteName: string) => {
      onClose();
      void confirmDialog({
        title: t('repo:dialogs.tag.deleteRemoteTooltip'),
        message: t('repo:sidebar.tagMenu.confirmDeleteRemote', {
          name: tag.name,
          remote: remoteName,
        }),
        danger: true,
      }).then((ok) => {
        if (ok) void deleteRemoteTag(tag.name, remoteName);
      });
    };

    return createPortal(
      <div
        ref={menuRef}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
        style={{ left: `${position.left}px`, top: `${position.top}px` }}
        className="fixed z-50 min-w-56 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
      >
        <MenuItem
          icon={<GitCommit className="w-3.5 h-3.5 text-gray-500" />}
          label={t('repo:sidebar.tagMenu.locateCommit')}
          onClick={() => {
            onClose();
            setViewMode('history');
            void setSelectedCommitId(tag.commitId);
          }}
        />

        <MenuSeparator />

        {remotes.length > 1 ? (
          <div
            className="relative"
            onMouseEnter={() => setOpenSubmenu('pushTag')}
            onMouseLeave={() => setOpenSubmenu(null)}
          >
            <SubmenuTrigger
              icon={<Upload className="w-3.5 h-3.5 text-teal-600" />}
              label={t('repo:sidebar.tagMenu.pushTag', { name: tag.name })}
              onClick={() => setOpenSubmenu((s) => (s === 'pushTag' ? null : 'pushTag'))}
            />
            {openSubmenu === 'pushTag' && (
              <div
                className={`absolute top-0 ${submenuAnchorClass} min-w-44 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
              >
                {remotes.map((r) => (
                  <MenuItem
                    key={r.name}
                    icon={<Globe className="w-3.5 h-3.5 text-teal-500" />}
                    label={t('repo:sidebar.tagMenu.pushTagToRemote', { remote: r.name })}
                    disabled={executingCmd}
                    onClick={() => handleConfirmPushTag(r.name)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <MenuItem
            icon={<Upload className="w-3.5 h-3.5 text-teal-600" />}
            label={t('repo:sidebar.tagMenu.pushTag', { name: tag.name })}
            disabled={executingCmd}
            onClick={() => handleConfirmPushTag(primaryRemote)}
          />
        )}

        <MenuItem
          icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
          label={t('repo:sidebar.tagMenu.deleteLocal', { name: tag.name })}
          danger
          disabled={executingCmd}
          onClick={() => {
            onClose();
            void confirmDialog({
              title: t('repo:dialogs.tag.deleteLocalTooltip'),
              message: t('repo:sidebar.tagMenu.confirmDeleteLocal', { name: tag.name }),
              danger: true,
            }).then((ok) => {
              if (ok) void deleteTag(tag.name);
            });
          }}
        />

        {remotes.length > 1 ? (
          <div
            className="relative"
            onMouseEnter={() => setOpenSubmenu('deleteRemoteTag')}
            onMouseLeave={() => setOpenSubmenu(null)}
          >
            <SubmenuTrigger
              icon={<Globe className="w-3.5 h-3.5 text-rose-500" />}
              label={t('repo:sidebar.tagMenu.deleteRemote', { name: tag.name })}
              danger
              onClick={() =>
                setOpenSubmenu((s) => (s === 'deleteRemoteTag' ? null : 'deleteRemoteTag'))
              }
            />
            {openSubmenu === 'deleteRemoteTag' && (
              <div
                className={`absolute top-0 ${submenuAnchorClass} min-w-44 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-xl z-50`}
              >
                {remotes.map((r) => (
                  <MenuItem
                    key={r.name}
                    icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
                    label={r.name}
                    danger
                    disabled={executingCmd}
                    onClick={() => handleConfirmDeleteRemoteTag(r.name)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <MenuItem
            icon={<Globe className="w-3.5 h-3.5 text-rose-500" />}
            label={t('repo:sidebar.tagMenu.deleteRemote', { name: tag.name })}
            danger
            disabled={executingCmd}
            onClick={() => handleConfirmDeleteRemoteTag(primaryRemote)}
          />
        )}

        <MenuSeparator />

        <MenuItem
          icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
          label={t('repo:sidebar.tagMenu.copyName')}
          onClick={() => {
            onClose();
            void copyText(tag.name);
          }}
        />
      </div>,
      document.body
    );
  }

  const { stash } = target;
  const stashLabel = stash.message || `stash@{${stash.index}}`;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      className="fixed z-50 min-w-56 py-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl text-xs select-none"
    >
      <MenuItem
        icon={<Check className="w-3.5 h-3.5 text-emerald-600" />}
        label={t('repo:sidebar.stashMenu.apply')}
        disabled={executingCmd}
        onClick={() => {
          onClose();
          void applyStash(stash.index);
        }}
      />
      <MenuItem
        icon={<ArrowUpRight className="w-3.5 h-3.5 text-blue-600" />}
        label={t('repo:sidebar.stashMenu.pop')}
        disabled={executingCmd}
        onClick={() => {
          onClose();
          void popStash(stash.index);
        }}
      />
      <MenuItem
        icon={<Eye className="w-3.5 h-3.5 text-teal-600" />}
        label={t('repo:sidebar.stashMenu.previewDiff')}
        onClick={() => {
          onClose();
          openStashModal(stash.index);
        }}
      />

      <MenuSeparator />

      <MenuItem
        icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
        label={t('repo:sidebar.stashMenu.drop', { index: stash.index })}
        danger
        disabled={executingCmd}
        onClick={() => {
          onClose();
          void confirmDialog({
            title: t('repo:dialogs.stash.dropTooltip'),
            message: t('repo:sidebar.stashMenu.confirmDrop', {
              index: stash.index,
              message: stashLabel,
            }),
            danger: true,
          }).then((ok) => {
            if (ok) void dropStash(stash.index);
          });
        }}
      />

      <MenuSeparator />

      <MenuItem
        icon={<Copy className="w-3.5 h-3.5 text-gray-500" />}
        label={t('repo:sidebar.stashMenu.copyMessage')}
        onClick={() => {
          onClose();
          void copyText(stashLabel);
        }}
      />
    </div>,
    document.body
  );
}

function MenuItem({
  icon,
  label,
  disabled,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  danger?: boolean;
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
          ? 'opacity-40 cursor-not-allowed text-gray-400'
          : danger
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
    </button>
  );
}

function SubmenuTrigger({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
        danger
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
      <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
    </button>
  );
}

function MenuSeparator() {
  return <div className="my-1 border-t border-gray-100 dark:border-gray-800" />;
}
