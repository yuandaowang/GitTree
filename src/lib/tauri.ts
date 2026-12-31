import { runTransfer } from '../stores/useTransferStore';
import { Channel, invoke, Resource } from '@tauri-apps/api/core';
import type {
  Project,
  ScanReport,
  BranchInfo,
  RemoteInfo,
  ResetMode,
  ResetPreview,
  TagInfo,
  StashInfo,
  StashDiff,
  CommitInfo,
  CommitFileChange,
  GraphNode,
  FileChange,
  IndexFlag,
  IndexFlags,
  DiffFile,
  DiffHunk,
  ConflictFile,
  GitExecResult,
  PullResult,
  StashBeforePull,
  SubmoduleInfo,
  GlobalGitIdentity,
  DiagnosticsInfo,
  UpdateCheckResult,
  WorkspaceImportResult,
  AppSettings,
  WorkspaceActivitySummary,
  WorkspaceHygieneSummary,
  HygieneAction,
  HygieneOutcome,
  IntegrityReport,
  WorktreeInfo,
  ReflogEntry,
  RepoInsightsSummary,
  RepoCompareSummary,
  FileBlameResult,
  RebaseTodoItem,
  RebaseStateInfo,
  BisectStateInfo,
} from '../types';

export type RemovalTarget =
  | { kind: 'repository' | 'folder'; rid: number; path: string }
  | { kind: 'missing' }
  | { kind: 'unavailable'; message: string };

export const tauriApi = {
  // Store & Projects
  listProjects: () => invoke<Project[]>('list_projects'),
  upsertProject: (project: Project) => invoke<void>('upsert_project', { project }),
  prepareProjectRemoval: (projectId: string) =>
    invoke<RemovalTarget>('prepare_project_removal', { projectId }),
  deleteProject: (projectId: string, deleteLocalFiles = false, removalTarget?: number) =>
    invoke<void>('delete_project', { projectId, deleteLocalFiles, removalTarget }),
  // A webview may have already closed the handle. Cleanup cannot undo a successful removal.
  releaseRemovalTarget: (rid: number) => new Resource(rid).close().catch(() => undefined),
  reorderProjects: (orderedIds: string[]) =>
    invoke<Project[]>('reorder_projects', { orderedIds }),
  setProjectLabels: (projectId: string, labels: string[]) =>
    invoke<void>('set_project_labels', { projectId, labels }),
  setProjectDescription: (projectId: string, description: string | null) =>
    invoke<void>('set_project_description', { projectId, description }),
  toggleFavorite: (projectId: string) => invoke<boolean>('toggle_favorite', { projectId }),
  toggleArchive: (projectId: string) => invoke<boolean>('toggle_archive', { projectId }),
  setProjectTrust: (projectId: string, trusted: boolean) =>
    invoke<boolean>('set_project_trust', { projectId, trusted }),

  // Scanner, Importer & Clone
  scanDirectory: (path: string, maxDepth?: number, includeWorktrees = false) =>
    invoke<ScanReport>('scan_directory', { path, maxDepth: maxDepth ?? 3, includeWorktrees }),
  previewSourcetreeProjects: (customPath?: string) =>
    invoke<Project[]>('preview_sourcetree_projects', { customPath }),
  importSourcetreeProjects: (selectedPaths?: string[], customPath?: string) =>
    invoke<Project[]>('import_sourcetree_projects', { selectedPaths, customPath }),
  pickSourcetreeFile: () => invoke<string | null>('pick_sourcetree_file'),
  gitClone: (url: string, targetDir: string, recurseSubmodules = false) =>
    runTransfer('clone', { url, targetDir, recurseSubmodules }),
  getSubmodules: (repoPath: string) => invoke<SubmoduleInfo[]>('get_submodules', { repoPath }),
  gitSubmoduleUpdate: (repoPath: string, init: boolean, remote: boolean, path?: string) =>
    runTransfer('submodule_update', { repoPath, init, remote, path }),
  gitSubmoduleSync: (repoPath: string) => invoke<GitExecResult>('git_submodule_sync', { repoPath }),
  gitSubmoduleAdd: (repoPath: string, url: string, path: string) =>
    runTransfer('submodule_add', { repoPath, url, path }),
  gitSubmoduleRemove: (repoPath: string, path: string) =>
    invoke<void>('git_submodule_remove', { repoPath, path }),

  // Git Read Operations (Fast in-process via git2)
  refreshProjectStatus: (projectId: string) =>
    invoke<Project>('refresh_project_status', { projectId }),
  refreshAllProjects: () => invoke<Project[]>('refresh_all_projects'),
  getWorkspaceActivity: (projectIds?: string[]) =>
    invoke<WorkspaceActivitySummary>('get_workspace_activity', { projectIds }),
  scanWorkspaceHygiene: () =>
    invoke<WorkspaceHygieneSummary>('scan_workspace_hygiene'),
  getProjectSparklines: (days?: number) =>
    invoke<Record<string, number[]>>('get_project_sparklines', { days: days ?? 14 }),
  getProjectWorktrees: () => invoke<Record<string, WorktreeInfo[]>>('get_project_worktrees'),
  runHygieneAction: (projectId: string, repoPath: string, action: HygieneAction) =>
    invoke<HygieneOutcome>('run_hygiene_action', { projectId, repoPath, action }),
  checkIntegrity: (projectId: string, repoPath: string, progress: Channel<string>) =>
    invoke<IntegrityReport>('check_repository_integrity', { projectId, repoPath, progress }),
  cancelIntegrity: (id: number) => invoke<boolean>('cancel_git_transfer', { id }),
  getBranches: (repoPath: string) => invoke<BranchInfo[]>('get_branches', { repoPath }),
  getRemotes: (repoPath: string) => invoke<RemoteInfo[]>('get_remotes', { repoPath }),
  gitRemoteAdd: (repoPath: string, name: string, url: string) =>
    invoke<GitExecResult>('git_remote_add', { repoPath, name, url }),
  gitRemoteRemove: (repoPath: string, name: string) =>
    invoke<GitExecResult>('git_remote_remove', { repoPath, name }),
  gitRemoteRename: (repoPath: string, oldName: string, newName: string) =>
    invoke<GitExecResult>('git_remote_rename', { repoPath, oldName, newName }),
  gitRemoteSetUrl: (repoPath: string, name: string, url: string) =>
    invoke<GitExecResult>('git_remote_set_url', { repoPath, name, url }),
  getTags: (repoPath: string) => invoke<TagInfo[]>('get_tags', { repoPath }),
  getStashes: (repoPath: string) => invoke<StashInfo[]>('get_stashes', { repoPath }),
  getWorktrees: (repoPath: string) => invoke<WorktreeInfo[]>('get_worktrees', { repoPath }),
  gitAddWorktree: (
    repoPath: string,
    targetPath: string,
    branch: string,
    createNewBranch: boolean,
    baseRef?: string
  ) =>
    invoke<GitExecResult>('git_add_worktree', {
      repoPath,
      targetPath,
      branch,
      createNewBranch,
      baseRef,
    }),
  gitRemoveWorktree: (repoPath: string, worktreePath: string, force?: boolean) =>
    invoke<GitExecResult>('git_remove_worktree', {
      repoPath,
      worktreePath,
      force: force ?? false,
    }),
  gitPruneWorktrees: (repoPath: string) =>
    invoke<GitExecResult>('git_prune_worktrees', { repoPath }),
  getReflog: (repoPath: string, limit?: number) =>
    invoke<ReflogEntry[]>('get_reflog', { repoPath, limit: limit ?? 100 }),
  getRepoInsights: (repoPath: string, windowDays?: number, maxCommits?: number) =>
    invoke<RepoInsightsSummary>('get_repo_insights', {
      repoPath,
      windowDays: windowDays ?? 90,
      maxCommits: maxCommits ?? 1000,
    }),
  compareRefs: (repoPath: string, baseRef: string, headRef: string) =>
    invoke<RepoCompareSummary>('compare_refs', { repoPath, baseRef, headRef }),
  getCompareFileDiff: (
    repoPath: string,
    baseRef: string,
    headRef: string,
    filePath: string,
    allowLarge?: boolean
  ) =>
    invoke<DiffFile>('get_compare_file_diff', {
      repoPath,
      baseRef,
      headRef,
      filePath,
      allowLarge: allowLarge ?? false,
    }),
  getStashDiff: (repoPath: string, index: number, allowLarge?: boolean) =>
    invoke<StashDiff>('get_stash_diff', { repoPath, index, allowLarge: allowLarge ?? false }),
  getCommits: (repoPath: string, limit?: number, skip?: number) =>
    invoke<CommitInfo[]>('get_commits', { repoPath, limit: limit ?? 150, skip: skip ?? 0 }),
  getCommitFiles: (repoPath: string, commitId: string) =>
    invoke<CommitFileChange[]>('get_commit_files', { repoPath, commitId }),
  getCommitFileDiff: (
    repoPath: string,
    commitId: string,
    filePath: string,
    allowLarge?: boolean
  ) =>
    invoke<DiffFile>('get_commit_file_diff', {
      repoPath,
      commitId,
      filePath,
      allowLarge: allowLarge ?? false,
    }),
  getCommitGraph: (repoPath: string, limit?: number, skip?: number) =>
    invoke<GraphNode[]>('get_commit_graph', { repoPath, limit: limit ?? 300, skip: skip ?? 0 }),
  getIndexFlags: (repoPath: string) => invoke<IndexFlags>('get_index_flags', { repoPath }),
  setIndexFlag: (repoPath: string, filePath: string, flag: IndexFlag, enabled: boolean, expectedOid?: string) =>
    invoke<void>('set_index_flag', { repoPath, filePath, flag, enabled, expectedOid }),
  getStatusFiles: (repoPath: string) => invoke<FileChange[]>('get_status_files', { repoPath }),
  getFileDiff: (repoPath: string, filePath: string, staged: boolean, allowLarge?: boolean) =>
    invoke<DiffFile>('get_file_diff', {
      repoPath,
      filePath,
      staged,
      allowLarge: allowLarge ?? false,
    }),

  // Git Write/Network Operations (via controlled git CLI)
  syncFromCard: (
    repoPath: string,
    cardSync: { mode: 'push' | 'ffOnly' | 'rebase'; localBranch: string; upstream: string; head: string }
  ) => runTransfer(cardSync.mode === 'push' ? 'push' : 'pull', {
    repoPath, remote: cardSync.upstream, cardSync,
  }),
  autoFetchProjects: () => invoke<Project[]>('auto_fetch_projects'),
  gitFetch: (repoPath: string, remote?: string, prune?: boolean) =>
    runTransfer('fetch_interactive', { repoPath, remote, prune }),
  silentFetch: (repoPath: string, remote?: string, prune?: boolean) =>
    invoke<GitExecResult>('git_fetch', { repoPath, remote: remote ?? 'origin', prune }),
  gitPull: (
    repoPath: string,
    remote?: string,
    branch?: string,
    rebase?: boolean,
    ffOnly?: boolean,
    expectedBranch?: string,
    stashBeforePull?: StashBeforePull
  ) =>
    runTransfer('pull', {
      repoPath,
      remote: remote ?? 'origin',
      branch,
      rebase: rebase ?? false,
      ffOnly: ffOnly ?? false,
      expectedBranch,
      stashBeforePull,
    }) as Promise<PullResult>,
  gitPush: (
    repoPath: string,
    remote?: string,
    branch?: string,
    setUpstream?: boolean,
    forceWithLease?: boolean,
    confirmBranch?: string
  ) =>
    runTransfer('push', {
      repoPath,
      remote: remote ?? 'origin',
      branch,
      setUpstream: setUpstream ?? false,
      forceWithLease: forceWithLease ?? false,
      confirmBranch,
    }),
  gitStageFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_stage_file', { repoPath, filePath }),
  gitUnstageFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_unstage_file', { repoPath, filePath }),
  gitDiscardFile: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_discard_file', { repoPath, filePath }),
  gitApplyHunk: (
    repoPath: string,
    filePath: string,
    hunk: DiffHunk,
    action: 'stage' | 'unstage' | 'discard',
    selectedLineIndices?: number[]
  ) =>
    invoke<GitExecResult>('git_apply_hunk', {
      repoPath,
      filePath,
      hunk,
      selectedLineIndices: selectedLineIndices ?? null,
      action,
    }),
  gitStopTracking: (repoPath: string, filePath: string) =>
    invoke<GitExecResult>('git_stop_tracking', { repoPath, filePath }),
  gitResolveConflict: (repoPath: string, filePath: string, strategy: 'ours' | 'theirs') =>
    invoke<GitExecResult>('git_resolve_conflict', { repoPath, filePath, strategy }),
  getConflictFile: (repoPath: string, filePath: string) =>
    invoke<ConflictFile>('get_conflict_file', { repoPath, filePath }),
  saveConflictResolution: (repoPath: string, filePath: string, content: string, stage: boolean) =>
    invoke<void>('save_conflict_resolution', { repoPath, filePath, content, stage }),
  checkoutConflictStyle: (repoPath: string, filePath: string, style: 'diff3') =>
    invoke<void>('checkout_conflict_style', { repoPath, filePath, style }),
  resolveDeleteConflict: (repoPath: string, filePath: string, keep: boolean) =>
    invoke<void>('resolve_delete_conflict', { repoPath, filePath, keep }),
  getFileHistory: (repoPath: string, filePath: string, limit?: number) =>
    invoke<CommitInfo[]>('get_file_history', { repoPath, filePath, limit: limit ?? 100 }),
  getFileBlame: (repoPath: string, filePath: string, revision?: string) =>
    invoke<FileBlameResult>('get_file_blame', { repoPath, filePath, revision }),
  addToGitignore: (repoPath: string, pattern: string) =>
    invoke<GitExecResult>('add_to_gitignore', { repoPath, pattern }),
  deleteRepoFile: (repoPath: string, filePath: string) =>
    invoke<void>('delete_repo_file', { repoPath, filePath }),
  openRepoFile: (repoPath: string, filePath: string) =>
    invoke<void>('open_repo_file', { repoPath, filePath }),
  revealFileInFinder: (repoPath: string, filePath: string) =>
    invoke<void>('reveal_file_in_finder', { repoPath, filePath }),
  gitCommit: (repoPath: string, message: string, amend?: boolean) =>
    invoke<GitExecResult>('git_commit', { repoPath, message, amend: amend ?? false }),
  gitCheckout: (repoPath: string, target: string, isNew?: boolean) =>
    invoke<GitExecResult>('git_checkout', { repoPath, target, isNew: isNew ?? false }),
  gitCreateBranch: (
    repoPath: string,
    branchName: string,
    checkout?: boolean,
    startPoint?: string
  ) =>
    invoke<GitExecResult>('git_create_branch', {
      repoPath,
      branchName,
      checkout: checkout ?? true,
      startPoint,
    }),
  gitDeleteBranch: (
    repoPath: string,
    branchName: string,
    force?: boolean,
    confirmBranch?: string
  ) =>
    invoke<GitExecResult>('git_delete_branch', {
      repoPath,
      branchName,
      force: force ?? false,
      confirmBranch,
    }),
  gitDeleteRemoteBranch: (repoPath: string, remote: string, branchName: string) =>
    invoke<GitExecResult>('git_delete_remote_branch', {
      repoPath,
      remote,
      branchName,
    }),
  gitSetBranchUpstream: (repoPath: string, branchName: string, upstream?: string) =>
    invoke<GitExecResult>('git_set_branch_upstream', {
      repoPath,
      branchName,
      upstream,
    }),
  gitMerge: (repoPath: string, branchName: string, noFf?: boolean) =>
    invoke<GitExecResult>('git_merge', { repoPath, branchName, noFf: noFf ?? false }),
  gitCherryPick: (repoPath: string, commitId: string) =>
    invoke<GitExecResult>('git_cherry_pick', { repoPath, commitId }),
  gitRevertCommit: (repoPath: string, commitId: string, mainline?: number) =>
    invoke<GitExecResult>('git_revert_commit', { repoPath, commitId, mainline }),
  previewRemoteReset: (repoPath: string, remoteBranch: string) =>
    invoke<ResetPreview>('preview_remote_reset', { repoPath, remoteBranch }),
  gitResetToRemote: (
    repoPath: string, snapshot: ResetPreview['snapshot'], mode: ResetMode, backup: boolean, confirmBranch?: string
  ) => invoke<{ result: GitExecResult; backupBranch: string | null }>('git_reset_to_remote', {
    repoPath, snapshot, mode, backup, confirmBranch,
  }),
  gitResetToCommit: (
    repoPath: string,
    commitId: string,
    mode: ResetMode,
    confirmBranch?: string
  ) => invoke<GitExecResult>('git_reset_to_commit', { repoPath, commitId, mode, confirmBranch }),
  gitRebase: (repoPath: string, upstream: string, confirmBranch?: string) =>
    invoke<GitExecResult>('git_rebase', { repoPath, upstream, confirmBranch }),
  getRebaseState: (repoPath: string) =>
    invoke<RebaseStateInfo>('get_rebase_state', { repoPath }),
  getRebaseCommits: (repoPath: string, baseCommitId: string) =>
    invoke<CommitInfo[]>('get_rebase_commits', { repoPath, baseCommitId }),
  gitInteractiveRebase: (
    repoPath: string,
    baseCommitId: string,
    items: RebaseTodoItem[],
    confirmBranch?: string
  ) =>
    invoke<GitExecResult>('git_interactive_rebase', {
      repoPath,
      baseCommitId,
      items,
      confirmBranch,
    }),
  gitRebaseAction: (repoPath: string, action: 'continue' | 'skip' | 'abort') =>
    invoke<GitExecResult>('git_rebase_action', { repoPath, action }),
  getBisectState: (repoPath: string) =>
    invoke<BisectStateInfo>('get_bisect_state', { repoPath }),
  gitBisectStart: (repoPath: string, badRef: string, goodRef: string) =>
    invoke<GitExecResult>('git_bisect_start', { repoPath, badRef, goodRef }),
  gitBisectStep: (repoPath: string, verdict: 'good' | 'bad' | 'skip') =>
    invoke<GitExecResult>('git_bisect_step', { repoPath, verdict }),
  gitBisectReset: (repoPath: string) =>
    invoke<GitExecResult>('git_bisect_reset', { repoPath }),
  gitRenameBranch: (repoPath: string, oldName: string, newName: string) =>
    invoke<GitExecResult>('git_rename_branch', { repoPath, oldName, newName }),
  gitCreateTag: (
    repoPath: string,
    tagName: string,
    message?: string,
    targetCommit?: string
  ) =>
    invoke<GitExecResult>('git_create_tag', { repoPath, tagName, message, targetCommit }),
  gitPushTag: (repoPath: string, remote?: string, tagName?: string) =>
    runTransfer('push_tag', { repoPath, remote: remote ?? 'origin', tagName }),
  gitDeleteTag: (repoPath: string, tagName: string) =>
    invoke<GitExecResult>('git_delete_tag', { repoPath, tagName }),
  gitDeleteRemoteTag: (repoPath: string, remote?: string, tagName?: string) =>
    invoke<GitExecResult>('git_delete_remote_tag', {
      repoPath,
      remote: remote ?? 'origin',
      tagName: tagName ?? '',
    }),
  gitStash: (repoPath: string, message?: string, includeUntracked?: boolean) =>
    invoke<GitExecResult>('git_stash', {
      repoPath,
      message,
      includeUntracked: includeUntracked ?? true,
    }),
  gitStashApply: (repoPath: string, index?: number) =>
    invoke<GitExecResult>('git_stash_apply', { repoPath, index: index ?? 0 }),
  gitStashPop: (repoPath: string, index?: number) =>
    invoke<GitExecResult>('git_stash_pop', { repoPath, index: index ?? 0 }),
  gitStashDrop: (repoPath: string, index?: number) =>
    invoke<GitExecResult>('git_stash_drop', { repoPath, index: index ?? 0 }),

  // Settings & OS
  getSettings: () => invoke<AppSettings>('get_settings'),
  saveSettings: (settings: AppSettings) => invoke<void>('save_settings', { settings }),
  getGlobalGitIdentity: () => invoke<GlobalGitIdentity>('get_global_git_identity'),
  setGlobalGitIdentity: (name: string, email: string) =>
    invoke<void>('set_global_git_identity', { name, email }),
  getDiagnosticsInfo: () => invoke<DiagnosticsInfo>('get_diagnostics_info'),
  exportDiagnostics: () => invoke<string | null>('export_diagnostics'),
  exportWorkspaceBundle: () => invoke<string | null>('export_workspace_bundle'),
  importWorkspaceBundle: () => invoke<WorkspaceImportResult | null>('import_workspace_bundle'),
  pickDirectory: () => invoke<string | null>('pick_directory'),
  openInTerminal: (path: string) => invoke<void>('open_in_terminal', { path }),
  openInEditor: (path: string) => invoke<void>('open_in_editor', { path }),
  openInFinder: (path: string) => invoke<void>('open_in_finder', { path }),
  openExternalUrl: (url: string) => invoke<void>('open_external_url', { url }),
  getAppVersion: () => invoke<string>('get_app_version'),
  hideMainWindow: () => invoke<void>('hide_main_window'),
  installUpdate: (version: string, onProgress: (percent: number) => void) => {
    const progress = new Channel<number>();
    progress.onmessage = onProgress;
    return invoke<void>('install_update', { version, progress });
  },
  checkForUpdates: () => invoke<UpdateCheckResult>('check_for_updates'),
};
