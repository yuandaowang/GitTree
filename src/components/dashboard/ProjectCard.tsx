import React, { useState } from 'react';
import type { Project } from '../../types';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { labelColorClass } from '../../lib/labels';
import { tauriApi } from '../../lib/tauri';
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
} from 'lucide-react';

interface ProjectCardProps {
  project: Project;
}

export function ProjectCard({ project }: ProjectCardProps) {
  const {
    openRepoTab,
    selectedProjectIds,
    toggleSelectProject,
    toggleFavorite,
    deleteProject,
    refreshSingleProject,
    setProjectLabels,
  } = useWorkspaceStore();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAddingLabel, setIsAddingLabel] = useState(false);
  const [newLabelInput, setNewLabelInput] = useState('');

  const isSelected = selectedProjectIds.has(project.id);
  const isFavorite = project.favorite;
  const isError = project.projectStatus === 'error';
  const git = project.gitStatus;

  const currentBranch = git?.currentBranch || (git?.isRepo ? 'HEAD' : '未连接');
  const ahead = git?.unpushedCommits ?? 0;
  const behind = git?.behindCommits ?? 0;
  const uncommitted = git?.uncommittedFiles ?? 0;
  const hasRemote = git?.hasRemote && git?.upstream;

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

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm(`Remove repository "${project.name}" from GitTree? (Local files will NOT be deleted)`)) {
      void deleteProject(project.id);
    }
  };

  const handleOpenTerminal = (e: React.MouseEvent) => {
    e.stopPropagation();
    tauriApi.openInTerminal(project.localPath).catch((err) => {
      toast.error(`Could not open terminal: ${err}`);
    });
  };

  const handleRemoveLabel = (e: React.MouseEvent, labelToRemove: string) => {
    e.stopPropagation();
    const updated = (project.labels || []).filter((l) => l !== labelToRemove);
    void setProjectLabels(project.id, updated);
  };

  const handleAddLabelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmed = newLabelInput.trim();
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

  // Border styling: error shows a red bar on the left (matching the ProtoX card in BitGit screenshot)
  const borderHighlight = isError
    ? 'border-l-4 border-l-rose-500 border-gray-200 dark:border-gray-800'
    : isSelected
    ? 'border-l-4 border-l-teal-600 border-teal-300 dark:border-teal-700'
    : 'border-gray-200 dark:border-gray-800 hover:border-teal-400 dark:hover:border-teal-600';

  return (
    <div
      onDoubleClick={() => openRepoTab(project)}
      className={`bg-white dark:bg-gray-900 rounded-xl border p-3.5 shadow-2xs hover:shadow-sm transition-all select-none cursor-pointer flex flex-col justify-between gap-2.5 ${borderHighlight}`}
    >
      {/* Top Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {/* Checkbox */}
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelectProject(project.id)}
            onClick={(e) => e.stopPropagation()}
            className="mt-1 w-3.5 h-3.5 rounded border-gray-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
          />

          {/* Status Indicator Icon (if warning/error) */}
          {isError && (
            <span title="Error checking repository">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            </span>
          )}

          <div className="min-w-0">
            {/* Project Name */}
            <h3 className="font-bold text-sm text-gray-900 dark:text-gray-100 truncate flex items-center gap-1.5">
              <span>{project.name}</span>
            </h3>

            {/* Remote URL / Local Only */}
            <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate flex items-center gap-1 mt-0.5">
              {project.remoteUrl ? (
                <span className="truncate hover:text-teal-600 dark:hover:text-teal-400 flex items-center gap-0.5">
                  <span className="truncate">{project.remoteUrl.replace(/^https?:\/\//, '').replace(/^git@/, '')}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
                </span>
              ) : (
                <span className="font-medium text-gray-400">Local Only</span>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons Top Right */}
        <div className="flex items-center gap-1 shrink-0 text-gray-400">
          <button
            type="button"
            onClick={handleToggleFavorite}
            className="p-1 hover:text-amber-500 transition-colors"
            title={isFavorite ? 'Unfavorite' : 'Favorite'}
          >
            <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="p-1 hover:text-teal-600 transition-colors"
            title="Refresh repo status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-teal-600' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleDelete}
            className="p-1 hover:text-rose-600 transition-colors"
            title="Remove from project list"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Labels Row */}
      <div className="flex flex-wrap items-center gap-1.5 min-h-[22px]">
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
          <form onSubmit={handleAddLabelSubmit} onClick={(e) => e.stopPropagation()} className="inline-flex">
            <input
              type="text"
              autoFocus
              value={newLabelInput}
              onChange={(e) => setNewLabelInput(e.target.value)}
              onBlur={() => setIsAddingLabel(false)}
              placeholder="Tag name..."
              className="h-5 px-1.5 text-[11px] bg-white dark:bg-gray-800 border border-teal-500 rounded text-gray-900 dark:text-gray-100 outline-none w-20"
            />
          </form>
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
            <span>Label</span>
          </button>
        )}
      </div>

      {/* Local Path */}
      <div
        className="text-[11px] font-mono text-gray-500 dark:text-gray-400 truncate flex items-center gap-1"
        title={project.localPath}
      >
        <Folder className="w-3 h-3 text-gray-400 shrink-0" />
        <span className="truncate">{project.localPath}</span>
      </div>

      {/* Bottom Compact Git Status Row */}
      <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-800/80 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Current Branch */}
          <span className="font-mono font-bold text-gray-900 dark:text-gray-100 truncate text-[11px] max-w-[140px]">
            {currentBranch}
          </span>

          {/* Sync status counters */}
          {hasRemote ? (
            <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 text-[11px]">
              <span
                className={`inline-flex items-center gap-0.5 font-mono ${
                  ahead > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : ''
                }`}
                title={`${ahead} unpushed commits ahead of upstream`}
              >
                <ArrowUp className="w-3 h-3" />
                <span>{ahead}</span>
              </span>

              <span
                className={`inline-flex items-center gap-0.5 font-mono ${
                  behind > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : ''
                }`}
                title={`${behind} commits behind upstream`}
              >
                <ArrowDown className="w-3 h-3" />
                <span>{behind}</span>
              </span>
            </div>
          ) : (
            <span className="text-[10px] text-gray-400 font-medium">未连接</span>
          )}

          {/* Uncommitted changes count */}
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-mono ${
              uncommitted > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-gray-500 dark:text-gray-400'
            }`}
            title={`${uncommitted} uncommitted changes`}
          >
            <FileDiff className="w-3 h-3" />
            <span>{uncommitted}</span>
          </span>
        </div>

        {/* Right Terminal Launcher Button */}
        <button
          type="button"
          onClick={handleOpenTerminal}
          className="p-1 rounded text-gray-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
          title="Open in Terminal"
        >
          <Terminal className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
