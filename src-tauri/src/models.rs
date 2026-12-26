use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectStatus {
    NotConfigured,
    LocalOnly,
    Ready,
    Synced,
    Dirty,
    NeedsPush,
    NeedsPull,
    NeedsSync,
    Diverged,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamRewrite {
    pub previous_tip: String,
    pub local_commits: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub is_repo: bool,
    pub current_branch: Option<String>,
    pub unpushed_commits: usize,
    pub behind_commits: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upstream_rewrite: Option<UpstreamRewrite>,
    pub uncommitted_files: usize,
    pub has_remote: bool,
    pub upstream: Option<String>,
    pub remote_url: Option<String>,
    pub last_checked: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_commit_short_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_commit_summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_commit_author: Option<String>,
    #[serde(default)]
    pub staged_files: usize,
    #[serde(default)]
    pub modified_files: usize,
    #[serde(default)]
    pub untracked_files: usize,
    #[serde(default)]
    pub conflicted_files: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed_preview_paths: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repo_state: Option<String>,
    #[serde(default)]
    pub local_branch_count: usize,
    #[serde(default)]
    pub stash_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_identity_override: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tech_stack: Vec<String>,
    #[serde(default)]
    pub has_submodules: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RemoteHost {
    GitHub,
    Gitee,
    GitLab,
    Custom,
    Local,
}

impl RemoteHost {
    pub fn from_url(url: Option<&str>) -> Self {
        let Some(u) = url else {
            return RemoteHost::Local;
        };
        let lower = u.to_lowercase();
        if lower.contains("github.com") {
            RemoteHost::GitHub
        } else if lower.contains("gitee.com") {
            RemoteHost::Gitee
        } else if lower.contains("gitlab") {
            RemoteHost::GitLab
        } else {
            RemoteHost::Custom
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub local_path: String,
    pub remote_url: Option<String>,
    pub remote_host: RemoteHost,
    pub project_status: ProjectStatus,
    pub git_status: Option<GitStatus>,
    pub created_at: String,
    pub last_synced: Option<String>,
    pub last_activity: Option<String>,
    pub favorite: bool,
    pub archived: bool,
    /// Existing installs omitted this field and are treated as trusted.
    /// Newly added repositories set it to false until the user opts in.
    #[serde(default = "default_trusted")]
    pub trusted: bool,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

fn default_trusted() -> bool {
    true
}

pub const MAX_LABELS: usize = 8;
pub const MAX_LABEL_CHARS: usize = 24;

fn collapse_label_space(value: &str) -> String {
    let mut out = String::new();
    let mut pending_space = false;
    for ch in value.trim().chars() {
        if ch.is_whitespace() {
            pending_space = !out.is_empty();
            continue;
        }
        if pending_space {
            out.push(' ');
            pending_space = false;
        }
        out.push(ch);
    }
    out
}

fn label_char_allowed(ch: char) -> bool {
    ch == ' ' || ch == '-' || ch.is_alphanumeric()
}

pub fn normalize_labels(input: &[String]) -> Result<Vec<String>, String> {
    let mut labels = Vec::new();
    for raw in input {
        let label = collapse_label_space(raw);
        if label.is_empty() {
            continue;
        }
        if label.chars().count() > MAX_LABEL_CHARS {
            return Err(format!(
                "Label \"{label}\" is longer than {MAX_LABEL_CHARS} characters"
            ));
        }
        if !label.chars().all(label_char_allowed) {
            return Err(format!(
                "Label \"{label}\" can only use letters, numbers, spaces, hyphens, or CJK characters"
            ));
        }
        if labels
            .iter()
            .any(|existing: &String| existing.eq_ignore_ascii_case(&label))
        {
            continue;
        }
        labels.push(label);
        if labels.len() > MAX_LABELS {
            return Err(format!("A project can have at most {MAX_LABELS} labels"));
        }
    }
    Ok(labels)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
    pub upstream: Option<String>,
    pub commit_id: String,
    pub commit_summary: String,
    pub commit_time: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub name: String,
    pub commit_id: String,
    pub message: Option<String>,
    pub is_annotated: bool,
    pub tagger_time: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashInfo {
    pub index: usize,
    pub message: String,
    pub commit_id: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StashDiff {
    pub tracked: DiffFile,
    pub untracked: Option<DiffFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub id: String,
    pub short_id: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub summary: String,
    pub message: String,
    pub parent_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path_at_commit: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileStatusKind {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileChange {
    pub path: String,
    pub old_path: Option<String>,
    pub status: FileStatusKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub old_path: Option<String>,
    pub status: FileStatusKind,
    pub is_staged: bool,
    /// The path is a submodule gitlink, so its diff is a commit pointer change.
    #[serde(default)]
    pub is_submodule: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub origin: String,
    pub old_lineno: Option<u32>,
    pub new_lineno: Option<u32>,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub header: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffFile {
    pub old_path: Option<String>,
    pub new_path: Option<String>,
    pub is_binary: bool,
    #[serde(default)]
    pub is_truncated: bool,
    #[serde(default)]
    pub total_lines: usize,
    pub hunks: Vec<DiffHunk>,
    pub added_lines: usize,
    pub deleted_lines: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_diff: Option<ImageDiff>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDiff {
    pub before: Option<ImageDiffSide>,
    pub after: Option<ImageDiffSide>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ImageDiffSide {
    Ready { src: String },
    TooLarge,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub file_path: String,
    pub working: String,
    pub is_replay: bool,
    /// The user's changes are the top half of the conflict marker.
    /// False during rebase, cherry-pick, and revert.
    pub current_on_top: bool,
    pub conflict_kind: ConflictKind,
    pub is_binary: bool,
}

/// How an unmerged path conflicts, which decides what the conflict editor can offer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictKind {
    Content,
    BothAdded,
    DeletedByUs,
    DeletedByThem,
    /// Binary or non-UTF-8 content that cannot be edited as text.
    Binary,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLineInfo {
    pub line_no: usize,
    pub commit_id: String,
    pub short_id: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub summary: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBlameResult {
    pub file_path: String,
    pub revision: String,
    pub total_lines: usize,
    pub truncated: bool,
    pub min_timestamp: i64,
    pub max_timestamp: i64,
    pub lines: Vec<BlameLineInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RebaseTodoAction {
    Pick,
    Reword,
    Squash,
    Fixup,
    Drop,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseTodoItem {
    pub commit_id: String,
    pub action: RebaseTodoAction,
    pub new_message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseStateInfo {
    pub in_progress: bool,
    pub head_name: Option<String>,
    pub onto: Option<String>,
    pub conflicted_files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BisectStateInfo {
    pub active: bool,
    pub start_ref: Option<String>,
    pub current_commit_id: Option<String>,
    pub current_short_id: Option<String>,
    pub current_summary: Option<String>,
    pub bad_commit_id: Option<String>,
    pub good_commit_ids: Vec<String>,
    pub skipped_commit_ids: Vec<String>,
    pub remaining_commits: usize,
    pub estimated_steps: usize,
    pub culprit_commit: Option<CommitInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalGitIdentity {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsInfo {
    pub git_version: String,
    pub ssh_agent_active: bool,
    pub data_dir: String,
    pub project_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub has_update: bool,
    pub can_install: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: Option<String>,
    pub release_url: String,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBackupBundle {
    pub version: u32,
    pub exported_at: String,
    pub settings: AppSettings,
    pub projects: Vec<Project>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceImportResult {
    pub imported_count: usize,
    pub total_projects: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitExecResult {
    pub success: bool,
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyCommitBucket {
    pub date: String,
    pub count: usize,
    pub repo_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectActivityRank {
    pub project_id: String,
    pub project_name: String,
    pub local_path: String,
    pub branch: Option<String>,
    pub commit_count_30d: usize,
    pub commit_count_365d: usize,
    pub last_timestamp: Option<i64>,
    pub uncommitted_files: usize,
    pub unpushed_commits: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthorActivityStat {
    pub name: String,
    pub email: String,
    pub commit_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCommitEvent {
    pub project_id: String,
    pub project_name: String,
    pub branch: Option<String>,
    pub commit_id: String,
    pub short_id: String,
    pub summary: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub date_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceActivitySummary {
    pub total_commits_365d: usize,
    pub total_commits_30d: usize,
    pub total_commits_7d: usize,
    pub active_repos_30d: usize,
    pub total_repos: usize,
    pub current_streak_days: usize,
    pub longest_streak_days: usize,
    pub daily_counts: Vec<DailyCommitBucket>,
    pub hourly_histogram: Vec<usize>,
    pub weekday_histogram: Vec<usize>,
    pub top_projects: Vec<ProjectActivityRank>,
    pub top_authors: Vec<AuthorActivityStat>,
    pub recent_commits: Vec<ProjectCommitEvent>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HygieneBranch {
    pub name: String,
    pub tip: String,
    pub upstream_gone: bool,
    #[serde(flatten)]
    pub status: CleanupStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum CleanupStatus {
    Merged,
    Unmerged,
    Unknown,
    CheckedOut { path: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HygienePathIssue {
    Missing,
    Inaccessible,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoHygieneReport {
    pub project_id: String,
    pub project_name: String,
    pub local_path: String,
    pub trusted: bool,
    pub local_user_name: Option<String>,
    pub local_user_email: Option<String>,
    pub identity_mismatch: bool,
    pub git_dir_size_bytes: u64,
    pub large_git_dir: bool,
    pub base_branch: String,
    pub branches: Vec<HygieneBranch>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path_issue: Option<HygienePathIssue>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceHygieneSummary {
    pub global_name: String,
    pub global_email: String,
    pub skipped_folders: usize,
    pub reports: Vec<RepoHygieneReport>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub name: String,
    pub path: String,
    pub branch: Option<String>,
    pub head_short_id: Option<String>,
    pub is_main: bool,
    pub is_locked: bool,
    pub is_prunable: bool,
    pub dirty_files: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleInfo {
    pub name: String,
    pub path: String,
    pub url: String,
    pub branch: Option<String>,
    pub head_id: Option<String>,
    pub index_id: Option<String>,
    pub workdir_id: Option<String>,
    pub status: SubmoduleState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubmoduleState {
    Uninitialized,
    Clean,
    /// The checked-out commit differs from the commit recorded by the parent.
    PointerMismatch,
    /// The submodule working tree has tracked changes or untracked files.
    Dirty,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogEntry {
    pub selector: String,
    pub index: usize,
    pub commit_id: String,
    pub short_id: String,
    pub action: String,
    pub message: String,
    pub author_name: String,
    pub timestamp: i64,
    pub is_dangerous: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightFileNode {
    pub path: String,
    pub size_bytes: u64,
    pub touch_count: usize,
    pub last_modified_ts: i64,
    pub primary_author: Option<String>,
    pub author_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthorShareStat {
    pub name: String,
    pub touches: usize,
    pub share_pct: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryOwnershipStat {
    pub directory: String,
    pub file_count: usize,
    pub total_touches: usize,
    pub bus_factor: usize,
    pub is_single_owner_risk: bool,
    pub top_authors: Vec<AuthorShareStat>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeAgeBucket {
    pub key: String,
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchDivergenceInfo {
    pub name: String,
    pub is_current: bool,
    pub is_base: bool,
    pub ahead: usize,
    pub behind: usize,
    pub last_commit_ts: i64,
    pub last_commit_summary: String,
    pub is_merged: bool,
    pub overlap_files_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemporalCouplingEdge {
    pub file_a: String,
    pub file_b: String,
    pub co_changes: usize,
    pub touches_a: usize,
    pub touches_b: usize,
    pub coupling_pct: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInsightsSummary {
    pub window_days: u32,
    pub max_commits: usize,
    pub analyzed_commits: usize,
    pub total_files: usize,
    pub total_bytes: u64,
    pub base_branch: Option<String>,
    pub files: Vec<InsightFileNode>,
    pub directory_ownership: Vec<DirectoryOwnershipStat>,
    pub code_age_buckets: Vec<CodeAgeBucket>,
    pub branch_divergence: Vec<BranchDivergenceInfo>,
    #[serde(default)]
    pub coupling_pairs: Vec<TemporalCouplingEdge>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoCompareSummary {
    pub base_ref: String,
    pub head_ref: String,
    pub base_short_id: String,
    pub head_short_id: String,
    pub commits: Vec<CommitInfo>,
    pub commits_truncated: bool,
    pub files: Vec<CommitFileChange>,
    pub added_lines: usize,
    pub deleted_lines: usize,
}

fn default_language() -> String {
    "system".to_string()
}

fn default_accent_color() -> String {
    "teal".to_string()
}

fn default_editor() -> String {
    "vscode".to_string()
}

fn default_scan_depth() -> usize {
    3
}

fn default_auto_fetch_interval() -> u64 {
    60
}

fn default_true() -> bool {
    true
}

fn default_git_timeout_secs() -> u64 {
    30
}

fn default_diff_mode() -> String {
    "unified".to_string()
}

fn default_diff_font_size() -> u8 {
    12
}

fn default_max_diff_lines() -> usize {
    3000
}

fn default_commit_graph_page_size() -> usize {
    300
}

fn default_protected_branches() -> Vec<String> {
    vec!["main".to_string(), "master".to_string()]
}

/// `release/*` matches `release/1.2` and does not match `release` itself.
pub fn is_protected_branch(branch: &str, patterns: &[String]) -> bool {
    patterns.iter().any(|pattern| {
        let pattern = pattern.trim();
        if let Some(prefix) = pattern.strip_suffix("/*") {
            let prefix = prefix.trim();
            return !prefix.is_empty() && branch.starts_with(&format!("{prefix}/"));
        }
        !pattern.is_empty() && branch == pattern
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub refresh_interval: u64,
    pub scan_directories: Vec<String>,
    pub default_terminal: String,
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_editor")]
    pub default_editor: String,
    #[serde(default)]
    pub default_clone_dir: String,
    #[serde(default = "default_scan_depth")]
    pub scan_depth: usize,
    #[serde(default)]
    pub auto_scan_on_startup: bool,
    #[serde(default = "default_auto_fetch_interval")]
    pub auto_fetch_interval: u64,
    #[serde(default = "default_true")]
    pub fetch_prune: bool,
    #[serde(default)]
    pub default_pull_rebase: bool,
    #[serde(default = "default_git_timeout_secs")]
    pub git_command_timeout_secs: u64,
    #[serde(default = "default_diff_mode")]
    pub default_diff_mode: String,
    #[serde(default = "default_diff_font_size")]
    pub diff_font_size: u8,
    #[serde(default = "default_max_diff_lines")]
    pub max_diff_lines: usize,
    #[serde(default = "default_commit_graph_page_size")]
    pub commit_graph_page_size: usize,
    #[serde(default = "default_true")]
    pub confirm_before_discard: bool,
    #[serde(default = "default_protected_branches")]
    pub protected_branches: Vec<String>,
    #[serde(default)]
    pub check_updates_on_startup: bool,
}

impl AppSettings {
    /// Clamp numeric and enum-like settings into safe operational bounds.
    pub fn normalized(mut self) -> Self {
        self.scan_depth = self.scan_depth.clamp(1, 5);
        self.git_command_timeout_secs = self.git_command_timeout_secs.clamp(5, 300);
        self.diff_font_size = self.diff_font_size.clamp(11, 16);
        self.max_diff_lines = self.max_diff_lines.clamp(500, 20_000);
        self.commit_graph_page_size = self.commit_graph_page_size.clamp(50, 1000);
        if self.default_diff_mode != "split" {
            self.default_diff_mode = default_diff_mode();
        }
        if !matches!(
            self.accent_color.as_str(),
            "teal" | "sky" | "blue" | "indigo" | "violet" | "emerald" | "rose" | "orange"
        ) {
            self.accent_color = default_accent_color();
        }
        // Migrate legacy terminal='vscode' preference when default_editor was not customized.
        let mut protected = Vec::new();
        for pattern in &self.protected_branches {
            let pattern = pattern.trim();
            if pattern.is_empty()
                || pattern.len() > 100
                || protected.iter().any(|item: &String| item == pattern)
            {
                continue;
            }
            protected.push(pattern.to_string());
            if protected.len() >= 40 {
                break;
            }
        }
        self.protected_branches = protected;
        if self.default_terminal == "vscode" {
            if self.default_editor.trim().is_empty() {
                self.default_editor = "vscode".to_string();
            }
            self.default_terminal = "default".to_string();
        }
        self
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            refresh_interval: 60,
            scan_directories: Vec::new(),
            default_terminal: "default".to_string(),
            theme: "system".to_string(),
            language: default_language(),
            accent_color: default_accent_color(),
            default_editor: default_editor(),
            default_clone_dir: String::new(),
            scan_depth: default_scan_depth(),
            auto_scan_on_startup: false,
            auto_fetch_interval: default_auto_fetch_interval(),
            fetch_prune: true,
            default_pull_rebase: false,
            git_command_timeout_secs: default_git_timeout_secs(),
            default_diff_mode: default_diff_mode(),
            diff_font_size: default_diff_font_size(),
            max_diff_lines: default_max_diff_lines(),
            commit_graph_page_size: default_commit_graph_page_size(),
            confirm_before_discard: true,
            protected_branches: default_protected_branches(),
            check_updates_on_startup: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_without_trusted_field_stays_trusted() {
        let parsed: Project = serde_json::from_str(
            r#"{
                "id": "1",
                "name": "demo",
                "localPath": "/tmp/demo",
                "remoteUrl": null,
                "remoteHost": "local",
                "projectStatus": "ready",
                "gitStatus": null,
                "createdAt": "2026-01-01T00:00:00Z",
                "lastSynced": null,
                "lastActivity": null,
                "favorite": false,
                "archived": false
            }"#,
        )
        .expect("legacy project");
        assert!(parsed.trusted);
    }

    #[test]
    fn test_label_normalization() {
        let input = vec![
            "  Quant ".to_string(),
            "quant".to_string(),       // duplicate case insensitive
            "量化 策略-1".to_string(), // CJK + hyphen + space
        ];
        let normalized = normalize_labels(&input).expect("Should normalize valid labels");
        assert_eq!(normalized.len(), 2);
        assert_eq!(normalized[0], "Quant");
        assert_eq!(normalized[1], "量化 策略-1");
    }

    #[test]
    fn test_label_rejection_too_long() {
        let input = vec!["a".repeat(25)];
        assert!(normalize_labels(&input).is_err());
    }

    #[test]
    fn test_label_rejection_invalid_chars() {
        let input = vec!["bad#tag".to_string()];
        assert!(normalize_labels(&input).is_err());
    }

    #[test]
    fn test_settings_default_language_backcompat() {
        let legacy_json = r#"{
            "refreshInterval": 60,
            "scanDirectories": [],
            "defaultTerminal": "default",
            "theme": "system"
        }"#;
        let parsed: AppSettings =
            serde_json::from_str(legacy_json).expect("Legacy settings should deserialize");
        assert_eq!(parsed.language, "system");
        assert_eq!(parsed.accent_color, "teal");
        assert_eq!(parsed.default_editor, "vscode");
        assert_eq!(parsed.scan_depth, 3);
        assert!(!parsed.auto_scan_on_startup);
        assert_eq!(parsed.auto_fetch_interval, 60);
        assert!(parsed.fetch_prune);
        assert!(!parsed.default_pull_rebase);
        assert_eq!(parsed.git_command_timeout_secs, 30);
        assert_eq!(parsed.default_diff_mode, "unified");
        assert_eq!(parsed.diff_font_size, 12);
        assert_eq!(parsed.max_diff_lines, 3000);
        assert_eq!(parsed.commit_graph_page_size, 300);
        assert!(parsed.confirm_before_discard);
        assert!(!parsed.check_updates_on_startup);
    }

    #[test]
    fn test_settings_normalized_clamps_and_migrates_vscode_terminal() {
        let raw = AppSettings {
            default_terminal: "vscode".to_string(),
            default_editor: String::new(),
            scan_depth: 99,
            git_command_timeout_secs: 1,
            diff_font_size: 40,
            max_diff_lines: 10,
            commit_graph_page_size: 5,
            default_diff_mode: "invalid".to_string(),
            ..AppSettings::default()
        };
        let norm = raw.normalized();
        assert_eq!(norm.default_terminal, "default");
        assert_eq!(norm.default_editor, "vscode");
        assert_eq!(norm.scan_depth, 5);
        assert_eq!(norm.git_command_timeout_secs, 5);
        assert_eq!(norm.diff_font_size, 16);
        assert_eq!(norm.max_diff_lines, 500);
        assert_eq!(norm.commit_graph_page_size, 50);
        assert_eq!(norm.default_diff_mode, "unified");
    }

    #[test]
    fn test_settings_legacy_vscode_terminal_json_migration() {
        let legacy_json = r#"{
            "refreshInterval": 60,
            "scanDirectories": [],
            "defaultTerminal": "vscode",
            "theme": "dark"
        }"#;
        let parsed = serde_json::from_str::<AppSettings>(legacy_json)
            .expect("Legacy vscode terminal settings should deserialize")
            .normalized();
        assert_eq!(parsed.default_terminal, "default");
        assert_eq!(parsed.default_editor, "vscode");
        assert_eq!(parsed.theme, "dark");
    }
}
