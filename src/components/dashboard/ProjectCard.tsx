import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { Project } from '../../types';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmProjectRemoval } from '../../lib/projectRemoval';
import { Tooltip } from '../common/Tooltip';
import { labelCatalog, labelColorClass } from '../../lib/labels';
import { canUseGit, resolveProjectStatusStyle } from '../../lib/projectStatus';
import { formatRelativeTime } from '../../lib/format';
import { resolveProjectRemote } from '../../lib/gitRemote';
import { tauriApi } from '../../lib/tauri';
import {
  snapshotCardRects,
  updateFloatingDragPosition,
} from '../../lib/cardDragFlip';
import { RepoSparkline } from './RepoSparkline';
import { ProjectSubmoduleRows } from './ProjectSubmoduleRows';
import toast from 'react-hot-toast';
import {
  Star,
  RefreshCw,
  Terminal,
  Trash2,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  FileDiff,
  AlertCircle,
  Plus,
  X,
  Folder,
  MoreHorizontal,
  FolderOpen,
  Archive,
  Copy,
  Clock,
  Code2,
  GitFork,
  GitCommit,
  GitBranch,
  Tag,
  UserCheck,
  Download,
  Upload,
  Pencil,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

interface ProjectCardProps {
  project: Project;
  isFloatingClone?: boolean;
  isLastCard?: boolean;
}

export const ProjectCard = React.memo(function ProjectCard({
  project,
  isFloatingClone = false,
  isLastCard = false,
}: ProjectCardProps) {
  const { t } = useTranslation(['dashboard', 'common', 'repo']);
  const {
    density,
    defaultPullRebase,
    openRepoTab,
    openWorktreeTab,
    toggleSelectProject,
    toggleFavorite,
    toggleArchive,
    deleteProject,
    refreshSingleProject,
    setProjectLabels,
    setProjectDescription,
    beginCardDrag,
    previewReorderCards,
    commitCardDrag,
    cancelCardDrag,
  } = useWorkspaceStore(
    useShallow((s) => ({
      density: s.density,
      defaultPullRebase: s.settings.defaultPullRebase,
      openRepoTab: s.openRepoTab,
      openWorktreeTab: s.openWorktreeTab,
      toggleSelectProject: s.toggleSelectProject,
      toggleFavorite: s.toggleFavorite,
      toggleArchive: s.toggleArchive,
      deleteProject: s.deleteProject,
      refreshSingleProject: s.refreshSingleProject,
      setProjectLabels: s.setProjectLabels,
      setProjectDescription: s.setProjectDescription,
      beginCardDrag: s.beginCardDrag,
      previewReorderCards: s.previewReorderCards,
      commitCardDrag: s.commitCardDrag,
      cancelCardDrag: s.cancelCardDrag,
    }))
  );

  const isSelected = useWorkspaceStore((s) => s.selectedProjectIds.has(project.id));
  const isRemoving = useWorkspaceStore((s) => s.removingProjectIds.has(project.id));
  const sparkline = useWorkspaceStore((s) => s.sparklines[project.id]);
  const linkedWorktrees = useWorkspaceStore((s) => s.worktreesMap[project.id]);
  const isDragging = useWorkspaceStore(
    (s) => !isFloatingClone && s.draggingProjectId === project.id
  );

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [syncAction, setSyncAction] = useState<'pull' | 'push' | null>(null);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(project.description ?? '');
  const [isAddingLabel, setIsAddingLabel] = useState(false);
  const [newLabelInput, setNewLabelInput] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [worktreesExpanded, setWorktreesExpanded] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const isFavorite = project.favorite;
  const isError = project.projectStatus === 'error';
  const gitAvailable = canUseGit(project);
  const git = gitAvailable ? project.gitStatus : null;

  const currentBranch = git?.currentBranch || (git?.isRepo ? 'HEAD' : t('common:status.notConnected'));
  const ahead = git?.unpushedCommits ?? 0;
  const behind = git?.behindCommits ?? 0;
  const uncommitted = git?.uncommittedFiles ?? 0;
  const hasRemote = Boolean(git?.hasRemote && git?.upstream);

  const catalogSuggestions = useMemo(() => {
    if (!isAddingLabel) return [];
    const allProjects = useWorkspaceStore.getState().projects;
    return labelCatalog(allProjects)
      .map((c) => c.name)
      .filter(
        (name) =>
          !(project.labels || []).some(
            (existing) => existing.toLowerCase() === name.toLowerCase()
          ) &&
          (!newLabelInput.trim() ||
            name.toLowerCase().includes(newLabelInput.trim().toLowerCase()))
      )
      .slice(0, 6);
  }, [isAddingLabel, project.labels, newLabelInput]);

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsRefreshing(true);
    try {
      await refreshSingleProject(project.id);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    void toggleFavorite(project.id);
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await confirmProjectRemoval(project, deleteProject);
  };

  const handleOpenTerminal = (e: React.MouseEvent) => {
    e.stopPropagation();
    tauriApi.openInTerminal(project.localPath).catch((err) => {
      toast.error(t('dashboard:toast.terminalFailed', { error: String(err) }));
    });
  };

  const handleOpenEditorBtn = (e: React.MouseEvent) => {
    e.stopPropagation();
    tauriApi.openInEditor(project.localPath).catch((err) => {
      toast.error(t('dashboard:toast.editorFailed', { error: String(err) }));
    });
  };

  const handleQuickPull = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (syncAction) return;
    if (!project.trusted) {
      toast.error(t('repo:trust.blocked'));
      return;
    }
    setSyncAction('pull');
    try {
      const remote = await resolveProjectRemote(project, (path) => tauriApi.getRemotes(path));
      if (!remote) {
        toast.error(t('dashboard:toast.noRemote'));
        return;
      }
      const res = await tauriApi.gitPull(
        project.localPath,
        remote,
        undefined,
        defaultPullRebase
      );
      if (res.success) {
        toast.success(t('dashboard:toast.quickPullDone', { name: project.name }));
        await refreshSingleProject(project.id, true);
      } else {
        toast.error(t('dashboard:toast.quickPullFailed', { error: res.stderr || res.stdout }));
      }
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.quickPullFailed', { error: String(err) }));
    } finally {
      setSyncAction(null);
    }
  };

  const handleQuickPush = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (syncAction) return;
    if (!project.trusted) {
      toast.error(t('repo:trust.blocked'));
      return;
    }
    setSyncAction('push');
    try {
      const remote = await resolveProjectRemote(project, (path) => tauriApi.getRemotes(path));
      if (!remote) {
        toast.error(t('dashboard:toast.noRemote'));
        return;
      }
      const res = await tauriApi.gitPush(project.localPath, remote);
      if (res.success) {
        toast.success(t('dashboard:toast.quickPushDone', { name: project.name }));
        await refreshSingleProject(project.id, true);
      } else {
        toast.error(t('dashboard:toast.quickPushFailed', { error: res.stderr || res.stdout }));
      }
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.quickPushFailed', { error: String(err) }));
    } finally {
      setSyncAction(null);
    }
  };

  const saveInlineNote = () => {
    setIsEditingNote(false);
    const trimmed = noteDraft.trim();
    if (trimmed === (project.description ?? '').trim()) return;
    void setProjectDescription(project.id, trimmed || null);
  };

  const openLocalFolder = () => {
    tauriApi.openInFinder(project.localPath).catch((err) => {
      toast.error(t('dashboard:toast.folderOpenFailed', { error: String(err) }));
    });
  };

  const handleOpenFolder = (e: React.MouseEvent) => {
    e.stopPropagation();
    openLocalFolder();
  };

  const handleOpenRemote = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!project.remoteUrl) return;
    tauriApi.openExternalUrl(project.remoteUrl).catch((err) => {
      toast.error(t('dashboard:toast.remoteOpenFailed', { error: String(err) }));
    });
  };

  const handleRemoveLabel = (e: React.MouseEvent, labelToRemove: string) => {
    e.stopPropagation();
    const updated = (project.labels || []).filter((l) => l !== labelToRemove);
    void setProjectLabels(project.id, updated);
  };

  const commitNewLabel = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setIsAddingLabel(false);
      return;
    }
    const current = project.labels || [];
    if (current.some((l) => l.toLowerCase() === trimmed.toLowerCase())) {
      setIsAddingLabel(false);
      setNewLabelInput('');
      return;
    }
    void setProjectLabels(project.id, [...current, trimmed]);
    setIsAddingLabel(false);
    setNewLabelInput('');
  };

  const handleAddLabelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    commitNewLabel(newLabelInput);
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFloatingClone || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      target.closest('button, a, input, textarea, select, label, [data-no-drag="true"]')
    ) {
      return;
    }

    const cardEl = e.currentTarget;
    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    let latestX = e.clientX;
    let latestY = e.clientY;
    let dragActivated = false;
    let swapCooldownUntil = 0;
    let prevCursor = '';
    let prevUserSelect = '';
    const scrollEl = document.querySelector<HTMLElement>('[data-dashboard-scroll="true"]');
    const groupScopeEl =
      (cardEl.closest('[data-card-group="true"]') as HTMLElement | null) ?? scrollEl;

    const findCardUnderPoint = (x: number, y: number): string | null => {
      const elements = document.elementsFromPoint(x, y);
      for (const el of elements) {
        if ((el as HTMLElement).closest?.('[data-floating-clone="true"]')) {
          continue;
        }
        const card = (el as HTMLElement).closest?.('[data-project-id]') as HTMLElement | null;
        if (card && (!groupScopeEl || groupScopeEl.contains(card))) {
          const id = card.getAttribute('data-project-id');
          if (id) return id;
        }
      }

      // Fallback for trailing empty grid cells (e.g. incomplete last row) or below the last card:
      // allow dragging straight into empty space after the true last card to move it to the end.
      if (groupScopeEl) {
        const lastCard = groupScopeEl.querySelector<HTMLElement>(
          '[data-last-card="true"]:not([data-floating-clone="true"])'
        );
        if (lastCard) {
          const lastRect = lastCard.getBoundingClientRect();
          const isInTrailingCell = y >= lastRect.top - 10 && x > lastRect.right;
          const isBelowLastRow = y > lastRect.bottom - 4;
          if (isInTrailingCell || isBelowLastRow) {
            return lastCard.getAttribute('data-project-id');
          }
        }
      }

      return null;
    };

    const cleanupListeners = () => {
      window.clearTimeout(pressTimer);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (dragActivated) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
      }
      dragCleanupRef.current = null;
    };

    const handleMove = (ev: PointerEvent) => {
      latestX = ev.clientX;
      latestY = ev.clientY;

      if (!dragActivated) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
          cleanupListeners();
        }
        return;
      }

      updateFloatingDragPosition(ev.clientX, ev.clientY);

      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        if (ev.clientY < rect.top + 64) {
          scrollEl.scrollTop -= 12;
        } else if (ev.clientY > rect.bottom - 64) {
          scrollEl.scrollTop += 12;
        }
      }

      const now = Date.now();
      if (now < swapCooldownUntil) {
        return;
      }

      const overId = findCardUnderPoint(ev.clientX, ev.clientY);
      if (overId && overId !== project.id) {
        snapshotCardRects(scrollEl);
        previewReorderCards(project.id, overId);
        swapCooldownUntil = now + 210;
      }
    };

    const finishDrag = (cancelled: boolean) => {
      const wasActive = dragActivated;
      cleanupListeners();

      if (wasActive) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
        if (cancelled) {
          snapshotCardRects(scrollEl);
          cancelCardDrag();
        } else {
          void commitCardDrag();
        }
      }
    };

    const handleUp = () => finishDrag(false);
    const handleCancel = () => finishDrag(true);
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && dragActivated) {
        ev.preventDefault();
        finishDrag(true);
      }
    };

    const pressTimer = window.setTimeout(() => {
      const rect = cardEl.getBoundingClientRect();
      dragActivated = true;
      prevCursor = document.body.style.cursor;
      prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'grabbing';
      document.body.style.userSelect = 'none';
      beginCardDrag(project.id, {
        x: latestX,
        y: latestY,
        offsetX: latestX - rect.left,
        offsetY: latestY - rect.top,
        width: rect.width,
        height: rect.height,
        title: project.name,
      });
    }, 180);

    dragCleanupRef.current = () => {
      window.clearTimeout(pressTimer);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (dragActivated) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        cancelCardDrag();
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('keydown', handleKeyDown, true);
  };

  if (isRemoving) {
    return (
      <div
        role="status"
        className="flex flex-col justify-center gap-2 rounded-xl border border-gray-200 bg-white p-3.5 dark:border-gray-800 dark:bg-gray-900"
      >
        <h3 className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">{project.name}</h3>
        <span className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {t('dashboard:card.removing')}
        </span>
      </div>
    );
  }

  const statusStyle = resolveProjectStatusStyle(project);
  const statusTooltip = t(`dashboard:card.statusTooltip.${statusStyle.tone}`);
  const neutralOuterBorder =
    'border-t-gray-200 border-r-gray-200 border-b-gray-200 dark:border-t-gray-800 dark:border-r-gray-800 dark:border-b-gray-800';

  const borderHighlight = isFloatingClone
    ? `border-l-4 ${statusStyle.borderClass} border-t-teal-400 border-r-teal-400 border-b-teal-400 dark:border-t-teal-500 dark:border-r-teal-500 dark:border-b-teal-500`
    : isDragging
      ? 'border-dashed border-2 border-teal-500/70 bg-teal-50/40 dark:bg-teal-950/30 opacity-25'
      : isSelected
        ? `border-l-4 ${statusStyle.borderClass} border-t-teal-400 border-r-teal-400 border-b-teal-400 dark:border-t-teal-600 dark:border-r-teal-600 dark:border-b-teal-600 ring-2 ring-teal-500/35 bg-teal-50/20 dark:bg-teal-950/20`
        : `border-l-4 ${statusStyle.borderClass} ${neutralOuterBorder} hover:border-t-teal-400 hover:border-r-teal-400 hover:border-b-teal-400 dark:hover:border-t-teal-600 dark:hover:border-r-teal-600 dark:hover:border-b-teal-600`;

  return (
    <div
      data-project-id={isFloatingClone ? undefined : project.id}
      data-last-card={!isFloatingClone && isLastCard ? 'true' : undefined}
      onPointerDown={handleCardPointerDown}
      onDoubleClick={() => {
        if (!gitAvailable || isFloatingClone || suppressClickRef.current) return;
        dragCleanupRef.current?.();
        openRepoTab(project);
      }}
      className={`relative bg-white dark:bg-gray-900 rounded-xl border p-3.5 shadow-2xs hover:shadow-sm transition-[box-shadow,border-color,background-color,opacity] duration-150 select-none ${
        isFloatingClone ? 'cursor-grabbing' : gitAvailable ? 'cursor-pointer' : 'cursor-default'
      } flex flex-col justify-between gap-2.5 ${borderHighlight} ${project.archived ? 'opacity-65' : ''}`}
    >

      {/* Top Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <input
            type="checkbox"
            disabled={!gitAvailable}
            checked={isSelected}
            onChange={() => toggleSelectProject(project.id)}
            onClick={(e) => e.stopPropagation()}
            className="mt-1 w-3.5 h-3.5 rounded border-gray-300 text-teal-600 focus:ring-teal-500 cursor-pointer shrink-0"
          />

          {isError && (
            <span title={t('dashboard:card.repoErrorTooltip')}>
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            </span>
          )}

          <div className="min-w-0">
            <h3 className="font-bold text-sm text-gray-900 dark:text-gray-100 truncate flex items-center gap-1.5">
              <span>{project.name}</span>
              {project.archived && (
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300 font-semibold">
                  {t('common:status.archived')}
                </span>
              )}
              {gitAvailable && !project.trusted && (
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 font-semibold">
                  {t('dashboard:card.untrusted')}
                </span>
              )}
            </h3>

            <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate flex items-center gap-1 mt-0.5">
              {!gitAvailable ? (
                <span>{t(isError ? 'dashboard:card.repoErrorTooltip' : 'dashboard:card.notARepo')}</span>
              ) : project.remoteUrl ? (
                <button
                  type="button"
                  onClick={handleOpenRemote}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="truncate hover:text-teal-600 dark:hover:text-teal-400 flex items-center gap-0.5 text-left"
                  title={t('dashboard:card.openRemoteTooltip')}
                >
                  <span className="truncate">
                    {project.remoteUrl.replace(/^https?:\/\//, '').replace(/^git@/, '')}
                  </span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
                </button>
              ) : (
                <span className="font-medium text-gray-400">{t('common:status.localOnly')}</span>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons Top Right */}
        <div className="flex items-center gap-0.5 shrink-0 text-gray-400 relative" ref={menuRef}>
          <button
            type="button"
            onClick={handleToggleFavorite}
            className="p-1 hover:text-amber-500 transition-colors"
            title={
              isFavorite
                ? t('dashboard:card.unfavoriteTooltip')
                : t('dashboard:card.favoriteTooltip')
            }
          >
            <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="p-1 hover:text-teal-600 transition-colors"
            title={t('dashboard:card.refreshTooltip')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-teal-600' : ''}`} />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(!menuOpen);
            }}
            className="p-1 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
            title={t('dashboard:card.moreActionsTooltip')}
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => void handleDelete(e)}
            onDoubleClick={(e) => e.stopPropagation()}
            className="p-1 hover:text-rose-600 transition-colors"
            title={t('dashboard:card.removeTooltip')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-7 w-48 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1 z-30 text-xs text-gray-700 dark:text-gray-200"
            >
              <button
                type="button"
                hidden={!gitAvailable}
                onClick={() => {
                  setMenuOpen(false);
                  openRepoTab(project);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <Folder className="w-3.5 h-3.5 text-teal-600" />
                <span>{t('dashboard:card.menu.openWorkspace')}</span>
              </button>
              <button
                type="button"
                hidden={!gitAvailable}
                onClick={() => {
                  setMenuOpen(false);
                  void tauriApi.openInEditor(project.localPath).catch((err) => {
                    toast.error(t('dashboard:toast.editorFailed', { error: String(err) }));
                  });
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <Code2 className="w-3.5 h-3.5 text-blue-500" />
                <span>{t('dashboard:card.menu.openEditor')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openLocalFolder();
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <FolderOpen className="w-3.5 h-3.5 text-gray-400" />
                <span>{t('dashboard:card.menu.openFinder')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void navigator.clipboard?.writeText(project.localPath);
                  toast.success(t('dashboard:toast.pathCopied'));
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <Copy className="w-3.5 h-3.5 text-gray-400" />
                <span>{t('dashboard:card.menu.copyPath')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void toggleArchive(project.id);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <Archive className="w-3.5 h-3.5 text-amber-500" />
                <span>
                  {project.archived
                    ? t('dashboard:card.menu.unarchive')
                    : t('dashboard:card.menu.archive')}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Labels Row */}
      <div className="flex flex-wrap items-center gap-1.5 min-h-[22px] relative">
        {(project.labels || []).map((label) => (
          <span
            key={label}
            className={`group inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border font-medium ${labelColorClass(
              label
            )}`}
          >
            <span>{label}</span>
            <button
              type="button"
              onClick={(e) => handleRemoveLabel(e, label)}
              className="opacity-50 group-hover:opacity-100 hover:text-rose-600"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        ))}

        {isAddingLabel ? (
          <div className="relative inline-flex" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleAddLabelSubmit}>
              <input
                type="text"
                autoFocus
                value={newLabelInput}
                onChange={(e) => setNewLabelInput(e.target.value)}
                onBlur={() => setIsAddingLabel(false)}
                placeholder={t('dashboard:card.labelPlaceholder')}
                className="h-5 px-1.5 text-[11px] bg-white dark:bg-gray-800 border border-teal-500 rounded text-gray-900 dark:text-gray-100 outline-none w-24"
              />
            </form>
            {catalogSuggestions.length > 0 && (
              <div className="absolute left-0 top-6 w-36 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md shadow-lg py-1 z-30">
                {catalogSuggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNewLabel(sug);
                    }}
                    className="w-full px-2 py-1 text-left text-[11px] hover:bg-teal-50 dark:hover:bg-teal-950/60 flex items-center justify-between"
                  >
                    <span className="truncate">{sug}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsAddingLabel(true);
            }}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] text-gray-500 hover:text-teal-700 dark:hover:text-teal-300 rounded border border-dashed border-gray-300 dark:border-gray-700 hover:border-teal-500 transition-colors"
          >
            <Plus className="w-2.5 h-2.5" />
            <span>{t('dashboard:card.labelButton')}</span>
          </button>
        )}
      </div>

      {git?.hasSubmodules && <ProjectSubmoduleRows repoPath={project.localPath} />}

      {/* Detail Density Extra Metadata */}
      {gitAvailable && density === 'detail' && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="text-[11px] text-gray-500 dark:text-gray-400 space-y-1.5 bg-gray-50/70 dark:bg-gray-800/40 rounded-lg px-2.5 py-2 border border-gray-100 dark:border-gray-800/60"
        >
          {isEditingNote ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveInlineNote();
              }}
            >
              <input
                type="text"
                autoFocus
                maxLength={240}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={saveInlineNote}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setNoteDraft(project.description ?? '');
                    setIsEditingNote(false);
                  }
                }}
                placeholder={t('dashboard:card.notePlaceholder')}
                className="w-full h-6 px-2 text-[11px] rounded bg-white dark:bg-gray-900 border border-teal-500 text-gray-900 dark:text-gray-100 outline-none"
              />
            </form>
          ) : project.description ? (
            <div className="group/note flex items-start justify-between gap-1.5">
              <p className="line-clamp-2 text-gray-700 dark:text-gray-300 flex-1">
                {project.description}
              </p>
              <button
                type="button"
                onClick={() => {
                  setNoteDraft(project.description ?? '');
                  setIsEditingNote(true);
                }}
                className="opacity-0 group-hover/note:opacity-100 p-0.5 rounded text-gray-400 hover:text-teal-600 transition-opacity shrink-0"
                title={t('dashboard:card.editNoteTooltip')}
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
          ) : null}
          {(git?.lastCommitSummary || git?.lastCommitShortId) ? (
            <div
              className="flex items-center gap-1.5 min-w-0 text-[11px]"
              title={t('dashboard:card.latestCommitTooltip', {
                sha: git.lastCommitShortId || '',
                summary: git.lastCommitSummary || '',
                author: git.lastCommitAuthor || '—',
              })}
            >
              <GitCommit className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
              {git.lastCommitShortId && (
                <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-gray-200/80 dark:bg-gray-700/70 text-gray-700 dark:text-gray-200 shrink-0">
                  {git.lastCommitShortId}
                </span>
              )}
              <span className="truncate text-gray-700 dark:text-gray-200 font-medium flex-1">
                {git.lastCommitSummary}
              </span>
              {git.lastCommitAuthor && (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0 max-w-[84px] truncate">
                  {git.lastCommitAuthor}
                </span>
              )}
            </div>
          ) : git?.isRepo ? (
            <div className="flex items-center gap-1.5 text-[10px] text-gray-400 italic">
              <GitCommit className="w-3 h-3 shrink-0" />
              <span>{t('dashboard:card.noCommitsYet')}</span>
            </div>
          ) : null}

          {/* Ongoing Git Operation Banner (Rebase / Merge / Bisect / Cherry-pick) */}
          {git?.repoState && (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>
                {t(`dashboard:card.repoStates.${git.repoState}`, {
                  defaultValue: t('dashboard:card.repoStates.other', { state: git.repoState }),
                })}
              </span>
            </div>
          )}

          {/* Working Tree Breakdown & File Preview */}
          {uncommitted > 0 && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                {(git?.conflictedFiles ?? 0) > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">
                    {t('dashboard:card.breakdown.conflicted', { count: git?.conflictedFiles ?? 0 })}
                  </span>
                )}
                {(git?.stagedFiles ?? 0) > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                    {t('dashboard:card.breakdown.staged', { count: git?.stagedFiles ?? 0 })}
                  </span>
                )}
                {(git?.modifiedFiles ?? 0) > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium">
                    {t('dashboard:card.breakdown.modified', { count: git?.modifiedFiles ?? 0 })}
                  </span>
                )}
                {(git?.untrackedFiles ?? 0) > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-medium">
                    {t('dashboard:card.breakdown.untracked', { count: git?.untrackedFiles ?? 0 })}
                  </span>
                )}
              </div>
              {git?.changedPreviewPaths && git.changedPreviewPaths.length > 0 && (
                <div
                  className="text-[10px] font-mono text-gray-500 dark:text-gray-400 truncate"
                  title={git.changedPreviewPaths.join(', ')}
                >
                  {git.changedPreviewPaths.join(', ')}
                  {uncommitted > git.changedPreviewPaths.length
                    ? ` +${uncommitted - git.changedPreviewPaths.length}`
                    : ''}
                </div>
              )}
            </div>
          )}

          {/* Repo Snapshot Counters: Branches, Stashes, Latest Tag & Local Identity Override */}
          {git?.isRepo &&
            ((git.localBranchCount ?? 0) > 0 ||
              (git.stashCount ?? 0) > 0 ||
              Boolean(git.latestTag) ||
              Boolean(git.localIdentityOverride)) && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {(git.localBranchCount ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-gray-200/60 dark:bg-gray-700/50 text-gray-600 dark:text-gray-300">
                    <GitBranch className="w-2.5 h-2.5 shrink-0" />
                    <span>{t('dashboard:card.profile.branches', { count: git.localBranchCount })}</span>
                  </span>
                )}
                {(git.stashCount ?? 0) > 0 && (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 font-medium"
                    title={t('dashboard:card.profile.stashTooltip', { count: git.stashCount })}
                  >
                    <Archive className="w-2.5 h-2.5 shrink-0" />
                    <span>{t('dashboard:card.profile.stashes', { count: git.stashCount })}</span>
                  </span>
                )}
                {git.latestTag && (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono max-w-[120px] truncate"
                    title={t('dashboard:card.profile.tagTooltip', { tag: git.latestTag })}
                  >
                    <Tag className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{git.latestTag}</span>
                  </span>
                )}
                {git.localIdentityOverride && (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium max-w-[175px] truncate"
                    title={t('dashboard:card.profile.identityTooltip', {
                      identity: git.localIdentityOverride,
                    })}
                  >
                    <UserCheck className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{git.localIdentityOverride}</span>
                  </span>
                )}
              </div>
            )}
          <div className="flex items-center justify-between gap-2 text-[10px] text-gray-400">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 shrink-0">
                <Clock className="w-3 h-3 shrink-0" />
                <span>{formatRelativeTime(project.lastActivity)}</span>
              </span>
              {git?.upstream && (
                <span
                  className="font-mono truncate text-gray-500 dark:text-gray-400"
                  title={t('dashboard:card.upstreamTooltip', { upstream: git.upstream })}
                >
                  → {git.upstream}
                </span>
              )}
              {!project.description && !isEditingNote && (
                <button
                  type="button"
                  onClick={() => {
                    setNoteDraft('');
                    setIsEditingNote(true);
                  }}
                  className="inline-flex items-center gap-0.5 text-gray-400 hover:text-teal-600 dark:hover:text-teal-400 transition-colors shrink-0"
                  title={t('dashboard:card.addNoteTooltip')}
                >
                  <Pencil className="w-2.5 h-2.5" />
                  <span>{t('dashboard:card.addNoteBtn')}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {git?.techStack && git.techStack.length > 0 && (
                <div className="hidden sm:flex items-center gap-1">
                  {git.techStack.slice(0, 2).map((tech) => (
                    <span
                      key={tech}
                      className="px-1 py-0.2 rounded bg-gray-200/70 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 font-mono text-[9px]"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              )}
              <RepoSparkline buckets={sparkline} />
              <span className="uppercase font-mono">{project.remoteHost}</span>
            </div>
          </div>
        </div>
      )}

      {/* Local Path */}
      <button
        type="button"
        onClick={handleOpenFolder}
        onDoubleClick={(e) => e.stopPropagation()}
        className="group/path w-fit max-w-full text-[11px] font-mono text-gray-500 dark:text-gray-400 hover:text-teal-600 dark:hover:text-teal-400 truncate flex items-center gap-1 text-left transition-colors cursor-pointer"
        title={`${t('dashboard:card.openFolderTooltip')} — ${project.localPath}`}
      >
        <Folder className="w-3 h-3 text-gray-400 group-hover/path:text-teal-600 dark:group-hover/path:text-teal-400 shrink-0 transition-colors" />
        <span className="truncate">{project.localPath}</span>
      </button>

      {/* Collapsible Linked Worktrees */}
      {gitAvailable && linkedWorktrees && linkedWorktrees.length > 0 && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="rounded-lg border border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/60 text-[11px]"
        >
          <button
            type="button"
            onClick={() => setWorktreesExpanded((prev) => !prev)}
            className="w-full px-2 py-1 flex items-center justify-between gap-2 text-left text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
            title={t('dashboard:card.worktreesToggleTooltip')}
          >
            <span className="inline-flex items-center gap-1.5 font-medium min-w-0">
              {worktreesExpanded ? (
                <ChevronDown className="w-3 h-3 text-gray-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3 h-3 text-gray-400 shrink-0" />
              )}
              <GitFork className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="truncate">
                {t('dashboard:card.worktreesCount', { count: linkedWorktrees.length })}
              </span>
            </span>
            {linkedWorktrees.some((w) => w.dirtyFiles > 0) && (
              <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono text-[10px] shrink-0">
                {t('dashboard:card.worktreesDirtyCount', {
                  count: linkedWorktrees.reduce((sum, w) => sum + w.dirtyFiles, 0),
                })}
              </span>
            )}
          </button>

          {worktreesExpanded && (
            <div className="px-2 pb-1.5 pt-0.5 space-y-1 max-h-36 overflow-y-auto border-t border-gray-200/60 dark:border-gray-800">
              {linkedWorktrees.map((wt) => (
                <div
                  key={wt.path}
                  className="flex items-center justify-between gap-1.5 py-0.5 px-1 rounded hover:bg-white dark:hover:bg-gray-800/80 group/wt"
                >
                  <button
                    type="button"
                    disabled={wt.isPrunable}
                    onClick={() => openWorktreeTab(project, wt)}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left disabled:opacity-50"
                    title={`${wt.path}\n${t('dashboard:card.worktreeOpenTabTooltip')}`}
                  >
                    <span className="font-mono font-semibold text-gray-800 dark:text-gray-200 truncate">
                      {wt.branch || wt.headShortId || wt.name}
                    </span>
                    {wt.isPrunable ? (
                      <span className="px-1 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[9px] font-medium shrink-0">
                        {t('dashboard:card.worktreeMissing')}
                      </span>
                    ) : wt.dirtyFiles > 0 ? (
                      <span className="px-1 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono text-[9px] shrink-0">
                        ~{wt.dirtyFiles}
                      </span>
                    ) : null}
                  </button>
                  {!wt.isPrunable && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          void tauriApi.openInEditor(wt.path).catch((err) => {
                            toast.error(t('dashboard:toast.editorFailed', { error: String(err) }));
                          });
                        }}
                        className="p-0.5 rounded text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                        title={t('dashboard:card.menu.openEditor')}
                      >
                        <Code2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void tauriApi.openInTerminal(wt.path).catch((err) => {
                            toast.error(t('dashboard:toast.terminalFailed', { error: String(err) }));
                          });
                        }}
                        className="p-0.5 rounded text-gray-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
                        title={t('dashboard:card.openTerminalTooltip')}
                      >
                        <Terminal className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bottom Compact Git Status Row */}
      {gitAvailable && <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800/80 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <Tooltip content={statusTooltip}>
            <span className="inline-flex items-center gap-1.5 min-w-0 px-1 py-0.5 -ml-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800/70 transition-colors">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${statusStyle.dotClass}`}
                aria-hidden="true"
              />
              <span className="font-mono font-bold text-gray-900 dark:text-gray-100 truncate text-[11px] max-w-[140px]">
                {currentBranch}
              </span>
            </span>
          </Tooltip>

          {hasRemote ? (
            <div className="flex items-center gap-0.5 text-gray-500 dark:text-gray-400 text-[11px]">
              <Tooltip content={t('dashboard:card.aheadTooltip', { count: ahead })}>
                <span
                  className={`inline-flex items-center gap-0.5 font-mono px-1.5 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800/70 transition-colors ${ahead > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : ''
                    }`}
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>{ahead}</span>
                </span>
              </Tooltip>

              <Tooltip content={t('dashboard:card.behindTooltip', { count: behind })}>
                <span
                  className={`inline-flex items-center gap-0.5 font-mono px-1.5 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800/70 transition-colors ${behind > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : ''
                    }`}
                >
                  <ArrowDown className="w-3 h-3" />
                  <span>{behind}</span>
                </span>
              </Tooltip>
            </div>
          ) : (
            <span className="text-[10px] text-gray-400 font-medium px-1">
              {t('common:status.notConnected')}
            </span>
          )}

          <Tooltip content={t('dashboard:card.uncommittedTooltip', { count: uncommitted })}>
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] font-mono px-1.5 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800/70 transition-colors ${uncommitted > 0
                ? 'text-rose-600 dark:text-rose-400 font-bold'
                : 'text-gray-500 dark:text-gray-400'
                }`}
            >
              <FileDiff className="w-3 h-3" />
              <span>{uncommitted}</span>
            </span>
          </Tooltip>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {density === 'detail' && hasRemote && behind > 0 && (
            <Tooltip content={t('dashboard:card.quickPullTooltip')}>
              <button
                type="button"
                disabled={syncAction !== null}
                onClick={(e) => void handleQuickPull(e)}
                onDoubleClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 text-[10px] font-semibold disabled:opacity-50 transition-colors"
              >
                <Download className={`w-3 h-3 ${syncAction === 'pull' ? 'animate-pulse' : ''}`} />
                <span>{t('dashboard:card.quickPullBtn')}</span>
              </button>
            </Tooltip>
          )}

          {density === 'detail' && hasRemote && behind === 0 && ahead > 0 && uncommitted === 0 && (
            <Tooltip content={t('dashboard:card.quickPushTooltip')}>
              <button
                type="button"
                disabled={syncAction !== null}
                onClick={(e) => void handleQuickPush(e)}
                onDoubleClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 hover:bg-teal-500/25 text-[10px] font-semibold disabled:opacity-50 transition-colors"
              >
                <Upload className={`w-3 h-3 ${syncAction === 'push' ? 'animate-pulse' : ''}`} />
                <span>{t('dashboard:card.quickPushBtn')}</span>
              </button>
            </Tooltip>
          )}

          {density === 'detail' && (
            <Tooltip content={t('dashboard:card.menu.openEditor')}>
              <button
                type="button"
                onClick={handleOpenEditorBtn}
                onDoubleClick={(e) => e.stopPropagation()}
                className="p-1 rounded text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                aria-label={t('dashboard:card.menu.openEditor')}
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}

          <Tooltip content={t('dashboard:card.openTerminalTooltip')}>
            <button
              type="button"
              onClick={handleOpenTerminal}
              onDoubleClick={(e) => e.stopPropagation()}
              className="p-1 rounded text-gray-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
              aria-label={t('dashboard:card.openTerminalTooltip')}
            >
              <Terminal className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>}
    </div>
  );
});
