//! Workspace health reports and conservative maintenance of one registered repository.
use super::{GitCli, GitReader};
use crate::models::{
    is_protected_branch, CleanupStatus, GitExecResult, GlobalGitIdentity, HygieneBranch,
    HygienePathIssue, Project, RepoHygieneReport,
};
use git2::{BranchType, Oid, Repository};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path};

pub fn global_identity() -> GlobalGitIdentity {
    GitCli::get_global_identity().unwrap_or_else(|_| GlobalGitIdentity {
        name: String::new(),
        email: String::new(),
    })
}

// A lookup error (bad configuration, a local upstream, etc.) is not evidence
// that a remote-tracking ref has gone away.
fn has_missing_upstream(repo: &Repository, name: &str) -> bool {
    let Ok(upstream) = repo.branch_upstream_name(&format!("refs/heads/{name}")) else {
        return false;
    };
    upstream.as_str().is_some_and(|reference| {
        reference.starts_with("refs/remotes/")
            && repo
                .find_reference(reference)
                .is_err_and(|err| err.code() == git2::ErrorCode::NotFound)
    })
}

// Only ask Git for worktree metadata when linked worktrees are present.
// Avoid scanning every worktree's files during a workspace health check.
fn checked_out_branches(repo: &Repository) -> Result<HashMap<String, String>, String> {
    let mut paths = HashMap::new();
    if !repo
        .commondir()
        .join("worktrees")
        .try_exists()
        .map_err(|e| e.to_string())?
    {
        return Ok(paths);
    }
    let result = GitCli::run_git(
        repo.workdir().unwrap_or(repo.path()),
        &["worktree", "list", "--porcelain", "-z"],
        std::time::Duration::from_secs(10),
    );
    if !result.success {
        return Err(result.stderr);
    }
    for record in result.stdout.split("\0\0") {
        let mut fields = record.split('\0');
        let Some(path) = fields.next().and_then(|s| s.strip_prefix("worktree ")) else {
            continue;
        };
        if let Some(branch) = fields.find_map(|s| s.strip_prefix("branch refs/heads/")) {
            paths.insert(branch.to_string(), path.to_string());
        }
    }
    Ok(paths)
}

pub fn inspect(
    project: &Project,
    global_name: &str,
    global_email: &str,
    protected: &[String],
) -> Option<RepoHygieneReport> {
    const LARGE_GIT_DIR_BYTES: u64 = 100 * 1024 * 1024;

    let mut report = RepoHygieneReport {
        project_id: project.id.clone(),
        project_name: project.name.clone(),
        local_path: project.local_path.clone(),
        local_user_name: None,
        local_user_email: None,
        identity_mismatch: false,
        git_dir_size_bytes: 0,
        large_git_dir: false,
        trusted: project.trusted,
        base_branch: String::new(),
        branches: Vec::new(),
        path_issue: None,
        error: None,
    };

    let path = Path::new(&project.local_path);
    let repo = match GitReader::open_project(path) {
        Ok(Some(repo)) => repo,
        Ok(None) => return None,
        Err(e) => {
            report.path_issue = match path.metadata() {
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    Some(HygienePathIssue::Missing)
                }
                Ok(metadata) if metadata.is_dir() && path.read_dir().is_ok() => None,
                _ => Some(HygienePathIssue::Inaccessible),
            };
            report.error = Some(e.to_string());
            return Some(report);
        }
    };

    // Read strictly local `.git/config` overrides so inherited global identity is not flagged.
    if let Ok(cfg) = repo.config() {
        if let Ok(local_cfg) = cfg.open_level(git2::ConfigLevel::Local) {
            report.local_user_name = local_cfg
                .get_string("user.name")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            report.local_user_email = local_cfg
                .get_string("user.email")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
        }
    }

    let name_differs = report
        .local_user_name
        .as_deref()
        .is_some_and(|local| !global_name.is_empty() && local != global_name);
    let email_differs = report
        .local_user_email
        .as_deref()
        .is_some_and(|local| !global_email.is_empty() && local != global_email);
    report.identity_mismatch = name_differs || email_differs;

    let mut git_dir_bytes: u64 = 0;
    for entry in walkdir::WalkDir::new(repo.path())
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if entry.file_type().is_file() {
            git_dir_bytes =
                git_dir_bytes.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    report.git_dir_size_bytes = git_dir_bytes;
    report.large_git_dir = git_dir_bytes >= LARGE_GIT_DIR_BYTES;

    match branch_report(&repo, protected) {
        Ok((base, branches)) => {
            report.base_branch = base;
            report.branches = branches;
        }
        Err(err) => report.error = Some(err),
    }
    Some(report)
}

fn base_branch(repo: &Repository) -> (String, Option<Oid>) {
    for name in ["main", "master", "develop"] {
        if let Ok(branch) = repo.find_branch(name, BranchType::Local) {
            return (name.into(), branch.get().target());
        }
    }
    match repo.head() {
        Ok(head) if head.is_branch() => (head.shorthand().unwrap_or("HEAD").into(), head.target()),
        _ => ("HEAD".into(), None),
    }
}

// A missing upstream and an already merged tip are independent properties
// of one branch. Only the merge check can make it eligible for cleanup.
fn branch_report(
    repo: &Repository,
    protected: &[String],
) -> Result<(String, Vec<HygieneBranch>), String> {
    let (base_branch, base) = base_branch(repo);
    let worktrees = checked_out_branches(repo)?;
    let mut rows = Vec::new();
    let branches = repo
        .branches(Some(BranchType::Local))
        .map_err(|e| e.to_string())?;
    for item in branches {
        let (branch, _) = item.map_err(|e| e.to_string())?;
        let Some(name) = branch.name().map_err(|e| e.to_string())? else {
            continue;
        };
        if matches!(name, "main" | "master" | "develop" | "dev")
            || is_protected_branch(name, protected)
        {
            continue;
        }
        let Some(tip) = branch.get().target() else {
            continue;
        };
        let upstream_gone = has_missing_upstream(repo, name);
        let status = if let Some(path) = worktrees.get(name) {
            CleanupStatus::CheckedOut { path: path.clone() }
        } else if branch.is_head() {
            CleanupStatus::CheckedOut {
                path: repo.workdir().unwrap_or(repo.path()).display().to_string(),
            }
        } else {
            match base.and_then(|base| {
                if base == tip {
                    Some(true)
                } else {
                    repo.graph_descendant_of(base, tip).ok()
                }
            }) {
                Some(true) => CleanupStatus::Merged,
                Some(false) => CleanupStatus::Unmerged,
                None => CleanupStatus::Unknown,
            }
        };
        if upstream_gone || status == CleanupStatus::Merged {
            rows.push(HygieneBranch {
                name: name.to_owned(),
                tip: tip.to_string(),
                upstream_gone,
                status,
            });
        }
    }
    rows.sort_by(|a, b| {
        (a.status != CleanupStatus::Merged, &a.name)
            .cmp(&(b.status != CleanupStatus::Merged, &b.name))
    });
    Ok((base_branch, rows))
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Gc,
    Identity,
    Branches {
        base: String,
        branches: Vec<HygieneBranch>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    report: Option<RepoHygieneReport>,
    error: Option<String>,
    deleted: Vec<String>,
    failures: Vec<BranchFailure>,
}

#[derive(Debug, Serialize)]
pub struct BranchFailure {
    name: String,
    reason: String,
}

fn git_result(result: GitExecResult) -> Result<(), String> {
    if result.success {
        return Ok(());
    }
    let details = [result.stderr.trim(), result.stdout.trim()]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    Err(if details.is_empty() {
        format!("Git exited with code {}", result.code)
    } else {
        details
    })
}

fn clean_branches(
    path: &Path,
    protected: &[String],
    expected_base: &str,
    selected: Vec<HygieneBranch>,
    deleted: &mut Vec<String>,
    failures: &mut Vec<BranchFailure>,
) -> Result<(), String> {
    let repo = Repository::open(path).map_err(|e| e.to_string())?;
    let (base, branches) = branch_report(&repo, protected)?;
    let mut current: HashMap<_, _> = branches.iter().map(|b| (b.name.as_str(), b)).collect();
    for branch in selected {
        let name = branch.name.as_str();
        // Recheck the selection against fresh refs, worktrees and protection
        // rules. Git's own -d guard still applies, including upstream checks.
        let valid = base == expected_base
            && branch.status == CleanupStatus::Merged
            && current.remove(name) == Some(&branch)
            && repo
                .refname_to_id(&format!("refs/heads/{name}"))
                .is_ok_and(|id| id.to_string() == branch.tip);
        let result = if valid {
            git_result(GitCli::delete_branch(path, name, false))
        } else {
            Err("BRANCH_CLEANUP_CHANGED".into())
        };
        match result {
            Ok(()) => deleted.push(branch.name),
            Err(reason) => failures.push(BranchFailure {
                name: branch.name,
                reason,
            }),
        }
    }
    Ok(())
}

pub fn run(project: &Project, protected: &[String], action: Action) -> Outcome {
    let path = Path::new(&project.local_path);
    let mut deleted = Vec::new();
    let mut failures = Vec::new();
    let result = match action {
        Action::Gc => git_result(GitCli::run_gc(path)),
        Action::Identity => git_result(GitCli::unset_local_identity(path)),
        Action::Branches { base, branches } => clean_branches(
            path,
            protected,
            &base,
            branches,
            &mut deleted,
            &mut failures,
        ),
    };
    // Failed Git commands can still have changed refs, config or pack files.
    let global = global_identity();
    let report = inspect(project, &global.name, &global.email, protected);
    Outcome {
        report,
        error: result.err(),
        deleted,
        failures,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    fn hygiene_project(path: &Path) -> Project {
        Project {
            id: "demo-id".to_string(),
            name: "demo".to_string(),
            local_path: path.to_string_lossy().to_string(),
            remote_url: None,
            remote_host: crate::models::RemoteHost::Local,
            project_status: crate::models::ProjectStatus::Ready,
            git_status: None,
            created_at: String::new(),
            last_synced: None,
            last_activity: None,
            favorite: false,
            archived: false,
            labels: Vec::new(),
            description: None,
            trusted: true,
        }
    }

    #[tokio::test]
    async fn hygiene_skips_only_plain_folders_and_rechecks_them_on_rescan() {
        let root = tempdir().unwrap();
        let parent = root.path().join("parent");
        let nested = parent.join("books");
        let broken = root.path().join("broken");
        let missing = root.path().join("missing");
        let unavailable = root.path().join("replaced-by-file");
        Repository::init(&parent).unwrap();
        std::fs::create_dir(&nested).unwrap();
        std::fs::create_dir(&broken).unwrap();
        std::fs::write(broken.join(".git"), "gitdir: absent\n").unwrap();
        std::fs::write(&unavailable, "not a directory").unwrap();
        let mut folder = hygiene_project(&nested);
        folder.trusted = false;
        let pool = crate::git::GitPool::new(1);
        let first = pool
            .scan_workspace_hygiene(
                vec![
                    folder.clone(),
                    hygiene_project(&broken),
                    hygiene_project(&missing),
                    hygiene_project(&unavailable),
                ],
                vec![],
            )
            .await
            .unwrap();
        assert_eq!(first.skipped_folders, 1);
        assert_eq!(first.reports.len(), 3);
        assert!(first.reports.iter().all(|r| r.error.is_some()));
        assert!(first.reports.iter().any(|r| {
            r.local_path == missing.to_string_lossy()
                && r.path_issue == Some(HygienePathIssue::Missing)
        }));
        assert!(first
            .reports
            .iter()
            .any(|r| r.local_path == broken.to_string_lossy() && r.path_issue.is_none()));
        assert!(first.reports.iter().any(|r| {
            r.local_path == unavailable.to_string_lossy()
                && r.path_issue == Some(HygienePathIssue::Inaccessible)
        }));

        folder.project_status = crate::models::ProjectStatus::NotConfigured;
        Repository::init(&nested).unwrap();
        let second = pool
            .scan_workspace_hygiene(vec![folder], vec![])
            .await
            .unwrap();
        assert_eq!(second.skipped_folders, 0);
        assert_eq!(second.reports.len(), 1);
        assert!(!second.reports[0].trusted);
        assert!(second.reports[0].error.is_none());
    }

    #[test]
    fn hygiene_excludes_checked_out_and_protected_branches_and_rechecks_upstreams() {
        let temp = tempdir().unwrap();
        let main = temp.path().join("main repo");
        let linked = temp.path().join("linked checkout");
        let repo = Repository::init(&main).unwrap();
        repo.set_head("refs/heads/working").unwrap();
        let sig = git2::Signature::now("Tester", "test@example.com").unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let oid = repo
            .commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .unwrap();
        let commit = repo.find_commit(oid).unwrap();
        repo.remote("origin", "https://example.invalid/demo.git")
            .unwrap();
        let mut cfg = repo.config().unwrap();
        for name in [
            "working",
            "topic/in-use",
            "free",
            "release/stable",
            "main",
            "no-merge",
        ] {
            if name != "working" {
                repo.branch(name, &commit, false).unwrap();
            }
            cfg.set_str(&format!("branch.{name}.remote"), "origin")
                .unwrap();
            if name != "no-merge" {
                cfg.set_str(
                    &format!("branch.{name}.merge"),
                    &format!("refs/heads/{name}"),
                )
                .unwrap();
            }
        }
        let added = std::process::Command::new("git")
            .current_dir(&main)
            .args(["worktree", "add"])
            .arg(&linked)
            .arg("topic/in-use")
            .output()
            .unwrap();
        assert!(
            added.status.success(),
            "{}",
            String::from_utf8_lossy(&added.stderr)
        );
        for path in [&main, &linked] {
            let report = inspect(&hygiene_project(path), "", "", &["release/*".into()]).unwrap();
            assert_eq!(report.error, None);
            let rows = report.branches;
            assert_eq!(
                rows.iter().map(|b| b.name.as_str()).collect::<Vec<_>>(),
                ["free", "no-merge", "topic/in-use", "working"]
            );
            assert!(rows[0].upstream_gone);
            assert_eq!(rows[0].status, CleanupStatus::Merged);
            assert!(!rows[1].upstream_gone);
            for (b, expected) in [(&rows[2], &linked), (&rows[3], &main)] {
                let CleanupStatus::CheckedOut { path } = &b.status else {
                    panic!("missing worktree")
                };
                assert!(same_file::is_same_file(path, expected).unwrap());
            }
        }
        let (base, branches) = branch_report(&repo, &[]).unwrap();
        repo.reference("refs/remotes/origin/free", oid, true, "fetch")
            .unwrap();
        let request = serde_json::json!({"kind": "branches", "base":base, "branches": branches});
        assert_eq!(request["branches"][0]["state"], "merged");
        assert_eq!(request["branches"][0]["upstreamGone"], true);
        let result = run(
            &hygiene_project(&main),
            &["release/*".into()],
            serde_json::from_value(request).unwrap(),
        );
        assert_eq!(result.deleted, ["no-merge"]);
        assert_eq!(result.failures.len(), 4);
        assert!(repo.find_branch("free", BranchType::Local).is_ok());
        assert!(repo
            .find_branch("release/stable", BranchType::Local)
            .is_ok());
    }

    #[test]
    fn changed_tip_is_skipped_even_when_both_tips_are_merged() {
        let temp = tempdir().unwrap();
        let path = temp.path();
        let repo = Repository::init(path).unwrap();
        repo.set_head("refs/heads/main").unwrap();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let first = repo
            .commit(Some("HEAD"), &sig, &sig, "first", &tree, &[])
            .unwrap();
        let parent = repo.find_commit(first).unwrap();
        repo.branch("topic", &parent, false).unwrap();
        let next = repo
            .commit(Some("HEAD"), &sig, &sig, "next", &tree, &[&parent])
            .unwrap();
        let (base, branches) = branch_report(&repo, &[]).unwrap();
        assert_eq!(branches[0].tip, first.to_string());
        repo.reference("refs/heads/topic", next, true, "updated elsewhere")
            .unwrap();
        let result = run(
            &hygiene_project(path),
            &[],
            Action::Branches { base, branches },
        );
        assert_eq!(result.failures[0].reason, "BRANCH_CLEANUP_CHANGED");
        assert_eq!(result.report.unwrap().branches[0].tip, next.to_string());
        assert_eq!(repo.refname_to_id("refs/heads/topic").unwrap(), next);
    }

    #[test]
    fn gone_branch_with_unique_commits_is_kept_even_if_selected() {
        let temp = tempdir().unwrap();
        let path = temp.path();
        let repo = Repository::init(path).unwrap();
        repo.set_head("refs/heads/main").unwrap();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let initial = repo
            .commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .unwrap();
        let unique = repo
            .commit(
                Some("refs/heads/topic"),
                &sig,
                &sig,
                "private",
                &tree,
                &[&repo.find_commit(initial).unwrap()],
            )
            .unwrap();
        repo.remote("origin", "https://example.invalid/demo.git")
            .unwrap();
        let mut cfg = repo.config().unwrap();
        cfg.set_str("branch.topic.remote", "origin").unwrap();
        cfg.set_str("branch.topic.merge", "refs/heads/topic")
            .unwrap();
        let (base, mut branches) = branch_report(&repo, &[]).unwrap();
        assert_eq!(branches[0].status, CleanupStatus::Unmerged);
        branches[0].status = CleanupStatus::Merged;
        let outcome = run(
            &hygiene_project(path),
            &[],
            Action::Branches { base, branches },
        );
        assert!(outcome.deleted.is_empty());
        assert_eq!(outcome.failures.len(), 1);
        assert_eq!(repo.refname_to_id("refs/heads/topic").unwrap(), unique);
    }

    #[test]
    fn test_inspect_repo_hygiene_detects_local_identity_and_merged_branch() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        {
            let mut config = repo.config().expect("config");
            config.set_str("user.name", "Local Override").expect("name");
            config
                .set_str("user.email", "local@work.test")
                .expect("email");
        }

        std::fs::write(temp.path().join("init.txt"), b"init\n").expect("write");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new("init.txt")).expect("add");
        index.write().expect("write idx");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = git2::Signature::now("Local Override", "local@work.test").expect("sig");
        let base_oid = repo
            .commit(Some("HEAD"), &sig, &sig, "Initial", &tree, &[])
            .expect("commit");
        let base_commit = repo.find_commit(base_oid).expect("find commit");

        // Create a feature branch pointing to same commit (already merged into current HEAD)
        repo.branch("feature/done", &base_commit, false)
            .expect("create feature branch");

        let project = hygiene_project(temp.path());
        let report = inspect(&project, "Global User", "global@home.test", &[]).unwrap();

        assert!(report.error.is_none());
        assert_eq!(report.local_user_name.as_deref(), Some("Local Override"));
        assert_eq!(report.local_user_email.as_deref(), Some("local@work.test"));
        assert!(report.identity_mismatch);
        assert!(report.git_dir_size_bytes > 0);
        assert!(report
            .branches
            .iter()
            .any(|branch| branch.name == "feature/done" && branch.status == CleanupStatus::Merged));

        let sparkline = crate::git::GitReader::collect_repo_sparkline(temp.path(), 14);
        assert_eq!(sparkline.len(), 14);
        assert_eq!(sparkline[13], 1);
    }
}
