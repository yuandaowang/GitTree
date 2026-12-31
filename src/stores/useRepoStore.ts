import { create } from 'zustand';
import type {
  BisectStateInfo,
  BranchInfo,
  CommitFileChange,
  DiffFile,
  DiffHunk,
  FileChange,
  GitExecResult,
  PullBlockage,
  StashBeforePull,
  GraphNode,
  ReflogEntry,
  RemoteInfo,
  ResetMode,
  StashInfo,
  TagInfo,
  WorktreeInfo,
} from '../types';
import { tauriApi } from '../lib/tauri';
import { UNCOMMITTED_COMMIT_ID } from '../lib/commitGraph';
import { historyWasRewritten } from '../lib/forcePush';
import { pullSource } from '../lib/gitRemote';
import { isNonRepo } from '../lib/projectStatus';
import { useWorkspaceStore } from './useWorkspaceStore';
import i18n from '../i18n';
import toast from 'react-hot-toast';

export type RepoViewMode = 'status' | 'history' | 'insights';

export interface QuickUndoCandidate {
  latest: ReflogEntry;
  previous: ReflogEntry;
}

/** Detect if the latest HEAD movement was a dangerous operation whose prior state sits at HEAD@{1}. */
export function findQuickUndoCandidate(entries: ReflogEntry[]): QuickUndoCandidate | null {
  if (entries.length >= 2 && entries[0].isDangerous) {
    return { latest: entries[0], previous: entries[1] };
  }
  return null;
}

const INITIAL_GRAPH_LIMIT = 150;
const SESSION_STALE_MS = 15_000;

export interface RepoSessionSnapshot {
  viewMode: RepoViewMode;
  selectedFilePath: string | null;
  selectedFileStaged: boolean;
  commitSummary: string;
  commitDescription: string;
  amend: boolean;
  pushAfterCommit: boolean;
  selectedCommitId: string | null;
  files: FileChange[];
  activeDiff: DiffFile | null;
  branches: BranchInfo[];
  remotes: RemoteInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
  worktrees: WorktreeInfo[];
  bisectState: BisectStateInfo | null;
  quickUndoCandidate: QuickUndoCandidate | null;
  graphNodes: GraphNode[];
  graphLimit: number;
  hasMoreGraph: boolean;
  selectedCommitFiles: CommitFileChange[] | null;
  selectedCommitFilePath: string | null;
  selectedCommitDiff: DiffFile | null;
  loaded: boolean;
  lastFetchedAt: number;
}

const DEFAULT_SESSION: RepoSessionSnapshot = {
  viewMode: 'history',
  selectedFilePath: null,
  selectedFileStaged: false,
  commitSummary: '',
  commitDescription: '',
  amend: false,
  pushAfterCommit: false,
  selectedCommitId: null,
  files: [],
  activeDiff: null,
  branches: [],
  remotes: [],
  tags: [],
  stashes: [],
  worktrees: [],
  bisectState: null,
  quickUndoCandidate: null,
  graphNodes: [],
  graphLimit: INITIAL_GRAPH_LIMIT,
  hasMoreGraph: false,
  selectedCommitFiles: null,
  selectedCommitFilePath: null,
  selectedCommitDiff: null,
  loaded: false,
  lastFetchedAt: 0,
};

interface RepoState {
  currentRepoPath: string | null;
  sessions: Record<string, RepoSessionSnapshot>;
  setRepoPath: (path: string) => void;
  pruneSessions: (openRepoPaths: string[]) => void;
  focusProjectCommit: (repoPath: string, commitId: string) => void;

  viewMode: RepoViewMode;
  setViewMode: (mode: RepoViewMode) => void;

  // File Status & Changes
  files: FileChange[];
  selectedFilePath: string | null;
  selectedFileStaged: boolean;
  activeDiff: DiffFile | null;
  loadingFiles: boolean;
  loadingDiff: boolean;

  // Branch & Log data
  branches: BranchInfo[];
  remotes: RemoteInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
  worktrees: WorktreeInfo[];
  bisectState: BisectStateInfo | null;
  quickUndoCandidate: QuickUndoCandidate | null;
  graphNodes: GraphNode[];
  graphLimit: number;
  hasMoreGraph: boolean;
  selectedCommitId: string | null;
  selectedCommitFiles: CommitFileChange[] | null;
  selectedCommitFilePath: string | null;
  selectedCommitDiff: DiffFile | null;
  loaded: boolean;
  lastFetchedAt: number;
  setSelectedCommitId: (id: string | null) => Promise<void>;
  selectCommitFile: (filePath: string, allowLarge?: boolean) => Promise<void>;
  loadMoreGraph: () => Promise<void>;

  checkoutBranch: (branchName: string) => Promise<boolean>;
  createBranch: (
    branchName: string,
    checkout?: boolean,
    startPoint?: string
  ) => Promise<boolean>;
  deleteBranch: (
    branchName: string,
    force?: boolean,
    confirmBranch?: string
  ) => Promise<{ ok: boolean; unmerged?: boolean }>;
  deleteRemoteBranch: (remote: string, branchName: string) => Promise<boolean>;
  mergeBranch: (branchName: string, noFf?: boolean) => Promise<boolean>;
  cherryPickCommit: (commitId: string) => Promise<boolean>;
  revertCommit: (commitId: string, mainline?: number) => Promise<boolean>;
  resetToCommit: (
    commitId: string,
    mode: ResetMode,
    confirmBranch?: string
  ) => Promise<boolean>;
  rebaseOnto: (upstream: string, confirmBranch?: string) => Promise<boolean>;
  renameBranch: (oldName: string, newName: string) => Promise<boolean>;
  setBranchUpstream: (branchName: string, upstream?: string) => Promise<boolean>;
  createTag: (
    tagName: string,
    message?: string,
    targetCommit?: string
  ) => Promise<boolean>;
  pushTag: (tagName?: string, remote?: string) => Promise<boolean>;
  deleteTag: (tagName: string) => Promise<boolean>;
  deleteRemoteTag: (tagName: string, remote?: string) => Promise<boolean>;
  applyStash: (index?: number) => Promise<boolean>;
  popStash: (index?: number) => Promise<boolean>;
  dropStash: (index: number) => Promise<boolean>;
  addWorktree: (
    targetPath: string,
    branch: string,
    createNewBranch: boolean,
    baseRef?: string
  ) => Promise<boolean>;
  removeWorktree: (worktreePath: string, force?: boolean) => Promise<boolean>;
  pruneWorktrees: () => Promise<boolean>;
  startBisect: (badRef: string, goodRef: string) => Promise<boolean>;
  stepBisect: (verdict: 'good' | 'bad' | 'skip') => Promise<boolean>;
  resetBisect: () => Promise<boolean>;

  // Commit Form
  commitSummary: string;
  setCommitSummary: (s: string) => void;
  commitDescription: string;
  setCommitDescription: (d: string) => void;
  amend: boolean;
  setAmend: (a: boolean) => void;
  pushAfterCommit: boolean;
  setPushAfterCommit: (p: boolean) => void;
  isCommitting: boolean;

  // Actions
  loadRepoData: (opts?: { silent?: boolean }) => Promise<void>;
  silentFetchRepo: (repoPath: string) => Promise<void>;
  selectFile: (path: string, staged: boolean, allowLarge?: boolean, silent?: boolean) => Promise<void>;
  stageFile: (filePath: string) => Promise<void>;
  stageFiles: (filePaths: string[]) => Promise<void>;
  unstageFile: (filePath: string) => Promise<void>;
  discardFile: (filePath: string) => Promise<void>;
  discardFiles: (filePaths: string[]) => Promise<void>;
  applyHunkAction: (
    filePath: string,
    hunk: DiffHunk,
    action: 'stage' | 'unstage' | 'discard',
    selectedLineIndices?: number[]
  ) => Promise<boolean>;
  stopTrackingFile: (filePath: string) => Promise<void>;
  deleteDiskFile: (filePath: string) => Promise<void>;
  resolveConflict: (filePath: string, strategy: 'ours' | 'theirs') => Promise<void>;
  ignoreFile: (pattern: string) => Promise<void>;
  stageAll: () => Promise<void>;
  unstageAll: () => Promise<void>;
  commitChanges: () => Promise<boolean>;

  // Remote Dialogs & Operation logs
  activeModal:
    | 'remoteReset'
    | 'pull'
    | 'push'
    | 'branch'
    | 'tag'
    | 'stash'
    | 'worktree'
    | 'reflog'
    | 'compare'
    | 'interactiveRebase'
    | 'bisect'
    | 'remote'
    | null;
  setActiveModal: (
    m:
      | 'remoteReset'
      | 'pull'
      | 'push'
      | 'branch'
      | 'tag'
      | 'stash'
      | 'worktree'
      | 'reflog'
      | 'compare'
      | 'interactiveRebase'
      | 'bisect'
      | 'remote'
      | null
  ) => void;
  resetTarget: string | null;
  resetComparison: { base: string; head: string; showCommits: boolean } | null;
  openRemoteReset: (target: string) => void;
  pushPreset: { remote?: string; branch?: string; forceWithLease?: boolean } | null;
  openPushModal: (preset?: { remote?: string; branch?: string }) => void;
  stashPresetIndex: number | null;
  openStashModal: (index?: number) => void;
  rebaseBaseCommitId: string | null;
  openInteractiveRebase: (baseCommitId?: string) => void;
  bisectPresetBad: string | null;
  openBisectModal: (badRef?: string) => void;
  executingCmd: boolean;
  lastCmdResult: (GitExecResult & { commandLabel: string; timestamp: string }) | null;
  clearCmdResult: () => void;

  doFetch: (remote?: string) => Promise<void>;
  doPull: (
    remote: string, branch: string, rebase: boolean, ffOnly?: boolean, stash?: StashBeforePull
  ) => Promise<boolean | PullBlockage>;
  doPush: (
    remote?: string,
    branch?: string,
    setUpstream?: boolean,
    forceWithLease?: boolean,
    confirmBranch?: string
  ) => Promise<boolean>;
}

function saveCurrentSession(state: RepoState): Record<string, RepoSessionSnapshot> {
  if (!state.currentRepoPath) return state.sessions;
  return {
    ...state.sessions,
    [state.currentRepoPath]: {
      viewMode: state.viewMode,
      selectedFilePath: state.selectedFilePath,
      selectedFileStaged: state.selectedFileStaged,
      commitSummary: state.commitSummary,
      commitDescription: state.commitDescription,
      amend: state.amend,
      pushAfterCommit: state.pushAfterCommit,
      selectedCommitId: state.selectedCommitId,
      files: state.files,
      activeDiff: state.activeDiff,
      branches: state.branches,
      remotes: state.remotes,
      tags: state.tags,
      stashes: state.stashes,
      worktrees: state.worktrees,
      bisectState: state.bisectState,
      quickUndoCandidate: state.quickUndoCandidate,
      graphNodes: state.graphNodes,
      graphLimit: state.graphLimit,
      hasMoreGraph: state.hasMoreGraph,
      selectedCommitFiles: state.selectedCommitFiles,
      selectedCommitFilePath: state.selectedCommitFilePath,
      selectedCommitDiff: state.selectedCommitDiff,
      loaded: state.loaded,
      lastFetchedAt: state.lastFetchedAt,
    },
  };
}

const inFlightSilentFetches = new Set<string>();

export function isRepoPathTrusted(repoPath: string, ws = useWorkspaceStore.getState()): boolean {
  const matchingTab = ws.tabs.find((t) => t.repoPath === repoPath);
  const owner =
    (matchingTab?.projectId
      ? ws.projects.find((p) => p.id === matchingTab.projectId)
      : undefined) ?? ws.projects.find((p) => p.localPath === repoPath);
  return Boolean(owner?.trusted);
}

function resolveRemoteName(remotes: RemoteInfo[], explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  return remotes.find((r) => r.name === 'origin')?.name ?? remotes[0]?.name ?? 'origin';
}

export function refreshAfterCardSync(repoPath: string) {
  const state = useRepoStore.getState();
  if (state.currentRepoPath === repoPath) {
    void state.loadRepoData({ silent: true });
    syncDashboardCard(repoPath);
  } else {
    invalidateBackgroundRepo(repoPath);
  }
}

function invalidateBackgroundRepo(repoPath: string) {
  syncDashboardCard(repoPath);
  useRepoStore.setState(s => {
    const session = s.sessions[repoPath];
    return session ? { sessions: { ...s.sessions, [repoPath]: { ...session, lastFetchedAt: 0 } } } : {};
  });
}

function syncDashboardCard(repoPath: string) {
  void useWorkspaceStore.getState().refreshSingleProjectByPath(repoPath);
}

function pickMatchingWorkingFile(
  files: FileChange[],
  selectedFilePath: string | null,
  selectedFileStaged: boolean
): FileChange | null {
  return (
    files.find((f) => f.path === selectedFilePath && f.isStaged === selectedFileStaged) ??
    files.find((f) => f.path === selectedFilePath) ??
    files[0] ??
    null
  );
}

function resolveDefaultHistoryCommitId(
  files: FileChange[],
  graphNodes: GraphNode[],
  currentSelectedId: string | null
): string | null {
  if (currentSelectedId === UNCOMMITTED_COMMIT_ID) {
    return files.length > 0 ? UNCOMMITTED_COMMIT_ID : graphNodes[0]?.commit.id ?? null;
  }
  if (currentSelectedId) {
    return currentSelectedId;
  }
  if (files.length > 0) {
    return UNCOMMITTED_COMMIT_ID;
  }
  return graphNodes[0]?.commit.id ?? null;
}

function createDefaultSession(): RepoSessionSnapshot {
  const configuredPageSize =
    useWorkspaceStore.getState().settings.commitGraphPageSize || INITIAL_GRAPH_LIMIT;
  return {
    ...DEFAULT_SESSION,
    graphLimit: configuredPageSize,
  };
}

let pendingCommitFiles: { repoPath: string; id: string } | null = null;
let pendingCommitDiff: symbol | null = null;
let workingDiffRequest = 0;

export const useRepoStore = create<RepoState>((set, get) => ({
  currentRepoPath: null,
  sessions: {},

  setRepoPath: (nextRepoPath) => {
    const state = get();
    if (state.currentRepoPath === nextRepoPath) return;

    pendingCommitFiles = null;
    pendingCommitDiff = null;
    workingDiffRequest += 1;
    const updatedSessions = saveCurrentSession(state);
    const restored = updatedSessions[nextRepoPath] ?? createDefaultSession();

    set({
      sessions: updatedSessions,
      currentRepoPath: nextRepoPath,
      ...(state.resetTarget ? { activeModal: null, resetTarget: null, resetComparison: null } : {}),
      viewMode: restored.viewMode,
      selectedFilePath: restored.selectedFilePath,
      selectedFileStaged: restored.selectedFileStaged,
      commitSummary: restored.commitSummary,
      commitDescription: restored.commitDescription,
      amend: restored.amend,
      pushAfterCommit: restored.pushAfterCommit,
      selectedCommitId: restored.selectedCommitId,
      files: restored.files,
      activeDiff: restored.activeDiff,
      branches: restored.branches,
      remotes: restored.remotes,
      tags: restored.tags,
      stashes: restored.stashes,
      worktrees: restored.worktrees,
      bisectState: restored.bisectState,
      quickUndoCandidate: restored.quickUndoCandidate,
      graphNodes: restored.graphNodes,
      graphLimit: restored.graphLimit,
      hasMoreGraph: restored.hasMoreGraph,
      selectedCommitFiles: restored.selectedCommitFiles,
      selectedCommitFilePath: restored.selectedCommitFilePath,
      selectedCommitDiff: restored.selectedCommitDiff,
      loaded: restored.loaded,
      lastFetchedAt: restored.lastFetchedAt,
      loadingFiles: false,
      loadingDiff: false,
    });

    if (!restored.loaded) {
      void get()
        .loadRepoData()
        .then(() => get().silentFetchRepo(nextRepoPath));
    } else if (Date.now() - restored.lastFetchedAt > SESSION_STALE_MS) {
      void get().loadRepoData({ silent: true });
    } else if (restored.viewMode === 'history') {
      const targetId = resolveDefaultHistoryCommitId(
        restored.files,
        restored.graphNodes,
        restored.selectedCommitId
      );
      if (targetId === UNCOMMITTED_COMMIT_ID) {
        if (!restored.activeDiff || restored.selectedCommitId !== UNCOMMITTED_COMMIT_ID) {
          void get().setSelectedCommitId(UNCOMMITTED_COMMIT_ID);
        }
      } else if (
        targetId &&
        (targetId !== restored.selectedCommitId || restored.selectedCommitFiles === null)
      ) {
        void get().setSelectedCommitId(targetId);
      } else if (targetId && restored.selectedCommitFilePath && !restored.selectedCommitDiff) {
        void get().selectCommitFile(restored.selectedCommitFilePath);
      } else if (!targetId && restored.selectedCommitId !== null) {
        void get().setSelectedCommitId(null);
      }
    } else if (restored.viewMode === 'status' && restored.selectedFilePath && !restored.activeDiff) {
      void get().selectFile(restored.selectedFilePath, restored.selectedFileStaged);
    }
  },

  pruneSessions: (openRepoPaths) => {
    const keep = new Set(openRepoPaths);
    const { currentRepoPath } = get();
    if (
      currentRepoPath &&
      !keep.has(currentRepoPath) &&
      useWorkspaceStore.getState().projects.some((p) => p.localPath === currentRepoPath && isNonRepo(p))
    ) {
      set({ ...createDefaultSession(), currentRepoPath: null, activeModal: null });
    }
    set((state) => {
      let changed = false;
      const next: Record<string, RepoSessionSnapshot> = {};
      for (const [path, snap] of Object.entries(state.sessions)) {
        if (keep.has(path) || path === state.currentRepoPath) {
          next[path] = snap;
        } else {
          changed = true;
        }
      }
      return changed ? { sessions: next } : state;
    });
  },

  focusProjectCommit: (repoPath, commitId) => {
    const state = get();
    const updatedSessions = saveCurrentSession(state);
    const base = updatedSessions[repoPath] ?? createDefaultSession();
    const nextSession: RepoSessionSnapshot = {
      ...base,
      viewMode: 'history',
      selectedCommitId: commitId,
      selectedCommitFiles: null,
      selectedCommitFilePath: null,
      selectedCommitDiff: null,
    };

    if (state.currentRepoPath === repoPath) {
      set({
        sessions: { ...updatedSessions, [repoPath]: nextSession },
        viewMode: 'history',
      });
      void get().setSelectedCommitId(commitId);
      return;
    }

    set({
      sessions: { ...updatedSessions, [repoPath]: nextSession },
    });
  },

  viewMode: 'history',
  setViewMode: (viewMode) => {
    set({ viewMode });
    set((s) => ({ sessions: saveCurrentSession(s) }));

    const state = get();
    if (viewMode === 'status') {
      if (state.files.length > 0 && !state.activeDiff) {
        const target = pickMatchingWorkingFile(
          state.files,
          state.selectedFilePath,
          state.selectedFileStaged
        );
        if (target) {
          void get().selectFile(target.path, target.isStaged);
        }
      }
    } else if (viewMode === 'history') {
      const targetCommit = resolveDefaultHistoryCommitId(
        state.files,
        state.graphNodes,
        state.selectedCommitId
      );
      if (targetCommit === UNCOMMITTED_COMMIT_ID) {
        if (!state.activeDiff || state.selectedCommitId !== UNCOMMITTED_COMMIT_ID) {
          void get().setSelectedCommitId(UNCOMMITTED_COMMIT_ID);
        }
      } else if (
        targetCommit &&
        (targetCommit !== state.selectedCommitId || state.selectedCommitFiles === null)
      ) {
        void get().setSelectedCommitId(targetCommit);
      } else if (!targetCommit && state.selectedCommitId !== null) {
        void get().setSelectedCommitId(null);
      }
    }
  },

  files: [],
  selectedFilePath: null,
  selectedFileStaged: false,
  activeDiff: null,
  loadingFiles: false,
  loadingDiff: false,

  branches: [],
  remotes: [],
  tags: [],
  stashes: [],
  worktrees: [],
  bisectState: null,
  quickUndoCandidate: null,
  graphNodes: [],
  graphLimit: INITIAL_GRAPH_LIMIT,
  hasMoreGraph: false,
  selectedCommitId: null,
  selectedCommitFiles: null,
  selectedCommitFilePath: null,
  selectedCommitDiff: null,
  loaded: false,
  lastFetchedAt: 0,

  setSelectedCommitId: async (id) => {
    const {
      currentRepoPath, files, selectedFilePath, selectedFileStaged,
      selectedCommitId, selectedCommitFiles,
    } = get();
    const alreadyLoading = pendingCommitFiles?.repoPath === currentRepoPath && pendingCommitFiles?.id === id;
    if (
      id && id !== UNCOMMITTED_COMMIT_ID && id === selectedCommitId &&
      (selectedCommitFiles !== null || alreadyLoading)
    ) {
      return;
    }

    pendingCommitFiles = null;
    pendingCommitDiff = null;
    set({
      selectedCommitId: id,
      selectedCommitFiles: null,
      selectedCommitFilePath: null,
      selectedCommitDiff: null,
    });
    if (!currentRepoPath || !id) {
      set((s) => ({ sessions: saveCurrentSession(s) }));
      return;
    }

    if (id === UNCOMMITTED_COMMIT_ID) {
      const target = pickMatchingWorkingFile(files, selectedFilePath, selectedFileStaged);
      if (target) {
        void get().selectFile(target.path, target.isStaged);
      } else {
        set((s) => ({
          selectedFilePath: null,
          activeDiff: null,
          sessions: saveCurrentSession(s),
        }));
      }
      return;
    }

    const request = { repoPath: currentRepoPath, id };
    pendingCommitFiles = request;
    try {
      const files = await tauriApi.getCommitFiles(currentRepoPath, id);
      if (pendingCommitFiles !== request) return;
      const firstPath = files[0]?.path ?? null;
      set({ selectedCommitFiles: files });
      if (firstPath) {
        await get().selectCommitFile(firstPath);
      } else {
        set((s) => ({ sessions: saveCurrentSession(s) }));
      }
    } catch {
      // ignore read errors on stale commits
    } finally {
      if (pendingCommitFiles === request) pendingCommitFiles = null;
    }
  },

  selectCommitFile: async (filePath, allowLarge = false) => {
    const { currentRepoPath, selectedCommitId } = get();
    if (!currentRepoPath || !selectedCommitId || selectedCommitId === UNCOMMITTED_COMMIT_ID) return;
    const request = Symbol();
    pendingCommitDiff = request;
    if (get().selectedCommitFilePath !== filePath) {
      set({ selectedCommitFilePath: filePath, selectedCommitDiff: null });
    }
    try {
      const diff = await tauriApi.getCommitFileDiff(
        currentRepoPath,
        selectedCommitId,
        filePath,
        allowLarge
      );
      if (pendingCommitDiff === request) {
        set({ selectedCommitDiff: diff });
        set((s) => ({ sessions: saveCurrentSession(s) }));
      }
    } catch (e: unknown) {
      if (pendingCommitDiff === request) {
        toast.error(i18n.t('repo:toast.loadCommitDiffFailed', { error: String(e) }));
      }
    } finally {
      if (pendingCommitDiff === request) pendingCommitDiff = null;
    }
  },

  loadMoreGraph: async () => {
    const { currentRepoPath, graphNodes } = get();
    if (!currentRepoPath) return;
    const pageSize = useWorkspaceStore.getState().settings.commitGraphPageSize || 300;
    const nextLimit = graphNodes.length + pageSize;
    try {
      const nextNodes = await tauriApi.getCommitGraph(currentRepoPath, nextLimit, 0);
      set({
        graphNodes: nextNodes,
        graphLimit: nextLimit,
        hasMoreGraph: nextNodes.length >= nextLimit,
      });
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.loadMoreFailed', { error: String(e) }));
    }
  },

  checkoutBranch: async (branchName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCheckout(currentRepoPath, branchName, false);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git checkout ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.switchedBranch', { branch: branchName }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.checkoutFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.checkoutError', { error: String(e) }));
      return false;
    }
  },

  createBranch: async (branchName: string, checkout = true, startPoint?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCreateBranch(
        currentRepoPath,
        branchName,
        checkout,
        startPoint
      );
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git branch ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.branchCreated', { branch: branchName }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.createBranchFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.createBranchError', { error: String(e) }));
      return false;
    }
  },

  deleteBranch: async (branchName: string, force = false, confirmBranch?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return { ok: false };
    try {
      const res = await tauriApi.gitDeleteBranch(currentRepoPath, branchName, force, confirmBranch);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git branch ${force ? '-D' : '-d'} ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.branchDeleted', { branch: branchName }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return { ok: true };
      }
      const unmerged = res.stderr.toLowerCase().includes('not fully merged');
      if (!unmerged) {
        toast.error(i18n.t('repo:toast.deleteBranchFailed', { error: res.stderr }));
      }
      return { ok: false, unmerged };
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.deleteBranchError', { error: String(e) }));
      return { ok: false };
    }
  },

  deleteRemoteBranch: async (remote: string, branchName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    const fullRemoteName = `${remote}/${branchName}`;
    try {
      const res = await tauriApi.gitDeleteRemoteBranch(currentRepoPath, remote, branchName);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git push ${remote} --delete ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.remoteBranchDeleted', { branch: fullRemoteName }));
        await get().loadRepoData({ silent: true });
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.deleteRemoteBranchFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.deleteRemoteBranchFailed', { error: String(e) }));
      return false;
    }
  },

  mergeBranch: async (branchName: string, noFf = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitMerge(currentRepoPath, branchName, noFf);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git merge ${noFf ? '--no-ff ' : ''}${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData();
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.mergedBranch', { branch: branchName }));
        return true;
      }
      toast.error(i18n.t('repo:toast.mergeFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.mergeError', { error: String(e) }));
      return false;
    }
  },

  cherryPickCommit: async (commitId: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    const sha = commitId.slice(0, 7);
    try {
      const res = await tauriApi.gitCherryPick(currentRepoPath, commitId);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git cherry-pick ${sha}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.cherryPickDone', { sha }));
        return true;
      }
      toast.error(i18n.t('repo:toast.cherryPickFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.cherryPickFailed', { error: String(e) }));
      return false;
    }
  },

  revertCommit: async (commitId: string, mainline?: number) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    const sha = commitId.slice(0, 7);
    try {
      const res = await tauriApi.gitRevertCommit(currentRepoPath, commitId, mainline);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git revert ${sha}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.revertDone', { sha }));
        return true;
      }
      toast.error(i18n.t('repo:toast.revertFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.revertFailed', { error: String(e) }));
      return false;
    }
  },

  resetToCommit: async (
    commitId: string,
    mode: ResetMode,
    confirmBranch?: string
  ) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    const sha = commitId.slice(0, 7);
    try {
      const res = await tauriApi.gitResetToCommit(currentRepoPath, commitId, mode, confirmBranch);
      const prefix = 'RESET_UNTRACKED:';
      if (res.stderr.startsWith(prefix)) {
        res.stderr = i18n.t('repo:remoteReset.untrackedConflict', { path: res.stderr.slice(prefix.length) });
      }
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git reset --${mode} ${sha}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.resetDone', { mode, sha }));
        return true;
      }
      toast.error(i18n.t('repo:toast.resetFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.resetFailed', { error: String(e) }));
      return false;
    }
  },

  rebaseOnto: async (upstream: string, confirmBranch?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    const sha = upstream.slice(0, 7);
    try {
      const res = await tauriApi.gitRebase(currentRepoPath, upstream, confirmBranch);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git rebase ${sha}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.rebaseDone', { sha }));
        return true;
      }
      toast.error(i18n.t('repo:toast.rebaseFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.rebaseFailed', { error: String(e) }));
      return false;
    }
  },

  renameBranch: async (oldName: string, newName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitRenameBranch(currentRepoPath, oldName, newName);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git branch -m ${oldName} ${newName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.renamedBranch', { oldName, newName }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.renameFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.renameError', { error: String(e) }));
      return false;
    }
  },

  createTag: async (tagName: string, message?: string, targetCommit?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCreateTag(currentRepoPath, tagName, message, targetCommit);
      if (res.success) {
        toast.success(i18n.t('repo:toast.tagCreated', { tag: tagName }));
        await get().loadRepoData();
        return true;
      }
      toast.error(i18n.t('repo:toast.createTagFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.createTagError', { error: String(e) }));
      return false;
    }
  },

  pushTag: async (tagName?: string, remote?: string) => {
    const { currentRepoPath, remotes } = get();
    if (!currentRepoPath) return false;
    const targetRemote = resolveRemoteName(remotes, remote);
    try {
      const res = await tauriApi.gitPushTag(currentRepoPath, targetRemote, tagName);
      if (get().currentRepoPath !== currentRepoPath) {
        invalidateBackgroundRepo(currentRepoPath);
        return res.success;
      }
      set({
        lastCmdResult: {
          ...res,
          commandLabel: tagName
            ? `git push ${targetRemote} ${tagName}`
            : `git push ${targetRemote} --tags`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.transferNotice && !res.success) {
        toast(res.transferNotice);
        return false;
      }
      if (res.success) {
        toast.success(
          tagName
            ? i18n.t('repo:toast.tagPushed', { tag: tagName })
            : i18n.t('repo:toast.allTagsPushed')
        );
        return true;
      }
      toast.error(i18n.t('repo:toast.pushTagFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.pushTagError', { error: String(e) }));
      return false;
    }
  },

  deleteTag: async (tagName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitDeleteTag(currentRepoPath, tagName);
      if (res.success) {
        toast.success(i18n.t('repo:toast.tagDeleted', { tag: tagName }));
        await get().loadRepoData();
        return true;
      }
      toast.error(i18n.t('repo:toast.deleteTagFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.deleteTagError', { error: String(e) }));
      return false;
    }
  },

  deleteRemoteTag: async (tagName: string, remote?: string) => {
    const { currentRepoPath, remotes } = get();
    if (!currentRepoPath) return false;
    const targetRemote = resolveRemoteName(remotes, remote);
    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitDeleteRemoteTag(currentRepoPath, targetRemote, tagName);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: `git push ${targetRemote} :refs/tags/${tagName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.remoteTagDeleted', { tag: tagName }));
        return true;
      }
      toast.error(i18n.t('repo:toast.deleteRemoteTagFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      set({ executingCmd: false });
      toast.error(i18n.t('repo:toast.deleteRemoteTagError', { error: String(e) }));
      return false;
    }
  },

  setBranchUpstream: async (branchName: string, upstream?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitSetBranchUpstream(currentRepoPath, branchName, upstream);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: upstream
            ? `git branch --set-upstream-to=${upstream} ${branchName}`
            : `git branch --unset-upstream ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(
          upstream
            ? i18n.t('repo:toast.upstreamSet', { branch: branchName, upstream })
            : i18n.t('repo:toast.upstreamUnset', { branch: branchName })
        );
        return true;
      }
      toast.error(i18n.t('repo:toast.setUpstreamFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.setUpstreamFailed', { error: String(e) }));
      return false;
    }
  },

  applyStash: async (index = 0) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashApply(currentRepoPath, index);
      if (res.success) {
        toast.success(i18n.t('repo:toast.stashApplied', { index }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.stashApplyFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stashApplyError', { error: String(e) }));
      return false;
    }
  },

  popStash: async (index = 0) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashPop(currentRepoPath, index);
      if (res.success) {
        toast.success(i18n.t('repo:toast.stashPopped'));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(i18n.t('repo:toast.stashPopFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stashPopError', { error: String(e) }));
      return false;
    }
  },

  dropStash: async (index: number) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashDrop(currentRepoPath, index);
      if (res.success) {
        toast.success(i18n.t('repo:toast.stashDropped'));
        await get().loadRepoData();
        return true;
      }
      toast.error(i18n.t('repo:toast.stashDropFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stashDropError', { error: String(e) }));
      return false;
    }
  },

  addWorktree: async (
    targetPath: string,
    branch: string,
    createNewBranch: boolean,
    baseRef?: string
  ) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitAddWorktree(
        currentRepoPath,
        targetPath,
        branch,
        createNewBranch,
        baseRef
      );
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git worktree add ${branch}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.worktreeAdded', { branch }));
        await get().loadRepoData({ silent: true });
        return true;
      }
      toast.error(i18n.t('repo:toast.worktreeAddFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.worktreeAddFailed', { error: String(e) }));
      return false;
    }
  },

  removeWorktree: async (worktreePath: string, force = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitRemoveWorktree(currentRepoPath, worktreePath, force);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git worktree remove ${worktreePath}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(i18n.t('repo:toast.worktreeRemoved'));
        await get().loadRepoData({ silent: true });
        return true;
      }
      toast.error(i18n.t('repo:toast.worktreeRemoveFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.worktreeRemoveFailed', { error: String(e) }));
      return false;
    }
  },

  pruneWorktrees: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitPruneWorktrees(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.worktreesPruned'));
        await get().loadRepoData({ silent: true });
        return true;
      }
      toast.error(i18n.t('repo:toast.worktreePruneFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.worktreePruneFailed', { error: String(e) }));
      return false;
    }
  },

  startBisect: async (badRef: string, goodRef: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitBisectStart(currentRepoPath, badRef, goodRef);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git bisect start ${badRef} ${goodRef}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.bisectStarted'));
        return true;
      }
      toast.error(i18n.t('repo:toast.bisectFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.bisectFailed', { error: String(e) }));
      return false;
    }
  },

  stepBisect: async (verdict: 'good' | 'bad' | 'skip') => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitBisectStep(currentRepoPath, verdict);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git bisect ${verdict}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        return true;
      }
      toast.error(i18n.t('repo:toast.bisectFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.bisectFailed', { error: String(e) }));
      return false;
    }
  },

  resetBisect: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitBisectReset(currentRepoPath);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: 'git bisect reset',
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.bisectReset'));
        return true;
      }
      toast.error(i18n.t('repo:toast.bisectFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.bisectFailed', { error: String(e) }));
      return false;
    }
  },

  commitSummary: '',
  setCommitSummary: (commitSummary) => {
    set({ commitSummary });
    set((s) => ({ sessions: saveCurrentSession(s) }));
  },
  commitDescription: '',
  setCommitDescription: (commitDescription) => {
    set({ commitDescription });
    set((s) => ({ sessions: saveCurrentSession(s) }));
  },
  amend: false,
  setAmend: (amend) => {
    set({ amend });
    set((s) => ({ sessions: saveCurrentSession(s) }));
  },
  pushAfterCommit: false,
  setPushAfterCommit: (pushAfterCommit) => {
    set({ pushAfterCommit });
    set((s) => ({ sessions: saveCurrentSession(s) }));
  },
  isCommitting: false,

  activeModal: null,
  resetTarget: null,
  resetComparison: null,
  openRemoteReset: (resetTarget) => set({ activeModal: 'remoteReset', resetTarget, resetComparison: null }),
  pushPreset: null,
  stashPresetIndex: null,
  rebaseBaseCommitId: null,
  bisectPresetBad: null,
  setActiveModal: (activeModal) =>
    set(
      activeModal === null
        ? {
            activeModal: null,
            resetTarget: null,
            resetComparison: null,
            pushPreset: null,
            stashPresetIndex: null,
            rebaseBaseCommitId: null,
            bisectPresetBad: null,
          }
        : { activeModal }
    ),
  openPushModal: (preset) =>
    set({
      pushPreset: preset ?? null,
      activeModal: 'push',
    }),
  openStashModal: (index) =>
    set({
      stashPresetIndex: typeof index === 'number' ? index : null,
      activeModal: 'stash',
    }),
  openInteractiveRebase: (baseCommitId) =>
    set({
      rebaseBaseCommitId: baseCommitId ?? null,
      activeModal: 'interactiveRebase',
    }),
  openBisectModal: (badRef) =>
    set({
      bisectPresetBad: badRef ?? null,
      activeModal: 'bisect',
    }),
  executingCmd: false,
  lastCmdResult: null,
  clearCmdResult: () => set({ lastCmdResult: null }),

  loadRepoData: async (opts) => {
    const { currentRepoPath, graphLimit, loaded } = get();
    if (!currentRepoPath) return;

    const silent = Boolean(opts?.silent) || loaded;
    if (!silent) {
      set({ loadingFiles: true });
    }

    try {
      const fastPromise = Promise.allSettled([
        tauriApi.getStatusFiles(currentRepoPath),
        tauriApi.getBranches(currentRepoPath),
        tauriApi.getRemotes(currentRepoPath),
        tauriApi.getTags(currentRepoPath),
        tauriApi.getStashes(currentRepoPath),
        tauriApi.getWorktrees(currentRepoPath),
        tauriApi.getBisectState(currentRepoPath),
        tauriApi.getReflog(currentRepoPath, 5),
      ]);
      const graphPromise = tauriApi.getCommitGraph(currentRepoPath, graphLimit, 0);

      const [
        filesRes,
        branchesRes,
        remotesRes,
        tagsRes,
        stashesRes,
        worktreesRes,
        bisectRes,
        reflogRes,
      ] = await fastPromise;
      if (get().currentRepoPath !== currentRepoPath) return;

      const files =
        filesRes.status === 'fulfilled' ? filesRes.value : get().files;
      const branches =
        branchesRes.status === 'fulfilled' ? branchesRes.value : get().branches;
      const remotes =
        remotesRes.status === 'fulfilled' ? remotesRes.value : get().remotes;
      const tags =
        tagsRes.status === 'fulfilled' ? tagsRes.value : get().tags;
      const stashes =
        stashesRes.status === 'fulfilled' ? stashesRes.value : get().stashes;
      const worktrees =
        worktreesRes.status === 'fulfilled' ? worktreesRes.value : get().worktrees;
      const bisectState =
        bisectRes.status === 'fulfilled' ? bisectRes.value : get().bisectState;
      const quickUndoCandidate =
        reflogRes.status === 'fulfilled'
          ? findQuickUndoCandidate(reflogRes.value)
          : get().quickUndoCandidate;

      if (filesRes.status === 'rejected' && !silent) {
        toast.error(i18n.t('repo:toast.loadStatusError', { error: String(filesRes.reason) }));
      }

      set({
        files,
        branches,
        remotes,
        tags,
        stashes,
        worktrees,
        bisectState,
        quickUndoCandidate,
      });

      const currentStateBeforeGraph = get();
      if (
        currentStateBeforeGraph.viewMode === 'status' ||
        (currentStateBeforeGraph.viewMode === 'history' &&
          currentStateBeforeGraph.selectedCommitId === UNCOMMITTED_COMMIT_ID)
      ) {
        const { selectedFilePath, selectedFileStaged } = currentStateBeforeGraph;
        const matchingCurrent = pickMatchingWorkingFile(
          files,
          selectedFilePath,
          selectedFileStaged
        );
        if (matchingCurrent) {
          void get().selectFile(matchingCurrent.path, matchingCurrent.isStaged, false, opts?.silent);
        } else {
          workingDiffRequest += 1;
          set({ selectedFilePath: null, activeDiff: null, loadingDiff: false });
        }
      }

      let graphNodes = get().graphNodes;
      try {
        graphNodes = await graphPromise;
      } catch (graphErr: unknown) {
        if (get().currentRepoPath !== currentRepoPath) return;
        toast.error(i18n.t('repo:toast.loadGraphError', { error: String(graphErr) }));
      }

      if (get().currentRepoPath !== currentRepoPath) return;

      set({
        graphNodes,
        hasMoreGraph: graphNodes.length >= graphLimit,
        loadingFiles: false,
        loaded: true,
        lastFetchedAt: Date.now(),
      });
      set((s) => ({ sessions: saveCurrentSession(s) }));

      const {
        viewMode, selectedCommitId, selectedCommitFiles, selectedCommitFilePath, selectedCommitDiff,
      } = get();
      if (viewMode === 'history') {
        const nextCommitId = resolveDefaultHistoryCommitId(files, graphNodes, selectedCommitId);
        if (nextCommitId === UNCOMMITTED_COMMIT_ID) {
          if (selectedCommitId !== UNCOMMITTED_COMMIT_ID) {
            void get().setSelectedCommitId(UNCOMMITTED_COMMIT_ID);
          }
        } else if (nextCommitId && (nextCommitId !== selectedCommitId || selectedCommitFiles === null)) {
          void get().setSelectedCommitId(nextCommitId);
        } else if (nextCommitId && selectedCommitFilePath && !selectedCommitDiff && !pendingCommitDiff) {
          void get().selectCommitFile(selectedCommitFilePath);
        } else if (!nextCommitId && selectedCommitId !== null) {
          void get().setSelectedCommitId(null);
        }
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.loadRepoFailed', { error: String(e) }));
      set({ loadingFiles: false });
    }
  },

  selectFile: async (filePath, staged, allowLarge = false, silent = false) => {
    const { currentRepoPath, selectedFilePath, selectedFileStaged, activeDiff, loadingDiff } = get();
    if (!currentRepoPath) return;

    const sameSelection = selectedFilePath === filePath && selectedFileStaged === staged;
    if (silent && sameSelection && loadingDiff) return;
    const request = ++workingDiffRequest;
    set({
      selectedFilePath: filePath,
      selectedFileStaged: staged,
      activeDiff: sameSelection ? activeDiff : null,
      loadingDiff: !silent || !sameSelection || !activeDiff,
    });
    set((s) => ({ sessions: saveCurrentSession(s) }));

    try {
      const diff = await tauriApi.getFileDiff(currentRepoPath, filePath, staged, allowLarge);
      if (workingDiffRequest === request) {
        set({ activeDiff: diff, loadingDiff: false });
      }
    } catch (e: unknown) {
      if (workingDiffRequest === request) {
        if (!silent) toast.error(i18n.t('repo:toast.loadDiffFailed', { error: String(e) }));
        set({ loadingDiff: false });
      }
    }
  },

  stageFile: async (filePath: string) => {
    const { currentRepoPath, selectFile } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitStageFile(currentRepoPath, filePath);
      if (res.success) {
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        void selectFile(filePath, true);
      } else {
        toast.error(i18n.t('repo:toast.stageFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stageFailed', { error: String(e) }));
    }
  },

  stageFiles: async (filePaths: string[]) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath || filePaths.length === 0) return;
    try {
      let succeededCount = 0;
      let failedCount = 0;
      let firstError = '';
      for (const fp of filePaths) {
        const res = await tauriApi.gitStageFile(currentRepoPath, fp);
        if (res.success) {
          succeededCount += 1;
        } else {
          failedCount += 1;
          if (!firstError) {
            firstError = res.stderr || res.stdout || fp;
          }
        }
      }
      await get().loadRepoData();
      syncDashboardCard(currentRepoPath);
      if (failedCount === 0) {
        toast.success(i18n.t('repo:toast.stagedBatch', { count: succeededCount }));
      } else if (succeededCount > 0) {
        toast.error(
          i18n.t('repo:toast.batchStagePartial', {
            succeeded: succeededCount,
            failed: failedCount,
            error: firstError,
          })
        );
      } else {
        toast.error(i18n.t('repo:toast.batchStageFailed', { error: firstError }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.batchStageFailed', { error: String(e) }));
    }
  },

  unstageFile: async (filePath: string) => {
    const { currentRepoPath, selectFile } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitUnstageFile(currentRepoPath, filePath);
      if (res.success) {
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        void selectFile(filePath, false);
      } else {
        toast.error(i18n.t('repo:toast.unstageFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.unstageFailed', { error: String(e) }));
    }
  },

  discardFile: async (filePath: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitDiscardFile(currentRepoPath, filePath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.discarded', { path: filePath }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(i18n.t('repo:toast.discardFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.discardFailed', { error: String(e) }));
    }
  },

  discardFiles: async (filePaths: string[]) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath || filePaths.length === 0) return;
    try {
      for (const fp of filePaths) {
        const res = await tauriApi.gitDiscardFile(currentRepoPath, fp);
        if (!res.success) {
          toast.error(i18n.t('repo:toast.batchDiscardFailed', { error: res.stderr }));
          await get().loadRepoData();
          syncDashboardCard(currentRepoPath);
          return;
        }
      }
      await get().loadRepoData();
      syncDashboardCard(currentRepoPath);
      toast.success(i18n.t('repo:toast.discardedBatch', { count: filePaths.length }));
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.batchDiscardFailed', { error: String(e) }));
    }
  },

  applyHunkAction: async (
    filePath: string,
    hunk: DiffHunk,
    action: 'stage' | 'unstage' | 'discard',
    selectedLineIndices?: number[]
  ) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitApplyHunk(
        currentRepoPath,
        filePath,
        hunk,
        action,
        selectedLineIndices
      );
      if (res.success) {
        await get().loadRepoData({ silent: true });
        syncDashboardCard(currentRepoPath);
        if (action === 'discard') {
          toast.success(i18n.t('repo:toast.hunkDiscarded'));
        }
        return true;
      }
      toast.error(i18n.t('repo:toast.hunkActionFailed', { error: res.stderr || res.stdout }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.hunkActionFailed', { error: String(e) }));
      return false;
    }
  },

  stopTrackingFile: async (filePath: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitStopTracking(currentRepoPath, filePath);
      if (res.success) {
        toast.success(i18n.t('repo:toast.stoppedTracking', { path: filePath }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(i18n.t('repo:toast.stopTrackingFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stopTrackingFailed', { error: String(e) }));
    }
  },

  deleteDiskFile: async (filePath: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      await tauriApi.deleteRepoFile(currentRepoPath, filePath);
      toast.success(i18n.t('repo:toast.deletedDiskFile', { path: filePath }));
      await get().loadRepoData();
      syncDashboardCard(currentRepoPath);
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.deleteDiskFileFailed', { error: String(e) }));
    }
  },

  resolveConflict: async (filePath: string, strategy: 'ours' | 'theirs') => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitResolveConflict(currentRepoPath, filePath, strategy);
      if (res.success) {
        toast.success(i18n.t('repo:toast.resolvedConflict', { path: filePath }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(i18n.t('repo:toast.resolveConflictFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.resolveConflictFailed', { error: String(e) }));
    }
  },

  ignoreFile: async (pattern: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.addToGitignore(currentRepoPath, pattern);
      if (res.success) {
        toast.success(i18n.t('repo:toast.ignored', { pattern }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(i18n.t('repo:toast.ignoreFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.ignoreFailed', { error: String(e) }));
    }
  },

  stageAll: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitStageFile(currentRepoPath, '.');
      if (res.success) {
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        toast.success(i18n.t('repo:toast.stagedAll'));
      } else {
        toast.error(i18n.t('repo:toast.stageAllFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.stageAllFailed', { error: String(e) }));
    }
  },

  unstageAll: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitUnstageFile(currentRepoPath, '.');
      if (res.success) {
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        toast.success(i18n.t('repo:toast.unstagedAll'));
      } else {
        toast.error(i18n.t('repo:toast.unstageAllFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.unstageAllFailed', { error: String(e) }));
    }
  },

  commitChanges: async () => {
    const {
      currentRepoPath,
      commitSummary,
      commitDescription,
      amend,
      pushAfterCommit,
      doPush,
    } = get();
    if (!currentRepoPath) return false;

    const message = commitDescription.trim()
      ? `${commitSummary.trim()}\n\n${commitDescription.trim()}`
      : commitSummary.trim();

    if (!message && !amend) {
      toast.error(i18n.t('repo:toast.enterCommitMsg'));
      return false;
    }

    set({ isCommitting: true });
    try {
      const res = await tauriApi.gitCommit(currentRepoPath, message, amend);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: amend ? 'git commit --amend' : 'git commit',
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(amend ? i18n.t('repo:toast.amended') : i18n.t('repo:toast.committed'));
        set({
          commitSummary: '',
          commitDescription: '',
          amend: false,
          isCommitting: false,
        });
        set((s) => ({ sessions: saveCurrentSession(s) }));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);

        if (pushAfterCommit) {
          const currBranch = get().branches.find((b) => !b.isRemote && b.isCurrent);
          const needsUpstream = Boolean(currBranch && !currBranch.upstream);
          void doPush(undefined, currBranch?.name, needsUpstream);
        }
        return true;
      }
      toast.error(i18n.t('repo:toast.commitFailed', { error: res.stderr }));
      set({ isCommitting: false });
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.commitFailed', { error: String(e) }));
      set({ isCommitting: false });
      return false;
    }
  },

  silentFetchRepo: async (targetRepoPath: string) => {
    if (!targetRepoPath || inFlightSilentFetches.has(targetRepoPath)) return;
    if (!isRepoPathTrusted(targetRepoPath)) return;

    const state = get();
    const remotes =
      state.currentRepoPath === targetRepoPath
        ? state.remotes
        : state.sessions[targetRepoPath]?.remotes;
    if (!remotes || remotes.length === 0) return;

    const branches = state.currentRepoPath === targetRepoPath
      ? state.branches
      : state.sessions[targetRepoPath]?.branches;
    const remoteName = pullSource(branches?.find((branch) => branch.isCurrent), remotes).remote;
    inFlightSilentFetches.add(targetRepoPath);
    try {
      const res = await tauriApi.silentFetch(targetRepoPath, remoteName);
      if (!res.success) return;

      if (get().currentRepoPath === targetRepoPath) {
        await get().loadRepoData({ silent: true });
      } else if (get().sessions[targetRepoPath]) {
        set((s) => {
          const existing = s.sessions[targetRepoPath];
          if (!existing) return s;
          return {
            sessions: {
              ...s.sessions,
              [targetRepoPath]: { ...existing, lastFetchedAt: 0 },
            },
          };
        });
      }
      syncDashboardCard(targetRepoPath);
    } catch {
      // Best-effort silent fetch on tab open; network errors must not block opening the repo.
    } finally {
      inFlightSilentFetches.delete(targetRepoPath);
    }
  },

  doFetch: async (remote) => {
    const { currentRepoPath, remotes } = get();
    if (!currentRepoPath) return;
    if (!remotes.length) {
      toast.error(i18n.t('dashboard:toast.noRemote'));
      return;
    }
    const source = remote ?? (remotes.length === 1 ? remotes[0].name : undefined);
    const prune = useWorkspaceStore.getState().settings.fetchPrune;
    try {
      const res = await tauriApi.gitFetch(currentRepoPath, source, prune);
      if (get().currentRepoPath !== currentRepoPath) {
        invalidateBackgroundRepo(currentRepoPath);
        return;
      }
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git fetch ${prune ? '--prune ' : ''}${source ?? '--all'}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      // Some remotes may have completed even if another failed or was cancelled.
      await get().loadRepoData({ silent: true });
      syncDashboardCard(currentRepoPath);
      if (res.transferNotice && !res.success) {
        toast(res.transferNotice);
      } else if (res.success) {
        toast.success(i18n.t('repo:toast.fetchDone'));
      } else {
        toast.error(i18n.t('repo:toast.fetchFailed', { error: res.stderr }));
      }
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.fetchError', { error: String(e) }));
    }
  },

  doPull: async (remote, branch, rebase, ffOnly = false, stash) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    try {
      const expectedBranch = get().branches.find((item) => item.isCurrent && !item.isRemote)?.name;
      const res = await tauriApi.gitPull(currentRepoPath, remote, branch, rebase, ffOnly, expectedBranch, stash);
      if (res.savedStash) {
        toast(i18n.t('repo:pullRecovery.saved', { id: res.savedStash.slice(0, 8) }), { duration: 6500 });
      }
      if (get().currentRepoPath !== currentRepoPath) {
        invalidateBackgroundRepo(currentRepoPath);
        return res.success;
      }
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git pull ${rebase ? '--rebase' : ffOnly ? '--ff-only' : '--no-rebase --ff'} ${remote} ${branch}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      // Pull may have fetched a rewritten upstream even if integration failed.
      await get().loadRepoData({ silent: !res.success });
      syncDashboardCard(currentRepoPath);
      if (res.transferNotice && !res.success) {
        toast(res.transferNotice);
        return false;
      }
      if (res.success) {
        toast.success(i18n.t('repo:toast.pullDone'));
        return true;
      }
      if (res.blockage && get().activeModal === 'pull' && get().currentRepoPath === currentRepoPath) {
        return res.blockage;
      }
      if (res.stderr === 'PULL_NO_STASH' || res.stderr === 'PULL_STATE_CHANGED') {
        toast.error(i18n.t(res.stderr === 'PULL_NO_STASH' ? 'repo:pullRecovery.noStash' : 'repo:pullRecovery.changed'));
        return false;
      }
      toast.error(i18n.t('repo:toast.pullFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.pullError', { error: String(e) }));
      return false;
    }
  },

  doPush: async (remote = 'origin', branch, setUpstream = false, forceWithLease = false, confirmBranch) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    try {
      const res = await tauriApi.gitPush(
        currentRepoPath,
        remote,
        branch,
        setUpstream,
        forceWithLease,
        confirmBranch
      );
      if (get().currentRepoPath !== currentRepoPath) {
        invalidateBackgroundRepo(currentRepoPath);
        return res.success;
      }
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git push ${forceWithLease ? '--force-with-lease ' : ''}${setUpstream ? '-u ' : ''}${remote}${branch ? ` ${branch}` : ''}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.transferNotice && !res.success) {
        toast(res.transferNotice);
        return false;
      }
      if (res.success) {
        toast.success(res.transferNotice ?? i18n.t('repo:toast.pushDone'));
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      const rejected = /non-fast-forward|\[rejected\]/i.test(res.stderr);
      if (rejected && !forceWithLease) {
        const reflog = await tauriApi.getReflog(currentRepoPath, 10).catch(() => []);
        if (get().currentRepoPath !== currentRepoPath || get().activeModal !== 'push') {
          toast.error(i18n.t('repo:toast.pushFailed', { error: res.stderr }));
          return false;
        }
        if (historyWasRewritten(reflog)) {
          toast.error(i18n.t('repo:toast.pushRejected'));
          set({ activeModal: 'push', pushPreset: { remote, branch, forceWithLease: true } });
        } else {
          toast.error(i18n.t('repo:toast.pushRejectedPullFirst'));
        }
        return false;
      }
      toast.error(i18n.t('repo:toast.pushFailed', { error: res.stderr }));
      return false;
    } catch (e: unknown) {
      toast.error(i18n.t('repo:toast.pushError', { error: String(e) }));
      return false;
    }
  },
}));
