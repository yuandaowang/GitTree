use crate::git::reader::{collect_tree_file_diff, map_delta_status, DEFAULT_MAX_DIFF_LINES};
use crate::models::{
    AuthorShareStat, BranchDivergenceInfo, CodeAgeBucket, CommitFileChange, CommitInfo, DiffFile,
    DirectoryOwnershipStat, InsightFileNode, RepoCompareSummary, RepoInsightsSummary,
    TemporalCouplingEdge,
};
use git2::{BranchType, ObjectType, Oid, Repository, Sort, TreeWalkMode, TreeWalkResult};
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub struct GitInsights;

const DEFAULT_WINDOW_DAYS: u32 = 90;
const DEFAULT_MAX_COMMITS: usize = 1000;
const BULK_COMMIT_FILE_THRESHOLD: usize = 300;
const MAX_COCHANGE_FILES_PER_COMMIT: usize = 25;
const MAX_COMPARE_COMMITS: usize = 500;

#[derive(Default)]
struct FileAccum {
    touch_count: usize,
    last_modified_ts: i64,
    authors: HashMap<String, usize>,
}

fn top_directory(path: &str) -> String {
    match path.split_once('/') {
        Some((top, _)) if !top.is_empty() => top.to_string(),
        _ => "(root)".to_string(),
    }
}

fn short_sha(oid: Oid) -> String {
    let s = oid.to_string();
    if s.len() > 7 {
        s[..7].to_string()
    } else {
        s
    }
}

fn collect_diff_paths(repo: &Repository, base_oid: Oid, target_oid: Oid) -> HashSet<String> {
    let mut paths = HashSet::new();
    let Ok(base_tree) = repo.find_commit(base_oid).and_then(|c| c.tree()) else {
        return paths;
    };
    let Ok(target_tree) = repo.find_commit(target_oid).and_then(|c| c.tree()) else {
        return paths;
    };
    let Ok(diff) = repo.diff_tree_to_tree(Some(&base_tree), Some(&target_tree), None) else {
        return paths;
    };
    for delta in diff.deltas() {
        if let Some(p) = delta.new_file().path().or_else(|| delta.old_file().path()) {
            paths.insert(p.to_string_lossy().to_string());
        }
    }
    paths
}

impl GitInsights {
    /// Collect bounded repository insights (hotspot files, directory ownership/bus factor,
    /// code age distribution, and branch divergence radar) capped by `window_days` and `max_commits`.
    pub fn collect_repo_insights(
        repo_path: &Path,
        window_days: Option<u32>,
        max_commits: Option<usize>,
    ) -> Result<RepoInsightsSummary, String> {
        let days = window_days.unwrap_or(DEFAULT_WINDOW_DAYS).clamp(7, 365);
        let commit_cap = max_commits.unwrap_or(DEFAULT_MAX_COMMITS).clamp(50, 2000);

        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let now_ts = chrono::Utc::now().timestamp();
        let cutoff_ts = now_ts - i64::from(days) * 86_400;

        let Ok(head_ref) = repo.head() else {
            return Ok(RepoInsightsSummary {
                window_days: days,
                max_commits: commit_cap,
                analyzed_commits: 0,
                total_files: 0,
                total_bytes: 0,
                base_branch: None,
                files: Vec::new(),
                directory_ownership: Vec::new(),
                code_age_buckets: Vec::new(),
                branch_divergence: Vec::new(),
                coupling_pairs: Vec::new(),
            });
        };

        let head_tree = head_ref.peel_to_tree().map_err(|e| e.to_string())?;
        let odb = repo.odb().map_err(|e| e.to_string())?;

        // 1. Enumerate tracked files in HEAD tree using fast ODB header lookup (no blob decompression).
        let mut tracked_sizes: HashMap<String, u64> = HashMap::new();
        let mut total_bytes: u64 = 0;
        head_tree
            .walk(TreeWalkMode::PreOrder, |root, entry| {
                if entry.kind() == Some(ObjectType::Blob) {
                    if let Some(name) = entry.name() {
                        let full_path = if root.is_empty() {
                            name.to_string()
                        } else {
                            format!("{root}{name}")
                        };
                        let size = odb
                            .read_header(entry.id())
                            .map(|(len, _)| len as u64)
                            .unwrap_or(0);
                        total_bytes = total_bytes.saturating_add(size);
                        tracked_sizes.insert(full_path, size);
                    }
                }
                TreeWalkResult::Ok
            })
            .map_err(|e| e.to_string())?;

        // 2. Walk recent commits within time + commit-count caps using tree-OID diffs.
        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push_head().map_err(|e| e.to_string())?;
        let _ = revwalk.set_sorting(Sort::TIME);

        let mut file_accums: HashMap<String, FileAccum> = HashMap::new();
        let mut cochange_counts: HashMap<(String, String), usize> = HashMap::new();
        let mut analyzed_commits: usize = 0;

        for oid_res in revwalk {
            if analyzed_commits >= commit_cap {
                break;
            }
            let Ok(oid) = oid_res else { continue };
            let Ok(commit) = repo.find_commit(oid) else {
                continue;
            };
            let ts = commit.time().seconds();
            if ts < cutoff_ts {
                break;
            }
            analyzed_commits += 1;

            let Ok(commit_tree) = commit.tree() else {
                continue;
            };
            let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());
            let Ok(diff) = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&commit_tree), None)
            else {
                continue;
            };

            let delta_count = diff.deltas().len();
            let attribute_churn =
                delta_count <= BULK_COMMIT_FILE_THRESHOLD || analyzed_commits <= 3;
            let author_name = commit
                .author()
                .name()
                .unwrap_or("Unknown")
                .trim()
                .to_string();

            let mut commit_tracked_files: Vec<String> = Vec::new();
            for delta in diff.deltas() {
                let Some(path) = delta
                    .new_file()
                    .path()
                    .or_else(|| delta.old_file().path())
                    .map(|p| p.to_string_lossy().to_string())
                else {
                    continue;
                };
                if !tracked_sizes.contains_key(&path) {
                    continue;
                }
                commit_tracked_files.push(path.clone());
                let entry = file_accums.entry(path).or_default();
                if ts > entry.last_modified_ts {
                    entry.last_modified_ts = ts;
                }
                if attribute_churn {
                    entry.touch_count += 1;
                    *entry.authors.entry(author_name.clone()).or_insert(0) += 1;
                }
            }

            // Record unordered co-change pairs only for focused commits to avoid formatting-commit noise.
            commit_tracked_files.sort();
            commit_tracked_files.dedup();
            if commit_tracked_files.len() >= 2
                && commit_tracked_files.len() <= MAX_COCHANGE_FILES_PER_COMMIT
            {
                for i in 0..commit_tracked_files.len() {
                    for j in (i + 1)..commit_tracked_files.len() {
                        let key = (
                            commit_tracked_files[i].clone(),
                            commit_tracked_files[j].clone(),
                        );
                        *cochange_counts.entry(key).or_insert(0) += 1;
                    }
                }
            }
        }

        // 3. Build file nodes, directory ownership, and code age buckets.
        let mut dir_file_counts: HashMap<String, usize> = HashMap::new();
        let mut dir_author_touches: HashMap<String, HashMap<String, usize>> = HashMap::new();
        let mut dir_total_touches: HashMap<String, usize> = HashMap::new();

        let mut age_week = (0usize, 0u64);
        let mut age_month = (0usize, 0u64);
        let mut age_quarter = (0usize, 0u64);
        let mut age_older = (0usize, 0u64);

        let mut files: Vec<InsightFileNode> = Vec::with_capacity(tracked_sizes.len());
        for (path, size_bytes) in &tracked_sizes {
            let acc = file_accums.get(path);
            let touch_count = acc.map(|a| a.touch_count).unwrap_or(0);
            let last_modified_ts = acc.map(|a| a.last_modified_ts).unwrap_or(0);
            let author_count = acc.map(|a| a.authors.len()).unwrap_or(0);
            let primary_author = acc.and_then(|a| {
                a.authors
                    .iter()
                    .max_by(|(name_a, cnt_a), (name_b, cnt_b)| {
                        cnt_a.cmp(cnt_b).then_with(|| name_b.cmp(name_a))
                    })
                    .map(|(name, _)| name.clone())
            });

            let dir = top_directory(path);
            *dir_file_counts.entry(dir.clone()).or_insert(0) += 1;
            if let Some(a) = acc {
                if a.touch_count > 0 {
                    *dir_total_touches.entry(dir.clone()).or_insert(0) += a.touch_count;
                    let dir_authors = dir_author_touches.entry(dir).or_default();
                    for (auth, cnt) in &a.authors {
                        *dir_authors.entry(auth.clone()).or_insert(0) += *cnt;
                    }
                }
            }

            if last_modified_ts == 0 {
                age_older.0 += 1;
                age_older.1 = age_older.1.saturating_add(*size_bytes);
            } else {
                let age_secs = now_ts.saturating_sub(last_modified_ts);
                if age_secs <= 7 * 86_400 {
                    age_week.0 += 1;
                    age_week.1 = age_week.1.saturating_add(*size_bytes);
                } else if age_secs <= 30 * 86_400 {
                    age_month.0 += 1;
                    age_month.1 = age_month.1.saturating_add(*size_bytes);
                } else if age_secs <= 90 * 86_400 {
                    age_quarter.0 += 1;
                    age_quarter.1 = age_quarter.1.saturating_add(*size_bytes);
                } else {
                    age_older.0 += 1;
                    age_older.1 = age_older.1.saturating_add(*size_bytes);
                }
            }

            files.push(InsightFileNode {
                path: path.clone(),
                size_bytes: *size_bytes,
                touch_count,
                last_modified_ts,
                primary_author,
                author_count,
            });
        }

        files.sort_by(|a, b| {
            b.touch_count
                .cmp(&a.touch_count)
                .then_with(|| b.size_bytes.cmp(&a.size_bytes))
                .then_with(|| a.path.cmp(&b.path))
        });

        let mut directory_ownership: Vec<DirectoryOwnershipStat> = dir_file_counts
            .into_iter()
            .map(|(directory, file_count)| {
                let total_touches = dir_total_touches.get(&directory).copied().unwrap_or(0);
                let mut authors_vec: Vec<(String, usize)> = dir_author_touches
                    .remove(&directory)
                    .unwrap_or_default()
                    .into_iter()
                    .collect();
                authors_vec.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

                let top_authors: Vec<AuthorShareStat> = authors_vec
                    .iter()
                    .take(5)
                    .map(|(name, touches)| {
                        let share_pct = if total_touches > 0 {
                            ((*touches as f64 / total_touches as f64) * 100.0).round() as u32
                        } else {
                            0
                        };
                        AuthorShareStat {
                            name: name.clone(),
                            touches: *touches,
                            share_pct,
                        }
                    })
                    .collect();

                // Bus factor: minimum authors whose combined touches reach 80% of activity.
                let mut bus_factor = 0usize;
                if total_touches > 0 {
                    let threshold = ((total_touches as f64) * 0.8).ceil() as usize;
                    let mut cumulative = 0usize;
                    for (_, cnt) in &authors_vec {
                        cumulative += *cnt;
                        bus_factor += 1;
                        if cumulative >= threshold {
                            break;
                        }
                    }
                }
                let is_single_owner_risk = bus_factor <= 1 && total_touches >= 3;

                DirectoryOwnershipStat {
                    directory,
                    file_count,
                    total_touches,
                    bus_factor,
                    is_single_owner_risk,
                    top_authors,
                }
            })
            .collect();

        directory_ownership.sort_by(|a, b| {
            b.total_touches
                .cmp(&a.total_touches)
                .then_with(|| b.file_count.cmp(&a.file_count))
                .then_with(|| a.directory.cmp(&b.directory))
        });

        let code_age_buckets = vec![
            CodeAgeBucket {
                key: "week".to_string(),
                file_count: age_week.0,
                total_bytes: age_week.1,
            },
            CodeAgeBucket {
                key: "month".to_string(),
                file_count: age_month.0,
                total_bytes: age_month.1,
            },
            CodeAgeBucket {
                key: "quarter".to_string(),
                file_count: age_quarter.0,
                total_bytes: age_quarter.1,
            },
            CodeAgeBucket {
                key: "older".to_string(),
                file_count: age_older.0,
                total_bytes: age_older.1,
            },
        ];

        // 4. Branch divergence radar against base branch.
        let head_branch_name = if head_ref.is_branch() {
            head_ref.shorthand().map(|s| s.to_string())
        } else {
            None
        };
        let base_branch_name = ["main", "master", "develop"]
            .iter()
            .find(|name| repo.find_branch(name, BranchType::Local).is_ok())
            .map(|s| (*s).to_string())
            .or_else(|| head_branch_name.clone());

        let base_oid = base_branch_name
            .as_deref()
            .and_then(|name| repo.find_branch(name, BranchType::Local).ok())
            .and_then(|b| b.get().target())
            .or_else(|| head_ref.target());

        let mut base_changed_cache: HashMap<Oid, HashSet<String>> = HashMap::new();
        let mut branch_divergence = Vec::new();

        if let (Some(base_id), Ok(branches)) = (base_oid, repo.branches(Some(BranchType::Local))) {
            for item in branches.flatten() {
                let (branch, _) = item;
                let Ok(Some(name_str)) = branch.name() else {
                    continue;
                };
                let name = name_str.to_string();
                let is_current = branch.is_head();
                let is_base = base_branch_name.as_deref() == Some(name.as_str());
                let Ok(commit) = branch.get().peel_to_commit() else {
                    continue;
                };
                let tip_oid = commit.id();
                let (ahead, behind) = if tip_oid == base_id {
                    (0, 0)
                } else {
                    repo.graph_ahead_behind(tip_oid, base_id).unwrap_or((0, 0))
                };
                let is_merged = !is_base
                    && (tip_oid == base_id
                        || repo.graph_descendant_of(base_id, tip_oid).unwrap_or(false));

                let overlap_files_count = if !is_base && !is_merged && ahead > 0 && behind > 0 {
                    if let Ok(mb_oid) = repo.merge_base(base_id, tip_oid) {
                        let base_paths = base_changed_cache
                            .entry(mb_oid)
                            .or_insert_with(|| collect_diff_paths(&repo, mb_oid, base_id));
                        let branch_paths = collect_diff_paths(&repo, mb_oid, tip_oid);
                        branch_paths.intersection(base_paths).count()
                    } else {
                        0
                    }
                } else {
                    0
                };

                branch_divergence.push(BranchDivergenceInfo {
                    name,
                    is_current,
                    is_base,
                    ahead,
                    behind,
                    last_commit_ts: commit.time().seconds(),
                    last_commit_summary: commit.summary().unwrap_or("").to_string(),
                    is_merged,
                    overlap_files_count,
                });
            }
        }

        branch_divergence.sort_by(|a, b| {
            b.is_base
                .cmp(&a.is_base)
                .then_with(|| b.is_current.cmp(&a.is_current))
                .then_with(|| b.last_commit_ts.cmp(&a.last_commit_ts))
        });

        let mut coupling_pairs: Vec<TemporalCouplingEdge> = cochange_counts
            .into_iter()
            .filter(|(_, count)| *count >= 2)
            .map(|((file_a, file_b), co_changes)| {
                let touches_a = file_accums
                    .get(&file_a)
                    .map(|a| a.touch_count)
                    .unwrap_or(co_changes)
                    .max(co_changes);
                let touches_b = file_accums
                    .get(&file_b)
                    .map(|a| a.touch_count)
                    .unwrap_or(co_changes)
                    .max(co_changes);
                let union = (touches_a + touches_b).saturating_sub(co_changes).max(1);
                let coupling_pct = ((co_changes as f64 / union as f64) * 100.0).round() as u32;
                TemporalCouplingEdge {
                    file_a,
                    file_b,
                    co_changes,
                    touches_a,
                    touches_b,
                    coupling_pct: coupling_pct.min(100),
                }
            })
            .collect();

        coupling_pairs.sort_by(|a, b| {
            b.co_changes
                .cmp(&a.co_changes)
                .then_with(|| b.coupling_pct.cmp(&a.coupling_pct))
                .then_with(|| a.file_a.cmp(&b.file_a))
        });
        coupling_pairs.truncate(30);

        Ok(RepoInsightsSummary {
            window_days: days,
            max_commits: commit_cap,
            analyzed_commits,
            total_files: tracked_sizes.len(),
            total_bytes,
            base_branch: base_branch_name,
            files,
            directory_ownership,
            code_age_buckets,
            branch_divergence,
            coupling_pairs,
        })
    }

    /// Compare two arbitrary Git references (`base_ref..head_ref`), returning commits and file diff summary.
    pub fn compare_refs(
        repo_path: &Path,
        base_ref: &str,
        head_ref: &str,
    ) -> Result<RepoCompareSummary, String> {
        let base_trim = base_ref.trim();
        let head_trim = head_ref.trim();
        if base_trim.is_empty() || head_trim.is_empty() {
            return Err("Base and head references cannot be empty".to_string());
        }

        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let base_commit = repo
            .revparse_single(base_trim)
            .map_err(|e| format!("Invalid base ref '{base_trim}': {e}"))?
            .peel_to_commit()
            .map_err(|e| format!("Cannot resolve '{base_trim}' to commit: {e}"))?;
        let head_commit = repo
            .revparse_single(head_trim)
            .map_err(|e| format!("Invalid head ref '{head_trim}': {e}"))?
            .peel_to_commit()
            .map_err(|e| format!("Cannot resolve '{head_trim}' to commit: {e}"))?;

        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push(head_commit.id()).map_err(|e| e.to_string())?;
        let _ = revwalk.hide(base_commit.id());
        let _ = revwalk.set_sorting(Sort::TIME);

        let mut commits = Vec::new();
        let mut commits_truncated = false;
        for oid_res in revwalk {
            if commits.len() >= MAX_COMPARE_COMMITS {
                commits_truncated = true;
                break;
            }
            let Ok(oid) = oid_res else { continue };
            let Ok(c) = repo.find_commit(oid) else {
                continue;
            };
            let id_str = oid.to_string();
            let short_id = short_sha(oid);
            commits.push(CommitInfo {
                id: id_str,
                short_id,
                author_name: c.author().name().unwrap_or("Unknown").to_string(),
                author_email: c.author().email().unwrap_or("").to_string(),
                timestamp: c.time().seconds(),
                summary: c.summary().unwrap_or("").to_string(),
                message: c.message().unwrap_or("").to_string(),
                parent_ids: c.parent_ids().map(|p| p.to_string()).collect(),
                file_path_at_commit: None,
            });
        }

        let base_tree = base_commit.tree().map_err(|e| e.to_string())?;
        let head_tree = head_commit.tree().map_err(|e| e.to_string())?;
        let mut diff = repo
            .diff_tree_to_tree(Some(&base_tree), Some(&head_tree), None)
            .map_err(|e| e.to_string())?;
        let mut find_opts = git2::DiffFindOptions::new();
        find_opts.renames(true);
        let _ = diff.find_similar(Some(&mut find_opts));

        let files: Vec<CommitFileChange> = diff
            .deltas()
            .map(|delta| {
                let path = delta
                    .new_file()
                    .path()
                    .or_else(|| delta.old_file().path())
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default();
                let old_path = delta
                    .old_file()
                    .path()
                    .map(|p| p.to_string_lossy().to_string())
                    .filter(|op| op != &path);
                CommitFileChange {
                    path,
                    old_path,
                    status: map_delta_status(delta.status()),
                }
            })
            .collect();

        let stats = diff.stats().map_err(|e| e.to_string())?;

        Ok(RepoCompareSummary {
            base_ref: base_trim.to_string(),
            head_ref: head_trim.to_string(),
            base_short_id: short_sha(base_commit.id()),
            head_short_id: short_sha(head_commit.id()),
            commits,
            commits_truncated,
            files,
            added_lines: stats.insertions(),
            deleted_lines: stats.deletions(),
        })
    }

    /// Compute the file-level unified diff between two arbitrary references (`base_ref..head_ref`).
    pub fn get_compare_file_diff(
        repo_path: &Path,
        base_ref: &str,
        head_ref: &str,
        file_path: &str,
        allow_large: bool,
        max_diff_lines: usize,
    ) -> Result<DiffFile, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let base_tree = repo
            .revparse_single(base_ref.trim())
            .map_err(|e| e.to_string())?
            .peel_to_tree()
            .map_err(|e| e.to_string())?;
        let head_tree = repo
            .revparse_single(head_ref.trim())
            .map_err(|e| e.to_string())?
            .peel_to_tree()
            .map_err(|e| e.to_string())?;

        let limit = if max_diff_lines == 0 {
            DEFAULT_MAX_DIFF_LINES
        } else {
            max_diff_lines
        };
        collect_tree_file_diff(
            &repo,
            Some(&base_tree),
            Some(&head_tree),
            file_path,
            allow_large,
            limit,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::GitCli;
    use tempfile::tempdir;

    #[test]
    fn test_collect_repo_insights_and_compare_refs() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("init");
        let mut cfg = repo.config().expect("config");
        cfg.set_str("user.name", "Alice").expect("name");
        cfg.set_str("user.email", "alice@example.com")
            .expect("email");

        std::fs::create_dir_all(temp.path().join("src")).expect("mkdir");
        std::fs::write(temp.path().join("src/main.rs"), "fn main() {}\n").expect("write");
        assert!(GitCli::stage_file(temp.path(), "src/main.rs").success);
        assert!(GitCli::commit(temp.path(), "feat: init main", false).success);
        let base_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        // Create a second branch and add a commit on it
        let base_commit = repo.find_commit(Oid::from_str(&base_oid).unwrap()).unwrap();
        repo.branch("feature/ui", &base_commit, false)
            .expect("branch");

        // Advance current branch with two touches to src/main.rs
        std::fs::write(
            temp.path().join("src/main.rs"),
            "fn main() { println!(\"v2\"); }\n",
        )
        .expect("write v2");
        assert!(GitCli::stage_file(temp.path(), "src/main.rs").success);
        assert!(GitCli::commit(temp.path(), "fix: print v2", false).success);

        let insights = GitInsights::collect_repo_insights(temp.path(), Some(90), Some(1000))
            .expect("insights");
        assert_eq!(insights.analyzed_commits, 2);
        assert_eq!(insights.total_files, 1);
        assert_eq!(insights.files[0].path, "src/main.rs");
        assert_eq!(insights.files[0].touch_count, 2);
        assert_eq!(insights.directory_ownership[0].directory, "src");
        assert_eq!(insights.directory_ownership[0].bus_factor, 1);
        assert!(insights
            .branch_divergence
            .iter()
            .any(|b| b.name == "feature/ui" && b.is_merged));

        let head_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();
        let compare =
            GitInsights::compare_refs(temp.path(), &base_oid, &head_oid).expect("compare");
        assert_eq!(compare.commits.len(), 1);
        assert_eq!(compare.commits[0].summary, "fix: print v2");
        assert_eq!(compare.files.len(), 1);
        assert_eq!(compare.files[0].path, "src/main.rs");

        let diff = GitInsights::get_compare_file_diff(
            temp.path(),
            &base_oid,
            &head_oid,
            "src/main.rs",
            false,
            3000,
        )
        .expect("compare file diff");
        assert_eq!(diff.added_lines, 1);

        // Touch src/main.rs and src/lib.rs together twice to trigger temporal coupling >= 2.
        std::fs::write(temp.path().join("src/lib.rs"), "pub fn a() {}\n").expect("write lib 1");
        std::fs::write(temp.path().join("src/main.rs"), "fn main() { /* a */ }\n")
            .expect("write main 1");
        assert!(GitCli::stage_file(temp.path(), "src/lib.rs").success);
        assert!(GitCli::stage_file(temp.path(), "src/main.rs").success);
        assert!(GitCli::commit(temp.path(), "feat: pair 1", false).success);

        std::fs::write(temp.path().join("src/lib.rs"), "pub fn b() {}\n").expect("write lib 2");
        std::fs::write(temp.path().join("src/main.rs"), "fn main() { /* b */ }\n")
            .expect("write main 2");
        assert!(GitCli::stage_file(temp.path(), "src/lib.rs").success);
        assert!(GitCli::stage_file(temp.path(), "src/main.rs").success);
        assert!(GitCli::commit(temp.path(), "feat: pair 2", false).success);

        let insights2 = GitInsights::collect_repo_insights(temp.path(), Some(90), Some(1000))
            .expect("insights2");
        assert!(!insights2.coupling_pairs.is_empty());
        assert_eq!(insights2.coupling_pairs[0].file_a, "src/lib.rs");
        assert_eq!(insights2.coupling_pairs[0].file_b, "src/main.rs");
        assert_eq!(insights2.coupling_pairs[0].co_changes, 2);

        // Verify renamed file detection and diff in compare_refs / get_compare_file_diff
        let pre_rename_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();
        std::fs::rename(
            temp.path().join("src/lib.rs"),
            temp.path().join("src/utils.rs"),
        )
        .expect("rename lib to utils");
        std::fs::write(
            temp.path().join("src/utils.rs"),
            "pub fn b() {}\npub fn renamed() {}\n",
        )
        .expect("modify utils");
        let rm_res = GitCli::run_git(
            temp.path(),
            &["rm", "--", "src/lib.rs"],
            std::time::Duration::from_secs(5),
        );
        assert!(rm_res.success);
        assert!(GitCli::stage_file(temp.path(), "src/utils.rs").success);
        assert!(GitCli::commit(temp.path(), "refactor: rename lib to utils", false).success);
        let post_rename_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        let renamed_cmp = GitInsights::compare_refs(temp.path(), &pre_rename_oid, &post_rename_oid)
            .expect("compare rename");
        let renamed_entry = renamed_cmp
            .files
            .iter()
            .find(|f| f.path == "src/utils.rs")
            .expect("renamed utils entry");
        assert_eq!(renamed_entry.old_path.as_deref(), Some("src/lib.rs"));

        let renamed_diff = GitInsights::get_compare_file_diff(
            temp.path(),
            &pre_rename_oid,
            &post_rename_oid,
            "src/utils.rs",
            false,
            3000,
        )
        .expect("renamed compare diff");
        assert_eq!(renamed_diff.old_path.as_deref(), Some("src/lib.rs"));
        assert_eq!(renamed_diff.added_lines, 1);
    }
}
