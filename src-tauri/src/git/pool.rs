use crate::git::{GitCli, GitReader};
use crate::models::{
    AuthorActivityStat, DailyCommitBucket, GitStatus, Project, ProjectActivityRank,
    ProjectCommitEvent, ProjectStatus, RemoteHost, RepoHygieneReport, WorkspaceActivitySummary,
    WorkspaceHygieneSummary, WorktreeInfo,
};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

pub struct GitPool {
    semaphore: Arc<Semaphore>,
    fetch_semaphore: Arc<Semaphore>,
}

impl GitPool {
    pub fn new(concurrency: usize) -> Self {
        Self {
            semaphore: Arc::new(Semaphore::new(concurrency)),
            fetch_semaphore: Arc::new(Semaphore::new(3)),
        }
    }

    pub async fn refresh_project(&self, mut project: Project) -> Project {
        let path = PathBuf::from(&project.local_path);
        let _permit = self.semaphore.acquire().await.ok();

        let status_res = tokio::task::spawn_blocking(move || {
            let status = GitReader::get_repo_status(&path);
            let activity = GitReader::get_last_activity_iso(&path);
            (status, activity)
        })
        .await;

        match status_res {
            Ok((Ok(status), activity)) => {
                if status.remote_url.is_some() {
                    project.remote_url = status.remote_url.clone();
                    project.remote_host = RemoteHost::from_url(project.remote_url.as_deref());
                }
                if activity.is_some() {
                    project.last_activity = activity;
                }
                project.project_status = compute_project_status(&status);
                project.git_status = Some(status);
            }
            Ok((Err(_), _)) | Err(_) => {
                project.project_status = ProjectStatus::Error;
            }
        }

        project
    }

    pub async fn refresh_batch(&self, projects: Vec<Project>) -> Vec<Project> {
        let mut handles = Vec::new();
        for p in projects {
            let sem = self.semaphore.clone();
            let handle = tokio::spawn(async move {
                let path = PathBuf::from(&p.local_path);
                let _permit = sem.acquire().await.ok();
                let status_res = tokio::task::spawn_blocking(move || {
                    let status = GitReader::get_repo_status(&path);
                    let activity = GitReader::get_last_activity_iso(&path);
                    (status, activity)
                })
                .await;

                let mut updated = p;
                match status_res {
                    Ok((Ok(status), activity)) => {
                        if status.remote_url.is_some() {
                            updated.remote_url = status.remote_url.clone();
                            updated.remote_host =
                                RemoteHost::from_url(updated.remote_url.as_deref());
                        }
                        if activity.is_some() {
                            updated.last_activity = activity;
                        }
                        updated.project_status = compute_project_status(&status);
                        updated.git_status = Some(status);
                    }
                    Ok((Err(_), _)) | Err(_) => {
                        updated.project_status = ProjectStatus::Error;
                    }
                }
                updated
            });
            handles.push(handle);
        }

        let mut results = Vec::new();
        for h in handles {
            if let Ok(p) = h.await {
                results.push(p);
            }
        }
        results
    }

    pub async fn auto_fetch_batch(
        &self,
        projects: Vec<Project>,
        prune: bool,
        timeout: Duration,
    ) -> Vec<Project> {
        let mut handles = Vec::new();
        for p in projects {
            let should_skip = p.archived
                || matches!(
                    p.project_status,
                    ProjectStatus::NotConfigured | ProjectStatus::LocalOnly
                )
                || p.git_status.as_ref().is_some_and(|s| !s.has_remote);

            if should_skip {
                handles.push(tokio::spawn(async move { p }));
                continue;
            }

            let sem = self.fetch_semaphore.clone();
            let handle = tokio::spawn(async move {
                let path = PathBuf::from(&p.local_path);
                let _permit = sem.acquire().await.ok();
                let res = tokio::task::spawn_blocking(move || {
                    let remotes = GitReader::get_remotes(&path).unwrap_or_default();
                    let first_remote = remotes.first()?;
                    let _ = GitCli::fetch_with_options(&path, &first_remote.name, prune, timeout);
                    let status = GitReader::get_repo_status(&path);
                    let activity = GitReader::get_last_activity_iso(&path);
                    Some((status, activity))
                })
                .await;

                let mut updated = p;
                if let Ok(Some((Ok(status), activity))) = res {
                    if status.remote_url.is_some() {
                        updated.remote_url = status.remote_url.clone();
                        updated.remote_host = RemoteHost::from_url(updated.remote_url.as_deref());
                    }
                    if activity.is_some() {
                        updated.last_activity = activity;
                    }
                    updated.project_status = compute_project_status(&status);
                    updated.git_status = Some(status);
                }
                updated
            });
            handles.push(handle);
        }

        let mut results = Vec::new();
        for h in handles {
            if let Ok(p) = h.await {
                results.push(p);
            }
        }
        results
    }

    pub async fn collect_workspace_activity(
        &self,
        projects: Vec<Project>,
    ) -> WorkspaceActivitySummary {
        let now_local = chrono::Local::now();
        let end_date = now_local.date_naive();
        // 53 weeks (371 days) ending today gives a full GitHub-style calendar matrix.
        let start_date = end_date - chrono::Duration::days(370);
        let cutoff_30d = now_local.timestamp() - 30 * 86_400;
        let cutoff_7d = now_local.timestamp() - 7 * 86_400;
        let total_repos = projects.len();

        let mut handles = Vec::with_capacity(projects.len());
        for p in projects {
            let sem = self.semaphore.clone();
            let handle = tokio::spawn(async move {
                let _permit = sem.acquire().await.ok();
                tokio::task::spawn_blocking(move || {
                    GitReader::collect_project_activity(
                        &p,
                        start_date,
                        end_date,
                        cutoff_30d,
                        cutoff_7d,
                    )
                })
                .await
                .ok()
            });
            handles.push(handle);
        }

        let mut per_repo = Vec::with_capacity(total_repos);
        for h in handles {
            if let Ok(Some(stats)) = h.await {
                per_repo.push(stats);
            }
        }

        aggregate_activity_stats(per_repo, start_date, end_date, total_repos)
    }

    /// Inspect workspace hygiene in an isolated bounded task set so dashboard refresh is never starved.
    pub async fn scan_workspace_hygiene(&self, projects: Vec<Project>) -> WorkspaceHygieneSummary {
        let identity = tokio::task::spawn_blocking(GitCli::get_global_identity)
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or(crate::models::GlobalGitIdentity {
                name: String::new(),
                email: String::new(),
            });

        let hygiene_sem = Arc::new(Semaphore::new(4));
        let mut join_set = tokio::task::JoinSet::new();

        for project in projects {
            let sem = hygiene_sem.clone();
            let global_name = identity.name.clone();
            let global_email = identity.email.clone();
            join_set.spawn(async move {
                let _permit = sem.acquire().await.ok();
                tokio::task::spawn_blocking(move || {
                    GitReader::inspect_repo_hygiene(&project, &global_name, &global_email)
                })
                .await
                .ok()
            });
        }

        let mut reports: Vec<RepoHygieneReport> = Vec::new();
        while let Some(res) = join_set.join_next().await {
            if let Ok(Some(report)) = res {
                reports.push(report);
            }
        }

        reports.sort_by(|a, b| {
            let score_a = (a.identity_mismatch as u8)
                + (a.large_git_dir as u8)
                + (!a.merged_stale_branches.is_empty() as u8)
                + (!a.gone_upstream_branches.is_empty() as u8);
            let score_b = (b.identity_mismatch as u8)
                + (b.large_git_dir as u8)
                + (!b.merged_stale_branches.is_empty() as u8)
                + (!b.gone_upstream_branches.is_empty() as u8);
            score_b
                .cmp(&score_a)
                .then_with(|| b.git_dir_size_bytes.cmp(&a.git_dir_size_bytes))
                .then_with(|| a.project_name.cmp(&b.project_name))
        });

        let scanned_repos = reports.len();
        let total_git_dir_bytes = reports.iter().map(|r| r.git_dir_size_bytes).sum();
        let identity_mismatch_count = reports.iter().filter(|r| r.identity_mismatch).count();
        let large_repo_count = reports.iter().filter(|r| r.large_git_dir).count();
        let stale_branch_repo_count = reports
            .iter()
            .filter(|r| !r.merged_stale_branches.is_empty() || !r.gone_upstream_branches.is_empty())
            .count();

        WorkspaceHygieneSummary {
            global_name: identity.name,
            global_email: identity.email,
            scanned_repos,
            total_git_dir_bytes,
            identity_mismatch_count,
            large_repo_count,
            stale_branch_repo_count,
            reports,
        }
    }

    /// Collect recent daily commit sparkline buckets for dashboard cards using an isolated bounded pool.
    pub async fn collect_workspace_sparklines(
        &self,
        projects: Vec<Project>,
        days: usize,
    ) -> HashMap<String, Vec<usize>> {
        let spark_sem = Arc::new(Semaphore::new(4));
        let mut join_set = tokio::task::JoinSet::new();

        for project in projects {
            let sem = spark_sem.clone();
            join_set.spawn(async move {
                let _permit = sem.acquire().await.ok();
                let id = project.id.clone();
                let path = PathBuf::from(&project.local_path);
                let buckets = tokio::task::spawn_blocking(move || {
                    GitReader::collect_repo_sparkline(&path, days)
                })
                .await
                .unwrap_or_default();
                (id, buckets)
            });
        }

        let mut map = HashMap::new();
        while let Some(res) = join_set.join_next().await {
            if let Ok((id, buckets)) = res {
                map.insert(id, buckets);
            }
        }
        map
    }

    /// Collect linked worktrees per project for dashboard card collapsible sub-rows using an isolated bounded pool.
    pub async fn collect_workspace_worktrees(
        &self,
        projects: Vec<Project>,
    ) -> HashMap<String, Vec<WorktreeInfo>> {
        let wt_sem = Arc::new(Semaphore::new(4));
        let mut join_set = tokio::task::JoinSet::new();

        for project in projects {
            let sem = wt_sem.clone();
            join_set.spawn(async move {
                let _permit = sem.acquire().await.ok();
                let id = project.id.clone();
                let path = PathBuf::from(&project.local_path);
                let worktrees =
                    tokio::task::spawn_blocking(move || GitReader::collect_linked_worktrees(&path))
                        .await
                        .unwrap_or_default();
                (id, worktrees)
            });
        }

        let mut map = HashMap::new();
        while let Some(res) = join_set.join_next().await {
            if let Ok((id, worktrees)) = res {
                if !worktrees.is_empty() {
                    map.insert(id, worktrees);
                }
            }
        }
        map
    }
}

pub fn aggregate_activity_stats(
    per_repo: Vec<crate::git::reader::RepoActivityStats>,
    start_date: chrono::NaiveDate,
    end_date: chrono::NaiveDate,
    total_repos: usize,
) -> WorkspaceActivitySummary {
    let mut daily_totals: HashMap<String, (usize, usize)> = HashMap::new();
    let mut hourly = vec![0usize; 24];
    let mut weekday = vec![0usize; 7];
    let mut author_totals: HashMap<(String, String), usize> = HashMap::new();
    let mut top_projects = Vec::new();
    let mut recent_commits: Vec<ProjectCommitEvent> = Vec::new();

    let mut total_365d = 0usize;
    let mut total_30d = 0usize;
    let mut total_7d = 0usize;
    let mut active_repos_30d = 0usize;

    for repo in per_repo {
        total_365d += repo.count_365d;
        total_30d += repo.count_30d;
        total_7d += repo.count_7d;
        if repo.count_30d > 0 {
            active_repos_30d += 1;
        }

        for (date_key, cnt) in repo.daily_counts {
            let entry = daily_totals.entry(date_key).or_insert((0, 0));
            entry.0 += cnt;
            entry.1 += 1;
        }

        for (i, cnt) in repo.hourly_histogram.iter().enumerate() {
            hourly[i] += cnt;
        }
        for (i, cnt) in repo.weekday_histogram.iter().enumerate() {
            weekday[i] += cnt;
        }
        for (author, cnt) in repo.author_counts {
            *author_totals.entry(author).or_insert(0) += cnt;
        }

        if repo.count_365d > 0 || repo.uncommitted_files > 0 || repo.unpushed_commits > 0 {
            top_projects.push(ProjectActivityRank {
                project_id: repo.project_id,
                project_name: repo.project_name,
                local_path: repo.local_path,
                branch: repo.branch,
                commit_count_30d: repo.count_30d,
                commit_count_365d: repo.count_365d,
                last_timestamp: repo.last_timestamp,
                uncommitted_files: repo.uncommitted_files,
                unpushed_commits: repo.unpushed_commits,
            });
        }

        recent_commits.extend(repo.recent_commits);
    }

    let mut daily_counts = Vec::new();
    let mut longest_streak = 0usize;
    let mut running_streak = 0usize;
    let mut cursor = start_date;
    while cursor <= end_date {
        let key = cursor.format("%Y-%m-%d").to_string();
        let (count, repo_count) = daily_totals.get(&key).copied().unwrap_or((0, 0));
        if count > 0 {
            running_streak += 1;
            longest_streak = longest_streak.max(running_streak);
        } else {
            running_streak = 0;
        }
        daily_counts.push(DailyCommitBucket {
            date: key,
            count,
            repo_count,
        });
        cursor += chrono::Duration::days(1);
    }

    // Current streak: start from today if active, otherwise allow grace back from yesterday
    let mut current_streak = 0usize;
    if let Some(last) = daily_counts.last() {
        let mut idx = if last.count > 0 {
            daily_counts.len() as isize - 1
        } else {
            daily_counts.len() as isize - 2
        };
        while idx >= 0 {
            if daily_counts[idx as usize].count > 0 {
                current_streak += 1;
                idx -= 1;
            } else {
                break;
            }
        }
    }

    top_projects.sort_by(|a, b| {
        b.commit_count_30d
            .cmp(&a.commit_count_30d)
            .then_with(|| b.commit_count_365d.cmp(&a.commit_count_365d))
            .then_with(|| b.last_timestamp.cmp(&a.last_timestamp))
    });
    top_projects.truncate(8);

    let mut top_authors: Vec<AuthorActivityStat> = author_totals
        .into_iter()
        .map(|((name, email), commit_count)| AuthorActivityStat {
            name,
            email,
            commit_count,
        })
        .collect();
    top_authors.sort_by_key(|a| std::cmp::Reverse(a.commit_count));
    top_authors.truncate(6);

    recent_commits.sort_by_key(|a| std::cmp::Reverse(a.timestamp));
    recent_commits.truncate(500);

    WorkspaceActivitySummary {
        total_commits_365d: total_365d,
        total_commits_30d: total_30d,
        total_commits_7d: total_7d,
        active_repos_30d,
        total_repos,
        current_streak_days: current_streak,
        longest_streak_days: longest_streak,
        daily_counts,
        hourly_histogram: hourly,
        weekday_histogram: weekday,
        top_projects,
        top_authors,
        recent_commits,
    }
}

pub fn compute_project_status(git: &GitStatus) -> ProjectStatus {
    if !git.is_repo {
        return ProjectStatus::NotConfigured;
    }
    if git.unpushed_commits > 0 && git.behind_commits > 0 {
        return ProjectStatus::Diverged;
    }
    if (git.unpushed_commits > 0 || git.behind_commits > 0) && git.uncommitted_files > 0 {
        return ProjectStatus::NeedsSync;
    }
    if git.uncommitted_files > 0 {
        return ProjectStatus::Dirty;
    }
    if !git.has_remote {
        return ProjectStatus::LocalOnly;
    }
    if git.upstream.is_none() {
        return ProjectStatus::Ready;
    }
    if git.unpushed_commits > 0 {
        return ProjectStatus::NeedsPush;
    }
    if git.behind_commits > 0 {
        return ProjectStatus::NeedsPull;
    }
    ProjectStatus::Synced
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::reader::RepoActivityStats;
    use chrono::NaiveDate;

    #[test]
    fn test_aggregate_activity_stats_streaks_and_buckets() {
        let d1 = NaiveDate::from_ymd_opt(2026, 11, 28).expect("d1");
        let d2 = NaiveDate::from_ymd_opt(2026, 11, 29).expect("d2");
        let d3 = NaiveDate::from_ymd_opt(2026, 11, 30).expect("d3");

        let mut repo_a = RepoActivityStats {
            project_id: "a".to_string(),
            project_name: "RepoA".to_string(),
            local_path: "/tmp/a".to_string(),
            count_365d: 3,
            count_30d: 3,
            count_7d: 3,
            ..Default::default()
        };
        repo_a.daily_counts.insert("2026-11-28".to_string(), 1);
        repo_a.daily_counts.insert("2026-11-29".to_string(), 2);

        let mut repo_b = RepoActivityStats {
            project_id: "b".to_string(),
            project_name: "RepoB".to_string(),
            local_path: "/tmp/b".to_string(),
            count_365d: 1,
            count_30d: 1,
            count_7d: 1,
            ..Default::default()
        };
        repo_b.daily_counts.insert("2026-11-29".to_string(), 1);
        assert!(d2 > d1 && d3 > d2);

        let summary = aggregate_activity_stats(vec![repo_a, repo_b], d1, d3, 2);
        assert_eq!(summary.total_commits_365d, 4);
        assert_eq!(summary.active_repos_30d, 2);
        assert_eq!(summary.daily_counts.len(), 3);
        assert_eq!(summary.daily_counts[1].count, 3);
        assert_eq!(summary.daily_counts[1].repo_count, 2);
        // Grace streak from yesterday (Nov 29 & Nov 28 = 2 days)
        assert_eq!(summary.current_streak_days, 2);
        assert_eq!(summary.longest_streak_days, 2);
    }

    #[test]
    fn test_compute_project_status_distinguishes_ready_and_synced() {
        let mut base = GitStatus {
            is_repo: true,
            current_branch: Some("main".to_string()),
            has_remote: true,
            upstream: None,
            ..Default::default()
        };
        assert_eq!(compute_project_status(&base), ProjectStatus::Ready);

        base.upstream = Some("origin/main".to_string());
        assert_eq!(compute_project_status(&base), ProjectStatus::Synced);
    }
}
