use crate::git::{graph::GraphNode, GitCli, GitGraph, GitPool, GitReader};
use crate::importer::BitGitImporter;
use crate::models::{
    normalize_labels, AppSettings, BranchInfo, CommitInfo, DiffFile, FileChange, GitExecResult,
    Project, StashInfo, TagInfo,
};
use crate::scanner::RepositoryScanner;
use crate::store::ProjectStore;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

pub struct AppState {
    pub store: Arc<ProjectStore>,
    pub git_pool: Arc<GitPool>,
}

#[tauri::command]
pub async fn list_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    Ok(state.store.load_projects())
}

#[tauri::command]
pub async fn upsert_project(state: State<'_, AppState>, project: Project) -> Result<(), String> {
    state
        .store
        .upsert_project(project)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_project(state: State<'_, AppState>, project_id: String) -> Result<(), String> {
    state
        .store
        .delete_project(&project_id)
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
pub async fn toggle_archive(state: State<'_, AppState>, project_id: String) -> Result<bool, String> {
    state
        .store
        .toggle_archive(&project_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn scan_directory(
    path: String,
    max_depth: usize,
) -> Result<Vec<Project>, String> {
    let p = PathBuf::from(path);
    let scanner = RepositoryScanner::new(max_depth);
    tokio::task::spawn_blocking(move || scanner.scan_path(&p))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_bitgit_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    let cache_path = BitGitImporter::locate_bitgit_cache()
        .ok_or_else(|| "Could not locate BitGit cache on this system".to_string())?;

    let imported = BitGitImporter::import_from_file(&cache_path).map_err(|e| e.to_string())?;
    for p in &imported {
        let _ = state.store.upsert_project(p.clone());
    }
    Ok(imported)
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
pub async fn get_branches(repo_path: String) -> Result<Vec<BranchInfo>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_branches(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_tags(repo_path: String) -> Result<Vec<TagInfo>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_tags(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_stashes(repo_path: String) -> Result<Vec<StashInfo>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_stashes(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_commits(
    repo_path: String,
    limit: usize,
    skip: usize,
) -> Result<Vec<CommitInfo>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_commits(&path, limit, skip))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_status_files(repo_path: String) -> Result<Vec<FileChange>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_status_files(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_file_diff(
    repo_path: String,
    file_path: String,
    staged: bool,
) -> Result<DiffFile, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitReader::get_file_diff(&path, &file_path, staged))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_fetch(repo_path: String, remote: String) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::fetch(&path, &remote))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_pull(
    repo_path: String,
    remote: String,
    branch: Option<String>,
    rebase: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::pull(&path, &remote, branch.as_deref(), rebase)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_push(
    repo_path: String,
    remote: String,
    branch: Option<String>,
    set_upstream: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::push(&path, &remote, branch.as_deref(), set_upstream)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_stage_file(repo_path: String, file_path: String) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stage_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_unstage_file(
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::unstage_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_discard_file(
    repo_path: String,
    file_path: String,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::discard_file(&path, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_commit(
    repo_path: String,
    message: String,
    amend: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::commit(&path, &message, amend))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_checkout(
    repo_path: String,
    target: String,
    is_new: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::checkout(&path, &target, is_new))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_create_tag(
    repo_path: String,
    tag_name: String,
    message: Option<String>,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::create_tag(&path, &tag_name, message.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_stash(
    repo_path: String,
    message: Option<String>,
    include_untracked: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        GitCli::stash(&path, message.as_deref(), include_untracked)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_stash_pop(repo_path: String, index: usize) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stash_pop(&path, index))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_commit_graph(
    repo_path: String,
    limit: usize,
    skip: usize,
) -> Result<Vec<GraphNode>, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitGraph::build_graph(&path, limit, skip))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_create_branch(
    repo_path: String,
    branch_name: String,
    checkout: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || {
        if checkout {
            GitCli::checkout(&path, &branch_name, true)
        } else {
            GitCli::run_git(&path, &["branch", &branch_name], std::time::Duration::from_secs(10))
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_delete_branch(
    repo_path: String,
    branch_name: String,
    force: bool,
) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::delete_branch(&path, &branch_name, force))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_delete_tag(repo_path: String, tag_name: String) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::delete_tag(&path, &tag_name))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_stash_drop(repo_path: String, index: usize) -> Result<GitExecResult, String> {
    let path = PathBuf::from(repo_path);
    tokio::task::spawn_blocking(move || GitCli::stash_drop(&path, index))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.store.load_settings())
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    state.store.save_settings(&settings).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_in_terminal(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-a")
            .arg("Terminal")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "cmd", "/K", "cd", "/D", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("x-terminal-emulator")
            .arg("--working-directory")
            .arg(&path)
            .spawn()
            .or_else(|_| {
                std::process::Command::new("gnome-terminal")
                    .arg("--working-directory")
                    .arg(&path)
                    .spawn()
            })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
