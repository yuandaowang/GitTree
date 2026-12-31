export interface UpstreamRewrite {
  previousTip: string;
  localCommits: number;
}

export type ResetMode = 'soft' | 'mixed' | 'keep' | 'hard';

export interface ResetPreview {
  snapshot: {
    localBranch: string;
    localOid: string;
    remoteBranch: string;
    remoteOid: string;
    dirty: number;
  };
  ahead: number;
  behind: number;
  inProgress: boolean;
  untrackedConflict: string | null;
  rewrite: UpstreamRewrite | null;
}

export interface GitStatus {
  isRepo: boolean;
  currentBranch: string | null;
  unpushedCommits: number; // ahead
  behindCommits: number;   // behind
  upstreamRewrite?: UpstreamRewrite;
  uncommittedFiles: number;// dirty count
  hasRemote: boolean;
  upstream: string | null;
  remoteUrl: string | null;
  lastChecked: string;
  lastCommitShortId?: string | null;
  lastCommitSummary?: string | null;
  lastCommitAuthor?: string | null;
  stagedFiles?: number;
  modifiedFiles?: number;
  untrackedFiles?: number;
  conflictedFiles?: number;
  changedPreviewPaths?: string[];
  repoState?: 'merge' | 'rebase' | 'bisect' | 'cherry_pick' | 'revert' | 'am' | string | null;
  localBranchCount?: number;
  stashCount?: number;
  latestTag?: string | null;
  localIdentityOverride?: string | null;
  techStack?: string[];
  hasSubmodules?: boolean;
}

export type ProjectStatus =
  | 'not_configured'
  | 'local_only'
  | 'ready'
  | 'synced'
  | 'dirty'
  | 'needs_push'
  | 'needs_pull'
  | 'needs_sync'
  | 'diverged'
  | 'error';

export interface Project {
  id: string;
  name: string;
  localPath: string;
  remoteUrl: string | null;
  remoteHost: 'github' | 'gitee' | 'gitlab' | 'custom' | 'local';
  projectStatus: ProjectStatus;
  gitStatus: GitStatus | null;
  createdAt: string;
  lastSynced: string | null;
  lastActivity: string | null;
  favorite: boolean;
  archived: boolean;
  trusted: boolean;
  labels: string[];
  description?: string;
}

export interface ScanIssue {
  path: string;
  reason: 'ownership' | 'invalidMetadata' | 'openFailed' | 'missing' | 'notDirectory' | 'permissionDenied' | 'readFailed';
  retryDepth: number;
  safeDirectory?: string;
}

export interface ScanReport {
  projects: Project[];
  issues: ScanIssue[];
}

export interface BranchInfo {
  name: string;
  isCurrent: boolean;
  isRemote: boolean;
  upstream: string | null;
  commitId: string;
  commitSummary: string;
  commitTime: number;
}

export interface TagInfo {
  name: string;
  commitId: string;
  message: string | null;
  isAnnotated: boolean;
  taggerTime: number | null;
}

export interface StashInfo {
  index: number;
  message: string;
  commitId: string;
  timestamp: number;
}

export interface StashDiff {
  tracked: DiffFile;
  untracked: DiffFile | null;
}

export interface SubmoduleInfo {
  name: string;
  path: string;
  url: string;
  branch: string | null;
  headId: string | null;
  indexId: string | null;
  workdirId: string | null;
  status: 'uninitialized' | 'clean' | 'pointer_mismatch' | 'dirty';
}

export interface RemoteInfo {
  name: string;
  url: string;
}

export interface CommitInfo {
  id: string;
  shortId: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  summary: string;
  message: string;
  parentIds: string[];
  filePathAtCommit?: string | null;
}

export interface GraphEdge {
  fromLane: number;
  toLane: number;
}

export interface GraphNode {
  commit: CommitInfo;
  lane: number;
  edges: GraphEdge[];
  passThroughLanes: number[];
}

export type FileStatusKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'untracked'
  | 'conflicted';

export type IndexFlag = 'skipWorktree' | 'assumeUnchanged';

export interface FlaggedFile {
  path: string;
  oid: string;
  skipWorktree: boolean;
  assumeUnchanged: boolean;
}

export interface IndexFlags {
  sparseCheckout: boolean;
  files: FlaggedFile[];
}

export interface FileChange {
  path: string;
  oldPath: string | null;
  status: FileStatusKind;
  isStaged: boolean;
  isSubmodule?: boolean;
}

export interface CommitFileChange {
  path: string;
  oldPath: string | null;
  status: FileStatusKind;
}

export interface DiffLine {
  origin: string; // '+', '-', ' '
  oldLineno: number | null;
  newLineno: number | null;
  content: string;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  header: string;
  lines: DiffLine[];
}

export type ImageDiffSide =
  | { status: 'ready'; src: string }
  | { status: 'tooLarge' | 'unavailable' };

export interface ImageDiff {
  before: ImageDiffSide | null;
  after: ImageDiffSide | null;
}

export interface DiffFile {
  oldPath: string | null;
  newPath: string | null;
  isBinary: boolean;
  isTruncated?: boolean;
  totalLines?: number;
  hunks: DiffHunk[];
  addedLines: number;
  deletedLines: number;
  imageDiff?: ImageDiff;
}

export interface ConflictFile {
  filePath: string;
  working: string;
  isReplay: boolean;
  currentOnTop: boolean;
  conflictKind: 'content' | 'both_added' | 'deleted_by_us' | 'deleted_by_them' | 'binary';
  isBinary: boolean;
}

export interface GlobalGitIdentity {
  name: string;
  email: string;
}

export interface DiagnosticsInfo {
  gitVersion: string;
  sshAgentActive: boolean;
  dataDir: string;
  projectCount: number;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  canInstall?: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName?: string | null;
  releaseUrl: string;
  releaseNotes?: string | null;
  publishedAt?: string | null;
}

export interface WorkspaceImportResult {
  importedCount: number;
  totalProjects: number;
}

export interface StashBeforePull {
  head: string;
  includeUntracked: boolean;
}

export interface PullBlockage {
  files: {
    path: string;
    untracked: boolean;
    flags: FlaggedFile | null;
    replacesSymlink: boolean;
    incomingDeletion: boolean;
  }[];
  sparseCheckout: boolean;
  stash: StashBeforePull | null;
}

export interface PullResult extends GitExecResult {
  blockage?: PullBlockage | null;
  savedStash?: string | null;
}

export interface GitExecResult {
  transferNotice?: string;
  success: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

export type LanguagePreference = 'system' | 'zh-CN' | 'en-US';

export type AccentColor =
  | 'teal'
  | 'sky'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'emerald'
  | 'rose'
  | 'orange';

export type DiffViewMode = 'unified' | 'split';

export interface AppSettings {
  refreshInterval: number; // seconds (0 to disable)
  scanDirectories: string[];
  defaultTerminal: string;
  theme: 'light' | 'dark' | 'system';
  language?: LanguagePreference;
  accentColor: AccentColor;
  defaultEditor: string;
  defaultCloneDir: string;
  scanDepth: number;
  autoScanOnStartup: boolean;
  autoFetchInterval: number; // seconds (0 to disable)
  fetchPrune: boolean;
  defaultPullRebase: boolean;
  gitCommandTimeoutSecs: number;
  defaultDiffMode: DiffViewMode;
  diffFontSize: number;
  maxDiffLines: number;
  commitGraphPageSize: number;
  confirmBeforeDiscard: boolean;
  protectedBranches: string[];
  checkUpdatesOnStartup: boolean;
}

export interface DailyCommitBucket {
  date: string;
  count: number;
  repoCount: number;
}

export interface ProjectActivityRank {
  projectId: string;
  projectName: string;
  localPath: string;
  branch: string | null;
  commitCount30d: number;
  commitCount365d: number;
  lastTimestamp: number | null;
  uncommittedFiles: number;
  unpushedCommits: number;
}

export interface AuthorActivityStat {
  name: string;
  email: string;
  commitCount: number;
}

export interface ProjectCommitEvent {
  projectId: string;
  projectName: string;
  branch: string | null;
  commitId: string;
  shortId: string;
  summary: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  dateKey: string;
}

export interface WorkspaceActivitySummary {
  totalCommits365d: number;
  totalCommits30d: number;
  totalCommits7d: number;
  activeRepos30d: number;
  totalRepos: number;
  currentStreakDays: number;
  longestStreakDays: number;
  dailyCounts: DailyCommitBucket[];
  hourlyHistogram: number[];
  weekdayHistogram: number[];
  topProjects: ProjectActivityRank[];
  topAuthors: AuthorActivityStat[];
  recentCommits: ProjectCommitEvent[];
}

export type HygieneBranch = {
  name: string;
  tip: string;
  upstreamGone: boolean;
} & (
  | { state: 'merged' | 'unmerged' | 'unknown' }
  | { state: 'checkedOut'; path: string }
);

export interface RepoHygieneReport {
  projectId: string;
  projectName: string;
  localPath: string;
  trusted: boolean;
  localUserName: string | null;
  localUserEmail: string | null;
  identityMismatch: boolean;
  gitDirSizeBytes: number;
  largeGitDir: boolean;
  baseBranch: string;
  branches: HygieneBranch[];
  pathIssue?: 'missing' | 'inaccessible';
  error: string | null;
}

export interface WorkspaceHygieneSummary {
  globalName: string;
  globalEmail: string;
  skippedFolders: number;
  reports: RepoHygieneReport[];
}

export type HygieneAction =
  | { kind: 'gc' }
  | { kind: 'identity' }
  | { kind: 'branches'; base: string; branches: HygieneBranch[] };

export interface HygieneOutcome {
  report: RepoHygieneReport | null;
  error: string | null;
  deleted: string[];
  failures: { name: string; reason: string }[];
}

export interface IntegrityReport {
  status: 'clean' | 'warnings' | 'issues' | 'failed' | 'cancelled';
  elapsedMs: number;
  partialClone: boolean;
  missingCommits: number;
  missingOther: number;
  referenceErrors: boolean;
  packsWithoutIndex: string[];
  diagnostics: string[];
  truncated: boolean;
  exitCode: number;
}

export interface WorktreeInfo {
  name: string;
  path: string;
  branch: string | null;
  headShortId: string | null;
  isMain: boolean;
  isLocked: boolean;
  isPrunable: boolean;
  dirtyFiles: number;
}

export interface ReflogEntry {
  selector: string;
  index: number;
  commitId: string;
  shortId: string;
  action: string;
  message: string;
  authorName: string;
  timestamp: number;
  isDangerous: boolean;
}

export interface InsightFileNode {
  path: string;
  sizeBytes: number;
  touchCount: number;
  lastModifiedTs: number;
  primaryAuthor: string | null;
  authorCount: number;
}

export interface AuthorShareStat {
  name: string;
  touches: number;
  sharePct: number;
}

export interface DirectoryOwnershipStat {
  directory: string;
  fileCount: number;
  totalTouches: number;
  busFactor: number;
  isSingleOwnerRisk: boolean;
  topAuthors: AuthorShareStat[];
}

export interface CodeAgeBucket {
  key: 'week' | 'month' | 'quarter' | 'older' | string;
  fileCount: number;
  totalBytes: number;
}

export interface BranchDivergenceInfo {
  name: string;
  isCurrent: boolean;
  isBase: boolean;
  ahead: number;
  behind: number;
  lastCommitTs: number;
  lastCommitSummary: string;
  isMerged: boolean;
  overlapFilesCount: number;
}

export interface TemporalCouplingEdge {
  fileA: string;
  fileB: string;
  coChanges: number;
  touchesA: number;
  touchesB: number;
  couplingPct: number;
}

export interface RepoInsightsSummary {
  windowDays: number;
  maxCommits: number;
  analyzedCommits: number;
  totalFiles: number;
  totalBytes: number;
  baseBranch: string | null;
  files: InsightFileNode[];
  directoryOwnership: DirectoryOwnershipStat[];
  codeAgeBuckets: CodeAgeBucket[];
  branchDivergence: BranchDivergenceInfo[];
  couplingPairs?: TemporalCouplingEdge[];
}

export interface RepoCompareSummary {
  baseRef: string;
  headRef: string;
  baseShortId: string;
  headShortId: string;
  commits: CommitInfo[];
  commitsTruncated: boolean;
  files: CommitFileChange[];
  addedLines: number;
  deletedLines: number;
}

export interface BlameLineInfo {
  lineNo: number;
  commitId: string;
  shortId: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  summary: string;
  content: string;
}

export interface FileBlameResult {
  filePath: string;
  revision: string;
  totalLines: number;
  truncated: boolean;
  minTimestamp: number;
  maxTimestamp: number;
  lines: BlameLineInfo[];
}

export type RebaseTodoAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';

export interface RebaseTodoItem {
  commitId: string;
  action: RebaseTodoAction;
  newMessage?: string | null;
}

export interface RebaseStateInfo {
  inProgress: boolean;
  headName: string | null;
  onto: string | null;
  conflictedFiles: string[];
}

export interface BisectStateInfo {
  active: boolean;
  startRef: string | null;
  currentCommitId: string | null;
  currentShortId: string | null;
  currentSummary: string | null;
  badCommitId: string | null;
  goodCommitIds: string[];
  skippedCommitIds: string[];
  remainingCommits: number;
  estimatedSteps: number;
  culpritCommit: CommitInfo | null;
}
