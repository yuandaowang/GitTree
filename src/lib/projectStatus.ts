import type { Project } from '../types';

export type ProjectCardTone =
  | 'synced'
  | 'dirty'
  | 'needs_push'
  | 'needs_pull'
  | 'needs_sync'
  | 'diverged'
  | 'error'
  | 'local_only'
  | 'ready'
  | 'not_configured';

export interface ProjectStatusStyle {
  tone: ProjectCardTone;
  borderClass: string;
  dotClass: string;
}

// Aligned with BitGit's left status color bar convention (`TONE_BORDER`).
const TONE_STYLES: Record<ProjectCardTone, { borderClass: string; dotClass: string }> = {
  synced: {
    borderClass: 'border-l-green-500',
    dotClass: 'bg-green-500',
  },
  dirty: {
    borderClass: 'border-l-yellow-500',
    dotClass: 'bg-yellow-500',
  },
  needs_push: {
    borderClass: 'border-l-amber-500',
    dotClass: 'bg-amber-500',
  },
  needs_pull: {
    borderClass: 'border-l-orange-500',
    dotClass: 'bg-orange-500',
  },
  needs_sync: {
    borderClass: 'border-l-orange-500',
    dotClass: 'bg-orange-500',
  },
  diverged: {
    borderClass: 'border-l-red-500',
    dotClass: 'bg-red-500',
  },
  error: {
    borderClass: 'border-l-rose-500',
    dotClass: 'bg-rose-500',
  },
  ready: {
    borderClass: 'border-l-blue-500',
    dotClass: 'bg-blue-500',
  },
  local_only: {
    borderClass: 'border-l-indigo-500',
    dotClass: 'bg-indigo-500',
  },
  not_configured: {
    borderClass: 'border-l-gray-300 dark:border-l-gray-600',
    dotClass: 'bg-gray-400',
  },
};

export function resolveProjectStatusStyle(project: Project): ProjectStatusStyle {
  const git = project.gitStatus;
  let tone: ProjectCardTone;

  if (project.projectStatus === 'error') {
    tone = 'error';
  } else if (project.projectStatus === 'not_configured' || (git && !git.isRepo)) {
    tone = 'not_configured';
  } else if (project.projectStatus === 'diverged') {
    tone = 'diverged';
  } else if (project.projectStatus === 'needs_sync') {
    tone = 'needs_sync';
  } else if (project.projectStatus === 'needs_pull') {
    tone = 'needs_pull';
  } else if (project.projectStatus === 'dirty') {
    tone = 'dirty';
  } else if (project.projectStatus === 'needs_push') {
    tone = 'needs_push';
  } else if (project.projectStatus === 'local_only' || (git && !git.hasRemote)) {
    tone = 'local_only';
  } else if (project.projectStatus === 'ready' || !git || (git.hasRemote && !git.upstream)) {
    tone = 'ready';
  } else {
    tone = 'synced';
  }

  return { tone, ...TONE_STYLES[tone] };
}
