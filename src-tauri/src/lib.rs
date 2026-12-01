pub mod commands;
pub mod git;
pub mod importer;
pub mod models;
pub mod scanner;
pub mod store;
pub mod updater;
pub mod watcher;

use commands::AppState;
use git::GitPool;
use std::sync::Arc;
use store::ProjectStore;
use tauri::Manager;
use watcher::RepoWatcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(ProjectStore::default_store().expect("Failed to initialize store"));
    let git_pool = Arc::new(GitPool::new(6));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let watcher = Arc::new(RepoWatcher::new(app.handle().clone()));
            let initial_paths = store
                .load_projects()
                .into_iter()
                .map(|p| std::path::PathBuf::from(&p.local_path))
                .collect();
            watcher.sync_paths(initial_paths);

            app.manage(AppState {
                store: store.clone(),
                git_pool: git_pool.clone(),
                watcher,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_projects,
            commands::upsert_project,
            commands::delete_project,
            commands::reorder_projects,
            commands::set_project_labels,
            commands::set_project_description,
            commands::toggle_favorite,
            commands::toggle_archive,
            commands::set_project_trust,
            commands::scan_directory,
            commands::preview_sourcetree_projects,
            commands::import_sourcetree_projects,
            commands::git_clone,
            commands::refresh_project_status,
            commands::refresh_all_projects,
            commands::auto_fetch_projects,
            commands::get_workspace_activity,
            commands::scan_workspace_hygiene,
            commands::get_project_sparklines,
            commands::get_project_worktrees,
            commands::git_run_gc,
            commands::git_unset_local_identity,
            commands::get_branches,
            commands::get_remotes,
            commands::git_remote_add,
            commands::git_remote_remove,
            commands::git_remote_rename,
            commands::git_remote_set_url,
            commands::get_submodules,
            commands::git_submodule_update,
            commands::git_submodule_sync,
            commands::git_submodule_add,
            commands::git_submodule_remove,
            commands::get_tags,
            commands::get_stashes,
            commands::get_worktrees,
            commands::git_add_worktree,
            commands::git_remove_worktree,
            commands::git_prune_worktrees,
            commands::get_reflog,
            commands::get_repo_insights,
            commands::compare_refs,
            commands::get_compare_file_diff,
            commands::get_stash_diff,
            commands::get_commits,
            commands::get_commit_files,
            commands::get_commit_file_diff,
            commands::get_commit_graph,
            commands::get_status_files,
            commands::get_file_diff,
            commands::git_fetch,
            commands::git_pull,
            commands::git_push,
            commands::get_file_history,
            commands::get_file_blame,
            commands::git_stage_file,
            commands::git_unstage_file,
            commands::git_discard_file,
            commands::git_apply_hunk,
            commands::git_stop_tracking,
            commands::git_resolve_conflict,
            commands::get_conflict_file,
            commands::save_conflict_resolution,
            commands::checkout_conflict_style,
            commands::resolve_delete_conflict,
            commands::add_to_gitignore,
            commands::delete_repo_file,
            commands::open_repo_file,
            commands::reveal_file_in_finder,
            commands::git_commit,
            commands::git_checkout,
            commands::git_create_branch,
            commands::git_delete_branch,
            commands::git_delete_remote_branch,
            commands::git_set_branch_upstream,
            commands::git_merge,
            commands::git_cherry_pick,
            commands::git_revert_commit,
            commands::git_reset_to_commit,
            commands::git_rebase,
            commands::get_rebase_state,
            commands::get_rebase_commits,
            commands::git_interactive_rebase,
            commands::git_rebase_action,
            commands::get_bisect_state,
            commands::git_bisect_start,
            commands::git_bisect_step,
            commands::git_bisect_reset,
            commands::git_rename_branch,
            commands::git_create_tag,
            commands::git_push_tag,
            commands::git_delete_tag,
            commands::git_delete_remote_tag,
            commands::git_stash,
            commands::git_stash_apply,
            commands::git_stash_pop,
            commands::git_stash_drop,
            commands::get_settings,
            commands::save_settings,
            commands::get_global_git_identity,
            commands::set_global_git_identity,
            commands::get_diagnostics_info,
            commands::export_diagnostics,
            commands::export_workspace_bundle,
            commands::import_workspace_bundle,
            commands::pick_directory,
            commands::pick_sourcetree_file,
            commands::open_in_terminal,
            commands::open_in_editor,
            commands::open_in_finder,
            commands::open_external_url,
            commands::get_app_version,
            commands::check_for_updates,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
