use crate::git::cli::{sanitize_recorded_text, GitCallRecord};
use crate::git::{graph::GraphNode, GitCli, GitGraph, GitInsights, GitPool, GitReader};
use crate::importer::SourceTreeImporter;
use crate::models::{
    normalize_labels, AppSettings, BisectStateInfo, BranchInfo, CommitFileChange, CommitInfo,
    DiagnosticsInfo, DiffFile, DiffHunk, FileBlameResult, FileChange, GitExecResult,
    GlobalGitIdentity, Project, ProjectStatus, RebaseStateInfo, RebaseTodoItem, ReflogEntry,
    RemoteHost, RemoteInfo, RepoCompareSummary, RepoInsightsSummary, StashDiff, StashInfo, TagInfo,
    UpdateCheckResult, WorkspaceActivitySummary, WorkspaceHygieneSummary, WorkspaceImportResult,
    WorktreeInfo,
};
use crate::scanner::RepositoryScanner;
use crate::store::ProjectStore;
use crate::updater::check_github_latest_release;
use crate::watcher::RepoWatcher;
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

pub struct AppState {
    pub store: Arc<ProjectStore>,
    pub git_pool: Arc<GitPool>,
    pub watcher: Arc<RepoWatcher>,
}

const UNTRUSTED_REPOSITORY: &str = "UNTRUSTED_REPOSITORY";

fn normalized_git_common_dir(path: &Path) -> Option<PathBuf> {
    let repo = git2::Repository::discover(path).ok()?;
    let common = repo.commondir();
    Some(
        common
            .canonicalize()
            .unwrap_or_else(|_| common.to_path_buf()),
    )
}

/// A path is trusted when it is a trusted project checkout or a linked worktree of one.
pub(crate) fn path_is_trusted(repo_path: &Path, trusted_paths: &[PathBuf]) -> bool {
    if trusted_paths.is_empty() {
        return false;
    }
    let candidate = repo_path
        .canonicalize()
        .unwrap_or_else(|_| repo_path.to_path_buf());
    if trusted_paths
        .iter()
        .any(|path| path.canonicalize().unwrap_or_else(|_| path.clone()) == candidate)
    {
        return true;
    }
    let Some(candidate_common) = normalized_git_common_dir(&candidate) else {
        return false;
    };
    trusted_paths
        .iter()
        .any(|path| normalized_git_common_dir(path).as_ref() == Some(&candidate_common))
}

fn registered_repo_paths(state: &AppState) -> Vec<PathBuf> {
    state
        .store
        .load_projects()
        .into_iter()
        .map(|project| PathBuf::from(project.local_path))
        .collect()
}

fn ensure_registered_repo(state: &AppState, repo_path: &str) -> Result<(), String> {
    if path_is_trusted(Path::new(repo_path), &registered_repo_paths(state)) {
        Ok(())
    } else {
        Err("Repository is not registered in GitTree".to_string())
    }
}

fn current_branch_name(repo_path: &Path) -> Option<String> {
    let repo = git2::Repository::open(repo_path).ok()?;
    let head = repo.head().ok()?;
    if !head.is_branch() {
        return None;
    }
    head.shorthand().map(str::to_string)
}

fn confirm_protected_branch(
    state: &AppState,
    repo_path: &str,
    confirm_branch: Option<&str>,
) -> Result<(), String> {
    let Some(branch) = current_branch_name(Path::new(repo_path)) else {
        return Ok(());
    };
    let settings = state.store.load_settings();
    if crate::models::is_protected_branch(&branch, &settings.protected_branches)
        && confirm_branch != Some(branch.as_str())
    {
        return Err(format!(
            "Type the branch name to confirm this change to {branch}"
        ));
    }
    Ok(())
}

fn ensure_trusted(state: &AppState, repo_path: &str) -> Result<(), String> {
    let trusted_paths = state
        .store
        .load_projects()
        .into_iter()
        .filter(|project| project.trusted)
        .map(|project| PathBuf::from(project.local_path))
        .collect::<Vec<_>>();
    if path_is_trusted(Path::new(repo_path), &trusted_paths) {
        Ok(())
    } else {
        Err(UNTRUSTED_REPOSITORY.to_string())
    }
}

async fn run_trusted_git<T, F>(state: &AppState, repo_path: &str, work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    ensure_trusted(state, repo_path)?;
    tokio::task::spawn_blocking(move || GitCli::with_repo_config(work))
        .await
        .map_err(|err| err.to_string())
}

fn fnv1a_hash(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

#[tauri::command]
pub async fn list_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let projects = state.store.load_projects();
    let paths: Vec<PathBuf> = projects
        .iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);
    Ok(projects)
}

#[tauri::command]
pub async fn upsert_project(state: State<'_, AppState>, project: Project) -> Result<(), String> {
    state
        .store
        .upsert_project(project)
        .map_err(|e| e.to_string())?;
    let paths: Vec<PathBuf> = state
        .store
        .load_projects()
        .into_iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);
    Ok(())
}

#[tauri::command]
pub async fn delete_project(
    state: State<'_, AppState>,
    project_id: String,
    delete_local_files: Option<bool>,
) -> Result<(), String> {
    let delete_files = delete_local_files.unwrap_or(false);
    if delete_files {
        let projects = state.store.load_projects();
        let project = projects
            .iter()
            .find(|p| p.id == project_id)
            .ok_or_else(|| format!("Project not found: {project_id}"))?;
        let local_path = PathBuf::from(&project.local_path);
        let others: Vec<PathBuf> = projects
            .iter()
            .filter(|p| p.id != project_id)
            .map(|p| PathBuf::from(&p.local_path))
            .collect();
        if local_path.exists() {
            tokio::task::spawn_blocking(move || delete_local_repository(&local_path, &others))
                .await
                .map_err(|e| e.to_string())??;
        }
    }
    state
        .store
        .delete_project(&project_id)
        .map_err(|e| e.to_string())?;
    let paths: Vec<PathBuf> = state
        .store
        .load_projects()
        .into_iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);
    Ok(())
}

/// Delete a checkout only when it is a Git worktree or repository, and not a
/// protected or shared directory.
fn delete_local_repository(path: &Path, other_paths: &[PathBuf]) -> Result<(), String> {
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("Cannot resolve repository path: {e}"))?;
    if !canonical.is_dir() {
        return Err("Local path is not a directory".to_string());
    }
    if !canonical.join(".git").exists() {
        return Err("Refusing to delete a folder that is not a Git repository".to_string());
    }
    if canonical.parent().is_none() || canonical.components().count() < 3 {
        return Err("Refusing to delete a top-level directory".to_string());
    }
    if let Some(home) = dirs::home_dir().and_then(|dir| dir.canonicalize().ok()) {
        if canonical == home {
            return Err("Refusing to delete the home directory".to_string());
        }
    }

    for other in other_paths {
        let other_path = other.canonicalize().unwrap_or_else(|_| other.clone());
        if other_path == canonical {
            return Err("Another project uses this same folder".to_string());
        }
        if other_path.starts_with(&canonical) {
            return Err("Another tracked project is inside this folder".to_string());
        }
    }

    std::fs::remove_dir_all(&canonical).map_err(|e| format!("Failed to delete repository: {e}"))
}

#[tauri::command]
pub async fn reorder_projects(
    state: State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<Vec<Project>, String> {
    state
        .store
        .reorder_projects(&ordered_ids)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_project_labels(
    state: State<'_, AppState>,
    project_id: String,
    labels: Vec<String>,
) -> Result<(), String> {
    let normalized = normalize_labels(&labels)?;
    state
        .store
        .set_project_labels(&project_id, normalized)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_project_description(
    state: State<'_, AppState>,
    project_id: String,
    description: Option<String>,
) -> Result<(), String> {
    state
        .store
        .set_project_description(&project_id, description)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_favorite(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<bool, String> {
    state
        .store
        .toggle_favorite(&project_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_archive(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<bool, String> {
    state
        .store
        .toggle_archive(&project_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_project_trust(
    state: State<'_, AppState>,
    project_id: String,
    trusted: bool,
) -> Result<bool, String> {
    state
        .store
        .set_project_trust(&project_id, trusted)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn scan_directory(path: String, max_depth: usize) -> Result<Vec<Project>, String> {
    let p = PathBuf::from(path);
    let scanner = RepositoryScanner::new(max_depth);
    tokio::task::spawn_blocking(move || scanner.scan_path(&p))
        .await
        .map_err(|e| e.to_string())
}

fn resolve_sourcetree_cache_path(custom_path: Option<String>) -> Result<PathBuf, String> {
    if let Some(raw) = custom_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        let p = PathBuf::from(&raw);
        if !p.is_file() {
            return Err(format!("SourceTree bookmark file not found: {}", raw));
        }
        return Ok(p);
    }
    SourceTreeImporter::locate_sourcetree_cache().ok_or_else(|| {
        "Could not locate SourceTree bookmarks (bookmarks.xml or browser.plist) on this system"
            .to_string()
    })
}

#[tauri::command]
pub async fn preview_sourcetree_projects(
    custom_path: Option<String>,
) -> Result<Vec<Project>, String> {
    let cache_path = resolve_sourcetree_cache_path(custom_path)?;
    tokio::task::spawn_blocking(move || SourceTreeImporter::import_from_file(&cache_path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_sourcetree_projects(
    state: State<'_, AppState>,
    selected_paths: Option<Vec<String>>,
    custom_path: Option<String>,
) -> Result<Vec<Project>, String> {
    let cache_path = resolve_sourcetree_cache_path(custom_path)?;

    let mut imported =
        tokio::task::spawn_blocking(move || SourceTreeImporter::import_from_file(&cache_path))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;

    if let Some(selected) = selected_paths {
        let selected_set: std::collections::HashSet<String> = selected.into_iter().collect();
        imported.retain(|p| selected_set.contains(&p.local_path));
    }

    let refreshed = state.git_pool.refresh_batch(imported).await;
    state
        .store
        .merge_imported_projects(refreshed.clone())
        .map_err(|e| e.to_string())?;

    let paths: Vec<PathBuf> = state
        .store
        .load_projects()
        .into_iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);
    Ok(refreshed)
}

#[tauri::command]
pub async fn git_clone(
    state: State<'_, AppState>,
    url: String,
    target_dir: String,
    recurse_submodules: Option<bool>,
) -> Result<Project, String> {
    let target = PathBuf::from(&target_dir);
    let url_clone = url.clone();
    let target_clone = target.clone();
    let settings = state.store.load_settings();
    let clone_timeout = Duration::from_secs(settings.git_command_timeout_secs.max(120));
    let exec = tokio::task::spawn_blocking(move || {
        // Clone has no repository config yet. Honor the user's global Git config so SSH
        // and credential helpers keep working; the new project stays untrusted.
        GitCli::with_repo_config(|| {
            GitCli::clone_repo_with_timeout(
                &url_clone,
                &target_clone,
                clone_timeout,
                recurse_submodules.unwrap_or(false),
            )
        })
    })
    .await
    .map_err(|e| e.to_string())?;

    if !exec.success {
        return Err(if exec.stderr.is_empty() {
            "Clone failed".to_string()
        } else {
            exec.stderr
        });
    }

    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("cloned-repo")
        .to_string();

    let project = Project {
        id: format!("{:x}", fnv1a_hash(target.to_string_lossy().as_bytes())),
        name,
        local_path: target.to_string_lossy().to_string(),
        remote_url: Some(url.clone()),
        remote_host: RemoteHost::from_url(Some(&url)),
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
    };

    let updated = state.git_pool.refresh_project(project).await;
    state
        .store
        .upsert_project(updated.clone())
        .map_err(|e| e.to_string())?;
    let paths: Vec<PathBuf> = state
        .store
        .load_projects()
        .into_iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);
    Ok(updated)
}

#[tauri::command]
pub async fn refresh_project_status(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Project, String> {
    let projects = state.store.load_projects();
    let p = projects
        .into_iter()
        .find(|x| x.id == project_id)
        .ok_or_else(|| format!("Project not found: {project_id}"))?;

    let updated = state.git_pool.refresh_project(p).await;
    state
        .store
        .upsert_project(updated.clone())
        .map_err(|e| e.to_string())?;
    Ok(updated)
}

#[tauri::command]
pub async fn refresh_all_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let projects = state.store.load_projects();
    let updated = state.git_pool.refresh_batch(projects).await;
    state
        .store
        .save_projects(&updated)
        .map_err(|e| e.to_string())?;
    Ok(updated)
}

#[tauri::command]
pub async fn auto_fetch_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let settings = state.store.load_settings();
    let timeout = Duration::from_secs(settings.git_command_timeout_secs);
    let projects = state.store.load_projects();
    let fetched = state
        .git_pool
        .auto_fetch_batch(projects, settings.fetch_prune, timeout)
        .await;

    // Merge fetched git fields back into the latest stored list to preserve concurrent UI edits
    // (such as favorites, archives, or labels modified while background fetch was running).
    let by_id: std::collections::HashMap<String, Project> =
        fetched.into_iter().map(|p| (p.id.clone(), p)).collect();
    let mut latest = state.store.load_projects();
    for p in &mut latest {
        if let Some(updated) = by_id.get(&p.id) {
            p.remote_url = updated.remote_url.clone();
            p.remote_host = updated.remote_host.clone();
            p.last_activity = updated.last_activity.clone();
            p.project_status = updated.project_status.clone();
            p.git_status = updated.git_status.clone();
        }
    }
    state
        .store
        .save_projects(&latest)
        .map_err(|e| e.to_string())?;
    Ok(latest)
}

#[tauri::command]
pub async fn get_workspace_activity(
    state: State<'_, AppState>,
    project_ids: Option<Vec<String>>,
) -> Result<WorkspaceActivitySummary, String> {
    let mut projects = state.store.load_projects();
    if let Some(ids) = project_ids {
        let allowed: std::collections::HashSet<String> = ids.into_iter().collect();
        projects.retain(|p| allowed.contains(&p.id));
    }
    Ok(state.git_pool.collect_workspace_activity(projects).await)
}

#[tauri::command]
pub async fn scan_workspace_hygiene(
    state: State<'_, AppState>,
) -> Result<WorkspaceHygieneSummary, String> {
    let projects = state.store.load_projects();
    Ok(state.git_pool.scan_workspace_hygiene(projects).await)
}

#[tauri::command]
pub async fn get_project_sparklines(
    state: State<'_, AppState>,
    days: Option<usize>,
) -> Result<HashMap<String, Vec<usize>>, String> {
    let projects = state.store.load_projects();
    Ok(state
        .git_pool
        .collect_workspace_sparklines(projects, days.unwrap_or(14))
        .await)
}

#[tauri::command]
pub async fn get_project_worktrees(
    state: State<'_, AppState>,
) -> Result<HashMap<String, Vec<WorktreeInfo>>, String> {
    let projects = state.store.load_projects();
    Ok(state.git_pool.collect_workspace_worktrees(projects).await)
}

#[tauri::command]
pub async fn git_run_gc(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::run_gc(&path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_unset_local_identity(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::unset_local_identity(&path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_branches(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<BranchInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_branches(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_remotes(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<RemoteInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_remotes(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_tags(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<TagInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_tags(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_stashes(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<StashInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_stashes(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_worktrees(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<WorktreeInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::list_worktrees(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_add_worktree(
    state: State<'_, AppState>,
    repo_path: String,
    target_path: String,
    branch: String,
    create_new_branch: bool,
    base_ref: Option<String>,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::add_worktree(
            &path,
            &target_path,
            &branch,
            create_new_branch,
            base_ref.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn git_remove_worktree(
    state: State<'_, AppState>,
    repo_path: String,
    worktree_path: String,
    force: bool,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::remove_worktree(&path, &worktree_path, force))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_prune_worktrees(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::prune_worktrees(&path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_reflog(
    state: State<'_, AppState>,
    repo_path: String,
    limit: Option<usize>,
) -> Result<Vec<ReflogEntry>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    let max_entries = limit.unwrap_or(100);
    tokio::task::spawn_blocking(move || GitCli::get_reflog(&path, max_entries))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_repo_insights(
    state: State<'_, AppState>,
    repo_path: String,
    window_days: Option<u32>,
    max_commits: Option<usize>,
) -> Result<RepoInsightsSummary, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitInsights::collect_repo_insights(&path, window_days, max_commits)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn compare_refs(
    state: State<'_, AppState>,
    repo_path: String,
    base_ref: String,
    head_ref: String,
) -> Result<RepoCompareSummary, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitInsights::compare_refs(&path, &base_ref, &head_ref))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_compare_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    base_ref: String,
    head_ref: String,
    file_path: String,
    allow_large: Option<bool>,
) -> Result<DiffFile, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    let max_diff_lines = state.store.load_settings().max_diff_lines;
    tokio::task::spawn_blocking(move || {
        GitInsights::get_compare_file_diff(
            &path,
            &base_ref,
            &head_ref,
            &file_path,
            allow_large.unwrap_or(false),
            max_diff_lines,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_stash_diff(
    state: State<'_, AppState>,
    repo_path: String,
    index: usize,
    allow_large: Option<bool>,
) -> Result<StashDiff, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let max_lines = state.store.load_settings().max_diff_lines;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitReader::get_stash_diff_with_limit(&path, index, allow_large.unwrap_or(false), max_lines)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_commits(
    state: State<'_, AppState>,
    repo_path: String,
    limit: usize,
    skip: usize,
) -> Result<Vec<CommitInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_commits(&path, limit, skip))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_commit_files(
    state: State<'_, AppState>,
    repo_path: String,
    commit_id: String,
) -> Result<Vec<CommitFileChange>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_commit_files(&path, &commit_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_commit_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    commit_id: String,
    file_path: String,
    allow_large: Option<bool>,
) -> Result<DiffFile, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let max_lines = state.store.load_settings().max_diff_lines;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitReader::get_commit_file_diff_with_limit(
            &path,
            &commit_id,
            &file_path,
            allow_large.unwrap_or(false),
            max_lines,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_status_files(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<FileChange>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_status_files(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    staged: bool,
    allow_large: Option<bool>,
) -> Result<DiffFile, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let max_lines = state.store.load_settings().max_diff_lines;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitReader::get_file_diff_with_limit(
            &path,
            &file_path,
            staged,
            allow_large.unwrap_or(false),
            max_lines,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_fetch(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    prune: Option<bool>,
) -> Result<GitExecResult, String> {
    let settings = state.store.load_settings();
    let use_prune = prune.unwrap_or(settings.fetch_prune);
    let timeout = Duration::from_secs(settings.git_command_timeout_secs);
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::fetch_with_options(&path, &remote, use_prune, timeout)
    })
    .await
}

#[tauri::command]
pub async fn git_pull(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    branch: Option<String>,
    rebase: bool,
    ff_only: Option<bool>,
) -> Result<GitExecResult, String> {
    let settings = state.store.load_settings();
    let timeout = Duration::from_secs(settings.git_command_timeout_secs);
    let path = PathBuf::from(&repo_path);
    let ff = ff_only.unwrap_or(false);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::pull_with_timeout(&path, &remote, branch.as_deref(), rebase, ff, timeout)
    })
    .await
}

async fn run_remote_change(
    state: &AppState,
    repo_path: String,
    change: impl FnOnce(&std::path::Path) -> GitExecResult + Send + 'static,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || change(&path))
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn git_remote_add(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    url: String,
) -> Result<GitExecResult, String> {
    run_remote_change(&state, repo_path, move |path| {
        GitCli::add_remote(path, &name, &url)
    })
    .await
}

#[tauri::command]
pub async fn git_remote_remove(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
) -> Result<GitExecResult, String> {
    run_remote_change(&state, repo_path, move |path| {
        GitCli::remove_remote(path, &name)
    })
    .await
}

#[tauri::command]
pub async fn git_remote_rename(
    state: State<'_, AppState>,
    repo_path: String,
    old_name: String,
    new_name: String,
) -> Result<GitExecResult, String> {
    run_remote_change(&state, repo_path, move |path| {
        GitCli::rename_remote(path, &old_name, &new_name)
    })
    .await
}

#[tauri::command]
pub async fn get_submodules(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<Vec<crate::models::SubmoduleInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_submodules(&path))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn git_submodule_update(
    state: State<'_, AppState>,
    repo_path: String,
    init: bool,
    remote: bool,
    path: Option<String>,
) -> Result<GitExecResult, String> {
    if let Some(sub_path) = path.as_deref().filter(|sub_path| !sub_path.is_empty()) {
        resolve_safe_repo_path(&repo_path, sub_path)?;
    }
    let repo = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::submodule_update(&repo, init, remote, path.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn git_submodule_sync(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || GitCli::submodule_sync(&path)).await
}

#[tauri::command]
pub async fn git_submodule_add(
    state: State<'_, AppState>,
    repo_path: String,
    url: String,
    path: String,
) -> Result<GitExecResult, String> {
    resolve_safe_repo_path(&repo_path, &path)?;
    let repo = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::submodule_add(&repo, &url, &path)
    })
    .await
}

#[tauri::command]
pub async fn git_submodule_remove(
    state: State<'_, AppState>,
    repo_path: String,
    path: String,
) -> Result<(), String> {
    resolve_safe_repo_path(&repo_path, &path)?;
    let repo = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::remove_submodule(&repo, &path)
    })
    .await?
}

#[tauri::command]
pub async fn git_remote_set_url(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    url: String,
) -> Result<GitExecResult, String> {
    run_remote_change(&state, repo_path, move |path| {
        GitCli::set_remote_url(path, &name, &url)
    })
    .await
}

#[tauri::command]
pub async fn git_push(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    branch: Option<String>,
    set_upstream: bool,
    force_with_lease: Option<bool>,
    confirm_branch: Option<String>,
) -> Result<GitExecResult, String> {
    let settings = state.store.load_settings();
    let timeout = Duration::from_secs(settings.git_command_timeout_secs);
    let force = force_with_lease.unwrap_or(false);
    if force {
        let branch_name = branch.clone().unwrap_or_default();
        if branch_name.is_empty() {
            return Err("Choose a branch before a force push".to_string());
        }
        if crate::models::is_protected_branch(&branch_name, &settings.protected_branches)
            && confirm_branch.as_deref() != Some(branch_name.as_str())
        {
            return Err(format!(
                "Type the branch name to confirm a force push of {branch_name}"
            ));
        }
    }
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::push_with_options(
            &path,
            &remote,
            branch.as_deref(),
            set_upstream,
            force,
            timeout,
        )
    })
    .await
}

#[tauri::command]
pub async fn git_stage_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stage_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_unstage_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::unstage_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_discard_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::discard_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_apply_hunk(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    hunk: DiffHunk,
    selected_line_indices: Option<Vec<usize>>,
    action: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::apply_hunk_patch(
            &path,
            &file_path,
            &hunk,
            selected_line_indices.as_deref(),
            &action,
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_to_gitignore(
    state: State<'_, AppState>,
    repo_path: String,
    pattern: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::add_to_gitignore(&path, &pattern))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_commit(
    state: State<'_, AppState>,
    repo_path: String,
    message: String,
    amend: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::commit(&path, &message, amend)
    })
    .await
}

#[tauri::command]
pub async fn git_checkout(
    state: State<'_, AppState>,
    repo_path: String,
    target: String,
    is_new: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::checkout(&path, &target, is_new)
    })
    .await
}

#[tauri::command]
pub async fn git_merge(
    state: State<'_, AppState>,
    repo_path: String,
    branch_name: String,
    no_ff: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::merge_branch(&path, &branch_name, no_ff)
    })
    .await
}

#[tauri::command]
pub async fn git_cherry_pick(
    state: State<'_, AppState>,
    repo_path: String,
    commit_id: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::cherry_pick(&path, &commit_id)
    })
    .await
}

#[tauri::command]
pub async fn git_revert_commit(
    state: State<'_, AppState>,
    repo_path: String,
    commit_id: String,
    mainline: Option<u32>,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::revert_commit(&path, &commit_id, mainline)
    })
    .await
}

#[tauri::command]
pub async fn git_reset_to_commit(
    state: State<'_, AppState>,
    repo_path: String,
    commit_id: String,
    mode: String,
    confirm_branch: Option<String>,
) -> Result<GitExecResult, String> {
    if mode == "hard" {
        confirm_protected_branch(&state, &repo_path, confirm_branch.as_deref())?;
    }
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::reset_to_commit(&path, &commit_id, &mode)
    })
    .await
}

#[tauri::command]
pub async fn git_rebase(
    state: State<'_, AppState>,
    repo_path: String,
    upstream: String,
    confirm_branch: Option<String>,
) -> Result<GitExecResult, String> {
    confirm_protected_branch(&state, &repo_path, confirm_branch.as_deref())?;
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || GitCli::rebase(&path, &upstream)).await
}

#[tauri::command]
pub async fn get_rebase_state(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<RebaseStateInfo, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::get_rebase_state(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_rebase_commits(
    state: State<'_, AppState>,
    repo_path: String,
    base_commit_id: String,
) -> Result<Vec<CommitInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::get_rebase_commits(&path, &base_commit_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_interactive_rebase(
    state: State<'_, AppState>,
    repo_path: String,
    base_commit_id: String,
    items: Vec<RebaseTodoItem>,
    confirm_branch: Option<String>,
) -> Result<GitExecResult, String> {
    confirm_protected_branch(&state, &repo_path, confirm_branch.as_deref())?;
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::run_interactive_rebase(&path, &base_commit_id, &items)
    })
    .await
}

#[tauri::command]
pub async fn git_rebase_action(
    state: State<'_, AppState>,
    repo_path: String,
    action: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::rebase_action(&path, &action)
    })
    .await
}

#[tauri::command]
pub async fn get_bisect_state(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<BisectStateInfo, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::get_bisect_state(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_bisect_start(
    state: State<'_, AppState>,
    repo_path: String,
    bad_ref: String,
    good_ref: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::bisect_start(&path, &bad_ref, &good_ref)
    })
    .await
}

#[tauri::command]
pub async fn git_bisect_step(
    state: State<'_, AppState>,
    repo_path: String,
    verdict: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::bisect_step(&path, &verdict)
    })
    .await
}

#[tauri::command]
pub async fn git_bisect_reset(
    state: State<'_, AppState>,
    repo_path: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || GitCli::bisect_reset(&path)).await
}

#[tauri::command]
pub async fn git_rename_branch(
    state: State<'_, AppState>,
    repo_path: String,
    old_name: String,
    new_name: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::rename_branch(&path, &old_name, &new_name))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_create_tag(
    state: State<'_, AppState>,
    repo_path: String,
    tag_name: String,
    message: Option<String>,
    target_commit: Option<String>,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::create_tag(
            &path,
            &tag_name,
            message.as_deref(),
            target_commit.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_push_tag(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    tag_name: Option<String>,
) -> Result<GitExecResult, String> {
    let settings = state.store.load_settings();
    let timeout = Duration::from_secs(settings.git_command_timeout_secs);
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::push_tag_with_timeout(&path, &remote, tag_name.as_deref(), timeout)
    })
    .await
}

#[tauri::command]
pub async fn git_delete_tag(
    state: State<'_, AppState>,
    repo_path: String,
    tag_name: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::delete_tag(&path, &tag_name))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_delete_remote_tag(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    tag_name: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::delete_remote_tag(&path, &remote, &tag_name)
    })
    .await
}

#[tauri::command]
pub async fn git_stash(
    state: State<'_, AppState>,
    repo_path: String,
    message: Option<String>,
    include_untracked: bool,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stash(&path, message.as_deref(), include_untracked))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_stash_apply(
    state: State<'_, AppState>,
    repo_path: String,
    index: usize,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::stash_apply(&path, index)
    })
    .await
}

#[tauri::command]
pub async fn git_stash_pop(
    state: State<'_, AppState>,
    repo_path: String,
    index: usize,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || GitCli::stash_pop(&path, index)).await
}

#[tauri::command]
pub async fn git_stash_drop(
    state: State<'_, AppState>,
    repo_path: String,
    index: usize,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stash_drop(&path, index))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_commit_graph(
    state: State<'_, AppState>,
    repo_path: String,
    limit: usize,
    skip: usize,
) -> Result<Vec<GraphNode>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitGraph::build_graph(&path, limit, skip))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_create_branch(
    state: State<'_, AppState>,
    repo_path: String,
    branch_name: String,
    checkout: bool,
    start_point: Option<String>,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    if checkout {
        ensure_trusted(&state, &repo_path)?;
    }
    if crate::git::cli::reject_option_token(&branch_name).is_err()
        || start_point
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .is_some_and(|value| crate::git::cli::reject_option_token(value).is_err())
    {
        return Err("Invalid branch name".to_string());
    }
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        let run = || {
            let mut args = if checkout {
                vec!["checkout", "-b", &branch_name]
            } else {
                vec!["branch", &branch_name]
            };
            if let Some(ref sp) = start_point {
                if !sp.trim().is_empty() {
                    args.push(sp.trim());
                }
            }
            GitCli::run_git(&path, &args, std::time::Duration::from_secs(10))
        };
        if checkout {
            GitCli::with_repo_config(run)
        } else {
            run()
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_delete_branch(
    state: State<'_, AppState>,
    repo_path: String,
    branch_name: String,
    force: bool,
    confirm_branch: Option<String>,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    if force {
        let settings = state.store.load_settings();
        if crate::models::is_protected_branch(&branch_name, &settings.protected_branches)
            && confirm_branch.as_deref() != Some(branch_name.as_str())
        {
            return Err(format!(
                "Type the branch name to confirm deleting {branch_name}"
            ));
        }
    }
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::delete_branch(&path, &branch_name, force))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_delete_remote_branch(
    state: State<'_, AppState>,
    repo_path: String,
    remote: String,
    branch_name: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::delete_remote_branch(&path, &remote, &branch_name)
    })
    .await
}

#[tauri::command]
pub async fn git_set_branch_upstream(
    state: State<'_, AppState>,
    repo_path: String,
    branch_name: String,
    upstream: Option<String>,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::set_branch_upstream(&path, &branch_name, upstream.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.store.load_settings())
}

#[tauri::command]
pub async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    state
        .store
        .save_settings(&settings)
        .map_err(|e| e.to_string())?;
    crate::update_tray_menu_language(&app, &settings.language);
    Ok(())
}

#[tauri::command]
pub async fn get_global_git_identity() -> Result<GlobalGitIdentity, String> {
    tokio::task::spawn_blocking(GitCli::get_global_identity)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_global_git_identity(name: String, email: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || GitCli::set_global_identity(&name, &email))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_diagnostics_info(state: State<'_, AppState>) -> Result<DiagnosticsInfo, String> {
    let data_dir = state.store.data_dir().to_string_lossy().to_string();
    let project_count = state.store.load_projects().len();
    let ssh_agent_active = std::env::var_os("SSH_AUTH_SOCK").is_some_and(|v| !v.is_empty());
    let git_version = tokio::task::spawn_blocking(GitCli::git_version)
        .await
        .map_err(|e| e.to_string())?;

    Ok(DiagnosticsInfo {
        git_version,
        ssh_agent_active,
        data_dir,
        project_count,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DiagnosticsExport<'a> {
    app_version: &'a str,
    os: &'a str,
    arch: &'a str,
    git_version: &'a str,
    settings: &'a AppSettings,
    project_count: usize,
    status_counts: &'a BTreeMap<String, usize>,
    recent_git_calls: &'a [GitCallRecord],
}

pub(crate) struct DiagnosticsReport<'a> {
    pub app_version: &'a str,
    pub os: &'a str,
    pub arch: &'a str,
    pub git_version: &'a str,
    pub settings: &'a AppSettings,
    pub project_count: usize,
    pub status_counts: &'a BTreeMap<String, usize>,
    pub calls: &'a [GitCallRecord],
    /// Replaced by `~` wherever it appears, so exported paths do not reveal the account name.
    pub home_dir: Option<&'a str>,
}

/// Build the diagnostics document. Clone directories are omitted, the home directory is
/// shortened to `~`, and Git output is sanitized again.
pub(crate) fn render_diagnostics_json(report: DiagnosticsReport<'_>) -> Result<String, String> {
    let home = report
        .home_dir
        .map(|home| home.trim_end_matches(['/', '\\']))
        .filter(|home| !home.is_empty());
    let clean = |text: &str| {
        let text = sanitize_recorded_text(text);
        match home {
            Some(home) => text.replace(home, "~"),
            None => text,
        }
    };
    let mut exported_settings = report.settings.clone();
    exported_settings.default_clone_dir.clear();
    exported_settings.scan_directories = exported_settings
        .scan_directories
        .iter()
        .map(|dir| clean(dir))
        .collect();
    let recent_git_calls: Vec<GitCallRecord> = report
        .calls
        .iter()
        .map(|call| GitCallRecord {
            args: call.args.iter().map(|arg| clean(arg)).collect(),
            duration_ms: call.duration_ms,
            code: call.code,
            stderr: clean(&call.stderr).chars().take(500).collect(),
        })
        .collect();
    serde_json::to_string_pretty(&DiagnosticsExport {
        app_version: report.app_version,
        os: report.os,
        arch: report.arch,
        git_version: report.git_version,
        settings: &exported_settings,
        project_count: report.project_count,
        status_counts: report.status_counts,
        recent_git_calls: &recent_git_calls,
    })
    .map_err(|err| err.to_string())
}

fn project_status_counts(projects: &[Project]) -> BTreeMap<String, usize> {
    let mut counts = BTreeMap::new();
    for project in projects {
        let key = match serde_json::to_value(&project.project_status) {
            Ok(serde_json::Value::String(name)) => name,
            _ => "unknown".to_string(),
        };
        *counts.entry(key).or_insert(0) += 1;
    }
    counts
}

#[tauri::command]
pub async fn export_diagnostics(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let default_name = format!(
        "gittree-diagnostics-{}.json",
        chrono::Local::now().format("%Y-%m-%d")
    );
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name(&default_name)
        .save_file(move |file| {
            let path = file.and_then(|f| f.into_path().ok());
            let _ = tx.send(path);
        });

    let Some(target_path) = rx.await.map_err(|err| err.to_string())? else {
        return Ok(None);
    };

    let store = state.store.clone();
    let json = tokio::task::spawn_blocking(move || {
        let settings = store.load_settings();
        let projects = store.load_projects();
        let counts = project_status_counts(&projects);
        let git_version = GitCli::git_version();
        let calls = GitCli::recent_git_calls();
        let home_dir = dirs::home_dir().map(|home| home.to_string_lossy().into_owned());
        render_diagnostics_json(DiagnosticsReport {
            app_version: env!("CARGO_PKG_VERSION"),
            os: std::env::consts::OS,
            arch: std::env::consts::ARCH,
            git_version: &git_version,
            settings: &settings,
            project_count: projects.len(),
            status_counts: &counts,
            calls: &calls,
            home_dir: home_dir.as_deref(),
        })
    })
    .await
    .map_err(|err| err.to_string())??;

    std::fs::write(&target_path, json).map_err(|err| err.to_string())?;
    Ok(Some(target_path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn export_workspace_bundle(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let default_name = format!(
        "gittree-backup-{}.json",
        chrono::Local::now().format("%Y-%m-%d")
    );
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name(&default_name)
        .save_file(move |file| {
            let path = file.and_then(|f| f.into_path().ok());
            let _ = tx.send(path);
        });

    let Some(target_path) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };

    let json = state
        .store
        .export_backup_json()
        .map_err(|e| e.to_string())?;
    std::fs::write(&target_path, json).map_err(|e| e.to_string())?;
    Ok(Some(target_path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn import_workspace_bundle(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<WorkspaceImportResult>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("JSON", &["json"])
        .pick_file(move |file| {
            let path = file.and_then(|f| f.into_path().ok());
            let _ = tx.send(path);
        });

    let Some(source_path) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };

    let meta = std::fs::metadata(&source_path).map_err(|e| e.to_string())?;
    if meta.len() > 10 * 1024 * 1024 {
        return Err("Backup file exceeds 10MB limit".to_string());
    }

    let bytes = std::fs::read(&source_path).map_err(|e| e.to_string())?;
    let result = state
        .store
        .import_backup_bytes(&bytes)
        .map_err(|e| e.to_string())?;

    let paths: Vec<PathBuf> = state
        .store
        .load_projects()
        .into_iter()
        .map(|p| PathBuf::from(&p.local_path))
        .collect();
    state.watcher.sync_paths(paths);

    Ok(Some(result))
}

#[tauri::command]
pub async fn pick_directory(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let res = folder.map(|f| f.to_string());
        let _ = tx.send(res);
    });
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pick_sourcetree_file(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("SourceTree Bookmarks", &["xml", "plist"])
        .add_filter("All Files", &["*"])
        .pick_file(move |file| {
            let path = file
                .and_then(|f| f.into_path().ok())
                .map(|p| p.to_string_lossy().to_string());
            let _ = tx.send(path);
        });
    rx.await.map_err(|e| e.to_string())
}

fn shell_meta_rejected(value: &str) -> bool {
    value.chars().any(|ch| {
        ch.is_control() || matches!(ch, '"' | '\'' | '`' | '|' | '&' | '<' | '>' | '^' | '%')
    })
}

/// Build an http(s) URL that is safe to hand to a browser opener.
/// Quotes and shell metacharacters are refused so Windows cannot be asked to parse them.
pub(crate) fn external_http_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    let http_url = if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        trimmed.trim_end_matches(".git").to_string()
    } else if let Some(rest) = trimmed.strip_prefix("git@") {
        if let Some((host, path)) = rest.split_once(':') {
            format!("https://{host}/{}", path.trim_end_matches(".git"))
        } else {
            return Err("Unsupported remote URL format".to_string());
        }
    } else {
        return Err("Only http/https or git@ remote URLs can be opened".to_string());
    };
    if !(http_url.starts_with("https://") || http_url.starts_with("http://"))
        || shell_meta_rejected(&http_url)
        || http_url.contains(' ')
    {
        return Err("Unsupported remote URL format".to_string());
    }
    Ok(http_url)
}

fn launch_with_editor(editor_pref: &str, target: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let app_name = match editor_pref {
            "vscode" => Some("Visual Studio Code"),
            "cursor" => Some("Cursor"),
            "zed" => Some("Zed"),
            "idea" => Some("IntelliJ IDEA"),
            _ => None,
        };
        let mut cmd = std::process::Command::new("open");
        if let Some(app) = app_name {
            cmd.arg("-a").arg(app);
        }
        cmd.arg(target).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let bin = match editor_pref {
            "vscode" => "code",
            "cursor" => "cursor",
            "zed" => "zed",
            "idea" => "idea64",
            _ => "explorer",
        };
        let mut cmd = std::process::Command::new(bin);
        cmd.arg(target);
        if bin != "explorer" {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let bin = match editor_pref {
            "vscode" => "code",
            "cursor" => "cursor",
            "zed" => "zed",
            "idea" => "idea",
            _ => "xdg-open",
        };
        std::process::Command::new(bin)
            .arg(target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn open_in_editor(state: State<'_, AppState>, path: String) -> Result<(), String> {
    ensure_registered_repo(&state, &path)?;
    let target = Path::new(&path);
    if !target.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    let settings = state.store.load_settings();
    launch_with_editor(settings.default_editor.as_str(), target)
}

#[tauri::command]
pub async fn open_in_terminal(state: State<'_, AppState>, path: String) -> Result<(), String> {
    ensure_registered_repo(&state, &path)?;
    if !Path::new(&path).exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    let settings = state.store.load_settings();
    let app_pref = settings.default_terminal.as_str();

    #[cfg(target_os = "macos")]
    {
        let app_name = match app_pref {
            "iterm" => "iTerm",
            "warp" => "Warp",
            "ghostty" => "Ghostty",
            "vscode" => "Visual Studio Code",
            _ => "Terminal",
        };
        std::process::Command::new("open")
            .arg("-a")
            .arg(app_name)
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        let res = match app_pref {
            "wt" => std::process::Command::new("wt").args(["-d", &path]).spawn(),
            "powershell" => std::process::Command::new("powershell")
                .arg("-NoExit")
                .current_dir(&path)
                .spawn(),
            "git_bash" => std::process::Command::new(r"C:\Program Files\Git\git-bash.exe")
                .arg(format!("--cd={path}"))
                .spawn()
                .or_else(|_| {
                    std::process::Command::new("git-bash")
                        .arg(format!("--cd={path}"))
                        .spawn()
                }),
            _ => std::process::Command::new("cmd")
                .arg("/K")
                .current_dir(&path)
                .spawn(),
        };
        res.map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let res = match app_pref {
            "gnome_terminal" => std::process::Command::new("gnome-terminal")
                .arg("--working-directory")
                .arg(&path)
                .spawn(),
            "konsole" => std::process::Command::new("konsole")
                .args(["--workdir", &path])
                .spawn(),
            "alacritty" => std::process::Command::new("alacritty")
                .args(["--working-directory", &path])
                .spawn(),
            "kitty" => std::process::Command::new("kitty")
                .args(["--directory", &path])
                .spawn(),
            "warp" => std::process::Command::new("warp-terminal")
                .current_dir(&path)
                .spawn(),
            "ghostty" => std::process::Command::new("ghostty")
                .arg(format!("--working-directory={path}"))
                .spawn(),
            _ => std::process::Command::new("x-terminal-emulator")
                .arg("--working-directory")
                .arg(&path)
                .spawn()
                .or_else(|_| {
                    std::process::Command::new("gnome-terminal")
                        .arg("--working-directory")
                        .arg(&path)
                        .spawn()
                })
                .or_else(|_| {
                    std::process::Command::new("konsole")
                        .args(["--workdir", &path])
                        .spawn()
                }),
        };
        res.map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn open_in_finder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    ensure_registered_repo(&state, &path)?;
    if !Path::new(&path).exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) {
    crate::hide_main_window(&app);
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    check_github_latest_release(env!("CARGO_PKG_VERSION")).await
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let http_url = external_http_url(&url)?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&http_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&http_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&http_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn resolve_safe_repo_path(repo_path: &str, file_path: &str) -> Result<PathBuf, String> {
    let repo = Path::new(repo_path);
    if !repo.is_dir() {
        return Err(format!("Repository directory does not exist: {repo_path}"));
    }
    let repo_root = repo
        .canonicalize()
        .map_err(|err| format!("Cannot resolve repository path: {err}"))?;

    let rel = Path::new(file_path.trim());
    if rel.as_os_str().is_empty() || rel.is_absolute() {
        return Err("Invalid relative file path".to_string());
    }

    let mut current = repo_root.clone();
    for comp in rel.components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(part) => {
                let name = part.to_string_lossy();
                if name == ".git" || name.contains('\0') {
                    return Err("Refusing to use a .git path".to_string());
                }
                current.push(part);
                match std::fs::symlink_metadata(&current) {
                    Ok(meta) if meta.file_type().is_symlink() => {
                        return Err("Symlinks are not allowed in repository file paths".to_string());
                    }
                    Ok(_) | Err(_) => {}
                }
            }
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Path traversal is not allowed".to_string());
            }
        }
    }

    if current.exists() {
        let canonical = current
            .canonicalize()
            .map_err(|err| format!("Cannot resolve file path: {err}"))?;
        if canonical != repo_root && !canonical.starts_with(&repo_root) {
            return Err("Path escapes the repository".to_string());
        }
    }
    Ok(current)
}

#[tauri::command]
pub async fn git_stop_tracking(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stop_tracking(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_resolve_conflict(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    strategy: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        GitCli::resolve_conflict(&path, &file_path, &strategy)
    })
    .await
}

#[tauri::command]
pub async fn get_conflict_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<crate::models::ConflictFile, String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_conflict_file(&path, &file_path))
        .await
        .map_err(|err| err.to_string())?
}

fn content_has_conflict_markers(content: &str) -> bool {
    content.lines().any(|line| {
        let trimmed = line.trim_start();
        trimmed.starts_with("<<<<<<<") || trimmed.starts_with(">>>>>>>")
    })
}

/// Write the merged text of a conflicted file, and stage it once no markers remain.
/// Only paths that are still unmerged text conflicts can be written.
pub(crate) fn save_conflict_resolution_sync(
    repo_path: &Path,
    file_path: &str,
    content: &str,
    stage: bool,
) -> Result<(), String> {
    let info = GitReader::get_conflict_file(repo_path, file_path)?;
    if info.is_binary {
        return Err("Binary conflicts cannot be saved as text".to_string());
    }
    if stage && content_has_conflict_markers(content) {
        return Err("Unresolved conflict markers remain".to_string());
    }
    let target = repo_path.join(file_path);
    GitReader::write_file_atomic(&target, content.as_bytes())?;
    if stage {
        let result = GitCli::stage_file(repo_path, file_path);
        if !result.success {
            return Err(if result.stderr.is_empty() {
                "Failed to stage the resolved file".to_string()
            } else {
                result.stderr
            });
        }
    }
    Ok(())
}

/// Settle a modify/delete conflict by keeping the surviving side or deleting the file.
pub(crate) fn resolve_delete_conflict_sync(
    repo_path: &Path,
    file_path: &str,
    keep: bool,
) -> Result<(), String> {
    use crate::models::ConflictKind;

    let info = GitReader::get_conflict_file(repo_path, file_path)?;
    if !matches!(
        info.conflict_kind,
        ConflictKind::DeletedByUs | ConflictKind::DeletedByThem
    ) {
        return Err("This file is not a delete conflict".to_string());
    }
    if keep {
        let bytes = GitReader::conflict_survivor_bytes(repo_path, file_path)?;
        GitReader::write_file_atomic(&repo_path.join(file_path), &bytes)?;
        let result = GitCli::stage_file(repo_path, file_path);
        if !result.success {
            return Err(if result.stderr.is_empty() {
                "Failed to stage the kept file".to_string()
            } else {
                result.stderr
            });
        }
        return Ok(());
    }
    let result = GitCli::run_git(
        repo_path,
        &["rm", "-f", "--", file_path],
        Duration::from_secs(15),
    );
    if result.success {
        Ok(())
    } else {
        Err(if result.stderr.is_empty() {
            "Failed to delete the conflicted file".to_string()
        } else {
            result.stderr
        })
    }
}

#[tauri::command]
pub async fn save_conflict_resolution(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    content: String,
    stage: bool,
) -> Result<(), String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        save_conflict_resolution_sync(&path, &file_path, &content, stage)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn checkout_conflict_style(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    style: String,
) -> Result<(), String> {
    if style != "diff3" {
        return Err("Only the diff3 conflict style can be regenerated".to_string());
    }
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(&repo_path);
    run_trusted_git(&state, &repo_path, move || {
        let result = GitCli::run_git(
            &path,
            &["checkout", "--conflict=diff3", "--", &file_path],
            Duration::from_secs(15),
        );
        if result.success {
            Ok(())
        } else {
            Err(if result.stderr.is_empty() {
                "Failed to regenerate conflict markers".to_string()
            } else {
                result.stderr
            })
        }
    })
    .await?
}

#[tauri::command]
pub async fn resolve_delete_conflict(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    keep: bool,
) -> Result<(), String> {
    ensure_registered_repo(&state, &repo_path)?;
    resolve_safe_repo_path(&repo_path, &file_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || resolve_delete_conflict_sync(&path, &file_path, keep))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn get_file_history(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    limit: Option<usize>,
) -> Result<Vec<CommitInfo>, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    let max_count = limit.unwrap_or(100);
    tokio::task::spawn_blocking(move || GitCli::get_file_history(&path, &file_path, max_count))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_file_blame(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    revision: Option<String>,
) -> Result<FileBlameResult, String> {
    ensure_registered_repo(&state, &repo_path)?;
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::get_file_blame(&path, &file_path, revision.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_repo_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<(), String> {
    ensure_registered_repo(&state, &repo_path)?;
    let target = resolve_safe_repo_path(&repo_path, &file_path)?;
    if !target.exists() {
        return Err(format!("File does not exist: {file_path}"));
    }
    let meta = std::fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        return Err("Refusing to delete a directory".to_string());
    }
    std::fs::remove_file(&target).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn open_repo_file(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<(), String> {
    ensure_registered_repo(&state, &repo_path)?;
    let target = resolve_safe_repo_path(&repo_path, &file_path)?;
    if !target.exists() {
        return Err(format!("File does not exist: {file_path}"));
    }
    let settings = state.store.load_settings();
    launch_with_editor(settings.default_editor.as_str(), &target)
}

#[tauri::command]
pub async fn reveal_file_in_finder(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> Result<(), String> {
    ensure_registered_repo(&state, &repo_path)?;
    let target = resolve_safe_repo_path(&repo_path, &file_path)?;
    let repo_root = PathBuf::from(&repo_path);

    let existing_ancestor = {
        let mut cursor = target.as_path();
        while !cursor.exists() {
            match cursor.parent() {
                Some(parent) => cursor = parent,
                None => break,
            }
        }
        if cursor.exists() {
            cursor.to_path_buf()
        } else {
            repo_root
        }
    };

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if target.exists() {
            cmd.arg("-R").arg(&target);
        } else {
            cmd.arg(&existing_ancestor);
        }
        cmd.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer");
        if target.exists() {
            cmd.arg(format!("/select,{}", target.to_string_lossy()));
        } else {
            cmd.arg(&existing_ancestor);
        }
        cmd.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_dir() {
            target
        } else {
            target
                .parent()
                .filter(|p| p.exists())
                .map(|p| p.to_path_buf())
                .unwrap_or(existing_ancestor)
        };
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn external_http_url_rejects_shell_metacharacters() {
        assert_eq!(
            external_http_url("https://github.com/acme/app.git").expect("https"),
            "https://github.com/acme/app"
        );
        assert_eq!(
            external_http_url("git@github.com:acme/app.git").expect("scp"),
            "https://github.com/acme/app"
        );
        assert!(external_http_url("https://example.com/\"&calc").is_err());
        assert!(external_http_url("https://example.com/%COMSPEC%").is_err());
        assert!(external_http_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn test_delete_local_repository_removes_git_checkout_only() {
        let root = tempdir().expect("tempdir");
        let repo = root.path().join("demo");
        std::fs::create_dir_all(repo.join(".git")).expect("mkdir git");
        std::fs::write(repo.join("README.md"), "hi\n").expect("write");

        delete_local_repository(&repo, &[]).expect("delete repo");
        assert!(!repo.exists());

        let plain = root.path().join("notes");
        std::fs::create_dir_all(&plain).expect("mkdir plain");
        let rejected = delete_local_repository(&plain, &[]).expect_err("not a repo");
        assert!(rejected.contains("not a Git repository"));
        assert!(plain.exists());

        let parent = root.path().join("parent");
        let nested = parent.join("nested");
        std::fs::create_dir_all(parent.join(".git")).expect("parent git");
        std::fs::create_dir_all(nested.join(".git")).expect("nested git");
        let rejected =
            delete_local_repository(&parent, std::slice::from_ref(&nested)).expect_err("nested");
        assert!(rejected.contains("inside this folder"));
        assert!(parent.exists());
    }

    #[test]
    fn test_resolve_safe_repo_path_rejects_traversal() {
        let dir = tempdir().expect("tempdir");
        let root = dir.path().to_string_lossy().to_string();
        assert!(resolve_safe_repo_path(&root, "../secret").is_err());
        assert!(resolve_safe_repo_path(&root, "/etc/passwd").is_err());
        assert!(resolve_safe_repo_path(&root, "").is_err());
        assert!(resolve_safe_repo_path(&root, ".git/config").is_err());
        let ok = resolve_safe_repo_path(&root, "src/main.rs").expect("valid relative path");
        let root_canon = dir.path().canonicalize().expect("canonical root");
        assert_eq!(ok, root_canon.join("src/main.rs"));

        #[cfg(unix)]
        {
            let link = dir.path().join("escape");
            std::os::unix::fs::symlink("/tmp", &link).expect("symlink");
            assert!(resolve_safe_repo_path(&root, "escape/secret").is_err());
        }
    }

    #[test]
    fn test_diagnostics_export_redacts_secrets_clone_dir_and_home() {
        let settings = AppSettings {
            default_clone_dir: "/Users/me/secret-clones".into(),
            scan_directories: vec!["/work".into(), "/Users/me/code".into()],
            ..AppSettings::default()
        };
        let mut counts = BTreeMap::new();
        counts.insert("ready".to_string(), 2usize);
        let calls = vec![GitCallRecord {
            args: vec![
                "clone".into(),
                "https://user:sekret@github.com/acme/app.git".into(),
                "http.extraHeader=Authorization: Bearer sekret".into(),
                "/Users/me/code/app".into(),
            ],
            duration_ms: 12,
            code: 0,
            stderr: "fatal: https://user:sekret@github.com/acme/app.git\n".into(),
        }];
        let json = render_diagnostics_json(DiagnosticsReport {
            app_version: "0.1.0",
            os: "test-os",
            arch: "test-arch",
            git_version: "git version 2.0",
            settings: &settings,
            project_count: 2,
            status_counts: &counts,
            calls: &calls,
            home_dir: Some("/Users/me/"),
        })
        .expect("json");
        assert!(!json.contains("sekret"), "{json}");
        assert!(!json.contains("secret-clones"), "{json}");
        assert!(!json.contains("/Users/me"), "{json}");
        assert!(json.contains("~/code/app"), "{json}");
        assert!(json.contains("/work"));
        assert!(json.contains("https://***@github.com/acme/app.git"));
        assert!(json.contains("\"ready\": 2"));
    }

    fn init_committed_repo(path: &std::path::Path) {
        let repo = git2::Repository::init(path).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        std::fs::write(path.join("README.md"), "hi\n").expect("write");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new("README.md")).expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = git2::Signature::now("Tester", "tester@example.com").expect("sig");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("commit");
    }

    #[test]
    fn trusted_repository_includes_its_linked_worktree_only() {
        let root = tempdir().expect("tempdir");
        let main = root.path().join("main");
        let worktree = root.path().join("feature-wt");
        let other = root.path().join("other");
        std::fs::create_dir_all(&main).expect("main");
        std::fs::create_dir_all(&other).expect("other");
        init_committed_repo(&main);
        init_committed_repo(&other);
        let added = std::process::Command::new("git")
            .args([
                "worktree",
                "add",
                "-b",
                "feature",
                worktree.to_str().expect("worktree path"),
            ])
            .current_dir(&main)
            .status()
            .expect("git worktree");
        assert!(added.success());

        let trusted = vec![main.clone()];
        assert!(path_is_trusted(&main, &trusted));
        assert!(path_is_trusted(&worktree, &trusted));
        assert!(!path_is_trusted(&other, &trusted));
        assert!(!path_is_trusted(&main, &[]));
    }
}
