import { create } from 'zustand';
import type {
  BranchInfo,
  CommitInfo,
  DiffFile,
  FileChange,
  GitExecResult,
  StashInfo,
  TagInfo,
} from '../types';
import { tauriApi } from '../lib/tauri';
import toast from 'react-hot-toast';

export type RepoViewMode = 'status' | 'history';

interface RepoState {
  currentRepoPath: string | null;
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
  graphNodes: import('../types').GraphNode[];
  selectedCommitId: string | null;
  setSelectedCommitId: (id: string | null) => void;

  checkoutBranch: (branchName: string) => Promise<boolean>;
  createBranch: (branchName: string, checkout?: boolean) => Promise<boolean>;
  deleteBranch: (branchName: string, force?: boolean) => Promise<boolean>;
  createTag: (tagName: string, message?: string) => Promise<boolean>;
  deleteTag: (tagName: string) => Promise<boolean>;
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
  selectFile: (path: string, staged: boolean) => Promise<void>;
  stageFile: (filePath: string) => Promise<void>;
  unstageFile: (filePath: string) => Promise<void>;
  discardFile: (filePath: string) => Promise<void>;
  stageAll: () => Promise<void>;
  unstageAll: () => Promise<void>;
  commitChanges: () => Promise<boolean>;

  // Remote Dialogs & Operation logs
  activeModal: 'pull' | 'push' | 'branch' | 'tag' | 'stash' | null;
  setActiveModal: (m: 'pull' | 'push' | 'branch' | 'tag' | 'stash' | null) => void;
  executingCmd: boolean;
  lastCmdResult: GitExecResult | null;
  clearCmdResult: () => void;

  doFetch: () => Promise<void>;
  doPull: (remote?: string, branch?: string, rebase?: boolean) => Promise<boolean>;
  doPush: (remote?: string, branch?: string, setUpstream?: boolean) => Promise<boolean>;
}

export const useRepoStore = create<RepoState>((set, get) => ({
  currentRepoPath: null,
  setRepoPath: (currentRepoPath) => {
    set({
      currentRepoPath,
      selectedFilePath: null,
      activeDiff: null,
      commitSummary: '',
      commitDescription: '',
      amend: false,
    });
    void get().loadRepoData();
  },

  viewMode: 'status',
  setViewMode: (viewMode) => set({ viewMode }),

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
  selectedCommitId: null,
  setSelectedCommitId: (selectedCommitId) => set({ selectedCommitId }),

  checkoutBranch: async (branchName: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCheckout(currentRepoPath, branchName, false);
      if (res.success) {
        toast.success(`Switched to branch "${branchName}"`);
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Checkout failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Checkout error: ${e}`);
      return false;
    }
  },

  createBranch: async (branchName: string, checkout = true) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCreateBranch(currentRepoPath, branchName, checkout);
      if (res.success) {
        toast.success(`Branch "${branchName}" created`);
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Create branch failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Create branch error: ${e}`);
      return false;
    }
  },

  deleteBranch: async (branchName: string, force = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitDeleteBranch(currentRepoPath, branchName, force);
      if (res.success) {
        toast.success(`Branch "${branchName}" deleted`);
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Delete branch failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Delete branch error: ${e}`);
      return false;
    }
  },

  createTag: async (tagName: string, message?: string) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;
    try {
      const res = await tauriApi.gitCreateTag(currentRepoPath, tagName, message);
      if (res.success) {
        toast.success(`Tag "${tagName}" created`);
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Create tag failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Create tag error: ${e}`);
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
      } else {
        toast.error(`Delete tag failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Delete tag error: ${e}`);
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
        return true;
      } else {
        toast.error(`Stash pop failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Stash pop error: ${e}`);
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
      } else {
        toast.error(`Stash drop failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Stash drop error: ${e}`);
      return false;
    }
  },

  commitSummary: '',
  setCommitSummary: (commitSummary) => set({ commitSummary }),
  commitDescription: '',
  setCommitDescription: (commitDescription) => set({ commitDescription }),
  amend: false,
  setAmend: (amend) => set({ amend }),
  pushAfterCommit: false,
  setPushAfterCommit: (pushAfterCommit) => set({ pushAfterCommit }),
  isCommitting: false,

  activeModal: null,
  setActiveModal: (activeModal) => set({ activeModal }),
  executingCmd: false,
  lastCmdResult: null,
  clearCmdResult: () => set({ lastCmdResult: null }),

  loadRepoData: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;

    set({ loadingFiles: true });
    try {
      const [files, branches, tags, stashes, commits, graphNodes] = await Promise.all([
        tauriApi.getStatusFiles(currentRepoPath),
        tauriApi.getBranches(currentRepoPath),
        tauriApi.getTags(currentRepoPath),
        tauriApi.getStashes(currentRepoPath),
        tauriApi.getCommits(currentRepoPath, 150, 0),
        tauriApi.getCommitGraph(currentRepoPath, 150, 0),
      ]);

      set({
        files,
        branches,
        tags,
        stashes,
        commits,
        graphNodes,
        loadingFiles: false,
      });

      // If nothing selected or selected file gone, select the first changed file
      const { selectedFilePath } = get();
      if (!selectedFilePath || !files.some((f) => f.path === selectedFilePath)) {
        if (files.length > 0) {
          void get().selectFile(files[0].path, files[0].isStaged);
        } else {
          set({ selectedFilePath: null, activeDiff: null });
        }
      }
    } catch (e: any) {
      toast.error(`Failed to load repository data: ${e}`);
      set({ loadingFiles: false });
    }
  },

  selectFile: async (filePath: string, staged: boolean) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;

    set({ selectedFilePath: filePath, selectedFileStaged: staged, loadingDiff: true });
    try {
      const diff = await tauriApi.getFileDiff(currentRepoPath, filePath, staged);
      set({ activeDiff: diff, loadingDiff: false });
    } catch (e: any) {
      toast.error(`Failed to load diff: ${e}`);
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
        void selectFile(filePath, true);
      } else {
        toast.error(`Stage failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Stage failed: ${e}`);
    }
  },

  unstageFile: async (filePath: string) => {
    const { currentRepoPath, selectFile } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitUnstageFile(currentRepoPath, filePath);
      if (res.success) {
        await get().loadRepoData();
        void selectFile(filePath, false);
      } else {
        toast.error(`Unstage failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Unstage failed: ${e}`);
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
      } else {
        toast.error(`Discard failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Discard failed: ${e}`);
    }
  },

  stageAll: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitStageFile(currentRepoPath, '.');
      if (res.success) {
        await get().loadRepoData();
        toast.success('All files staged');
      } else {
        toast.error(`Stage all failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Stage all failed: ${e}`);
    }
  },

  unstageAll: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;
    try {
      const res = await tauriApi.gitUnstageFile(currentRepoPath, '.');
      if (res.success) {
        await get().loadRepoData();
        toast.success('All files unstaged');
      } else {
        toast.error(`Unstage all failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Unstage all failed: ${e}`);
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
      if (res.success) {
        toast.success(amend ? 'Commit amended' : 'Committed successfully');
        set({
          commitSummary: '',
          commitDescription: '',
          amend: false,
          isCommitting: false,
        });
        await get().loadRepoData();

        if (pushAfterCommit) {
          void doPush();
        }
        return true;
      } else {
        toast.error(`Commit failed: ${res.stderr}`);
        set({ isCommitting: false });
        return false;
      }
    } catch (e: any) {
      toast.error(`Commit failed: ${e}`);
      set({ isCommitting: false });
      return false;
    }
  },

  doFetch: async () => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return;

    set({ executingCmd: true, lastCmdResult: null });
    try {
      const res = await tauriApi.gitFetch(currentRepoPath);
      set({ executingCmd: false, lastCmdResult: res });
      if (res.success) {
        toast.success('Fetch completed');
        await get().loadRepoData();
      } else {
        toast.error(`Fetch failed: ${res.stderr}`);
      }
    } catch (e: any) {
      toast.error(`Fetch error: ${e}`);
      set({ executingCmd: false });
    }
  },

  doPull: async (remote = 'origin', branch, rebase = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    set({ executingCmd: true, lastCmdResult: null });
    try {
      const res = await tauriApi.gitPull(currentRepoPath, remote, branch, rebase);
      set({ executingCmd: false, lastCmdResult: res });
      if (res.success) {
        toast.success('Pull completed successfully');
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Pull failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Pull error: ${e}`);
      set({ executingCmd: false });
      return false;
    }
  },

  doPush: async (remote = 'origin', branch, setUpstream = false) => {
    const { currentRepoPath } = get();
    if (!currentRepoPath) return false;

    set({ executingCmd: true, lastCmdResult: null });
    try {
      const res = await tauriApi.gitPush(currentRepoPath, remote, branch, setUpstream);
      set({ executingCmd: false, lastCmdResult: res });
      if (res.success) {
        toast.success('Push completed successfully');
        await get().loadRepoData();
        return true;
      } else {
        toast.error(`Push failed: ${res.stderr}`);
        return false;
      }
    } catch (e: any) {
      toast.error(`Push error: ${e}`);
      set({ executingCmd: false });
      return false;
    }
  },
}));
