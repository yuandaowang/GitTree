use crate::models::{Project, ProjectStatus, RemoteHost};
use serde::Serialize;
use std::io::ErrorKind;
use std::path::Path;
use walkdir::WalkDir;

#[derive(Debug, Default, Serialize)]
pub struct ScanReport {
    pub projects: Vec<Project>,
    pub issues: Vec<ScanIssue>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanIssue {
    pub path: String,
    pub reason: ScanIssueReason,
    pub retry_depth: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safe_directory: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanIssueReason {
    Ownership,
    InvalidMetadata,
    OpenFailed,
    Missing,
    NotDirectory,
    PermissionDenied,
    ReadFailed,
}

impl ScanIssueReason {
    fn from_io(kind: ErrorKind) -> Self {
        match kind {
            ErrorKind::PermissionDenied => Self::PermissionDenied,
            ErrorKind::NotFound => Self::Missing,
            ErrorKind::NotADirectory => Self::NotDirectory,
            _ => Self::ReadFailed,
        }
    }

    fn from_git(error: &git2::Error) -> Self {
        match error.code() {
            git2::ErrorCode::Owner => Self::Ownership,
            git2::ErrorCode::NotFound | git2::ErrorCode::Invalid => Self::InvalidMetadata,
            _ => Self::OpenFailed,
        }
    }
}

impl ScanReport {
    fn issue(&mut self, path: &Path, reason: ScanIssueReason, retry_depth: usize) {
        // A denied directory can fail both the .git check and directory enumeration.
        let display = path.to_string_lossy();
        if self
            .issues
            .last()
            .is_some_and(|i| i.path == display && i.reason == reason)
        {
            return;
        }
        self.issues.push(ScanIssue {
            path: display.into_owned(),
            reason,
            retry_depth,
            safe_directory: if reason == ScanIssueReason::Ownership {
                safe_directory_path(path)
            } else {
                None
            },
        });
    }
}

// Git expects the absolute worktree path, even when the ownership check failed on .git.
fn safe_directory_path(path: &Path) -> Option<String> {
    let absolute = path.canonicalize().ok()?;
    let path = absolute.to_str()?;
    #[cfg(windows)]
    {
        if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
            return Some(format!("//{}", unc.replace('\\', "/")));
        }
        Some(path.trim_start_matches(r"\\?\").replace('\\', "/"))
    }
    #[cfg(not(windows))]
    Some(path.to_owned())
}

pub struct RepositoryScanner {
    max_depth: usize,
    include_worktrees: bool,
    exclude_patterns: Vec<String>,
}

impl Default for RepositoryScanner {
    fn default() -> Self {
        Self {
            max_depth: 3,
            include_worktrees: false,
            exclude_patterns: vec![
                "node_modules".to_string(),
                "target".to_string(),
                "dist".to_string(),
                ".git".to_string(),
                ".cache".to_string(),
                "build".to_string(),
            ],
        }
    }
}

impl RepositoryScanner {
    pub fn new(max_depth: usize) -> Self {
        Self {
            max_depth,
            ..Default::default()
        }
    }

    pub fn with_include_worktrees(mut self, include_worktrees: bool) -> Self {
        self.include_worktrees = include_worktrees;
        self
    }

    pub fn scan_path(&self, root_dir: &Path) -> Vec<Project> {
        self.scan_with_issues(root_dir).projects
    }

    pub fn scan_with_issues(&self, root_dir: &Path) -> ScanReport {
        let mut report = ScanReport::default();
        match root_dir.metadata() {
            Err(e) => report.issue(root_dir, ScanIssueReason::from_io(e.kind()), self.max_depth),
            Ok(meta) if !meta.is_dir() => {
                report.issue(root_dir, ScanIssueReason::NotDirectory, self.max_depth);
            }
            // Local add and repository retries must never select a child checkout.
            Ok(_) if self.max_depth == 0 => {
                self.inspect_directory(root_dir, 0, &mut report);
            }
            Ok(_) => self.walk(root_dir, &mut report),
        }
        report
    }

    fn walk(&self, root_dir: &Path, report: &mut ScanReport) {
        let mut it = WalkDir::new(root_dir)
            .max_depth(self.max_depth)
            .follow_links(false)
            .sort_by_file_name()
            .into_iter();

        while let Some(entry_res) = it.next() {
            let entry = match entry_res {
                Ok(entry) => entry,
                Err(error) => {
                    let (path, depth) = error.path().map_or((root_dir, 0), |p| (p, error.depth()));
                    let reason = error.io_error().map_or(ScanIssueReason::ReadFailed, |e| {
                        ScanIssueReason::from_io(e.kind())
                    });
                    report.issue(path, reason, self.max_depth.saturating_sub(depth));
                    continue;
                }
            };
            if entry.depth() > 0 && !entry.file_type().is_dir() {
                continue;
            }

            if entry.depth() > 0 {
                let file_name = entry.file_name().to_string_lossy();
                if self.exclude_patterns.iter().any(|p| file_name == *p) {
                    it.skip_current_dir();
                    continue;
                }
            }

            if !self.inspect_directory(entry.path(), entry.depth(), report) {
                it.skip_current_dir();
            }
        }
    }

    /// Continue into nested repositories unless this is an excluded worktree.
    fn inspect_directory(&self, dir: &Path, depth: usize, report: &mut ScanReport) -> bool {
        if let Err(error) = dir.join(".git").symlink_metadata() {
            if error.kind() != ErrorKind::NotFound {
                report.issue(
                    dir,
                    ScanIssueReason::from_io(error.kind()),
                    self.max_depth - depth,
                );
            }
            return true;
        }
        let repo = match git2::Repository::open(dir) {
            Ok(repo) => repo,
            Err(error) => {
                report.issue(dir, ScanIssueReason::from_git(&error), 0);
                return true;
            }
        };
        // Skip linked worktrees unless explicitly requested so workspace scans don't duplicate the main card.
        if repo.is_worktree() && !self.include_worktrees {
            return false;
        }
        let name = dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let remote_url = repo
            .find_remote("origin")
            .ok()
            .and_then(|r| r.url().map(|u| u.to_string()));

        let remote_host = RemoteHost::from_url(remote_url.as_deref());
        let id = format!("{:x}", md5_hash(dir.to_string_lossy().as_bytes()));

        report.projects.push(Project {
            id,
            name,
            local_path: dir.to_string_lossy().to_string(),
            remote_url,
            remote_host,
            project_status: ProjectStatus::Ready,
            git_status: None,
            created_at: chrono::Utc::now().to_rfc3339(),
            last_synced: None,
            last_activity: None,
            favorite: false,
            archived: false,
            labels: Vec::new(),
            description: None,
            trusted: false,
        });
        true
    }
}

// Simple non-cryptographic hash for stable repo ID based on path
fn md5_hash(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn local_add_never_substitutes_a_child_or_parent_checkout() {
        let root = tempdir().unwrap();
        git2::Repository::init(root.path()).unwrap();
        let folder = root.path().join("folder");
        let child = folder.join("child");
        std::fs::create_dir_all(&child).unwrap();
        git2::Repository::init(&child).unwrap();

        let scanner = RepositoryScanner::new(0).with_include_worktrees(true);
        let report = scanner.scan_with_issues(&folder);
        assert!(report.projects.is_empty() && report.issues.is_empty());
        assert_eq!(scanner.scan_path(&child)[0].name, "child");
    }

    #[test]
    fn broken_git_file_is_reported_without_hiding_nested_repositories() {
        let root = tempdir().unwrap();
        let child = root.path().join("child");
        git2::Repository::init(&child).unwrap();
        std::fs::write(root.path().join(".git"), "gitdir: missing\n").unwrap();
        let ignored = root.path().join("node_modules");
        std::fs::create_dir(&ignored).unwrap();
        std::fs::write(ignored.join(".git"), "gitdir: missing\n").unwrap();

        let report = RepositoryScanner::new(1).scan_with_issues(root.path());
        assert_eq!(report.projects.len(), 1);
        assert_eq!(report.projects[0].name, "child");
        assert_eq!(report.issues.len(), 1);
        let issue = &report.issues[0];
        assert_eq!(issue.path, root.path().to_string_lossy());
        assert_eq!(issue.reason, ScanIssueReason::InvalidMetadata);
        assert_eq!(issue.retry_depth, 0);
        assert!(issue.safe_directory.is_none());
        let local = RepositoryScanner::new(0).scan_with_issues(root.path());
        assert!(local.projects.is_empty());
        assert_eq!(local.issues[0].reason, issue.reason);
    }

    #[test]
    fn ownership_issue_identifies_the_worktree_for_git_without_exposing_raw_errors() {
        let root = tempdir().unwrap();
        let path = root.path().join("my project");
        git2::Repository::init(&path).unwrap();
        let error = git2::Error::new(
            git2::ErrorCode::Owner,
            git2::ErrorClass::Config,
            "raw libgit2 error",
        );
        let mut report = ScanReport::default();
        report.issue(&path, ScanIssueReason::from_git(&error), 0);
        let json = serde_json::to_value(report).unwrap();
        let issue = &json["issues"][0];
        assert_eq!(issue["reason"], "ownership");
        assert_eq!(issue["retryDepth"], 0);
        let safe = issue["safeDirectory"].as_str().unwrap();
        assert!(safe.ends_with("/my project"), "{safe}");
        assert!(!safe.starts_with(r"\\?\"));
        assert!(!json.to_string().contains(error.message()));
    }

    #[test]
    fn missing_roots_and_files_are_not_empty_scans() {
        let root = tempdir().unwrap();
        let path = root.path().join("not-a-folder");
        let scanner = RepositoryScanner::new(3);
        let report = scanner.scan_with_issues(&path);
        assert_eq!(report.issues[0].reason, ScanIssueReason::Missing);
        assert_eq!(report.issues[0].retry_depth, 3);
        std::fs::write(&path, b"file").unwrap();
        let report = scanner.scan_with_issues(&path);
        assert_eq!(report.issues[0].reason, ScanIssueReason::NotDirectory);
    }

    #[cfg(unix)]
    #[test]
    fn denied_directory_is_reported_once_with_only_the_remaining_depth() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempdir().unwrap();
        let denied = root.path().join("blocked");
        std::fs::create_dir(&denied).unwrap();
        let original = denied.metadata().unwrap().permissions();
        std::fs::set_permissions(&denied, std::fs::Permissions::from_mode(0o0)).unwrap();
        let can_read = denied.read_dir().is_ok();
        let report = RepositoryScanner::new(3).scan_with_issues(root.path());
        std::fs::set_permissions(&denied, original).unwrap();
        if can_read {
            return; // A privileged runner can still open the directory.
        }
        assert_eq!(report.issues.len(), 1);
        assert_eq!(report.issues[0].path, denied.to_string_lossy());
        assert_eq!(report.issues[0].reason, ScanIssueReason::PermissionDenied);
        assert_eq!(report.issues[0].retry_depth, 2);
    }

    #[test]
    fn test_scanner_discovers_repo() {
        let temp = tempdir().expect("tempdir");
        let repo_dir = temp.path().join("my-project");
        std::fs::create_dir_all(&repo_dir).expect("create dir");

        // Init a real git repo
        git2::Repository::init(&repo_dir).expect("git init");

        let scanner = RepositoryScanner::default();
        let found = scanner.scan_path(temp.path());

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "my-project");
    }

    #[test]
    fn test_scanner_skips_linked_worktrees() {
        let temp = tempdir().expect("tempdir");
        let main_dir = temp.path().join("main-repo");
        let wt_dir = temp.path().join("main-repo-wt");
        std::fs::create_dir_all(&main_dir).expect("create dir");

        let repo = git2::Repository::init(&main_dir).expect("git init");
        let sig = git2::Signature::now("Tester", "tester@example.com").expect("sig");
        std::fs::write(main_dir.join("README.md"), b"hello\n").expect("write");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new("README.md")).expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        repo.commit(Some("HEAD"), &sig, &sig, "Init", &tree, &[])
            .expect("commit");

        let out = std::process::Command::new("git")
            .current_dir(&main_dir)
            .args([
                "worktree",
                "add",
                "-b",
                "feat-wt",
                wt_dir.to_string_lossy().as_ref(),
            ])
            .output()
            .expect("git worktree add");
        assert!(out.status.success(), "worktree add failed");

        let scanner = RepositoryScanner::default();
        let report = scanner.scan_with_issues(temp.path());
        assert!(report.issues.is_empty());
        let found = report.projects;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "main-repo");

        let wt_scanner = RepositoryScanner::default().with_include_worktrees(true);
        let found_with_wt = wt_scanner.scan_path(temp.path());
        let wt_names: Vec<&str> = found_with_wt.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(found_with_wt.len(), 2);
        assert!(wt_names.contains(&"main-repo"));
        assert!(wt_names.contains(&"main-repo-wt"));

        let direct_wt_scanner = RepositoryScanner::new(0).with_include_worktrees(true);
        let direct_found = direct_wt_scanner.scan_path(&wt_dir);
        assert_eq!(direct_found.len(), 1);
        assert_eq!(direct_found[0].name, "main-repo-wt");
    }

    #[test]
    fn test_scanner_discovers_nested_repos_up_to_depth_3() {
        let temp = tempdir().expect("tempdir");
        let root = temp.path().join("workspace-root");
        let l1_repo = root.join("level1");
        let l2_repo = l1_repo.join("level2");
        let l3_repo = l2_repo.join("level3");
        let l4_repo = l3_repo.join("level4");
        let group_l2_repo = root.join("group").join("sub-repo");
        let group_l3_repo = root.join("group").join("sub").join("deep-repo");
        let ignored_repo = root.join("node_modules").join("dep-repo");

        for dir in [
            &root,
            &l1_repo,
            &l2_repo,
            &l3_repo,
            &l4_repo,
            &group_l2_repo,
            &group_l3_repo,
            &ignored_repo,
        ] {
            std::fs::create_dir_all(dir).expect("create dir");
            git2::Repository::init(dir).expect("git init");
        }

        let scanner = RepositoryScanner::new(3);
        let found = scanner.scan_path(&root);
        let names: Vec<&str> = found.iter().map(|p| p.name.as_str()).collect();

        assert_eq!(found[0].name, "workspace-root");
        assert!(names.contains(&"level1"));
        assert!(names.contains(&"level2"));
        assert!(names.contains(&"level3"));
        assert!(names.contains(&"sub-repo"));
        assert!(names.contains(&"deep-repo"));
        assert!(!names.contains(&"level4"));
        assert!(!names.contains(&"dep-repo"));
        assert_eq!(found.len(), 6);
    }

    #[test]
    fn test_scanner_respects_max_depth_2() {
        let temp = tempdir().expect("tempdir");
        let root = temp.path();
        let l2_repo = root.join("a").join("repo-l2");
        let l3_repo = root.join("a").join("b").join("repo-l3");

        for dir in [&l2_repo, &l3_repo] {
            std::fs::create_dir_all(dir).expect("create dir");
            git2::Repository::init(dir).expect("git init");
        }

        let scanner = RepositoryScanner::new(2);
        let found = scanner.scan_path(root);
        let names: Vec<&str> = found.iter().map(|p| p.name.as_str()).collect();

        assert_eq!(names, vec!["repo-l2"]);
    }
}
