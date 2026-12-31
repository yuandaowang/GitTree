//! Recovery information for a refused pull. Keep the original result for the Git log.
use super::{
    index_flags::{self, FlaggedFile},
    GitCli, GitReader,
};
use crate::models::{FileStatusKind, GitExecResult};
use git2::{ErrorCode, Repository, RepositoryState, Status};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::Path};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedFile {
    path: String,
    untracked: bool,
    flags: Option<FlaggedFile>,
    replaces_symlink: bool,
    incoming_deletion: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Blockage {
    files: Vec<BlockedFile>,
    sparse_checkout: bool,
    stash: Option<StashRequest>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashRequest {
    head: String,
    include_untracked: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    #[serde(flatten)]
    pub result: GitExecResult,
    pub blockage: Option<Blockage>,
    pub saved_stash: Option<String>,
}

fn paths(stderr: &str) -> BTreeMap<&str, bool> {
    let mut files = BTreeMap::new();
    let mut untracked = None;
    for line in stderr.lines() {
        if let (Some(kind), Some(path)) = (untracked, line.strip_prefix('\t')) {
            if index_flags::valid_git_path(path) {
                files.insert(path, kind);
            }
            continue;
        }
        // GitTree runs Git in the C locale. Only accept Git's own list headers,
        // never messages prefixed by "remote:" or the explanatory text below a list.
        untracked = if line.starts_with(
            "error: Your local changes to the following files would be overwritten by ",
        ) {
            Some(false)
        } else if line.starts_with(
            "error: The following untracked working tree files would be overwritten by ",
        ) || line
            .starts_with("error: The following untracked working tree files would be removed by ")
        {
            Some(true)
        } else {
            None
        };
    }
    files
}

pub fn diagnose(root: &Path, result: &GitExecResult) -> Option<Blockage> {
    if result.success || result.code <= 0 {
        return None;
    }
    let mut names = paths(&result.stderr);
    let changes;
    if names.is_empty() {
        // Rebase refuses a dirty index before fetching and prints no path list.
        if !result.stderr.lines().any(|line| {
            let lower = line.to_ascii_lowercase();
            lower.starts_with("error: cannot pull with rebase:")
                && (lower.contains("unstaged changes") || lower.contains("uncommitted changes"))
        }) {
            return None;
        }
        changes = GitReader::get_status_files(root).ok()?;
        for file in &changes {
            if !matches!(
                file.status,
                FileStatusKind::Untracked | FileStatusKind::Conflicted
            ) && index_flags::valid_git_path(&file.path)
            {
                names.insert(file.path.as_str(), false);
            }
        }
    }
    if names.is_empty() {
        return None;
    }
    let repo = Repository::open(root).ok()?;
    let head = repo.head().ok()?;
    let head_oid = head.target()?;
    let current = head.peel_to_tree().ok()?;
    let incoming = changes_from_fetch(&repo, &result.stderr);
    let sparse_checkout = index_flags::sparse_checkout(root).ok()?;
    let index = repo.index().ok()?;
    let mut can_stash = !sparse_checkout
        && head.is_branch()
        && repo.state() == RepositoryState::Clean
        && !index.has_conflicts();
    let mut files = Vec::new();
    for (name, untracked) in names {
        let path = Path::new(name);
        let entry = index
            .get_path(path, 0)
            .filter(|e| e.path == name.as_bytes());
        let flags = if sparse_checkout {
            None
        } else {
            entry.as_ref().and_then(index_flags::flagged_file)
        };
        let replaces_symlink = entry.as_ref().is_some_and(|e| e.mode == 0o120000)
            && root
                .join(path)
                .symlink_metadata()
                .is_ok_and(|m| m.is_file());
        let incoming_deletion = !untracked
            && current.get_path(path).is_ok()
            && incoming.as_ref().is_some_and(|tree| {
                tree.get_path(path)
                    .is_err_and(|e| e.code() == ErrorCode::NotFound)
            });
        // Unknown, ignored, hidden and submodule paths cannot be reliably saved by stash.
        can_stash &= flags.is_none()
            && entry.as_ref().is_none_or(|e| e.mode != 0o160000)
            && repo.status_file(path).is_ok_and(|s| {
                if untracked {
                    s.is_wt_new()
                } else {
                    !s.is_empty()
                        && !s.intersects(Status::IGNORED | Status::WT_NEW | Status::CONFLICTED)
                }
            });
        files.push(BlockedFile {
            path: name.to_owned(),
            untracked,
            flags,
            replaces_symlink,
            incoming_deletion,
        });
    }
    let stash = can_stash.then(|| StashRequest {
        head: head_oid.to_string(),
        include_untracked: files.iter().any(|f| f.untracked),
    });
    Some(Blockage {
        files,
        sparse_checkout,
        stash,
    })
}

fn changes_from_fetch<'a>(repo: &'a Repository, stderr: &str) -> Option<git2::Tree<'a>> {
    if !stderr.lines().any(|line| line.ends_with("-> FETCH_HEAD")) {
        return None;
    }
    repo.revparse_single("FETCH_HEAD").ok()?.peel_to_tree().ok()
}

fn refused(message: &str) -> GitExecResult {
    GitExecResult {
        success: false,
        code: -1,
        stdout: String::new(),
        stderr: message.into(),
    }
}

fn stash_tip(repo: &Repository) -> Option<git2::Oid> {
    repo.refname_to_id("refs/stash").ok()
}

/// Stash only after explicit confirmation. Never pop automatically, including on failure.
pub fn run(
    root: &Path,
    branch: Option<&str>,
    request: Option<StashRequest>,
    pull: impl FnOnce() -> GitExecResult,
) -> PullResult {
    let mut saved_stash = None;
    let prepare = || -> Option<GitExecResult> {
        let request = request?;
        let Ok(repo) = Repository::open(root) else {
            return Some(refused("PULL_STATE_CHANGED"));
        };
        let matches = || {
            repo.state() == RepositoryState::Clean
                && repo.head().is_ok_and(|head| {
                    head.is_branch()
                        && branch.is_some()
                        && head.shorthand() == branch
                        && head
                            .target()
                            .is_some_and(|id| id.to_string() == request.head)
                })
        };
        if !matches() || index_flags::sparse_checkout(root) != Ok(false) {
            return Some(refused("PULL_STATE_CHANGED"));
        }
        let before = stash_tip(&repo);
        let result = GitCli::stash(
            root,
            Some("GitTree: before pull"),
            request.include_untracked,
        );
        saved_stash = stash_tip(&repo)
            .filter(|tip| Some(*tip) != before)
            .map(|id| id.to_string());
        if !result.success {
            return Some(result);
        }
        if saved_stash.is_none() {
            return Some(refused("PULL_NO_STASH"));
        }
        if !matches() {
            return Some(refused("PULL_STATE_CHANGED"));
        }
        None
    };
    let result = prepare().unwrap_or_else(pull);
    let blockage = diagnose(root, &result);
    PullResult {
        result,
        blockage,
        saved_stash,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{index_flags::IndexFlag, transfer::Transfer};
    use std::{fs, time::Duration};
    use tempfile::{tempdir, TempDir};

    fn setup(link: bool, untracked: bool) -> TempDir {
        let dir = tempdir().unwrap();
        let repo = Repository::init(dir.path()).unwrap();
        let mut config = repo.config().unwrap();
        config.set_str("user.name", "Tester").unwrap();
        config.set_str("user.email", "test@example.com").unwrap();
        config.set_bool("core.symlinks", true).unwrap();
        let sig = repo.signature().unwrap();
        repo.set_head("refs/heads/main").unwrap();
        let mut builder = repo.treebuilder(None).unwrap();
        let base = repo.blob(b"target").unwrap();
        if !untracked {
            builder
                .insert("local file", base, if link { 0o120000 } else { 0o100644 })
                .unwrap();
        }
        let tree = repo.find_tree(builder.write().unwrap()).unwrap();
        let id = repo
            .commit(Some("HEAD"), &sig, &sig, "base", &tree, &[])
            .unwrap();
        let mut index = repo.index().unwrap();
        index.read_tree(&tree).unwrap();
        index.write().unwrap();
        fs::write(dir.path().join("local file"), "my local copy\n").unwrap();
        if link {
            builder.remove("local file").unwrap();
            let result = GitCli::run_git(
                dir.path(),
                &["update-index", "--skip-worktree", "--", "local file"],
                Duration::from_secs(5),
            );
            assert!(result.success, "{}", result.stderr);
        } else {
            builder
                .insert("local file", repo.blob(b"remote\n").unwrap(), 0o100644)
                .unwrap();
        }
        let remote_tree = repo.find_tree(builder.write().unwrap()).unwrap();
        repo.commit(
            Some("refs/heads/incoming"),
            &sig,
            &sig,
            "incoming",
            &remote_tree,
            &[&repo.find_commit(id).unwrap()],
        )
        .unwrap();
        dir
    }

    fn pull(path: &Path, stash: Option<StashRequest>) -> PullResult {
        let transfer = Transfer::reserve(path, tauri::ipc::Channel::new(|_| Ok(()))).unwrap();
        run(path, Some("main"), stash, || {
            GitCli::pull_with_timeout(path, ".", Some("incoming"), false, true, transfer)
        })
    }

    #[test]
    fn hidden_type_change_is_reported_even_with_an_empty_status() {
        let dir = setup(true, false);
        let root = dir.path();
        let response = pull(root, None);
        let issue = response
            .blockage
            .unwrap_or_else(|| panic!("{:?}", response.result));
        assert!(issue.stash.is_none());
        let file = &issue.files[0];
        assert_eq!(file.path, "local file");
        assert!(file.replaces_symlink && file.incoming_deletion, "{file:?}");
        let flags = file.flags.as_ref().unwrap();
        assert!(flags.skip_worktree);
        index_flags::change(
            root,
            &file.path,
            IndexFlag::SkipWorktree,
            false,
            Some(&flags.oid),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(root.join(&file.path)).unwrap(),
            "my local copy\n"
        );
    }

    #[test]
    fn tracked_and_untracked_retries_save_changes_and_pull_once() {
        for untracked in [false, true] {
            let dir = setup(false, untracked);
            let root = dir.path();
            let response = pull(root, None);
            let issue = response
                .blockage
                .unwrap_or_else(|| panic!("{:?}", response.result));
            let request = issue.stash.unwrap();
            assert_eq!(request.include_untracked, untracked);
            let retry = pull(root, Some(request));
            assert!(retry.result.success, "{:?}", retry.result);
            let repo = Repository::open(root).unwrap();
            let tip = repo.find_commit(stash_tip(&repo).unwrap()).unwrap();
            assert_eq!(retry.saved_stash, Some(tip.id().to_string()));
            let snapshot = if untracked {
                tip.parent(2).unwrap()
            } else {
                tip
            };
            let blob = snapshot
                .tree()
                .unwrap()
                .get_name("local file")
                .unwrap()
                .id();
            assert_eq!(repo.find_blob(blob).unwrap().content(), b"my local copy\n");
            assert_eq!(
                fs::read_to_string(root.join("local file")).unwrap().trim(),
                "remote"
            );
        }
    }

    #[test]
    fn rebase_without_a_path_list_uses_tracked_changes_and_retains_stash_on_failure() {
        let dir = setup(false, false);
        let root = dir.path();
        fs::write(root.join("unrelated"), "untracked\n").unwrap();
        let dirty = GitExecResult {
            code: 128,
            ..refused("error: cannot pull with rebase: You have unstaged changes.")
        };
        let issue = diagnose(root, &dirty).unwrap();
        assert_eq!(issue.files.len(), 1);
        let request = issue.stash.unwrap();
        assert!(!request.include_untracked);
        let result = run(root, Some("main"), Some(request), || refused("offline"));
        assert!(!result.result.success);
        assert!(result.saved_stash.is_some());
        assert!(root.join("unrelated").is_file());
    }

    #[test]
    fn stale_head_or_no_new_stash_does_not_retry() {
        let dir = setup(false, false);
        let path = dir.path();
        let mut request = pull(path, None).blockage.unwrap().stash.unwrap();
        let id = std::mem::take(&mut request.head);
        let stale = run(path, Some("main"), Some(request), || {
            panic!("unexpected pull")
        });
        assert_eq!(stale.result.stderr, "PULL_STATE_CHANGED");
        fs::write(path.join("local file"), "target").unwrap();
        let request = StashRequest {
            head: id,
            include_untracked: false,
        };
        let empty = run(path, Some("main"), Some(request), || {
            panic!("unexpected pull")
        });
        assert_eq!(empty.result.stderr, "PULL_NO_STASH");
    }

    #[test]
    fn ignores_unrelated_errors_and_rejects_outside_paths() {
        assert!(paths("remote: error: Your local changes to the following files would be overwritten by merge:\n\ta").is_empty());
        let files = paths("error: Your local changes to the following files would be overwritten by merge:\n\t../a\n\t.git/config\n\ta b\nAborting");
        assert_eq!(files, BTreeMap::from([("a b", false)]));
    }
}
