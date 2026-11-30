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
pub struct GitStatus {
    pub is_repo: bool,
    pub current_branch: Option<String>,
    pub unpushed_commits: usize,
    pub behind_commits: usize,
    pub uncommitted_files: usize,
    pub has_remote: bool,
    pub upstream: Option<String>,
    pub remote_url: Option<String>,
    pub last_checked: String,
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
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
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
            return Err(format!("Label \"{label}\" is longer than {MAX_LABEL_CHARS} characters"));
        }
        if !label.chars().all(label_char_allowed) {
            return Err(format!(
                "Label \"{label}\" can only use letters, numbers, spaces, hyphens, or CJK characters"
            ));
        }
        if labels.iter().any(|existing: &String| existing.eq_ignore_ascii_case(&label)) {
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

fn default_language() -> String {
    "system".to_string()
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
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            refresh_interval: 60,
            scan_directories: Vec::new(),
            default_terminal: "default".to_string(),
            theme: "system".to_string(),
            language: default_language(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_label_normalization() {
        let input = vec![
            "  Quant ".to_string(),
            "quant".to_string(), // duplicate case insensitive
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
    }
}
