use crate::git::GitCli;
use crate::models::{GitExecResult, UpstreamRewrite};
use git2::{BranchType, Oid, Repository, RepositoryState, StatusOptions};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Follow a continuous sequence of tracking-ref updates back through later
/// fast-forwards. A rewrite matters only if HEAD still contains discarded history.
pub fn detect_rewrite(
    repo: &Repository,
    reference: &str,
    head: Oid,
    tip: Oid,
) -> Option<UpstreamRewrite> {
    if !reference.starts_with("refs/remotes/")
        || repo.is_shallow()
        || !repo.reference_has_log(reference).ok()?
    {
        return None;
    }
    let log = repo.reflog(reference).ok()?;
    let mut cursor = tip;
    for entry in log.iter().take(64) {
        let old = entry.id_old();
        if entry.id_new() != cursor || old.is_zero() {
            return None;
        }
        if old == cursor || repo.graph_descendant_of(cursor, old).ok()? {
            cursor = old;
            continue;
        }
        let shared = repo.merge_base(head, old).ok()?;
        if shared == tip || repo.graph_descendant_of(tip, shared).ok()? {
            return None;
        }
        return Some(UpstreamRewrite {
            previous_tip: old.to_string(),
            local_commits: repo.graph_ahead_behind(head, old).ok()?.0,
        });
    }
    None
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetSnapshot {
    pub local_branch: String,
    pub local_oid: String,
    pub remote_branch: String,
    pub remote_oid: String,
    pub dirty: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetPreview {
    pub snapshot: ResetSnapshot,
    pub ahead: usize,
    pub behind: usize,
    pub in_progress: bool,
    pub untracked_conflict: Option<String>,
    pub rewrite: Option<UpstreamRewrite>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetResult {
    pub result: GitExecResult,
    pub backup_branch: Option<String>,
}

/// Find the first untracked file (including ignored files) in the way of a
/// checkout. Start from target paths so unrelated ignored trees stay untouched.
fn untracked_conflict(
    repo: &Repository,
    target: Oid,
    hard: bool,
) -> anyhow::Result<Option<String>> {
    let root = repo
        .workdir()
        .ok_or_else(|| anyhow::anyhow!("Missing worktree"))?;
    let tree = repo.find_commit(target)?.tree()?;
    let index = repo.index()?;
    // The target is the old side. Keep checks paths absent from the index.
    // Hard also restores unchanged index entries: the worktree may contain
    // a directory in place of a tracked file, or a file in place of a parent.
    let mut options = git2::DiffOptions::new();
    options.include_unmodified(hard);
    let diff = repo.diff_tree_to_index(Some(&tree), Some(&index), Some(&mut options))?;
    for delta in diff.deltas() {
        let file = delta.old_file();
        if !file.exists() || (!hard && delta.status() != git2::Delta::Deleted) {
            continue;
        }
        let path = file
            .path()
            .ok_or_else(|| anyhow::anyhow!("Invalid target path"))?;
        let mut relative = std::path::PathBuf::new();
        for part in path.components() {
            anyhow::ensure!(
                matches!(part, std::path::Component::Normal(_)),
                "Invalid target path"
            );
            relative.push(part);
            let full = root.join(&relative);
            // Never follow a symlink to inspect what is behind it.
            let metadata = match full.symlink_metadata() {
                Ok(meta) => meta,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
                Err(e) => return Err(e.into()),
            };
            if !metadata.is_dir() {
                if index.get_path(&relative, 0).is_none() {
                    return Ok(Some(relative.to_string_lossy().into_owned()));
                }
                break;
            }
            if relative == path && file.mode() != git2::FileMode::Commit {
                // A target file replaces this whole directory. Tracked children
                // alone are a normal tree change, even if an ignore rule matches.
                for entry in walkdir::WalkDir::new(full).follow_root_links(false) {
                    let entry = entry?;
                    if !entry.file_type().is_dir() {
                        let child = entry.path().strip_prefix(root)?;
                        if index.get_path(child, 0).is_none() {
                            return Ok(Some(child.to_string_lossy().into_owned()));
                        }
                    }
                }
            }
        }
    }
    Ok(None)
}

/// Resolve once so the exact tree checked here is the one Git writes.
pub(super) fn checked_target(path: &Path, revision: &str, hard: bool) -> anyhow::Result<Oid> {
    let repo = Repository::open(path)?;
    let target = repo.revparse_single(revision)?.peel_to_commit()?.id();
    if let Some(conflict) = untracked_conflict(&repo, target, hard)? {
        anyhow::bail!("RESET_UNTRACKED:{conflict}");
    }
    Ok(target)
}

pub fn preview(path: &Path, remote_branch: &str) -> Result<ResetPreview, String> {
    let repo = Repository::open(path).map_err(|e| e.to_string())?;
    let head = repo.head().map_err(|_| "RESET_NO_BRANCH")?;
    if !head.is_branch() {
        return Err("RESET_NO_BRANCH".into());
    }
    let local_branch = head.shorthand().ok_or("RESET_NO_BRANCH")?.to_owned();
    let local = head.target().ok_or("RESET_NO_BRANCH")?;
    let remote = repo
        .find_branch(remote_branch, BranchType::Remote)
        .map_err(|_| "RESET_TARGET_CHANGED")?;
    let target = remote.get().target().ok_or("RESET_TARGET_CHANGED")?;
    let reference = remote.get().name().ok_or("RESET_TARGET_CHANGED")?;
    let (ahead, behind) = repo
        .graph_ahead_behind(local, target)
        .map_err(|e| e.to_string())?;
    let mut opts = StatusOptions::new();
    opts.include_ignored(false)
        .include_untracked(true)
        .recurse_untracked_dirs(true);
    let dirty = repo
        .statuses(Some(&mut opts))
        .map_err(|e| e.to_string())?
        .len();
    Ok(ResetPreview {
        snapshot: ResetSnapshot {
            local_branch,
            local_oid: local.to_string(),
            remote_branch: remote_branch.to_owned(),
            remote_oid: target.to_string(),
            dirty,
        },
        ahead,
        behind,
        // Remote Hard is already disabled for tracked worktree changes.
        untracked_conflict: untracked_conflict(&repo, target, false).map_err(|e| e.to_string())?,
        in_progress: repo.state() != RepositoryState::Clean,
        rewrite: detect_rewrite(&repo, reference, local, target),
    })
}

pub fn reset_to_remote(
    path: &Path,
    expected: &ResetSnapshot,
    mode: &str,
    backup: bool,
) -> Result<ResetResult, String> {
    if !matches!(mode, "soft" | "mixed" | "keep" | "hard") {
        return Err("Unsupported reset mode".into());
    }
    let current = preview(path, &expected.remote_branch)?;
    if current.snapshot.dirty != expected.dirty || (mode == "hard" && current.snapshot.dirty > 0) {
        return Err("RESET_DIRTY".into());
    }
    if current.snapshot != *expected || expected.local_oid == expected.remote_oid {
        return Err("RESET_TARGET_CHANGED".into());
    }
    if current.in_progress {
        return Err("RESET_IN_PROGRESS".into());
    }
    if matches!(mode, "keep" | "hard") {
        if let Some(conflict) = current.untracked_conflict {
            return Err(format!("RESET_UNTRACKED:{conflict}"));
        }
    }
    let backup_branch = if backup {
        let repo = Repository::open(path).map_err(|e| e.to_string())?;
        let commit = repo
            .find_commit(Oid::from_str(&expected.local_oid).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let timestamp = chrono::Utc::now().format("%Y%m%d-%H%M%S-%3f");
        let name = format!("backup/{}-{timestamp}", expected.local_branch);
        repo.branch(&name, &commit, false)
            .map_err(|e| e.to_string())?;
        Some(name)
    } else {
        None
    };
    // Always use the reviewed OID, even if another fetch moves the ref.
    let result = GitCli::reset_to_commit(path, &expected.remote_oid, mode);
    Ok(ResetResult {
        result,
        backup_branch,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const REMOTE: &str = "refs/remotes/origin/main";

    fn commit(repo: &Repository, message: &str, parent: Option<Oid>) -> Oid {
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let parent = parent.map(|oid| repo.find_commit(oid).unwrap());
        repo.commit(
            None,
            &sig,
            &sig,
            message,
            &tree,
            &parent.iter().collect::<Vec<_>>(),
        )
        .unwrap()
    }

    fn setup(path: &Path) -> (Repository, Oid) {
        let repo = Repository::init(path).unwrap();
        repo.remote("origin", "https://example.invalid/test.git")
            .unwrap();
        repo.config()
            .unwrap()
            .set_bool("core.logallrefupdates", true)
            .unwrap();
        let initial = commit(&repo, "initial", None);
        repo.reference("refs/heads/main", initial, true, "initial")
            .unwrap();
        repo.set_head("refs/heads/main").unwrap();
        repo.reference(REMOTE, initial, true, "clone").unwrap();
        repo.find_branch("main", BranchType::Local)
            .unwrap()
            .set_upstream(Some("origin/main"))
            .unwrap();
        (repo, initial)
    }

    fn target_with_file(repo: &Repository, path: &str) -> Oid {
        target_with_contents(repo, path, b"remote")
    }

    fn target_with_contents(repo: &Repository, path: &str, contents: &[u8]) -> Oid {
        let blob = repo.blob(contents).unwrap();
        let mut root = repo.treebuilder(None).unwrap();
        if let Some((folder, name)) = path.split_once('/') {
            let mut sub = repo.treebuilder(None).unwrap();
            sub.insert(name, blob, 0o100644).unwrap();
            root.insert(folder, sub.write().unwrap(), 0o040000).unwrap();
        } else {
            root.insert(path, blob, 0o100644).unwrap();
        }
        let tree = repo.find_tree(root.write().unwrap()).unwrap();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        let head = repo.head().unwrap().peel_to_commit().unwrap();
        let tip = repo
            .commit(None, &sig, &sig, "target", &tree, &[&head])
            .unwrap();
        repo.reference(REMOTE, tip, true, "fetch").unwrap();
        tip
    }

    #[test]
    fn ignored_obstructions_block_both_reset_entry_points_even_after_preview() {
        for (local, target) in [
            (".env", ".env"),
            (".env", ".env/config"),
            (".env/secret", ".env"),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path();
            let (repo, base) = setup(path);
            let tip = target_with_file(&repo, target);
            std::fs::write(repo.path().join("info/exclude"), ".env\n").unwrap();
            let before = preview(path, "origin/main").unwrap();
            assert!(before.untracked_conflict.is_none());
            let file = path.join(local);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, "private").unwrap();
            let after = preview(path, "origin/main").unwrap();
            assert_eq!(after.snapshot.dirty, 0);
            let conflict = after.untracked_conflict.unwrap();
            assert_eq!(Path::new(&conflict), Path::new(local));
            for mode in ["keep", "hard"] {
                let err = reset_to_remote(path, &before.snapshot, mode, true).unwrap_err();
                assert_eq!(err, format!("RESET_UNTRACKED:{conflict}"));
                let result = GitCli::reset_to_commit(path, &tip.to_string(), mode);
                assert!(!result.success);
                assert_eq!(result.stderr, err);
                assert_eq!(repo.head().unwrap().target(), Some(base));
                assert_eq!(repo.branches(Some(BranchType::Local)).unwrap().count(), 1);
                assert_eq!(std::fs::read_to_string(&file).unwrap(), "private");
            }
        }
    }

    #[test]
    fn hard_reset_checks_worktree_obstructions_even_when_the_index_tracks_the_target() {
        for (tracked, local, content) in [
            ("config", "config/secret", b"remote".as_slice()),
            ("config", "config/nested/secret", b"changed"),
            ("config/item", "config", b"remote"),
            ("config/item", "config", b"changed"),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path();
            let (repo, _) = setup(path);
            let initial = target_with_file(&repo, tracked);
            let checkout = GitCli::reset_to_commit(path, &initial.to_string(), "hard");
            assert!(checkout.success, "{}", checkout.stderr);
            let target = target_with_contents(&repo, tracked, content);
            std::fs::write(repo.path().join("info/exclude"), "/config\n").unwrap();
            let before = preview(path, "origin/main").unwrap();
            assert_eq!(before.snapshot.dirty, 0);

            // Replace the tracked file with a directory, or its parent with a file.
            std::fs::remove_file(path.join(tracked)).unwrap();
            if local == "config" {
                std::fs::remove_dir(path.join("config")).unwrap();
            }
            let private = path.join(local);
            std::fs::create_dir_all(private.parent().unwrap()).unwrap();
            std::fs::write(&private, "private").unwrap();
            assert!(repo.status_should_ignore(Path::new(local)).unwrap());
            let index_tree = repo.index().unwrap().write_tree().unwrap();
            assert_eq!(
                reset_to_remote(path, &before.snapshot, "hard", true).unwrap_err(),
                "RESET_DIRTY"
            );

            let result = GitCli::reset_to_commit(path, &target.to_string(), "hard");
            assert!(
                !result.success,
                "Hard reset overwrote {local} for {tracked}"
            );
            let conflict = result.stderr.strip_prefix("RESET_UNTRACKED:").unwrap();
            assert_eq!(Path::new(conflict), Path::new(local));
            assert_eq!(std::fs::read_to_string(&private).unwrap(), "private");
            assert_eq!(repo.head().unwrap().target(), Some(initial));
            assert_eq!(repo.index().unwrap().write_tree().unwrap(), index_tree);
        }
    }

    #[test]
    fn replacing_a_tracked_directory_checks_only_untracked_children() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let (repo, _) = setup(path);
        let initial = target_with_file(&repo, "config/default");
        let checkout = GitCli::reset_to_commit(path, &initial.to_string(), "hard");
        assert!(checkout.success, "{}", checkout.stderr);
        let tip = target_with_file(&repo, "config");
        std::fs::write(repo.path().join("info/exclude"), "config/\n").unwrap();
        assert!(untracked_conflict(&repo, tip, true).unwrap().is_none());

        let private = path.join("config/local");
        std::fs::write(&private, "private").unwrap();
        let review = preview(path, "origin/main").unwrap();
        assert_eq!(review.snapshot.dirty, 0);
        assert_eq!(
            review.untracked_conflict.as_deref().map(Path::new),
            Some(Path::new("config/local"))
        );
        let blocked = GitCli::reset_to_commit(path, &tip.to_string(), "hard");
        assert!(!blocked.success);
        assert_eq!(std::fs::read_to_string(private).unwrap(), "private");
        assert_eq!(repo.head().unwrap().target(), Some(initial));
    }

    #[test]
    fn ignored_siblings_and_resets_that_leave_the_worktree_alone_are_allowed() {
        for mode in ["keep", "hard", "soft", "mixed"] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path();
            let (repo, _) = setup(path);
            let writes_files = matches!(mode, "keep" | "hard");
            let target = if writes_files {
                "cache/other"
            } else {
                "cache/key"
            };
            let tip = target_with_file(&repo, target);
            std::fs::write(repo.path().join("info/exclude"), "cache/\n").unwrap();
            std::fs::create_dir(path.join("cache")).unwrap();
            let file = path.join("cache/key");
            std::fs::write(&file, "private").unwrap();
            let review = preview(path, "origin/main").unwrap();
            assert_eq!(review.untracked_conflict.is_none(), writes_files);
            let reset = reset_to_remote(path, &review.snapshot, mode, false).unwrap();
            assert!(reset.result.success, "{mode}: {}", reset.result.stderr);
            assert_eq!(repo.head().unwrap().target(), Some(tip));
            assert_eq!(std::fs::read_to_string(file).unwrap(), "private");
        }
    }

    #[test]
    fn rewrite_survives_later_fetch_and_distinguishes_local_commits() {
        let dir = tempfile::tempdir().unwrap();
        let (repo, base) = setup(dir.path());
        let old = commit(&repo, "old remote", Some(base));
        repo.reference(REMOTE, old, true, "fetch: fast-forward")
            .unwrap();
        let replacement = commit(&repo, "new root", None);
        repo.reference(REMOTE, replacement, true, "fetch: forced-update")
            .unwrap();
        let tip = commit(&repo, "later fetch", Some(replacement));
        repo.reference(REMOTE, tip, true, "fetch: fast-forward")
            .unwrap();
        let status = crate::git::GitReader::get_repo_status(dir.path()).unwrap();
        let rewrite = status.upstream_rewrite.unwrap();
        assert_eq!(rewrite.previous_tip, old.to_string());
        assert_eq!(rewrite.local_commits, 0);
        let local = commit(&repo, "local work", Some(base));
        repo.reference("refs/heads/main", local, true, "work")
            .unwrap();
        let review = preview(dir.path(), "origin/main").unwrap();
        assert_eq!(review.rewrite.unwrap().local_commits, 1);
        let reset = reset_to_remote(dir.path(), &review.snapshot, "keep", true).unwrap();
        assert!(reset.result.success, "{}", reset.result.stderr);
        assert_eq!(repo.head().unwrap().target(), Some(tip));
        let saved = repo
            .find_branch(&reset.backup_branch.unwrap(), BranchType::Local)
            .unwrap();
        assert_eq!(saved.get().target(), Some(local));
        assert!(saved.upstream().is_err());
        assert!(crate::git::GitReader::get_repo_status(dir.path())
            .unwrap()
            .upstream_rewrite
            .is_none());
    }

    #[test]
    fn switched_branch_and_in_progress_merge_block_reset_without_creating_backups() {
        let dir = tempfile::tempdir().unwrap();
        let (repo, base) = setup(dir.path());
        let tip = commit(&repo, "next", Some(base));
        repo.reference(REMOTE, tip, true, "fetch").unwrap();
        let review = preview(dir.path(), "origin/main").unwrap();
        repo.reference("refs/heads/other", base, false, "branch")
            .unwrap();
        repo.set_head("refs/heads/other").unwrap();
        assert_eq!(
            reset_to_remote(dir.path(), &review.snapshot, "keep", true).unwrap_err(),
            "RESET_TARGET_CHANGED"
        );
        repo.set_head("refs/heads/main").unwrap();
        std::fs::write(repo.path().join("MERGE_HEAD"), format!("{tip}\n")).unwrap();
        assert_eq!(
            reset_to_remote(dir.path(), &review.snapshot, "keep", true).unwrap_err(),
            "RESET_IN_PROGRESS"
        );
        assert_eq!(repo.branches(Some(BranchType::Local)).unwrap().count(), 2);
        assert_eq!(repo.head().unwrap().target(), Some(base));
    }

    #[test]
    fn normal_divergence_missing_reflog_and_stale_preview_are_safe() {
        let dir = tempfile::tempdir().unwrap();
        let (repo, base) = setup(dir.path());
        let local = commit(&repo, "local", Some(base));
        let remote = commit(&repo, "remote", Some(base));
        repo.reference("refs/heads/main", local, true, "work")
            .unwrap();
        repo.reference(REMOTE, remote, true, "fetch: fast-forward")
            .unwrap();
        let review = preview(dir.path(), "origin/main").unwrap();
        assert!(review.rewrite.is_none());
        assert_eq!((review.ahead, review.behind), (1, 1));
        repo.reflog_delete(REMOTE).unwrap();
        assert!(preview(dir.path(), "origin/main")
            .unwrap()
            .rewrite
            .is_none());
        let next = commit(&repo, "next", Some(remote));
        repo.reference(REMOTE, next, true, "fetch").unwrap();
        assert_eq!(
            reset_to_remote(dir.path(), &review.snapshot, "hard", true).unwrap_err(),
            "RESET_TARGET_CHANGED"
        );
        let review = preview(dir.path(), "origin/main").unwrap();
        std::fs::write(dir.path().join("notes.txt"), "do not lose").unwrap();
        assert_eq!(
            reset_to_remote(dir.path(), &review.snapshot, "keep", true).unwrap_err(),
            "RESET_DIRTY"
        );
        let review = preview(dir.path(), "origin/main").unwrap();
        assert_eq!(
            reset_to_remote(dir.path(), &review.snapshot, "hard", true).unwrap_err(),
            "RESET_DIRTY"
        );
        assert_eq!(repo.head().unwrap().target(), Some(local));
        assert_eq!(repo.branches(Some(BranchType::Local)).unwrap().count(), 1);
    }
}
