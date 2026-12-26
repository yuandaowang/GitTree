//! On-demand local diagnostics. Git decides which missing objects are promised
//! by a partial clone. Unindexed pack files are a separate filesystem finding.
use super::{
    transfer::{Transfer, CANCELLED},
    GitCli,
};
use git2::Repository;
use serde::Serialize;
use std::{
    collections::{BTreeSet, HashSet},
    path::Path,
    sync::{Arc, Mutex},
    time::Instant,
};

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Clean,
    Warnings,
    Issues,
    Failed,
    Cancelled,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    status: Status,
    elapsed_ms: u64,
    partial_clone: bool,
    missing_commits: usize,
    missing_other: usize,
    reference_errors: bool,
    packs_without_index: Vec<String>,
    diagnostics: Vec<String>,
    truncated: bool,
    exit_code: i32,
}

#[derive(Default)]
struct Findings {
    commits: HashSet<String>,
    missing: HashSet<String>,
    reference_errors: bool,
    errors: bool,
    warnings: bool,
    lines: BTreeSet<String>,
    truncated: bool,
}

fn object_id(text: &str) -> bool {
    matches!(text.len(), 40 | 64) && text.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Findings {
    // The transfer passes both output streams here. Send only real progress
    // through IPC; count unique objects even when the display log is full.
    fn observe(&mut self, line: &str) -> bool {
        if line.starts_with("Checking ") || line.starts_with("Verifying ") {
            return true;
        }
        if line.starts_with("dangling ")
            || line.starts_with("unreachable ")
            || line.starts_with("notice:")
        {
            return false;
        }
        let text = line.strip_prefix("error: ").unwrap_or(line);
        let mut words = text.split_whitespace();
        match (words.next(), words.next(), words.next()) {
            (Some("missing"), Some(kind), Some(id)) if object_id(id) => {
                if kind == "commit" {
                    self.commits.insert(id.into());
                } else {
                    self.missing.insert(id.into());
                }
            }
            (Some("commit"), Some(id), _)
                if object_id(id)
                    && text.contains("exists in commit-graph but not in the object database") =>
            {
                self.commits.insert(id.into());
            }
            _ => {}
        }
        self.reference_errors |= text.contains("invalid sha1 pointer")
            || text.contains("invalid reflog entry")
            || text.contains("invalid sha256 pointer");
        self.errors |= line.starts_with("error:")
            || line.starts_with("broken link")
            || line.starts_with("missing ");
        self.warnings |= line.starts_with("warning:");
        if self.lines.len() < 256 {
            self.lines.insert(line.to_owned());
        } else if !self.lines.contains(line) {
            self.truncated = true;
        }
        false
    }
}

pub fn check(path: &Path, transfer: Transfer) -> Result<Report, String> {
    let start = Instant::now();
    let repo = Repository::open(path).map_err(|e| e.to_string())?;
    let config = repo.config().map_err(|e| e.to_string())?;
    let mut partial_clone = config.get_string("extensions.partialclone").is_ok()
        || repo
            .remotes()
            .map_err(|e| e.to_string())?
            .iter()
            .flatten()
            .any(|name| {
                config
                    .get_bool(&format!("remote.{name}.promisor"))
                    .unwrap_or(false)
            });
    let mut packs = Vec::new();
    let pack_dir = repo.commondir().join("objects/pack");
    if pack_dir.try_exists().map_err(|e| e.to_string())? {
        for file in std::fs::read_dir(pack_dir).map_err(|e| e.to_string())? {
            if transfer.is_cancelled() {
                break;
            }
            let entry = file.map_err(|e| e.to_string())?;
            if !entry.file_type().map_err(|e| e.to_string())?.is_file() {
                continue;
            }
            let file = entry.path();
            match file.extension().and_then(|ext| ext.to_str()) {
                Some("promisor") => partial_clone = true,
                Some("pack")
                    if !file
                        .with_extension("idx")
                        .try_exists()
                        .map_err(|e| e.to_string())? =>
                {
                    packs.push(entry.file_name().to_string_lossy().into_owned());
                }
                _ => {}
            }
        }
    }
    packs.sort();

    let findings = Arc::new(Mutex::new(Findings::default()));
    let observer = findings.clone();
    let transfer = transfer.with_line_filter(move |line| observer.lock().unwrap().observe(line));
    let result = if transfer.is_cancelled() {
        None
    } else {
        Some(GitCli::run_git_with_env(
            path,
            &[
                "-c",
                "gc.auto=0",
                "-c",
                "maintenance.auto=false",
                "fsck",
                "--full",
                "--no-dangling",
                "--no-lost-found",
                "--progress",
            ],
            &[
                ("GIT_OPTIONAL_LOCKS", "0"),
                ("GIT_NO_LAZY_FETCH", "1"),
                ("GIT_ALLOW_PROTOCOL", ""),
            ],
            &transfer,
        ))
    };
    let mut data = std::mem::take(&mut *findings.lock().unwrap());
    let code = result.as_ref().map_or(CANCELLED, |r| r.code);
    let status = if code == CANCELLED {
        Status::Cancelled
    } else if code < 0 || code >= 128 && !data.errors {
        if let Some(result) = result {
            if data.lines.is_empty() && !result.stderr.is_empty() {
                data.lines.insert(result.stderr);
            }
        }
        Status::Failed
    } else if code != 0 || data.errors || !data.commits.is_empty() || !data.missing.is_empty() {
        Status::Issues
    } else if data.warnings || !packs.is_empty() {
        Status::Warnings
    } else {
        Status::Clean
    };
    Ok(Report {
        status,
        elapsed_ms: start.elapsed().as_millis() as u64,
        partial_clone,
        missing_commits: data.commits.len(),
        missing_other: data.missing.difference(&data.commits).count(),
        reference_errors: data.reference_errors,
        packs_without_index: packs,
        diagnostics: data.lines.into_iter().collect(),
        truncated: data.truncated,
        exit_code: code,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::transfer::{cancel_git_transfer, Progress};
    use std::process::Command;

    fn reserve(path: &Path) -> Transfer {
        Transfer::reserve(path, Progress::new(|_| Ok(()))).unwrap()
    }

    fn init(path: &Path) -> (Repository, git2::Oid) {
        let repo = Repository::init(path).unwrap();
        let blob = repo.blob(b"tracked").unwrap();
        let tree_id = {
            let mut builder = repo.treebuilder(None).unwrap();
            builder.insert("a", blob, 0o100644).unwrap();
            builder.write().unwrap()
        };
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        repo.commit(
            Some("HEAD"),
            &sig,
            &sig,
            "init",
            &repo.find_tree(tree_id).unwrap(),
            &[],
        )
        .unwrap();
        (repo, blob)
    }

    #[test]
    fn clean_dangling_and_unindexed_packs_are_distinct() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let (repo, _) = init(path);
        repo.blob(b"unreachable").unwrap();
        let tip = repo.head().unwrap().target();
        let clean = check(path, reserve(path)).unwrap();
        assert_eq!(clean.status, Status::Clean, "{clean:?}");
        let pack = repo.commondir().join("objects/pack/.tmp-work.pack");
        std::fs::create_dir_all(pack.parent().unwrap()).unwrap();
        std::fs::write(&pack, b"unindexed").unwrap();
        let report = check(path, reserve(path)).unwrap();
        assert_eq!(report.packs_without_index, [".tmp-work.pack"]);
        assert_ne!(report.status, Status::Clean);
        assert!(!pack.with_extension("idx").exists());
        assert!(!repo.path().join("lost-found").exists());
        assert_eq!(repo.head().unwrap().target(), tip);
    }

    #[test]
    fn missing_parent_commit_is_counted_once_across_streams() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path();
        let (repo, _) = init(path);
        let parent = repo.head().unwrap().peel_to_commit().unwrap();
        let id = parent.id().to_string();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        repo.commit(
            Some("HEAD"),
            &sig,
            &sig,
            "child",
            &parent.tree().unwrap(),
            &[&parent],
        )
        .unwrap();
        let object = repo.path().join("objects").join(&id[..2]).join(&id[2..]);
        std::fs::rename(&object, path.join("hidden-parent")).unwrap();
        let report = check(path, reserve(path)).unwrap();
        assert_eq!(report.status, Status::Issues, "{report:?}");
        assert_eq!(report.missing_commits, 1, "{report:?}");
        assert_eq!(report.missing_other, 0);
        assert!(!object.exists());
    }

    #[test]
    fn real_missing_blob_is_reported_even_with_promisor_configuration() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let (repo, blob) = init(path);
        repo.remote("origin", "https://example.invalid/demo.git")
            .unwrap();
        repo.config()
            .unwrap()
            .set_bool("remote.origin.promisor", true)
            .unwrap();
        let id = blob.to_string();
        let object = repo.path().join("objects").join(&id[..2]).join(&id[2..]);
        std::fs::rename(&object, path.join("hidden")).unwrap();
        let report = check(path, reserve(path)).unwrap();
        assert!(report.partial_clone);
        assert_eq!(report.status, Status::Issues, "{report:?}");
        assert_eq!(report.missing_other, 1);
        assert!(!object.exists());
    }

    #[test]
    fn partial_clone_does_not_fetch_or_flag_promised_blobs() {
        let dir = tempfile::tempdir().unwrap();
        let (repo, blob) = init(&dir.path().join("source"));
        repo.config()
            .unwrap()
            .set_bool("uploadpack.allowfilter", true)
            .unwrap();
        let path = dir.path().join("partial");
        let cloned = Command::new("git")
            .args([
                "-c",
                "protocol.file.allow=always",
                "clone",
                "--no-local",
                "--no-checkout",
                "--filter=blob:none",
            ])
            .arg(repo.workdir().unwrap())
            .arg(&path)
            .output()
            .unwrap();
        assert!(
            cloned.status.success(),
            "{}",
            String::from_utf8_lossy(&cloned.stderr)
        );
        let partial = Repository::open(&path).unwrap();
        assert!(!partial.odb().unwrap().exists(blob));
        let report = check(&path, reserve(&path)).unwrap();
        assert!(report.partial_clone);
        assert_eq!(report.status, Status::Clean, "{report:?}");
        assert!(!Repository::open(&path).unwrap().odb().unwrap().exists(blob));
    }

    #[test]
    fn duplicates_do_not_inflate_counts_and_cancellation_is_not_success() {
        let mut data = Findings::default();
        let id = "a".repeat(40);
        for _ in 0..10 {
            data.observe(&format!(
                "error: commit {id} exists in commit-graph but not in the object database"
            ));
            data.observe(&format!("missing commit {id}"));
        }
        assert_eq!(data.commits.len(), 1);
        assert_eq!(data.lines.len(), 2);
        let dir = tempfile::tempdir().unwrap();
        let _ = init(dir.path());
        let progress = Progress::new(|_| Ok(()));
        let id = progress.id();
        let transfer = Transfer::reserve(dir.path(), progress).unwrap();
        assert!(cancel_git_transfer(id));
        assert_eq!(
            check(dir.path(), transfer).unwrap().status,
            Status::Cancelled
        );
        assert!(!Transfer::active(dir.path()));
    }
}
