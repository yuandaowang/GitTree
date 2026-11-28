pub mod commands;
pub mod git;
pub mod importer;
pub mod models;
pub mod scanner;
pub mod store;

use commands::AppState;
use git::GitPool;
use std::sync::Arc;
use store::ProjectStore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(ProjectStore::default_store().expect("Failed to initialize store"));
    let git_pool = Arc::new(GitPool::new(6));

    let app_state = AppState { store, git_pool };

    tauri::Builder::default()
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            commands::list_projects,
            commands::upsert_project,
            commands::delete_project,
            commands::set_project_labels,
            commands::toggle_favorite,
            commands::toggle_archive,
            commands::scan_directory,
            commands::import_bitgit_projects,
            commands::refresh_project_status,
            commands::refresh_all_projects,
            commands::get_branches,
            commands::get_tags,
            commands::get_stashes,
            commands::get_commits,
            commands::get_commit_graph,
            commands::get_status_files,
            commands::get_file_diff,
            commands::git_fetch,
            commands::git_pull,
            commands::git_push,
            commands::git_stage_file,
            commands::git_unstage_file,
            commands::git_discard_file,
            commands::git_commit,
            commands::git_checkout,
            commands::git_create_branch,
            commands::git_delete_branch,
            commands::git_create_tag,
            commands::git_delete_tag,
            commands::git_stash,
            commands::git_stash_pop,
            commands::git_stash_drop,
            commands::get_settings,
            commands::save_settings,
            commands::open_in_terminal,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
