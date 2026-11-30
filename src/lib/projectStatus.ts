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

// Aligned with BitGit's left status color bar convention (`TONE_BORDER`),
// using brighter 400-weight tones in dark mode for crisp contrast on gray-900 cards.
const TONE_STYLES: Record<ProjectCardTone, { borderClass: string; dotClass: string }> = {
  synced: {
    borderClass: 'border-l-green-500 dark:border-l-green-400',
    dotClass: 'bg-green-500 dark:bg-green-400',
  },
  dirty: {
    borderClass: 'border-l-yellow-500 dark:border-l-yellow-400',
    dotClass: 'bg-yellow-500 dark:bg-yellow-400',
  },
  needs_push: {
    borderClass: 'border-l-amber-500 dark:border-l-amber-400',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
  },
  needs_pull: {
    borderClass: 'border-l-orange-500 dark:border-l-orange-400',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
  },
  needs_sync: {
    borderClass: 'border-l-orange-500 dark:border-l-orange-400',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
  },
  diverged: {
    borderClass: 'border-l-red-500 dark:border-l-red-400',
    dotClass: 'bg-red-500 dark:bg-red-400',
  },
  error: {
    borderClass: 'border-l-rose-500 dark:border-l-rose-400',
    dotClass: 'bg-rose-500 dark:bg-rose-400',
  },
  ready: {
    borderClass: 'border-l-blue-500 dark:border-l-blue-400',
    dotClass: 'bg-blue-500 dark:bg-blue-400',
  },
  local_only: {
    borderClass: 'border-l-indigo-500 dark:border-l-indigo-400',
    dotClass: 'bg-indigo-500 dark:bg-indigo-400',
  },
  not_configured: {
    borderClass: 'border-l-gray-300 dark:border-l-gray-500',
    dotClass: 'bg-gray-400 dark:bg-gray-500',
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
