import { create } from 'zustand';
import type {
  BranchInfo,
  CommitFileChange,
  CommitInfo,
  DiffFile,
  FileChange,
  GitExecResult,
  GraphNode,
  StashInfo,
  TagInfo,
} from '../types';
import { tauriApi } from '../lib/tauri';
import { useWorkspaceStore } from './useWorkspaceStore';
import toast from 'react-hot-toast';

export type RepoViewMode = 'status' | 'history';

export interface RepoSessionSnapshot {
  viewMode: RepoViewMode;
  selectedFilePath: string | null;
  selectedFileStaged: boolean;
  commitSummary: string;
  commitDescription: string;
  amend: boolean;
  pushAfterCommit: boolean;
  selectedCommitId: string | null;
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
};

interface RepoState {
  currentRepoPath: string | null;
  sessions: Record<string, RepoSessionSnapshot>;
  setRepoPath: (path: string) => void;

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
  tags: TagInfo[];
  stashes: StashInfo[];
  commits: CommitInfo[];
  graphNodes: GraphNode[];
  graphLimit: number;
  hasMoreGraph: boolean;
  selectedCommitId: string | null;
  selectedCommitFiles: CommitFileChange[];
  selectedCommitFilePath: string | null;
  selectedCommitDiff: DiffFile | null;
  setSelectedCommitId: (id: string | null) => Promise<void>;
  selectCommitFile: (filePath: string, allowLarge?: boolean) => Promise<void>;
  loadMoreGraph: () => Promise<void>;

  checkoutBranch: (branchName: string) => Promise<boolean>;
  createBranch: (
    branchName: string,
    checkout?: boolean,
    startPoint?: string
  ) => Promise<boolean>;
  deleteBranch: (branchName: string, force?: boolean) => Promise<{ ok: boolean; unmerged?: boolean }>;
  mergeBranch: (branchName: string, noFf?: boolean) => Promise<boolean>;
  renameBranch: (oldName: string, newName: string) => Promise<boolean>;
  createTag: (
    tagName: string,
    message?: string,
    targetCommit?: string
  ) => Promise<boolean>;
  pushTag: (tagName?: string) => Promise<boolean>;
  deleteTag: (tagName: string) => Promise<boolean>;
  deleteRemoteTag: (tagName: string) => Promise<boolean>;
  applyStash: (index?: number) => Promise<boolean>;
  popStash: (index?: number) => Promise<boolean>;
  dropStash: (index: number) => Promise<boolean>;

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
  loadRepoData: () => Promise<void>;
  selectFile: (path: string, staged: boolean, allowLarge?: boolean) => Promise<void>;
  stageFile: (filePath: string) => Promise<void>;
  stageFiles: (filePaths: string[]) => Promise<void>;
  unstageFile: (filePath: string) => Promise<void>;
  discardFile: (filePath: string) => Promise<void>;
  ignoreFile: (pattern: string) => Promise<void>;
  stageAll: () => Promise<void>;
  unstageAll: () => Promise<void>;
  commitChanges: () => Promise<boolean>;

  // Remote Dialogs & Operation logs
  activeModal: 'pull' | 'push' | 'branch' | 'tag' | 'stash' | null;
  setActiveModal: (m: 'pull' | 'push' | 'branch' | 'tag' | 'stash' | null) => void;
  executingCmd: boolean;
  lastCmdResult: (GitExecResult & { commandLabel: string; timestamp: string }) | null;
  clearCmdResult: () => void;

  doFetch: () => Promise<void>;
  doPull: (remote?: string, branch?: string, rebase?: boolean) => Promise<boolean>;
  doPush: (remote?: string, branch?: string, setUpstream?: boolean) => Promise<boolean>;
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
    },
  };
}

function syncDashboardCard(repoPath: string) {
  void useWorkspaceStore.getState().refreshSingleProjectByPath(repoPath);
}

export const useRepoStore = create<RepoState>((set, get) => ({
  currentRepoPath: null,
  sessions: {},

  setRepoPath: (nextRepoPath) => {
    const state = get();
    if (state.currentRepoPath === nextRepoPath) return;

    const updatedSessions = saveCurrentSession(state);
    const restored = updatedSessions[nextRepoPath] ?? DEFAULT_SESSION;

    set({
      sessions: updatedSessions,
      currentRepoPath: nextRepoPath,
      viewMode: restored.viewMode,
      selectedFilePath: restored.selectedFilePath,
      selectedFileStaged: restored.selectedFileStaged,
      commitSummary: restored.commitSummary,
      commitDescription: restored.commitDescription,
      amend: restored.amend,
      pushAfterCommit: restored.pushAfterCommit,
      selectedCommitId: restored.selectedCommitId,
      activeDiff: null,
      selectedCommitFiles: [],
      selectedCommitFilePath: null,
      selectedCommitDiff: null,
      graphLimit: 300,
    });
    void get().loadRepoData();
  },

  viewMode: 'status',
  setViewMode: (viewMode) => {
    set({ viewMode });
    set((s) => ({ sessions: saveCurrentSession(s) }));
  },

  files: [],
  selectedFilePath: null,
  selectedFileStaged: false,
  activeDiff: null,
  loadingFiles: false,
  loadingDiff: false,

  branches: [],
  tags: [],
  stashes: [],
  commits: [],
  graphNodes: [],
  graphLimit: 300,
  hasMoreGraph: false,
  selectedCommitId: null,
  selectedCommitFiles: [],
  selectedCommitFilePath: null,
  selectedCommitDiff: null,

  setSelectedCommitId: async (id) => {
    const { currentRepoPath } = get();
    set({
      selectedCommitId: id,
      selectedCommitFiles: [],
      selectedCommitFilePath: null,
      selectedCommitDiff: null,
    });
    set((s) => ({ sessions: saveCurrentSession(s) }));
    if (!currentRepoPath || !id) return;

    try {
      const files = await tauriApi.getCommitFiles(currentRepoPath, id);
      if (get().selectedCommitId !== id) return;
      set({ selectedCommitFiles: files });
      if (files.length > 0) {
        void get().selectCommitFile(files[0].path);
      }
    } catch {
      // ignore read errors on stale commits
    }
  },

  selectCommitFile: async (filePath, allowLarge = false) => {
    const { currentRepoPath, selectedCommitId } = get();
    if (!currentRepoPath || !selectedCommitId) return;
    set({ selectedCommitFilePath: filePath });
    try {
      const diff = await tauriApi.getCommitFileDiff(
        currentRepoPath,
        selectedCommitId,
        filePath,
        allowLarge
      );
      if (get().selectedCommitId === selectedCommitId && get().selectedCommitFilePath === filePath) {
        set({ selectedCommitDiff: diff });
      }
    } catch (e: unknown) {
      toast.error(`Failed to load commit diff: ${String(e)}`);
    }
  },

  loadMoreGraph: async () => {
    const { currentRepoPath, graphNodes } = get();
    if (!currentRepoPath) return;
    const nextLimit = graphNodes.length + 300;
    try {
      const nextNodes = await tauriApi.getCommitGraph(currentRepoPath, nextLimit, 0);
      set({
        graphNodes: nextNodes,
        graphLimit: nextLimit,
        hasMoreGraph: nextNodes.length >= nextLimit,
      });
    } catch (e: unknown) {
      toast.error(`Failed to load more commits: ${String(e)}`);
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
        toast.success(`Switched to "${branchName}"`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Checkout failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Checkout error: ${String(e)}`);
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
        toast.success(`Branch "${branchName}" created`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Create branch failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Create branch error: ${String(e)}`);
      return false;
    }
  },

  deleteBranch: async (branchName: string, force = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return { ok: false };
    try {
      const res = await tauriApi.gitDeleteBranch(currentRepoPath, branchName, force);
      set({
        lastCmdResult: {
          ...res,
          commandLabel: `git branch ${force ? '-D' : '-d'} ${branchName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(`Branch "${branchName}" deleted`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return { ok: true };
      }
      const unmerged = res.stderr.toLowerCase().includes('not fully merged');
      if (!unmerged) {
        toast.error(`Delete branch failed: ${res.stderr}`);
      }
      return { ok: false, unmerged };
    } catch (e: unknown) {
      toast.error(`Delete branch error: ${String(e)}`);
      return { ok: false };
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
        toast.success(`Merged "${branchName}" into current branch`);
        return true;
      }
      toast.error(`Merge needs attention: ${res.stderr || res.stdout}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Merge error: ${String(e)}`);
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
        toast.success(`Renamed "${oldName}" to "${newName}"`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Rename failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Rename error: ${String(e)}`);
      return false;
    }
  },

  createTag: async (tagName: string, message?: string, targetCommit?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCreateTag(currentRepoPath, tagName, message, targetCommit);
      if (res.success) {
        toast.success(`Tag "${tagName}" created`);
        await get().loadRepoData();
        return true;
      }
      toast.error(`Create tag failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Create tag error: ${String(e)}`);
      return false;
    }
  },

  pushTag: async (tagName?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitPushTag(currentRepoPath, 'origin', tagName);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: tagName ? `git push origin ${tagName}` : 'git push origin --tags',
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(tagName ? `Pushed tag "${tagName}"` : 'Pushed all tags');
        return true;
      }
      toast.error(`Push tag failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      set({ executingCmd: false });
      toast.error(`Push tag error: ${String(e)}`);
      return false;
    }
  },

  deleteTag: async (tagName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitDeleteTag(currentRepoPath, tagName);
      if (res.success) {
        toast.success(`Tag "${tagName}" deleted`);
        await get().loadRepoData();
        return true;
      }
      toast.error(`Delete tag failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Delete tag error: ${String(e)}`);
      return false;
    }
  },

  deleteRemoteTag: async (tagName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitDeleteRemoteTag(currentRepoPath, 'origin', tagName);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: `git push origin :refs/tags/${tagName}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success(`Deleted remote tag "${tagName}"`);
        return true;
      }
      toast.error(`Delete remote tag failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      set({ executingCmd: false });
      toast.error(`Delete remote tag error: ${String(e)}`);
      return false;
    }
  },

  applyStash: async (index = 0) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashApply(currentRepoPath, index);
      if (res.success) {
        toast.success(`Applied stash@{${index}}`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Stash apply failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Stash apply error: ${String(e)}`);
      return false;
    }
  },

  popStash: async (index = 0) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashPop(currentRepoPath, index);
      if (res.success) {
        toast.success('Stash applied and dropped');
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Stash pop failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Stash pop error: ${String(e)}`);
      return false;
    }
  },

  dropStash: async (index: number) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitStashDrop(currentRepoPath, index);
      if (res.success) {
        toast.success('Stash dropped');
        await get().loadRepoData();
        return true;
      }
      toast.error(`Stash drop failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Stash drop error: ${String(e)}`);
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
  setActiveModal: (activeModal) => set({ activeModal }),
  executingCmd: false,
  lastCmdResult: null,
  clearCmdResult: () => set({ lastCmdResult: null }),

  loadRepoData: async () => {
    const { currentRepoPath, graphLimit } = get();
    if (!currentRepoPath) return;

    set({ loadingFiles: true });
    try {
      const [filesRes, branchesRes, tagsRes, stashesRes, commitsRes, graphRes] =
        await Promise.allSettled([
          tauriApi.getStatusFiles(currentRepoPath),
          tauriApi.getBranches(currentRepoPath),
          tauriApi.getTags(currentRepoPath),
          tauriApi.getStashes(currentRepoPath),
          tauriApi.getCommits(currentRepoPath, graphLimit, 0),
          tauriApi.getCommitGraph(currentRepoPath, graphLimit, 0),
        ]);

      if (get().currentRepoPath !== currentRepoPath) return;

      const files = filesRes.status === 'fulfilled' ? filesRes.value : [];
      const branches = branchesRes.status === 'fulfilled' ? branchesRes.value : [];
      const tags = tagsRes.status === 'fulfilled' ? tagsRes.value : [];
      const stashes = stashesRes.status === 'fulfilled' ? stashesRes.value : [];
      const commits = commitsRes.status === 'fulfilled' ? commitsRes.value : [];
      const graphNodes = graphRes.status === 'fulfilled' ? graphRes.value : [];

      if (graphRes.status === 'rejected') {
        toast.error(`Failed to load commit graph: ${String(graphRes.reason)}`);
      } else if (filesRes.status === 'rejected') {
        toast.error(`Failed to load working tree status: ${String(filesRes.reason)}`);
      }

      set({
        files,
        branches,
        tags,
        stashes,
        commits,
        graphNodes,
        hasMoreGraph: graphNodes.length >= graphLimit,
        loadingFiles: false,
      });

      const { selectedFilePath, selectedFileStaged, selectedCommitId } = get();
      const matchingCurrent = files.find(
        (f) => f.path === selectedFilePath && f.isStaged === selectedFileStaged
      );
      if (matchingCurrent) {
        void get().selectFile(matchingCurrent.path, matchingCurrent.isStaged);
      } else if (files.length > 0) {
        void get().selectFile(files[0].path, files[0].isStaged);
      } else {
        set({ selectedFilePath: null, activeDiff: null });
      }

      if (selectedCommitId) {
        void get().setSelectedCommitId(selectedCommitId);
      } else if (graphNodes.length > 0) {
        void get().setSelectedCommitId(graphNodes[0].commit.id);
      }
    } catch (e: unknown) {
      toast.error(`Failed to load repository data: ${String(e)}`);
      set({ loadingFiles: false });
    }
  },

  selectFile: async (filePath: string, staged: boolean, allowLarge = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;

    set({ selectedFilePath: filePath, selectedFileStaged: staged, loadingDiff: true });
    set((s) => ({ sessions: saveCurrentSession(s) }));

    try {
      const diff = await tauriApi.getFileDiff(currentRepoPath, filePath, staged, allowLarge);
      if (get().currentRepoPath === currentRepoPath && get().selectedFilePath === filePath) {
        set({ activeDiff: diff, loadingDiff: false });
      }
    } catch (e: unknown) {
      toast.error(`Failed to load diff: ${String(e)}`);
      set({ loadingDiff: false });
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
        toast.error(`Stage failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Stage failed: ${String(e)}`);
    }
  },

  stageFiles: async (filePaths: string[]) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath || filePaths.length === 0) return;
    try {
      for (const fp of filePaths) {
        await tauriApi.gitStageFile(currentRepoPath, fp);
      }
      await get().loadRepoData();
      syncDashboardCard(currentRepoPath);
      toast.success(`Staged ${filePaths.length} files`);
    } catch (e: unknown) {
      toast.error(`Batch stage failed: ${String(e)}`);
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
        toast.error(`Unstage failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Unstage failed: ${String(e)}`);
    }
  },

  discardFile: async (filePath: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitDiscardFile(currentRepoPath, filePath);
      if (res.success) {
        toast.success(`Discarded changes in ${filePath}`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(`Discard failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Discard failed: ${String(e)}`);
    }
  },

  ignoreFile: async (pattern: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.addToGitignore(currentRepoPath, pattern);
      if (res.success) {
        toast.success(res.stdout || `Ignored ${pattern}`);
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(`Ignore failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Ignore failed: ${String(e)}`);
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
        toast.success('All files staged');
      } else {
        toast.error(`Stage all failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Stage all failed: ${String(e)}`);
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
        toast.success('All files unstaged');
      } else {
        toast.error(`Unstage all failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Unstage all failed: ${String(e)}`);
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
      toast.error('Please enter a commit message');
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
        toast.success(amend ? 'Commit amended' : 'Committed successfully');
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
          void doPush();
        }
        return true;
      }
      toast.error(`Commit failed: ${res.stderr}`);
      set({ isCommitting: false });
      return false;
    } catch (e: unknown) {
      toast.error(`Commit failed: ${String(e)}`);
      set({ isCommitting: false });
      return false;
    }
  },

  doFetch: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;

    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitFetch(currentRepoPath);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: 'git fetch --prune origin',
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success('Fetch completed');
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
      } else {
        toast.error(`Fetch failed: ${res.stderr}`);
      }
    } catch (e: unknown) {
      toast.error(`Fetch error: ${String(e)}`);
      set({ executingCmd: false });
    }
  },

  doPull: async (remote = 'origin', branch, rebase = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitPull(currentRepoPath, remote, branch, rebase);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: `git pull ${rebase ? '--rebase ' : ''}${remote}${branch ? ` ${branch}` : ''}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success('Pull completed successfully');
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Pull failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Pull error: ${String(e)}`);
      set({ executingCmd: false });
      return false;
    }
  },

  doPush: async (remote = 'origin', branch, setUpstream = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    set({ executingCmd: true });
    try {
      const res = await tauriApi.gitPush(currentRepoPath, remote, branch, setUpstream);
      set({
        executingCmd: false,
        lastCmdResult: {
          ...res,
          commandLabel: `git push ${setUpstream ? '-u ' : ''}${remote}${branch ? ` ${branch}` : ''}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      });
      if (res.success) {
        toast.success('Push completed successfully');
        await get().loadRepoData();
        syncDashboardCard(currentRepoPath);
        return true;
      }
      toast.error(`Push failed: ${res.stderr}`);
      return false;
    } catch (e: unknown) {
      toast.error(`Push error: ${String(e)}`);
      set({ executingCmd: false });
      return false;
    }
  },
}));
