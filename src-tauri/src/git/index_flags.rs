//! Per-checkout index flags. Git owns index writes, including locking and extensions.
use super::{transfer::Transfer, GitCli};
use git2::{IndexEntry, IndexEntryExtendedFlag, IndexEntryFlag, Repository, RepositoryState};
use serde::{Deserialize, Serialize};
use std::{path::Path, time::Duration};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IndexFlag {
    SkipWorktree,
    AssumeUnchanged,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlaggedFile {
    pub path: String,
    pub oid: String,
    pub skip_worktree: bool,
    pub assume_unchanged: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexFlags {
    pub sparse_checkout: bool,
    pub files: Vec<FlaggedFile>,
}

fn flags(entry: &IndexEntry) -> (bool, bool) {
    (
        IndexEntryExtendedFlag::from_bits_truncate(entry.flags_extended).is_skip_worktree(),
        IndexEntryFlag::from_bits_truncate(entry.flags).is_valid(),
    )
}

pub(super) fn flagged_file(entry: &IndexEntry) -> Option<FlaggedFile> {
    let (skip_worktree, assume_unchanged) = flags(entry);
    if !skip_worktree && !assume_unchanged {
        return None;
    }
    Some(FlaggedFile {
        path: std::str::from_utf8(&entry.path).ok()?.to_owned(),
        oid: entry.id.to_string(),
        skip_worktree,
        assume_unchanged,
    })
}

// Ask Git so linked worktrees' config.worktree overrides are respected.
pub(super) fn sparse_checkout(path: &Path) -> Result<bool, String> {
    let result = GitCli::run_git(
        path,
        &["config", "--bool", "--get", "core.sparseCheckout"],
        Duration::from_secs(5),
    );
    match (result.code, result.stdout.trim()) {
        (0, "true") => Ok(true),
        (0, "false") => Ok(false),
        (1, "") if result.stderr.is_empty() => Ok(false),
        _ => Err(result.stderr),
    }
}

pub fn list(path: &Path) -> Result<IndexFlags, String> {
    let sparse_checkout = sparse_checkout(path)?;
    let files = if sparse_checkout {
        Vec::new()
    } else {
        let repo = Repository::open(path).map_err(|e| e.to_string())?;
        let index = repo.index().map_err(|e| e.to_string())?;
        index
            .iter()
            .filter_map(|entry| flagged_file(&entry))
            .collect()
    };
    Ok(IndexFlags {
        sparse_checkout,
        files,
    })
}

pub(super) fn valid_git_path(path: &str) -> bool {
    !path.contains('\0')
        && !path
            .split('/')
            .any(|part| matches!(part, "" | "." | "..") || part.eq_ignore_ascii_case(".git"))
        && Path::new(path)
            .components()
            .all(|part| matches!(part, std::path::Component::Normal(_)))
        && !(cfg!(windows) && path.contains(['\\', ':']))
}

pub fn change(
    path: &Path,
    file: &str,
    flag: IndexFlag,
    enabled: bool,
    expected_oid: Option<&str>,
) -> Result<(), String> {
    if Transfer::active(path) || sparse_checkout(path)? {
        return Err("INDEX_FLAGS_UNAVAILABLE".into());
    }
    let repo = Repository::open(path).map_err(|e| e.to_string())?;
    let index = repo.index().map_err(|e| e.to_string())?;
    let stale = "INDEX_FLAGS_CHANGED";
    if repo.state() != RepositoryState::Clean || index.has_conflicts() || !valid_git_path(file) {
        return Err(stale.into());
    }
    // Match an exact stage-zero entry, never a directory, pathspec or submodule.
    let entry = index.get_path(Path::new(file), 0).ok_or(stale)?;
    if entry.path != file.as_bytes() || entry.mode == 0o160000 {
        return Err(stale.into());
    }
    let (skip, assume) = flags(&entry);
    let was_set = match flag {
        IndexFlag::SkipWorktree => skip,
        IndexFlag::AssumeUnchanged => assume,
    };
    if enabled {
        if skip
            || assume
            || !matches!(entry.mode, 0o100644 | 0o100755)
            || repo
                .status_file(Path::new(file))
                .map_err(|e| e.to_string())?
                != git2::Status::WT_MODIFIED
        {
            return Err(stale.into());
        }
    } else if !was_set || expected_oid != Some(entry.id.to_string().as_str()) {
        return Err(stale.into());
    }
    let option = match (flag, enabled) {
        (IndexFlag::SkipWorktree, true) => "--skip-worktree",
        (IndexFlag::SkipWorktree, false) => "--no-skip-worktree",
        (IndexFlag::AssumeUnchanged, true) => "--assume-unchanged",
        (IndexFlag::AssumeUnchanged, false) => "--no-assume-unchanged",
    };
    let result = GitCli::run_git(
        path,
        &["update-index", option, "--", file],
        Duration::from_secs(10),
    );
    if result.success {
        Ok(())
    } else {
        Err(result.stderr)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::GitReader;
    use std::fs;
    use tempfile::tempdir;

    fn tracked(path: &Path, name: &str) {
        let repo = Repository::init(path).unwrap();
        fs::write(path.join(name), "base\n").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(name)).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("Tester", "test@example.com").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "base", &tree, &[])
            .unwrap();
        fs::write(path.join(name), "ordinary local copy\n").unwrap();
    }

    #[test]
    fn flags_round_trip_without_changing_worktree_or_staging_content() {
        for flag in [IndexFlag::SkipWorktree, IndexFlag::AssumeUnchanged] {
            let root = tempdir().unwrap();
            let path = root.path();
            let name = "-本地 file[1].txt";
            tracked(path, name);
            change(path, name, flag, true, None).unwrap();
            let report = list(path).unwrap();
            assert_eq!(report.files.len(), 1);
            let file = &report.files[0];
            assert_eq!(file.path, name);
            assert_eq!(file.skip_worktree, matches!(flag, IndexFlag::SkipWorktree));
            assert_eq!(file.assume_unchanged, !file.skip_worktree);
            assert!(change(path, name, flag, false, Some("old")).is_err());
            change(path, name, flag, false, Some(&file.oid)).unwrap();
            assert!(list(path).unwrap().files.is_empty());
            assert_eq!(
                fs::read_to_string(path.join(name)).unwrap(),
                "ordinary local copy\n"
            );
            let changes = GitReader::get_status_files(path).unwrap();
            assert_eq!(changes.len(), 1);
            assert!(!changes[0].is_staged);
        }
    }

    #[test]
    fn staging_all_preserves_flagged_content_and_excludes_it_from_staged_files() {
        for flag in [IndexFlag::SkipWorktree, IndexFlag::AssumeUnchanged] {
            let root = tempdir().unwrap();
            let path = root.path();
            tracked(path, "local");
            change(path, "local", flag, true, None).unwrap();
            fs::write(path.join("other"), "ordinary file").unwrap();
            let result = GitCli::stage_file(path, ".");
            assert!(result.success, "{}", result.stderr);
            let files = GitReader::get_status_files(path).unwrap();
            assert_eq!(files.len(), 1, "{files:?}");
            assert!(files[0].is_staged && files[0].path == "other");
            assert_eq!(list(path).unwrap().files[0].path, "local");
            assert_eq!(
                fs::read_to_string(path.join("local")).unwrap(),
                "ordinary local copy\n"
            );
        }
    }

    #[test]
    fn partially_staged_files_cannot_be_hidden() {
        let root = tempdir().unwrap();
        let path = root.path();
        tracked(path, "local");
        assert!(GitCli::stage_file(path, "local").success);
        fs::write(path.join("local"), "another edit").unwrap();
        assert!(change(path, "local", IndexFlag::AssumeUnchanged, true, None).is_err());
        assert!(list(path).unwrap().files.is_empty());
    }

    #[test]
    fn clearing_skip_exposes_a_symlink_replaced_by_a_regular_file() {
        let root = tempdir().unwrap();
        let path = root.path();
        let repo = Repository::init(path).unwrap();
        repo.config()
            .unwrap()
            .set_bool("core.symlinks", true)
            .unwrap();
        let oid = repo.blob(b"target").unwrap().to_string();
        let run = |args: &[&str]| {
            let result = GitCli::run_git(path, args, Duration::from_secs(5));
            assert!(result.success, "{}", result.stderr);
        };
        run(&[
            "update-index",
            "--add",
            "--cacheinfo",
            "120000",
            &oid,
            "link",
        ]);
        let tree = repo
            .find_tree(repo.index().unwrap().write_tree().unwrap())
            .unwrap();
        let sig = git2::Signature::now("Tester", "test@example.com").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "link", &tree, &[])
            .unwrap();
        fs::write(path.join("link"), "local copy").unwrap();
        run(&["update-index", "--skip-worktree", "--", "link"]);
        change(path, "link", IndexFlag::SkipWorktree, false, Some(&oid)).unwrap();
        let changes = GitReader::get_status_files(path).unwrap();
        assert!(changes
            .iter()
            .any(|file| file.path == "link" && !file.is_staged));
        assert_eq!(fs::read_to_string(path.join("link")).unwrap(), "local copy");
    }

    #[test]
    fn rejects_non_index_paths_and_respects_sparse_checkout() {
        let root = tempdir().unwrap();
        let path = root.path();
        tracked(path, "local");
        for invalid in ["../local", "*", ".git/index", "local\0other", "other"] {
            assert!(change(path, invalid, IndexFlag::SkipWorktree, true, None).is_err());
        }
        change(path, "local", IndexFlag::SkipWorktree, true, None).unwrap();
        let file = list(path).unwrap().files.remove(0);
        let repo = Repository::open(path).unwrap();
        repo.config()
            .unwrap()
            .set_bool("core.sparseCheckout", true)
            .unwrap();
        let report = list(path).unwrap();
        assert!(report.sparse_checkout && report.files.is_empty());
        assert!(change(
            path,
            "local",
            IndexFlag::SkipWorktree,
            false,
            Some(&file.oid)
        )
        .is_err());
        repo.config()
            .unwrap()
            .set_bool("core.sparseCheckout", false)
            .unwrap();
        assert_eq!(list(path).unwrap().files.len(), 1);
    }
}
