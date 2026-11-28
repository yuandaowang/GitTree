use crate::models::{
    BranchInfo, CommitInfo, DiffFile, DiffHunk, DiffLine, FileChange, FileStatusKind, GitStatus,
    StashInfo, TagInfo,
};
use git2::{BranchType, DiffOptions, Repository, StatusOptions};
use std::path::Path;

pub struct GitReader;

impl GitReader {
    pub fn get_repo_status(repo_path: &Path) -> Result<GitStatus, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;

        let head = repo.head().ok();
        let current_branch = head.as_ref().and_then(|h| {
            if h.is_branch() {
                h.shorthand().map(|s| s.to_string())
            } else {
                h.target().map(|oid| format!("(detached: {})", &oid.to_string()[..7]))
            }
        });

        let mut unpushed_commits = 0;
        let mut behind_commits = 0;
        let mut upstream_name = None;
        let mut has_remote = false;

        if let Some(ref branch_name) = current_branch {
            if let Ok(branch) = repo.find_branch(branch_name, BranchType::Local) {
                if let Ok(upstream) = branch.upstream() {
                    has_remote = true;
                    if let Ok(Some(name)) = upstream.name() {
                        upstream_name = Some(name.to_string());
                    }
                    if let (Some(local_oid), Some(upstream_oid)) =
                        (branch.get().target(), upstream.get().target())
                    {
                        if let Ok((ahead, behind)) = repo.graph_ahead_behind(local_oid, upstream_oid) {
                            unpushed_commits = ahead;
                            behind_commits = behind;
                        }
                    }
                }
            }
        }

        // Count dirty / uncommitted files
        let mut status_opts = StatusOptions::new();
        status_opts
            .include_untracked(true)
            .recurse_untracked_dirs(false)
            .include_ignored(false);

        let statuses = repo
            .statuses(Some(&mut status_opts))
            .map_err(|e| e.to_string())?;
        let uncommitted_files = statuses.len();

        let remote_url = repo
            .find_remote("origin")
            .ok()
            .and_then(|r| r.url().map(|u| u.to_string()));

        if remote_url.is_some() {
            has_remote = true;
        }

        Ok(GitStatus {
            is_repo: true,
            current_branch,
            unpushed_commits,
            behind_commits,
            uncommitted_files,
            has_remote,
            upstream: upstream_name,
            remote_url,
            last_checked: chrono::Utc::now().to_rfc3339(),
        })
    }

    pub fn get_branches(repo_path: &Path) -> Result<Vec<BranchInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut result = Vec::new();

        let head = repo.head().ok();
        let head_branch_name = head.as_ref().and_then(|h| h.shorthand());

        // Local branches
        if let Ok(branches) = repo.branches(Some(BranchType::Local)) {
            for item in branches.flatten() {
                let (branch, _) = item;
                let name = branch.name().ok().flatten().unwrap_or("").to_string();
                let is_current = head_branch_name.is_some_and(|h| h == name);
                let upstream = branch
                    .upstream()
                    .ok()
                    .and_then(|u| u.name().ok().flatten().map(|s| s.to_string()));

                let (commit_id, commit_summary, commit_time) =
                    if let Ok(commit) = branch.get().peel_to_commit() {
                        (
                            commit.id().to_string(),
                            commit.summary().unwrap_or("").to_string(),
                            commit.time().seconds(),
                        )
                    } else {
                        (String::new(), String::new(), 0)
                    };

                result.push(BranchInfo {
                    name,
                    is_current,
                    is_remote: false,
                    upstream,
                    commit_id,
                    commit_summary,
                    commit_time,
                });
            }
        }

        // Remote branches
        if let Ok(branches) = repo.branches(Some(BranchType::Remote)) {
            for item in branches.flatten() {
                let (branch, _) = item;
                let name = branch.name().ok().flatten().unwrap_or("").to_string();
                let (commit_id, commit_summary, commit_time) =
                    if let Ok(commit) = branch.get().peel_to_commit() {
                        (
                            commit.id().to_string(),
                            commit.summary().unwrap_or("").to_string(),
                            commit.time().seconds(),
                        )
                    } else {
                        (String::new(), String::new(), 0)
                    };

                result.push(BranchInfo {
                    name,
                    is_current: false,
                    is_remote: true,
                    upstream: None,
                    commit_id,
                    commit_summary,
                    commit_time,
                });
            }
        }

        Ok(result)
    }

    pub fn get_tags(repo_path: &Path) -> Result<Vec<TagInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut result = Vec::new();

        let tag_names = repo.tag_names(None).map_err(|e| e.to_string())?;
        for name in tag_names.iter().flatten() {
            if let Ok(obj) = repo.revparse_single(name) {
                if let Some(tag) = obj.as_tag() {
                    result.push(TagInfo {
                        name: name.to_string(),
                        commit_id: tag.target_id().to_string(),
                        message: tag.message().map(|m| m.to_string()),
                        is_annotated: true,
                        tagger_time: tag.tagger().map(|t| t.when().seconds()),
                    });
                } else if let Some(commit) = obj.as_commit() {
                    result.push(TagInfo {
                        name: name.to_string(),
                        commit_id: commit.id().to_string(),
                        message: None,
                        is_annotated: false,
                        tagger_time: Some(commit.time().seconds()),
                    });
                }
            }
        }

        Ok(result)
    }

    pub fn get_stashes(repo_path: &Path) -> Result<Vec<StashInfo>, String> {
        let mut repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut result = Vec::new();

        repo.stash_foreach(|index, message, oid| {
            result.push(StashInfo {
                index,
                message: message.to_string(),
                commit_id: oid.to_string(),
                timestamp: chrono::Utc::now().timestamp(),
            });
            true
        })
        .map_err(|e| e.to_string())?;

        Ok(result)
    }

    pub fn get_commits(
        repo_path: &Path,
        limit: usize,
        skip: usize,
    ) -> Result<Vec<CommitInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push_head().map_err(|e| e.to_string())?;

        let mut commits = Vec::new();
        for (i, oid_res) in revwalk.enumerate() {
            if i < skip {
                continue;
            }
            if commits.len() >= limit {
                break;
            }
            let Ok(oid) = oid_res else { continue };
            let Ok(commit) = repo.find_commit(oid) else { continue };

            let author = commit.author();
            let parent_ids = commit.parent_ids().map(|p| p.to_string()).collect();

            commits.push(CommitInfo {
                id: oid.to_string(),
                short_id: oid.to_string()[..7.min(oid.to_string().len())].to_string(),
                author_name: author.name().unwrap_or("").to_string(),
                author_email: author.email().unwrap_or("").to_string(),
                timestamp: commit.time().seconds(),
                summary: commit.summary().unwrap_or("").to_string(),
                message: commit.message().unwrap_or("").to_string(),
                parent_ids,
            });
        }

        Ok(commits)
    }

    pub fn get_status_files(repo_path: &Path) -> Result<Vec<FileChange>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut status_opts = StatusOptions::new();
        status_opts
            .include_untracked(true)
            .recurse_untracked_dirs(false)
            .include_ignored(false);

        let statuses = repo
            .statuses(Some(&mut status_opts))
            .map_err(|e| e.to_string())?;

        let mut changes = Vec::new();
        for entry in statuses.iter() {
            let path = entry.path().unwrap_or("").to_string();
            let s = entry.status();

            if s.is_wt_new() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Untracked,
                    is_staged: false,
                });
            }
            if s.is_wt_modified() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Modified,
                    is_staged: false,
                });
            }
            if s.is_wt_deleted() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Deleted,
                    is_staged: false,
                });
            }
            if s.is_index_new() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Added,
                    is_staged: true,
                });
            }
            if s.is_index_modified() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Modified,
                    is_staged: true,
                });
            }
            if s.is_index_deleted() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Deleted,
                    is_staged: true,
                });
            }
            if s.is_index_renamed() {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status: FileStatusKind::Renamed,
                    is_staged: true,
                });
            }
        }

        Ok(changes)
    }

    pub fn get_file_diff(
        repo_path: &Path,
        file_path: &str,
        staged: bool,
    ) -> Result<DiffFile, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut diff_opts = DiffOptions::new();
        diff_opts.pathspec(file_path);

        let diff = if staged {
            let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
            repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut diff_opts))
                .map_err(|e| e.to_string())?
        } else {
            repo.diff_index_to_workdir(None, Some(&mut diff_opts))
                .map_err(|e| e.to_string())?
        };

        let mut hunks_list = Vec::new();
        let mut added_lines = 0;
        let mut deleted_lines = 0;

        diff.print(git2::DiffFormat::Patch, |_delta, hunk, line| {
            if let Some(h) = hunk {
                let header = String::from_utf8_lossy(h.header()).to_string();
                if hunks_list.is_empty()
                    || hunks_list.last().is_some_and(|item: &DiffHunk| item.header != header)
                {
                    hunks_list.push(DiffHunk {
                        old_start: h.old_start(),
                        old_lines: h.old_lines(),
                        new_start: h.new_start(),
                        new_lines: h.new_lines(),
                        header,
                        lines: Vec::new(),
                    });
                }
            }

            let origin = line.origin();
            if origin == '+' {
                added_lines += 1;
            } else if origin == '-' {
                deleted_lines += 1;
            }

            if let Some(last_hunk) = hunks_list.last_mut() {
                last_hunk.lines.push(DiffLine {
                    origin: origin.to_string(),
                    old_lineno: line.old_lineno(),
                    new_lineno: line.new_lineno(),
                    content: String::from_utf8_lossy(line.content()).to_string(),
                });
            }
            true
        })
        .map_err(|e| e.to_string())?;

        Ok(DiffFile {
            old_path: Some(file_path.to_string()),
            new_path: Some(file_path.to_string()),
            is_binary: false,
            hunks: hunks_list,
            added_lines,
            deleted_lines,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_git_reader_status_and_branches() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("git init");

        // Create an initial commit
        let sig = git2::Signature::now("Test User", "test@example.com").expect("sig");
        let tree_id = {
            let mut index = repo.index().expect("index");
            let file_path = temp.path().join("README.md");
            std::fs::write(&file_path, b"# Hello GitTree").expect("write file");
            index.add_path(Path::new("README.md")).expect("add path");
            index.write().expect("write index");
            index.write_tree().expect("write tree")
        };
        let tree = repo.find_tree(tree_id).expect("find tree");
        repo.commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
            .expect("commit");

        let status = GitReader::get_repo_status(temp.path()).expect("get status");
        assert!(status.is_repo);
        assert_eq!(status.uncommitted_files, 0);

        let branches = GitReader::get_branches(temp.path()).expect("get branches");
        assert!(!branches.is_empty());
        assert!(branches[0].is_current);

        let commits = GitReader::get_commits(temp.path(), 10, 0).expect("get commits");
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].summary, "Initial commit");
    }
}
