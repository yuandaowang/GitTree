use super::image_diff;
use crate::models::{
    BranchInfo, CommitFileChange, CommitInfo, ConflictFile, ConflictKind, DiffFile, DiffHunk,
    DiffLine, FileChange, FileStatusKind, GitStatus, Project, ProjectCommitEvent, RemoteInfo,
    RepoHygieneReport, StashInfo, TagInfo, WorktreeInfo,
};
use chrono::{Datelike, Timelike};
use git2::{
    BranchType, Delta, Diff, DiffFindOptions, DiffOptions, Oid, Repository, RepositoryState, Sort,
    Status, StatusOptions, Tree,
};
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub struct GitReader;

pub(crate) const DEFAULT_MAX_DIFF_LINES: usize = 3000;

pub(crate) fn map_delta_status(delta: Delta) -> FileStatusKind {
    match delta {
        Delta::Added => FileStatusKind::Added,
        Delta::Deleted => FileStatusKind::Deleted,
        Delta::Renamed => FileStatusKind::Renamed,
        Delta::Untracked => FileStatusKind::Untracked,
        Delta::Conflicted => FileStatusKind::Conflicted,
        _ => FileStatusKind::Modified,
    }
}

fn collect_diff(
    diff: &Diff<'_>,
    file_path: &str,
    allow_large: bool,
    max_diff_lines: usize,
) -> Result<DiffFile, String> {
    collect_diff_with_source(diff, file_path, false, allow_large, max_diff_lines, None)
}

fn collect_diff_with_source(
    diff: &Diff<'_>,
    file_path: &str,
    filter_to_file: bool,
    allow_large: bool,
    max_diff_lines: usize,
    image_source: Option<(&Repository, bool)>,
) -> Result<DiffFile, String> {
    let mut hunks_list: Vec<DiffHunk> = Vec::new();
    let mut added_lines = 0;
    let mut deleted_lines = 0;
    let mut is_binary = false;
    let mut total_lines = 0;
    let mut is_truncated = false;
    let mut matched_old_path: Option<String> = None;
    let mut matched_new_path: Option<String> = None;
    let mut seen_target = false;
    // `git2::Diff::print` turns a `false` callback into GIT_EUSER (-7). That is how we
    // stop a binary or oversized patch early; it is not a failed diff.
    let mut intentional_stop = false;
    let target_path = Path::new(file_path);
    let image_diff = image_source.and_then(|(repo, worktree)| {
        let delta = diff.deltas().find(|delta| {
            delta.new_file().path() == Some(target_path)
                || delta.old_file().path() == Some(target_path)
        })?;
        image_diff::from_delta(repo, delta, worktree)
    });
    let max_lines = if allow_large {
        usize::MAX
    } else {
        max_diff_lines.max(100)
    };

    let printed = diff.print(git2::DiffFormat::Patch, |delta, hunk, line| {
        let old_p = delta.old_file().path();
        let new_p = delta.new_file().path();
        if filter_to_file && old_p != Some(target_path) && new_p != Some(target_path) {
            if seen_target {
                intentional_stop = true;
                return false;
            }
            return true;
        }
        seen_target = true;
        if matched_old_path.is_none() {
            matched_old_path = old_p.map(|p| p.to_string_lossy().to_string());
        }
        if matched_new_path.is_none() {
            matched_new_path = new_p.map(|p| p.to_string_lossy().to_string());
        }

        if delta.flags().is_binary() || line.origin() == 'B' {
            is_binary = true;
            hunks_list.clear();
            added_lines = 0;
            deleted_lines = 0;
            intentional_stop = true;
            return false;
        }

        if total_lines >= max_lines {
            is_truncated = true;
            intentional_stop = true;
            return false;
        }
        total_lines += 1;

        if let Some(h) = hunk {
            let header = String::from_utf8_lossy(h.header()).to_string();
            if hunks_list.is_empty()
                || hunks_list
                    .last()
                    .is_some_and(|item: &DiffHunk| item.header != header)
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
    });
    if let Err(err) = printed {
        let user_abort = err.code() == git2::ErrorCode::User;
        if !(intentional_stop && user_abort) {
            return Err(err.to_string());
        }
    }

    Ok(DiffFile {
        old_path: matched_old_path.or_else(|| Some(file_path.to_string())),
        new_path: matched_new_path.or_else(|| Some(file_path.to_string())),
        is_binary,
        is_truncated,
        total_lines,
        hunks: hunks_list,
        added_lines,
        deleted_lines,
        image_diff,
    })
}

/// Extract a single-file diff between two trees, falling back to rename detection when
/// pathspec lookup sees a newly renamed path (`Added` or empty) so renames show true diffs.
pub(crate) fn collect_tree_file_diff(
    repo: &Repository,
    base_tree: Option<&Tree<'_>>,
    head_tree: Option<&Tree<'_>>,
    file_path: &str,
    allow_large: bool,
    max_diff_lines: usize,
) -> Result<DiffFile, String> {
    let mut diff_opts = DiffOptions::new();
    diff_opts.pathspec(file_path).disable_pathspec_match(true);

    let fast_diff = repo
        .diff_tree_to_tree(base_tree, head_tree, Some(&mut diff_opts))
        .map_err(|e| e.to_string())?;

    let needs_rename_lookup = fast_diff.deltas().len() == 0
        || (fast_diff.deltas().len() == 1
            && fast_diff
                .deltas()
                .next()
                .is_some_and(|d| d.status() == Delta::Added));

    if needs_rename_lookup {
        let mut full_diff = repo
            .diff_tree_to_tree(base_tree, head_tree, None)
            .map_err(|e| e.to_string())?;
        let mut find_opts = DiffFindOptions::new();
        find_opts.renames(true);
        let _ = full_diff.find_similar(Some(&mut find_opts));
        let target = Path::new(file_path);
        let has_match = full_diff
            .deltas()
            .any(|d| d.new_file().path() == Some(target) || d.old_file().path() == Some(target));
        if has_match {
            return collect_diff_with_source(
                &full_diff,
                file_path,
                true,
                allow_large,
                max_diff_lines,
                Some((repo, false)),
            );
        }
    }

    collect_diff_with_source(
        &fast_diff,
        file_path,
        false,
        allow_large,
        max_diff_lines,
        Some((repo, false)),
    )
}

fn resolve_latest_tag(repo: &Repository) -> Option<String> {
    let tag_names = repo.tag_names(None).ok()?;
    if tag_names.is_empty() {
        return None;
    }

    let mut commit_to_tag: HashMap<Oid, String> = HashMap::new();
    if let Ok(refs) = repo.references_glob("refs/tags/*") {
        for r in refs.flatten().take(500) {
            let short = r.shorthand().unwrap_or("").trim().to_string();
            if short.is_empty() {
                continue;
            }
            if let Ok(commit) = r.peel_to_commit() {
                commit_to_tag.entry(commit.id()).or_insert(short);
            }
        }
    }

    if !commit_to_tag.is_empty() {
        if let Ok(mut revwalk) = repo.revwalk() {
            if revwalk.push_head().is_ok() {
                let _ = revwalk.set_sorting(Sort::TIME);
                for oid in revwalk.take(200).flatten() {
                    if let Some(tag) = commit_to_tag.get(&oid) {
                        return Some(tag.clone());
                    }
                }
            }
        }
    }

    tag_names.iter().flatten().max().map(|s| s.to_string())
}

fn detect_local_identity_override(repo: &Repository) -> Option<String> {
    let cfg = repo.config().ok()?;
    let local_cfg = cfg.open_level(git2::ConfigLevel::Local).ok()?;
    let local_email = local_cfg
        .get_string("user.email")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let local_name = local_cfg
        .get_string("user.name")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if local_email.is_none() && local_name.is_none() {
        return None;
    }

    let global_cfg = cfg.open_level(git2::ConfigLevel::Global).ok();
    let global_email = global_cfg
        .as_ref()
        .and_then(|g| g.get_string("user.email").ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let global_name = global_cfg
        .as_ref()
        .and_then(|g| g.get_string("user.name").ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let email_differs = local_email
        .as_deref()
        .is_some_and(|le| global_email.as_deref().is_some_and(|ge| le != ge));
    let name_differs = local_name
        .as_deref()
        .is_some_and(|ln| global_name.as_deref().is_some_and(|gn| ln != gn));

    if email_differs || name_differs {
        return local_email.or(local_name);
    }
    None
}

/// Detect repository technology stack from top-level manifest files (O(1) stat checks, no recursion).
fn detect_tech_stack(repo_path: &Path) -> Vec<String> {
    let mut stack = Vec::new();
    let mut push_unique = |label: &str| {
        if stack.len() < 3 && !stack.iter().any(|s| s == label) {
            stack.push(label.to_string());
        }
    };

    if repo_path.join("Cargo.toml").is_file() {
        push_unique("Rust");
    }
    if repo_path.join("go.mod").is_file() {
        push_unique("Go");
    }
    if repo_path.join("pom.xml").is_file()
        || repo_path.join("build.gradle").is_file()
        || repo_path.join("build.gradle.kts").is_file()
    {
        push_unique("Java");
    }
    if repo_path.join("pyproject.toml").is_file()
        || repo_path.join("requirements.txt").is_file()
        || repo_path.join("setup.py").is_file()
    {
        push_unique("Python");
    }
    if repo_path.join("Package.swift").is_file() {
        push_unique("Swift");
    }
    if repo_path.join("tsconfig.json").is_file() {
        push_unique("TypeScript");
    } else if repo_path.join("package.json").is_file() {
        push_unique("Node.js");
    }
    if repo_path.join("Dockerfile").is_file() {
        push_unique("Docker");
    }

    stack
}

impl GitReader {
    pub fn get_repo_status(repo_path: &Path) -> Result<GitStatus, String> {
        let mut repo = Repository::open(repo_path).map_err(|e| e.to_string())?;

        let head = repo.head().ok();
        let current_branch = head.as_ref().and_then(|h| {
            if h.is_branch() {
                h.shorthand().map(|s| s.to_string())
            } else {
                h.target().map(|oid| {
                    let s = oid.to_string();
                    format!("(detached: {})", &s[..7.min(s.len())])
                })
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
                        if let Ok((ahead, behind)) =
                            repo.graph_ahead_behind(local_oid, upstream_oid)
                        {
                            unpushed_commits = ahead;
                            behind_commits = behind;
                        }
                    }
                }
            }
        }

        let mut status_opts = StatusOptions::new();
        status_opts
            .include_untracked(true)
            .recurse_untracked_dirs(false)
            .include_ignored(false);

        let statuses = repo
            .statuses(Some(&mut status_opts))
            .map_err(|e| e.to_string())?;
        let uncommitted_files = statuses.len();

        let mut staged_files = 0usize;
        let mut modified_files = 0usize;
        let mut untracked_files = 0usize;
        let mut conflicted_files = 0usize;
        let mut changed_preview_paths = Vec::new();
        let staged_mask = Status::INDEX_NEW
            | Status::INDEX_MODIFIED
            | Status::INDEX_DELETED
            | Status::INDEX_RENAMED
            | Status::INDEX_TYPECHANGE;
        let wt_modified_mask =
            Status::WT_MODIFIED | Status::WT_DELETED | Status::WT_RENAMED | Status::WT_TYPECHANGE;

        for entry in statuses.iter() {
            let st = entry.status();
            if st.is_conflicted() {
                conflicted_files += 1;
            }
            if st.intersects(staged_mask) {
                staged_files += 1;
            }
            if st.is_wt_new() {
                untracked_files += 1;
            } else if st.intersects(wt_modified_mask) {
                modified_files += 1;
            }
            if changed_preview_paths.len() < 3 {
                if let Some(p) = entry.path() {
                    changed_preview_paths.push(p.to_string());
                }
            }
        }

        let repo_state = match repo.state() {
            RepositoryState::Clean => None,
            RepositoryState::Merge => Some("merge".to_string()),
            RepositoryState::Revert | RepositoryState::RevertSequence => Some("revert".to_string()),
            RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
                Some("cherry_pick".to_string())
            }
            RepositoryState::Bisect => Some("bisect".to_string()),
            RepositoryState::Rebase
            | RepositoryState::RebaseInteractive
            | RepositoryState::RebaseMerge => Some("rebase".to_string()),
            RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => {
                Some("am".to_string())
            }
        };

        let remote_url = repo
            .find_remote("origin")
            .ok()
            .and_then(|r| r.url().map(|u| u.to_string()));

        if remote_url.is_some() {
            has_remote = true;
        }

        let latest_commit = head.as_ref().and_then(|h| h.peel_to_commit().ok());
        let last_commit_short_id = latest_commit.as_ref().map(|c| {
            let s = c.id().to_string();
            s[..7.min(s.len())].to_string()
        });
        let last_commit_summary = latest_commit
            .as_ref()
            .and_then(|c| c.summary().map(|s| s.trim().to_string()))
            .filter(|s| !s.is_empty());
        let last_commit_author = latest_commit
            .as_ref()
            .and_then(|c| c.author().name().map(|s| s.trim().to_string()))
            .filter(|s| !s.is_empty());

        let local_branch_count = repo
            .branches(Some(BranchType::Local))
            .map(|iter| iter.flatten().count())
            .unwrap_or(0);
        let latest_tag = resolve_latest_tag(&repo);
        let local_identity_override = detect_local_identity_override(&repo);
        let tech_stack = detect_tech_stack(repo_path);

        // Drop immutable borrows of `repo` before calling `stash_foreach(&mut self)`.
        drop(latest_commit);
        drop(head);
        drop(statuses);

        let mut stash_count = 0usize;
        let _ = repo.stash_foreach(|_, _, _| {
            stash_count += 1;
            true
        });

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
            last_commit_short_id,
            last_commit_summary,
            last_commit_author,
            staged_files,
            modified_files,
            untracked_files,
            conflicted_files,
            changed_preview_paths,
            repo_state,
            local_branch_count,
            stash_count,
            latest_tag,
            local_identity_override,
            tech_stack,
            has_submodules: repo_path.join(".gitmodules").is_file(),
        })
    }

    /// List the submodules recorded by `.gitmodules` or the index, with their checkout state.
    pub fn get_submodules(repo_path: &Path) -> Result<Vec<crate::models::SubmoduleInfo>, String> {
        use crate::models::SubmoduleState;

        let repo = Repository::open(repo_path).map_err(|err| err.to_string())?;
        let modules = repo.submodules().map_err(|err| err.to_string())?;
        let configured_paths = gitmodules_paths(repo_path);
        let mut list = Vec::new();
        for module in modules {
            let path = module.path().to_string_lossy().replace('\\', "/");
            let name = module.name().unwrap_or(path.as_str()).to_string();
            let head_id = module.head_id().map(|oid| oid.to_string());
            let index_id = module.index_id().map(|oid| oid.to_string());
            let workdir_id = module.workdir_id().map(|oid| oid.to_string());
            // A staged removal still has a gitlink in HEAD. Hide it once .gitmodules no longer lists it.
            if index_id.is_none()
                && !configured_paths
                    .iter()
                    .any(|configured| configured == &path)
            {
                continue;
            }
            let initialized = repo_path.join(module.path()).join(".git").exists();
            let dirty = initialized
                && module.open().ok().is_some_and(|sub_repo| {
                    let mut options = StatusOptions::new();
                    options
                        .include_untracked(true)
                        .recurse_untracked_dirs(false)
                        .include_ignored(false);
                    sub_repo
                        .statuses(Some(&mut options))
                        .ok()
                        .is_some_and(|statuses| !statuses.is_empty())
                });
            let status = if !initialized {
                SubmoduleState::Uninitialized
            } else if dirty {
                SubmoduleState::Dirty
            } else if head_id != index_id || index_id != workdir_id {
                SubmoduleState::PointerMismatch
            } else {
                SubmoduleState::Clean
            };
            list.push(crate::models::SubmoduleInfo {
                name,
                path,
                url: module.url().unwrap_or("").to_string(),
                branch: module.branch().map(|branch| branch.to_string()),
                head_id,
                index_id,
                workdir_id,
                status,
            });
        }
        list.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(list)
    }

    pub fn get_last_activity_iso(repo_path: &Path) -> Option<String> {
        let repo = Repository::open(repo_path).ok()?;
        let commit = repo.head().ok()?.peel_to_commit().ok()?;
        let ts = commit.time().seconds();
        chrono::DateTime::from_timestamp(ts, 0).map(|dt| dt.to_rfc3339())
    }

    pub fn get_branches(repo_path: &Path) -> Result<Vec<BranchInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut result = Vec::new();

        let head = repo.head().ok();
        let head_branch_name = head
            .as_ref()
            .filter(|h| h.is_branch())
            .and_then(|h| h.shorthand());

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

        if let Ok(branches) = repo.branches(Some(BranchType::Remote)) {
            for item in branches.flatten() {
                let (branch, _) = item;
                let name = branch.name().ok().flatten().unwrap_or("").to_string();
                if name.ends_with("/HEAD") {
                    continue;
                }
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
            let refname = format!("refs/tags/{name}");
            if let Ok(obj) = repo.revparse_single(&refname) {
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

    pub fn get_remotes(repo_path: &Path) -> Result<Vec<RemoteInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let remotes = repo.remotes().map_err(|e| e.to_string())?;
        let mut result = Vec::new();
        for name in remotes.iter().flatten() {
            if let Ok(remote) = repo.find_remote(name) {
                result.push(RemoteInfo {
                    name: name.to_string(),
                    url: remote.url().unwrap_or_default().to_string(),
                });
            }
        }
        result.sort_by(|a, b| {
            let a_origin = a.name == "origin";
            let b_origin = b.name == "origin";
            b_origin.cmp(&a_origin).then_with(|| a.name.cmp(&b.name))
        });
        Ok(result)
    }

    pub fn get_stashes(repo_path: &Path) -> Result<Vec<StashInfo>, String> {
        let mut repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut raw_stashes = Vec::new();

        repo.stash_foreach(|index, message, oid| {
            raw_stashes.push((index, message.to_string(), *oid));
            true
        })
        .map_err(|e| e.to_string())?;

        let mut result = Vec::with_capacity(raw_stashes.len());
        for (index, message, oid) in raw_stashes {
            let timestamp = repo
                .find_commit(oid)
                .map(|c| c.time().seconds())
                .unwrap_or_else(|_| chrono::Utc::now().timestamp());
            result.push(StashInfo {
                index,
                message,
                commit_id: oid.to_string(),
                timestamp,
            });
        }

        Ok(result)
    }

    pub fn get_stash_diff(
        repo_path: &Path,
        index: usize,
        allow_large: bool,
    ) -> Result<DiffFile, String> {
        Self::get_stash_diff_with_limit(repo_path, index, allow_large, DEFAULT_MAX_DIFF_LINES)
    }

    pub fn get_stash_diff_with_limit(
        repo_path: &Path,
        index: usize,
        allow_large: bool,
        max_diff_lines: usize,
    ) -> Result<DiffFile, String> {
        let mut repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut target_oid: Option<Oid> = None;
        repo.stash_foreach(|idx, _msg, oid| {
            if idx == index {
                target_oid = Some(*oid);
                false
            } else {
                true
            }
        })
        .map_err(|e| e.to_string())?;

        let oid = target_oid.ok_or_else(|| format!("Stash @{{{index}}} not found"))?;
        let commit = repo.find_commit(oid).map_err(|e| e.to_string())?;
        let stash_tree = commit.tree().map_err(|e| e.to_string())?;
        let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());

        let diff = repo
            .diff_tree_to_tree(parent_tree.as_ref(), Some(&stash_tree), None)
            .map_err(|e| e.to_string())?;

        collect_diff(
            &diff,
            &format!("stash@{{{index}}}"),
            allow_large,
            max_diff_lines,
        )
    }

    pub fn get_commits(
        repo_path: &Path,
        limit: usize,
        skip: usize,
    ) -> Result<Vec<CommitInfo>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        if revwalk.push_head().is_err() {
            return Ok(Vec::new());
        }

        let mut commits = Vec::new();
        for (i, oid_res) in revwalk.enumerate() {
            if i < skip {
                continue;
            }
            if commits.len() >= limit {
                break;
            }
            let Ok(oid) = oid_res else { continue };
            let Ok(commit) = repo.find_commit(oid) else {
                continue;
            };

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
                file_path_at_commit: None,
            });
        }

        Ok(commits)
    }

    pub fn get_commit_files(
        repo_path: &Path,
        commit_id: &str,
    ) -> Result<Vec<CommitFileChange>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let oid = Oid::from_str(commit_id).map_err(|e| e.to_string())?;
        let commit = repo.find_commit(oid).map_err(|e| e.to_string())?;
        let tree = commit.tree().map_err(|e| e.to_string())?;
        let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());

        let mut diff = repo
            .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), None)
            .map_err(|e| e.to_string())?;
        let mut find_opts = DiffFindOptions::new();
        find_opts.renames(true);
        let _ = diff.find_similar(Some(&mut find_opts));

        let mut files = Vec::new();
        for delta in diff.deltas() {
            let new_path = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            let old_path = delta
                .old_file()
                .path()
                .map(|p| p.to_string_lossy().to_string())
                .filter(|o| o != &new_path);

            files.push(CommitFileChange {
                path: new_path,
                old_path,
                status: map_delta_status(delta.status()),
            });
        }

        Ok(files)
    }

    pub fn get_commit_file_diff(
        repo_path: &Path,
        commit_id: &str,
        file_path: &str,
        allow_large: bool,
    ) -> Result<DiffFile, String> {
        Self::get_commit_file_diff_with_limit(
            repo_path,
            commit_id,
            file_path,
            allow_large,
            DEFAULT_MAX_DIFF_LINES,
        )
    }

    pub fn get_commit_file_diff_with_limit(
        repo_path: &Path,
        commit_id: &str,
        file_path: &str,
        allow_large: bool,
        max_diff_lines: usize,
    ) -> Result<DiffFile, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let oid = Oid::from_str(commit_id).map_err(|e| e.to_string())?;
        let commit = repo.find_commit(oid).map_err(|e| e.to_string())?;
        let tree = commit.tree().map_err(|e| e.to_string())?;
        let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());

        collect_tree_file_diff(
            &repo,
            parent_tree.as_ref(),
            Some(&tree),
            file_path,
            allow_large,
            max_diff_lines,
        )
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

        let submodule_paths: HashSet<String> = repo
            .submodules()
            .map(|modules| {
                modules
                    .iter()
                    .map(|module| module.path().to_string_lossy().replace('\\', "/"))
                    .collect()
            })
            .unwrap_or_default();

        let mut changes = Vec::new();
        for entry in statuses.iter() {
            let path = entry.path().unwrap_or("").to_string();
            let s = entry.status();
            let is_submodule = submodule_paths.contains(path.trim_end_matches('/'));
            let mut push = |status: FileStatusKind, is_staged: bool| {
                changes.push(FileChange {
                    path: path.clone(),
                    old_path: None,
                    status,
                    is_staged,
                    is_submodule,
                });
            };

            if s.is_conflicted() {
                push(FileStatusKind::Conflicted, false);
                continue;
            }
            let checks = [
                (s.is_wt_new(), FileStatusKind::Untracked, false),
                (s.is_wt_modified(), FileStatusKind::Modified, false),
                (s.is_wt_deleted(), FileStatusKind::Deleted, false),
                (s.is_wt_renamed(), FileStatusKind::Renamed, false),
                (s.is_index_new(), FileStatusKind::Added, true),
                (s.is_index_modified(), FileStatusKind::Modified, true),
                (s.is_index_deleted(), FileStatusKind::Deleted, true),
                (s.is_index_renamed(), FileStatusKind::Renamed, true),
            ];
            for (hit, status, is_staged) in checks {
                if hit {
                    push(status, is_staged);
                }
            }
        }

        Ok(changes)
    }

    pub fn get_file_diff(
        repo_path: &Path,
        file_path: &str,
        staged: bool,
        allow_large: bool,
    ) -> Result<DiffFile, String> {
        Self::get_file_diff_with_limit(
            repo_path,
            file_path,
            staged,
            allow_large,
            DEFAULT_MAX_DIFF_LINES,
        )
    }

    pub fn get_file_diff_with_limit(
        repo_path: &Path,
        file_path: &str,
        staged: bool,
        allow_large: bool,
        max_diff_lines: usize,
    ) -> Result<DiffFile, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut diff_opts = DiffOptions::new();
        diff_opts.pathspec(file_path).disable_pathspec_match(true);

        let diff = if staged {
            let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
            repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut diff_opts))
                .map_err(|e| e.to_string())?
        } else {
            diff_opts
                .include_untracked(true)
                .show_untracked_content(true)
                .recurse_untracked_dirs(true);
            repo.diff_index_to_workdir(None, Some(&mut diff_opts))
                .map_err(|e| e.to_string())?
        };

        collect_diff_with_source(
            &diff,
            file_path,
            false,
            allow_large,
            max_diff_lines,
            Some((&repo, !staged)),
        )
    }

    pub fn collect_project_activity(
        project: &Project,
        start_date: chrono::NaiveDate,
        end_date: chrono::NaiveDate,
        cutoff_30d: i64,
        cutoff_7d: i64,
    ) -> RepoActivityStats {
        let mut stats = RepoActivityStats {
            project_id: project.id.clone(),
            project_name: project.name.clone(),
            local_path: project.local_path.clone(),
            branch: project
                .git_status
                .as_ref()
                .and_then(|s| s.current_branch.clone()),
            uncommitted_files: project
                .git_status
                .as_ref()
                .map(|s| s.uncommitted_files)
                .unwrap_or(0),
            unpushed_commits: project
                .git_status
                .as_ref()
                .map(|s| s.unpushed_commits)
                .unwrap_or(0),
            ..Default::default()
        };

        let Ok(repo) = Repository::open(&project.local_path) else {
            return stats;
        };

        if stats.branch.is_none() {
            stats.branch = repo
                .head()
                .ok()
                .and_then(|h| h.shorthand().map(|s| s.to_string()));
        }

        let Ok(mut revwalk) = repo.revwalk() else {
            return stats;
        };
        let _ = revwalk.set_sorting(Sort::TIME);
        if revwalk.push_head().is_err() {
            return stats;
        }

        let mut consecutive_older = 0usize;
        const MAX_ACTIVITY_WALK: usize = 50_000;

        for oid_res in revwalk.take(MAX_ACTIVITY_WALK) {
            let Ok(oid) = oid_res else { continue };
            let Ok(commit) = repo.find_commit(oid) else {
                continue;
            };
            let secs = commit.time().seconds();

            let Some(utc_dt) = chrono::DateTime::from_timestamp(secs, 0) else {
                continue;
            };
            let local_dt = utc_dt.with_timezone(&chrono::Local);
            let commit_date = local_dt.date_naive();

            if commit_date < start_date {
                consecutive_older += 1;
                if consecutive_older > 32 {
                    break;
                }
                continue;
            }
            consecutive_older = 0;

            if commit_date > end_date {
                continue;
            }

            if stats.last_timestamp.is_none_or(|prev| secs > prev) {
                stats.last_timestamp = Some(secs);
            }

            let date_key = commit_date.format("%Y-%m-%d").to_string();
            *stats.daily_counts.entry(date_key.clone()).or_insert(0) += 1;
            stats.hourly_histogram[local_dt.hour() as usize] += 1;
            stats.weekday_histogram[commit_date.weekday().num_days_from_monday() as usize] += 1;

            stats.count_365d += 1;
            if secs >= cutoff_30d {
                stats.count_30d += 1;
            }
            if secs >= cutoff_7d {
                stats.count_7d += 1;
            }

            let author = commit.author();
            let author_name = author.name().unwrap_or("Unknown").to_string();
            let author_email = author.email().unwrap_or("").to_string();
            let author_key = (author_name.clone(), author_email.clone());
            *stats.author_counts.entry(author_key).or_insert(0) += 1;

            if stats.recent_commits.len() < 120 {
                let id_str = oid.to_string();
                let short_id = id_str[..7.min(id_str.len())].to_string();
                stats.recent_commits.push(ProjectCommitEvent {
                    project_id: project.id.clone(),
                    project_name: project.name.clone(),
                    branch: stats.branch.clone(),
                    commit_id: id_str,
                    short_id,
                    summary: commit.summary().unwrap_or("").to_string(),
                    author_name,
                    author_email,
                    timestamp: secs,
                    date_key,
                });
            }
        }

        stats
    }

    /// Inspect repository hygiene: local identity override, `.git` directory size,
    /// merged stale local branches, and branches whose upstream remote is gone.
    pub fn inspect_repo_hygiene(
        project: &Project,
        global_name: &str,
        global_email: &str,
    ) -> RepoHygieneReport {
        const LARGE_GIT_DIR_BYTES: u64 = 100 * 1024 * 1024;
        const PROTECTED_BRANCHES: &[&str] = &["main", "master", "develop", "dev"];

        let mut report = RepoHygieneReport {
            project_id: project.id.clone(),
            project_name: project.name.clone(),
            local_path: project.local_path.clone(),
            local_user_name: None,
            local_user_email: None,
            identity_mismatch: false,
            git_dir_size_bytes: 0,
            large_git_dir: false,
            merged_stale_branches: Vec::new(),
            gone_upstream_branches: Vec::new(),
            error: None,
        };

        let repo = match Repository::open(Path::new(&project.local_path)) {
            Ok(r) => r,
            Err(e) => {
                report.error = Some(e.to_string());
                return report;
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

        // Determine reference tip (prefer main/master/develop, fallback to HEAD)
        let base_oid = ["main", "master", "develop"]
            .iter()
            .find_map(|name| {
                repo.find_branch(name, BranchType::Local)
                    .ok()
                    .and_then(|b| b.get().target())
            })
            .or_else(|| repo.head().ok().and_then(|h| h.target()));

        let repo_cfg = repo.config().ok();
        if let Ok(branches) = repo.branches(Some(BranchType::Local)) {
            for item in branches.flatten() {
                let (branch, _) = item;
                let is_head = branch.is_head();
                let Ok(Some(name)) = branch.name() else {
                    continue;
                };
                let branch_name = name.to_string();

                if let Some(ref cfg) = repo_cfg {
                    let remote_key = format!("branch.{branch_name}.remote");
                    if cfg.get_string(&remote_key).is_ok() && branch.upstream().is_err() {
                        report.gone_upstream_branches.push(branch_name.clone());
                    }
                }

                if is_head || PROTECTED_BRANCHES.contains(&branch_name.as_str()) {
                    continue;
                }

                if let (Some(base), Some(tip)) = (base_oid, branch.get().target()) {
                    if tip == base || repo.graph_descendant_of(base, tip).unwrap_or(false) {
                        report.merged_stale_branches.push(branch_name);
                    }
                }
            }
        }

        report.merged_stale_branches.sort();
        report.gone_upstream_branches.sort();
        report
    }

    /// Count modified/untracked files inside a repository or worktree directory.
    pub fn count_dirty_files(repo_path: &Path) -> usize {
        let Ok(repo) = Repository::open(repo_path) else {
            return 0;
        };
        let mut opts = StatusOptions::new();
        opts.include_untracked(true)
            .recurse_untracked_dirs(false)
            .include_ignored(false);
        repo.statuses(Some(&mut opts)).map(|s| s.len()).unwrap_or(0)
    }

    /// Collect daily commit counts over the last `days` calendar days (oldest to today).
    pub fn collect_repo_sparkline(repo_path: &Path, days: usize) -> Vec<usize> {
        let num_days = days.clamp(1, 60);
        let mut buckets = vec![0usize; num_days];
        let Ok(repo) = Repository::open(repo_path) else {
            return buckets;
        };
        let Ok(mut revwalk) = repo.revwalk() else {
            return buckets;
        };
        if revwalk.push_head().is_err() {
            return buckets;
        }
        let _ = revwalk.set_sorting(Sort::TIME);

        let end_date = chrono::Local::now().date_naive();
        let start_date = end_date - chrono::Duration::days((num_days - 1) as i64);
        let start_ts = start_date
            .and_hms_opt(0, 0, 0)
            .and_then(|dt| dt.and_local_timezone(chrono::Local).earliest())
            .map(|dt| dt.timestamp())
            .unwrap_or(0);

        const MAX_SPARKLINE_WALK: usize = 10_000;
        for oid in revwalk.take(MAX_SPARKLINE_WALK).flatten() {
            let Ok(commit) = repo.find_commit(oid) else {
                continue;
            };
            let secs = commit.time().seconds();
            if secs < start_ts {
                break;
            }
            if let Some(dt) = chrono::DateTime::from_timestamp(secs, 0) {
                let local_date = dt.with_timezone(&chrono::Local).date_naive();
                if local_date >= start_date && local_date <= end_date {
                    let offset = (local_date - start_date).num_days();
                    if let Ok(idx) = usize::try_from(offset) {
                        if idx < num_days {
                            buckets[idx] += 1;
                        }
                    }
                }
            }
        }

        buckets
    }

    /// Fast in-process linked-worktree discovery for dashboard cards.
    /// Reads `.git/worktrees/*` metadata directly without spawning `git` subprocesses.
    pub fn collect_linked_worktrees(repo_path: &Path) -> Vec<WorktreeInfo> {
        let worktrees_dir = repo_path.join(".git").join("worktrees");
        let Ok(entries) = std::fs::read_dir(&worktrees_dir) else {
            return Vec::new();
        };

        let mut list = Vec::new();
        for entry in entries.flatten() {
            let meta_dir = entry.path();
            if !meta_dir.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(gitdir_raw) = std::fs::read_to_string(meta_dir.join("gitdir")) else {
                continue;
            };
            let trimmed_gitdir = gitdir_raw.trim();
            if trimmed_gitdir.is_empty() {
                continue;
            }
            let dot_git_path = {
                let p = std::path::PathBuf::from(trimmed_gitdir);
                if p.is_absolute() {
                    p
                } else {
                    meta_dir.join(p)
                }
            };
            let Some(wt_root) = dot_git_path.parent() else {
                continue;
            };
            let resolved_root = wt_root
                .canonicalize()
                .unwrap_or_else(|_| wt_root.to_path_buf());
            let is_prunable = !resolved_root.exists();
            let is_locked = meta_dir.join("locked").exists();

            let mut branch = None;
            let mut head_short_id = None;
            if let Ok(head_raw) = std::fs::read_to_string(meta_dir.join("HEAD")) {
                let head = head_raw.trim();
                if let Some(ref_name) = head.strip_prefix("ref: refs/heads/") {
                    branch = Some(ref_name.to_string());
                } else if let Some(ref_name) = head.strip_prefix("ref: ") {
                    branch = Some(ref_name.to_string());
                } else if head.len() >= 7 {
                    head_short_id = Some(head.chars().take(7).collect());
                }
            }

            let dirty_files = if is_prunable {
                0
            } else {
                Self::count_dirty_files(&resolved_root)
            };

            list.push(WorktreeInfo {
                name,
                path: resolved_root.to_string_lossy().to_string(),
                branch,
                head_short_id,
                is_main: false,
                is_locked,
                is_prunable,
                dirty_files,
            });
        }

        list.sort_by(|a, b| a.name.cmp(&b.name));
        list
    }

    /// Read one unmerged index entry and the working-tree text that contains its conflict markers.
    pub fn get_conflict_file(repo_path: &Path, file_path: &str) -> Result<ConflictFile, String> {
        let repo = Repository::open(repo_path).map_err(|err| err.to_string())?;
        let index = repo.index().map_err(|err| err.to_string())?;
        let conflicts = index.conflicts().map_err(|err| err.to_string())?;
        let mut matched = None;
        for item in conflicts {
            let item = item.map_err(|err| err.to_string())?;
            let path = item
                .our
                .as_ref()
                .or(item.their.as_ref())
                .or(item.ancestor.as_ref())
                .map(|entry| String::from_utf8_lossy(&entry.path).replace('\\', "/"))
                .unwrap_or_default();
            if path == file_path {
                matched = Some((
                    item.ancestor.is_some(),
                    item.our.as_ref().map(|entry| entry.id),
                    item.their.as_ref().map(|entry| entry.id),
                ));
                break;
            }
        }
        let (has_ancestor, our_id, their_id) =
            matched.ok_or_else(|| format!("No conflict found for {file_path}"))?;

        let is_replay = matches!(
            repo.state(),
            RepositoryState::Rebase
                | RepositoryState::RebaseInteractive
                | RepositoryState::RebaseMerge
                | RepositoryState::CherryPick
                | RepositoryState::CherryPickSequence
                | RepositoryState::Revert
                | RepositoryState::RevertSequence
        );

        let our_bytes = blob_bytes(&repo, our_id)?;
        let their_bytes = blob_bytes(&repo, their_id)?;
        let disk_path = repo_path.join(file_path);
        let working_bytes = if disk_path.is_file() {
            let bytes = std::fs::read(&disk_path).map_err(|err| err.to_string())?;
            if bytes.len() > MAX_CONFLICT_BYTES {
                return Err("Conflict file is too large to edit here".to_string());
            }
            Some(bytes)
        } else {
            None
        };
        let not_text =
            |bytes: &[u8]| bytes_look_binary(bytes) || std::str::from_utf8(bytes).is_err();
        let is_binary = our_bytes.as_deref().is_some_and(not_text)
            || their_bytes.as_deref().is_some_and(not_text)
            || working_bytes.as_deref().is_some_and(not_text);

        let conflict_kind = if is_binary {
            ConflictKind::Binary
        } else if our_id.is_some() && their_id.is_none() {
            ConflictKind::DeletedByThem
        } else if our_id.is_none() && their_id.is_some() {
            ConflictKind::DeletedByUs
        } else if our_id.is_some() && their_id.is_some() && !has_ancestor {
            ConflictKind::BothAdded
        } else {
            ConflictKind::Content
        };

        // Saving lossily decoded text would corrupt other encodings, so those count as binary.
        let working = match working_bytes {
            Some(bytes) if !is_binary => String::from_utf8(bytes).unwrap_or_default(),
            _ => String::new(),
        };

        Ok(ConflictFile {
            file_path: file_path.to_string(),
            working,
            is_replay,
            current_on_top: !is_replay,
            conflict_kind,
            is_binary,
        })
    }

    /// Bytes of the only side that still has a blob, used to keep a delete/modify conflict.
    pub fn conflict_survivor_bytes(repo_path: &Path, file_path: &str) -> Result<Vec<u8>, String> {
        let repo = Repository::open(repo_path).map_err(|err| err.to_string())?;
        let index = repo.index().map_err(|err| err.to_string())?;
        let conflicts = index.conflicts().map_err(|err| err.to_string())?;
        for item in conflicts {
            let item = item.map_err(|err| err.to_string())?;
            let path = item
                .our
                .as_ref()
                .or(item.their.as_ref())
                .or(item.ancestor.as_ref())
                .map(|entry| String::from_utf8_lossy(&entry.path).replace('\\', "/"))
                .unwrap_or_default();
            if path != file_path {
                continue;
            }
            let entry_id = match (&item.our, &item.their) {
                (Some(entry), None) | (None, Some(entry)) => entry.id,
                _ => return Err("Both sides still have content".to_string()),
            };
            let blob = repo.find_blob(entry_id).map_err(|err| err.to_string())?;
            return Ok(blob.content().to_vec());
        }
        Err(format!("No conflict found for {file_path}"))
    }

    /// Replace `target` through a sibling temp file so a crash never leaves half a file,
    /// keeping the original permissions such as the executable bit.
    pub(crate) fn write_file_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
        let parent = target
            .parent()
            .ok_or_else(|| "File has no parent directory".to_string())?;
        let file_name = target
            .file_name()
            .ok_or_else(|| "File has no name".to_string())?;
        let tmp = parent.join(format!(".{}.gittree-tmp", file_name.to_string_lossy()));
        std::fs::write(&tmp, bytes).map_err(|err| err.to_string())?;
        if let Ok(metadata) = std::fs::metadata(target) {
            if let Err(err) = std::fs::set_permissions(&tmp, metadata.permissions()) {
                let _ = std::fs::remove_file(&tmp);
                return Err(err.to_string());
            }
        }
        if let Err(err) = std::fs::rename(&tmp, target) {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.to_string());
        }
        Ok(())
    }
}

const MAX_CONFLICT_BYTES: usize = 2_000_000;

fn gitmodules_paths(repo_path: &Path) -> Vec<String> {
    let file = repo_path.join(".gitmodules");
    if !file.is_file() {
        return Vec::new();
    }
    let Ok(config) = git2::Config::open(&file) else {
        return Vec::new();
    };
    let Ok(mut entries) = config.entries(Some(r"submodule\..*\.path")) else {
        return Vec::new();
    };
    let mut paths = Vec::new();
    while let Some(Ok(entry)) = entries.next() {
        if let Some(value) = entry.value() {
            paths.push(value.replace('\\', "/"));
        }
    }
    paths
}

fn bytes_look_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8000).any(|byte| *byte == 0)
}

fn blob_bytes(repo: &Repository, id: Option<Oid>) -> Result<Option<Vec<u8>>, String> {
    let Some(id) = id else {
        return Ok(None);
    };
    let blob = repo.find_blob(id).map_err(|err| err.to_string())?;
    Ok(Some(blob.content().to_vec()))
}

#[derive(Default)]
pub struct RepoActivityStats {
    pub project_id: String,
    pub project_name: String,
    pub local_path: String,
    pub branch: Option<String>,
    pub count_365d: usize,
    pub count_30d: usize,
    pub count_7d: usize,
    pub last_timestamp: Option<i64>,
    pub uncommitted_files: usize,
    pub unpushed_commits: usize,
    pub daily_counts: HashMap<String, usize>,
    pub hourly_histogram: [usize; 24],
    pub weekday_histogram: [usize; 7],
    pub author_counts: HashMap<(String, String), usize>,
    pub recent_commits: Vec<ProjectCommitEvent>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_git_reader_status_and_branches() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("git init");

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
        let commit_oid = repo
            .commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
            .expect("commit");

        // Test untracked diff shows actual content!
        std::fs::write(temp.path().join("new_file.txt"), b"hello world\nline2\n").expect("write");
        let untracked_diff =
            GitReader::get_file_diff(temp.path(), "new_file.txt", false, false).expect("diff");
        assert_eq!(untracked_diff.added_lines, 2);
        assert!(!untracked_diff.hunks.is_empty());

        // Test commit files & diff
        let commit_files =
            GitReader::get_commit_files(temp.path(), &commit_oid.to_string()).expect("files");
        assert_eq!(commit_files.len(), 1);
        assert_eq!(commit_files[0].path, "README.md");

        let commit_diff = GitReader::get_commit_file_diff(
            temp.path(),
            &commit_oid.to_string(),
            "README.md",
            false,
        )
        .expect("commit diff");
        assert_eq!(commit_diff.added_lines, 1);

        let commit_obj = repo.find_object(commit_oid, None).expect("find commit obj");
        repo.tag_lightweight("v0.1.0", &commit_obj, false)
            .expect("create lightweight tag");

        std::fs::write(
            temp.path().join("Cargo.toml"),
            "[package]\nname = \"demo\"\n",
        )
        .expect("write Cargo.toml");

        let status = GitReader::get_repo_status(temp.path()).expect("get status");
        assert!(status.is_repo);
        assert_eq!(status.uncommitted_files, 2);
        assert_eq!(status.untracked_files, 2);
        assert_eq!(status.staged_files, 0);
        assert_eq!(status.conflicted_files, 0);
        assert!(status
            .changed_preview_paths
            .contains(&"new_file.txt".to_string()));
        assert!(status.repo_state.is_none());
        assert!(status.local_branch_count >= 1);
        assert_eq!(status.stash_count, 0);
        assert_eq!(status.latest_tag.as_deref(), Some("v0.1.0"));
        assert_eq!(status.tech_stack, vec!["Rust".to_string()]);
        assert_eq!(
            status.last_commit_summary.as_deref(),
            Some("Initial commit")
        );
        assert_eq!(status.last_commit_author.as_deref(), Some("Test User"));
        assert_eq!(
            status.last_commit_short_id.as_deref(),
            Some(&commit_oid.to_string()[..7])
        );

        let branches = GitReader::get_branches(temp.path()).expect("get branches");
        assert!(!branches.is_empty());
        assert!(branches[0].is_current);
    }

    #[test]
    fn test_get_remotes_orders_origin_first() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        repo.remote("upstream", "https://example.com/upstream.git")
            .expect("upstream remote");
        repo.remote("origin", "https://example.com/origin.git")
            .expect("origin remote");
        repo.remote("backup", "https://example.com/backup.git")
            .expect("backup remote");

        let remotes = GitReader::get_remotes(temp.path()).expect("get_remotes");
        let names: Vec<&str> = remotes.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, vec!["origin", "backup", "upstream"]);
        assert_eq!(remotes[0].url, "https://example.com/origin.git");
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

        let project = Project {
            id: "demo-id".to_string(),
            name: "demo".to_string(),
            local_path: temp.path().to_string_lossy().to_string(),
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
        };
        let report = GitReader::inspect_repo_hygiene(&project, "Global User", "global@home.test");

        assert!(report.error.is_none());
        assert_eq!(report.local_user_name.as_deref(), Some("Local Override"));
        assert_eq!(report.local_user_email.as_deref(), Some("local@work.test"));
        assert!(report.identity_mismatch);
        assert!(report.git_dir_size_bytes > 0);
        assert!(report
            .merged_stale_branches
            .contains(&"feature/done".to_string()));

        let sparkline = GitReader::collect_repo_sparkline(temp.path(), 14);
        assert_eq!(sparkline.len(), 14);
        assert_eq!(sparkline[13], 1);
    }

    #[test]
    fn test_collect_linked_worktrees_fast() {
        let temp = tempfile::tempdir().expect("tempdir");
        let main_dir = temp.path().join("main-repo");
        let wt_dir = temp.path().join("feat-wt");
        std::fs::create_dir_all(&main_dir).expect("create main");

        let repo = Repository::init(&main_dir).expect("init repo");
        std::fs::write(main_dir.join("README.md"), "# Main\n").expect("write readme");
        let sig = git2::Signature::now("Tester", "tester@example.com").expect("sig");
        let mut index = repo.index().expect("index");
        index
            .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
            .expect("add");
        let tree_id = index.write_tree().expect("write tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("initial commit");

        // Regular repo without worktrees returns empty quickly
        assert!(GitReader::collect_linked_worktrees(&main_dir).is_empty());

        let wt_output = std::process::Command::new("git")
            .args([
                "worktree",
                "add",
                "-b",
                "feat/card",
                wt_dir.to_str().expect("path"),
            ])
            .current_dir(&main_dir)
            .output()
            .expect("git worktree add");
        assert!(
            wt_output.status.success(),
            "git worktree add failed: {}",
            String::from_utf8_lossy(&wt_output.stderr)
        );
        std::fs::write(wt_dir.join("dirty.txt"), "wip\n").expect("write dirty file");

        let found = GitReader::collect_linked_worktrees(&main_dir);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].branch.as_deref(), Some("feat/card"));
        assert!(!found[0].is_main);
        assert!(!found[0].is_prunable);
        assert_eq!(found[0].dirty_files, 1);
    }

    #[test]
    fn test_binary_diff_is_marked_instead_of_print_error() {
        let temp = tempdir().expect("tempdir");
        Repository::init(temp.path()).expect("git init");
        std::fs::write(temp.path().join("image.bin"), b"\0PNG\0binary").expect("write");

        let diff = GitReader::get_file_diff(temp.path(), "image.bin", false, false)
            .expect("binary diff should not surface GIT_EUSER");
        assert!(diff.is_binary);
        assert!(diff.hunks.is_empty());
        assert!(diff.image_diff.is_none());
    }

    #[test]
    fn image_diff_uses_commit_index_and_worktree_versions() {
        use crate::models::ImageDiffSide;
        use base64::{engine::general_purpose::STANDARD, Engine};

        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("git init");
        let path = "icon [1].PNG";
        let file = temp.path().join(path);
        let original = include_bytes!("../../icons/32x32.png");
        let staged = include_bytes!("../../icons/64x64.png");
        let working = include_bytes!("../../icons/128x128.png");
        let preview = |bytes: &[u8]| ImageDiffSide::Ready {
            src: format!("data:image/png;base64,{}", STANDARD.encode(bytes)),
        };

        std::fs::write(&file, original).expect("write original");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new(path)).expect("stage original");
        index.write().expect("write index");
        let tree = repo
            .find_tree(index.write_tree().expect("tree id"))
            .expect("tree");
        let sig = git2::Signature::now("Tester", "tester@example.com").expect("signature");
        let root = repo
            .commit(Some("HEAD"), &sig, &sig, "Add image", &tree, &[])
            .expect("commit");

        std::fs::write(&file, staged).expect("write staged");
        index.add_path(Path::new(path)).expect("stage update");
        index.write().expect("write index");
        std::fs::write(&file, working).expect("write working");

        let committed =
            GitReader::get_commit_file_diff(temp.path(), &root.to_string(), path, false)
                .expect("commit diff")
                .image_diff
                .expect("commit preview");
        assert_eq!(committed.before, None);
        assert_eq!(committed.after, Some(preview(original)));

        let index_diff = GitReader::get_file_diff(temp.path(), path, true, false)
            .expect("staged diff")
            .image_diff
            .expect("staged preview");
        assert_eq!(index_diff.before, Some(preview(original)));
        assert_eq!(index_diff.after, Some(preview(staged)));

        let working_diff = GitReader::get_file_diff(temp.path(), path, false, false)
            .expect("worktree diff")
            .image_diff
            .expect("worktree preview");
        assert_eq!(working_diff.before, Some(preview(staged)));
        assert_eq!(working_diff.after, Some(preview(working)));

        std::fs::remove_file(&file).expect("delete image");
        let deleted = GitReader::get_file_diff(temp.path(), path, false, false)
            .expect("deleted diff")
            .image_diff
            .expect("deleted preview");
        assert_eq!(deleted.before, Some(preview(staged)));
        assert_eq!(deleted.after, None);
    }

    #[test]
    fn untracked_svg_has_both_preview_and_text_diff() {
        use crate::models::ImageDiffSide;

        let temp = tempdir().expect("tempdir");
        Repository::init(temp.path()).expect("git init");
        std::fs::write(
            temp.path().join("drawing.svg"),
            "<svg xmlns=\"http://www.w3.org/2000/svg\"/>\n",
        )
        .expect("write SVG");

        let diff =
            GitReader::get_file_diff(temp.path(), "drawing.svg", false, false).expect("diff");
        assert!(!diff.is_binary);
        assert_eq!(diff.added_lines, 1);
        let image = diff.image_diff.expect("SVG preview");
        assert_eq!(image.before, None);
        assert!(
            matches!(image.after, Some(ImageDiffSide::Ready { src }) if src.starts_with("data:image/svg+xml;base64,"))
        );
    }

    #[test]
    fn test_oversized_diff_stops_without_print_error() {
        let temp = tempdir().expect("tempdir");
        Repository::init(temp.path()).expect("git init");
        let mut body = String::new();
        for i in 0..250 {
            body.push_str(&format!("line {i}\n"));
        }
        std::fs::write(temp.path().join("big.txt"), body).expect("write");

        let diff = GitReader::get_file_diff_with_limit(temp.path(), "big.txt", false, false, 50)
            .expect("truncated diff should not surface GIT_EUSER");
        assert!(diff.is_truncated);
        assert!(!diff.is_binary);
        let stored: usize = diff.hunks.iter().map(|hunk| hunk.lines.len()).sum();
        assert_eq!(diff.total_lines, 100);
        assert!(stored <= diff.total_lines);
        assert!(!diff.hunks.is_empty());
    }

    fn init_identity(repo: &Repository) {
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
    }

    fn head_branch(path: &Path) -> String {
        crate::git::GitCli::run_git(
            path,
            &["rev-parse", "--abbrev-ref", "HEAD"],
            std::time::Duration::from_secs(5),
        )
        .stdout
        .trim()
        .to_string()
    }

    #[test]
    fn test_merge_conflict_kind_and_resolution_rejects_markers() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        init_identity(&repo);
        std::fs::write(temp.path().join("notes.txt"), "base\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "notes.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "base", false).success);
        let main = head_branch(temp.path());

        assert!(crate::git::GitCli::checkout(temp.path(), "feature", true).success);
        std::fs::write(temp.path().join("notes.txt"), "feature\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "notes.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "feature", false).success);
        assert!(crate::git::GitCli::checkout(temp.path(), &main, false).success);
        std::fs::write(temp.path().join("notes.txt"), "main\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "notes.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "main", false).success);

        let merged = crate::git::GitCli::merge_branch(temp.path(), "feature", false);
        assert!(!merged.success, "expected a merge conflict");

        let conflict = GitReader::get_conflict_file(temp.path(), "notes.txt").expect("conflict");
        assert_eq!(conflict.conflict_kind, ConflictKind::Content);
        assert!(conflict.current_on_top);
        assert!(!conflict.is_replay);
        assert!(conflict.working.contains("<<<<<<<"));
        assert!(conflict.working.contains("main"));
        assert!(conflict.working.contains("feature"));

        let rejected = crate::commands::save_conflict_resolution_sync(
            temp.path(),
            "notes.txt",
            &conflict.working,
            true,
        );
        assert!(rejected.is_err());

        crate::commands::save_conflict_resolution_sync(
            temp.path(),
            "notes.txt",
            "resolved\n",
            true,
        )
        .expect("save");
        let files = GitReader::get_status_files(temp.path()).expect("status");
        assert!(files
            .iter()
            .all(|file| file.status != FileStatusKind::Conflicted));
    }

    #[test]
    fn test_rebase_conflict_puts_replayed_changes_on_the_bottom() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        init_identity(&repo);
        std::fs::write(temp.path().join("conflict.txt"), "base\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "base", false).success);
        let main = head_branch(temp.path());
        assert!(crate::git::GitCli::checkout(temp.path(), "feature", true).success);
        std::fs::write(temp.path().join("conflict.txt"), "mine\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "mine", false).success);
        assert!(crate::git::GitCli::checkout(temp.path(), &main, false).success);
        std::fs::write(temp.path().join("conflict.txt"), "upstream\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "upstream", false).success);
        assert!(crate::git::GitCli::checkout(temp.path(), "feature", false).success);
        let rebase = crate::git::GitCli::run_git(
            temp.path(),
            &["rebase", &main],
            std::time::Duration::from_secs(10),
        );
        assert!(!rebase.success);
        let conflict = GitReader::get_conflict_file(temp.path(), "conflict.txt").expect("conflict");
        assert!(conflict.is_replay);
        assert!(!conflict.current_on_top);
        assert_eq!(conflict.conflict_kind, ConflictKind::Content);
    }

    #[test]
    fn test_delete_conflict_keep_restores_the_surviving_side() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        init_identity(&repo);
        std::fs::write(temp.path().join("keep.txt"), "base\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "keep.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "base", false).success);
        let main = head_branch(temp.path());
        assert!(crate::git::GitCli::checkout(temp.path(), "feature", true).success);
        std::fs::remove_file(temp.path().join("keep.txt")).expect("remove");
        assert!(crate::git::GitCli::stage_file(temp.path(), "keep.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "delete", false).success);
        assert!(crate::git::GitCli::checkout(temp.path(), &main, false).success);
        std::fs::write(temp.path().join("keep.txt"), "main edit\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "keep.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "edit", false).success);
        let merged = crate::git::GitCli::merge_branch(temp.path(), "feature", false);
        assert!(!merged.success);
        let conflict = GitReader::get_conflict_file(temp.path(), "keep.txt").expect("conflict");
        assert_eq!(conflict.conflict_kind, ConflictKind::DeletedByThem);
        crate::commands::resolve_delete_conflict_sync(temp.path(), "keep.txt", true).expect("keep");
        assert_eq!(
            std::fs::read_to_string(temp.path().join("keep.txt")).expect("read"),
            "main edit\n"
        );
    }

    #[test]
    fn test_save_conflict_resolution_refuses_files_without_a_conflict() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        init_identity(&repo);
        std::fs::write(temp.path().join("plain.txt"), "original\n").expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "plain.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "base", false).success);

        let result =
            crate::commands::save_conflict_resolution_sync(temp.path(), "plain.txt", "x\n", false);

        assert!(result.is_err());
        assert_eq!(
            std::fs::read_to_string(temp.path().join("plain.txt")).expect("read"),
            "original\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn test_write_file_atomic_keeps_the_executable_bit() {
        use std::os::unix::fs::PermissionsExt;
        let temp = tempdir().expect("tempdir");
        let script = temp.path().join("run.sh");
        std::fs::write(&script, "old\n").expect("write");
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).expect("chmod");

        GitReader::write_file_atomic(&script, b"new\n").expect("atomic write");

        let mode = std::fs::metadata(&script)
            .expect("metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o755);
        assert_eq!(std::fs::read_to_string(&script).expect("read"), "new\n");
    }

    #[test]
    fn test_non_utf8_conflict_is_not_offered_as_editable_text() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        init_identity(&repo);
        let gbk_base: &[u8] = &[0xc4, 0xe3, 0xba, 0xc3, b'\n'];
        std::fs::write(temp.path().join("gbk.txt"), gbk_base).expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "gbk.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "base", false).success);
        let main = head_branch(temp.path());
        assert!(crate::git::GitCli::checkout(temp.path(), "feature", true).success);
        std::fs::write(temp.path().join("gbk.txt"), [0xca, 0xc0, b'\n']).expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "gbk.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "feature", false).success);
        assert!(crate::git::GitCli::checkout(temp.path(), &main, false).success);
        std::fs::write(temp.path().join("gbk.txt"), [0xbd, 0xe7, b'\n']).expect("write");
        assert!(crate::git::GitCli::stage_file(temp.path(), "gbk.txt").success);
        assert!(crate::git::GitCli::commit(temp.path(), "main", false).success);
        assert!(!crate::git::GitCli::merge_branch(temp.path(), "feature", false).success);

        let conflict = GitReader::get_conflict_file(temp.path(), "gbk.txt").expect("conflict");

        assert_eq!(conflict.conflict_kind, ConflictKind::Binary);
        assert!(conflict.working.is_empty());
    }
}
