import { invoke } from '@tauri-apps/api/core';
import type {
  Project,
  BranchInfo,
  TagInfo,
  StashInfo,
  CommitInfo,
  FileChange,
  DiffFile,
  GitExecResult,
  AppSettings,
} from '../types';

export const tauriApi = {
  // Store & Projects
  listProjects: () => invoke<Project[]>('list_projects'),
  upsertProject: (project: Project) => invoke<void>('upsert_project', { project }),
  deleteProject: (projectId: string) => invoke<void>('delete_project', { projectId }),
  setProjectLabels: (projectId: string, labels: string[]) =>
    invoke<void>('set_project_labels', { projectId, labels }),
  toggleFavorite: (projectId: string) => invoke<boolean>('toggle_favorite', { projectId }),
  toggleArchive: (projectId: string) => invoke<boolean>('toggle_archive', { projectId }),

  // Scanner & Importer
  scanDirectory: (path: string, maxDepth?: number) =>
    invoke<Project[]>('scan_directory', { path, maxDepth: maxDepth ?? 3 }),
  importBitgitProjects: () => invoke<Project[]>('import_bitgit_projects'),

  // Git Read Operations (Fast in-process via git2)
  refreshProjectStatus: (projectId: string) =>
    invoke<Project>('refresh_project_status', { projectId }),
  refreshAllProjects: () => invoke<Project[]>('refresh_all_projects'),
  getBranches: (repoPath: string) => invoke<BranchInfo[]>('get_branches', { repoPath }),
  getTags: (repoPath: string) => invoke<TagInfo[]>('get_tags', { repoPath }),
  getStashes: (repoPath: string) => invoke<StashInfo[]>('get_stashes', { repoPath }),
  getCommits: (repoPath: string, limit?: number, skip?: number) =>
    invoke<CommitInfo[]>('get_commits', { repoPath, limit: limit ?? 100, skip: skip ?? 0 }),
  getCommitGraph: (repoPath: string, limit?: number, skip?: number) =>
    invoke<import('../types').GraphNode[]>('get_commit_graph', { repoPath, limit: limit ?? 150, skip: skip ?? 0 }),
  getStatusFiles: (repoPath: string) => invoke<FileChange[]>('get_status_files', { repoPath }),
  getFileDiff: (repoPath: string, filePath: string, staged: boolean) =>
    invoke<DiffFile>('get_file_diff', { repoPath, filePath, staged }),

  // Git Write/Network Operations (via controlled git CLI)
  gitFetch: (repoPath: string, remote?: string) =>
    invoke<GitExecResult>('git_fetch', { repoPath, remote: remote ?? 'origin' }),
  gitPull: (repoPath: string, remote?: string, branch?: string, rebase?: boolean) =>
    invoke<GitExecResult>('git_pull', { repoPath, remote: remote ?? 'origin', branch, rebase: rebase ?? false }),
  gitPush: (repoPath: string, remote?: string, branch?: string, setUpstream?: boolean) =>
    invoke<GitExecResult>('git_push', { repoPath, remote: remote ?? 'origin', branch, setUpstream: setUpstream ?? false }),
  gitStageFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_stage_file', { repoPath, filePath }),
  gitUnstageFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_unstage_file', { repoPath, filePath }),
  gitDiscardFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_discard_file', { repoPath, filePath }),
  gitCommit: (repoPath: string, message: string, amend?: boolean) =>
    invoke<GitExecResult>('git_commit', { repoPath, message, amend: amend ?? false }),
  gitCheckout: (repoPath: string, target: string, isNew?: boolean) =>
    invoke<GitExecResult>('git_checkout', { repoPath, target, isNew: isNew ?? false }),
  gitCreateBranch: (repoPath: string, branchName: string, checkout?: boolean) =>
    invoke<GitExecResult>('git_create_branch', { repoPath, branchName, checkout: checkout ?? true }),
  gitDeleteBranch: (repoPath: string, branchName: string, force?: boolean) =>
    invoke<GitExecResult>('git_delete_branch', { repoPath, branchName, force: force ?? false }),
  gitCreateTag: (repoPath: string, tagName: string, message?: string) =>
    invoke<GitExecResult>('git_create_tag', { repoPath, tagName, message }),
  gitDeleteTag: (repoPath: string, tagName: string) =>
    invoke<GitExecResult>('git_delete_tag', { repoPath, tagName }),
  gitStash: (repoPath: string, message?: string, includeUntracked?: boolean) =>
    invoke<GitExecResult>('git_stash', { repoPath, message, includeUntracked: includeUntracked ?? true }),
  gitStashPop: (repoPath: string, index?: number) =>
    invoke<GitExecResult>('git_stash_pop', { repoPath, index: index ?? 0 }),
  gitStashDrop: (repoPath: string, index?: number) =>
    invoke<GitExecResult>('git_stash_drop', { repoPath, index: index ?? 0 }),

  // Settings & OS
  getSettings: () => invoke<AppSettings>('get_settings'),
  saveSettings: (settings: AppSettings) => invoke<void>('save_settings', { settings }),
  openInTerminal: (path: string) => invoke<void>('open_in_terminal', { path }),
};
