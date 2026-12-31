pub mod commands;
pub mod git;
pub mod importer;
pub mod models;
mod removal;
pub mod scanner;
pub mod store;
pub mod updater;
pub mod watcher;
#[cfg(windows)]
mod windows_editor;

use commands::AppState;
use git::GitPool;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use store::ProjectStore;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use watcher::RepoWatcher;

const TRAY_MENU_SHOW_ID: &str = "tray_show_main_window";
const TRAY_MENU_QUIT_ID: &str = "tray_quit_app";
const WINDOW_FOREGROUND_EVENT: &str = "gittree://window-foreground";

#[derive(Default)]
struct WindowVisibilityState {
    needs_foreground_repaint: AtomicBool,
}

pub(crate) struct TrayState {
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    available: AtomicBool,
    show_item: Mutex<Option<MenuItem<tauri::Wry>>>,
    quit_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

impl Default for TrayState {
    fn default() -> Self {
        Self {
            available: AtomicBool::new(false),
            show_item: Mutex::new(None),
            quit_item: Mutex::new(None),
        }
    }
}

pub(crate) fn tray_menu_labels(language: &str) -> (&'static str, &'static str) {
    let prefer_zh = match language {
        "zh-CN" => true,
        "en-US" => false,
        _ => std::env::var("LC_ALL")
            .or_else(|_| std::env::var("LANG"))
            .map(|val| val.to_lowercase().starts_with("zh"))
            .unwrap_or(false),
    };
    if prefer_zh {
        ("显示 GitTree", "退出 GitTree")
    } else {
        ("Show GitTree", "Quit GitTree")
    }
}

pub(crate) fn update_tray_menu_language(app: &tauri::AppHandle, language: &str) {
    let Some(tray_state) = app.try_state::<TrayState>() else {
        return;
    };
    let (show_label, quit_label) = tray_menu_labels(language);
    if let Ok(guard) = tray_state.show_item.lock() {
        if let Some(item) = guard.as_ref() {
            let _ = item.set_text(show_label);
        }
    }
    if let Ok(guard) = tray_state.quit_item.lock() {
        if let Some(item) = guard.as_ref() {
            let _ = item.set_text(quit_label);
        }
    };
}

pub(crate) fn can_hide_to_background(app: &tauri::AppHandle) -> bool {
    if cfg!(target_os = "macos") {
        true
    } else {
        app.try_state::<TrayState>()
            .map(|state| state.available.load(Ordering::Relaxed))
            .unwrap_or(false)
    }
}

pub(crate) fn show_main_window(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.show();

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let should_emit = app
            .try_state::<WindowVisibilityState>()
            .map(|state| state.needs_foreground_repaint.swap(false, Ordering::AcqRel))
            .unwrap_or(false);
        if should_emit {
            let _ = window.emit(WINDOW_FOREGROUND_EVENT, ());
        }
    }
}

pub(crate) fn hide_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Some(state) = app.try_state::<WindowVisibilityState>() {
        state
            .needs_foreground_repaint
            .store(true, Ordering::Release);
    }
    if !can_hide_to_background(app) {
        let _ = window.minimize();
        return;
    }

    #[cfg(target_os = "macos")]
    if window.is_fullscreen().unwrap_or(false) {
        let _ = app.hide();
        return;
    }

    let _ = window.hide();
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
fn setup_system_tray(app: &tauri::App, language: &str) -> tauri::Result<()> {
    let (show_label, quit_label) = tray_menu_labels(language);
    let show_item = MenuItem::with_id(app, TRAY_MENU_SHOW_ID, show_label, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, TRAY_MENU_QUIT_ID, quit_label, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("GitTree")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            TRAY_MENU_SHOW_ID => show_main_window(app),
            TRAY_MENU_QUIT_ID => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;

    if let Some(tray_state) = app.try_state::<TrayState>() {
        if let Ok(mut guard) = tray_state.show_item.lock() {
            *guard = Some(show_item);
        }
        if let Ok(mut guard) = tray_state.quit_item.lock() {
            *guard = Some(quit_item);
        }
        tray_state.available.store(true, Ordering::Relaxed);
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(ProjectStore::default_store().expect("Failed to initialize store"));
    let git_pool = Arc::new(GitPool::new(6));

    #[cfg(not(target_os = "macos"))]
    let builder =
        tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
    #[cfg(target_os = "macos")]
    let builder = tauri::Builder::default();

    let builder = match updater::update_public_key() {
        Some(key) => builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key).build()),
        None => builder,
    };
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(move |app| {
            let watcher = Arc::new(RepoWatcher::new(app.handle().clone()));
            watcher.sync_projects(&store);

            app.manage(TrayState::default());
            app.manage(WindowVisibilityState::default());

            #[cfg(not(target_os = "macos"))]
            {
                let language = store.load_settings().language;
                if let Err(err) = setup_system_tray(app, &language) {
                    eprintln!("Failed to initialize system tray: {err}");
                }
            }

            app.manage(AppState {
                store: store.clone(),
                git_pool: git_pool.clone(),
                watcher,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if can_hide_to_background(window.app_handle()) {
                        api.prevent_close();
                        hide_main_window(window.app_handle());
                    }
                }
                tauri::WindowEvent::Focused(false) => {
                    if let Some(state) = window.app_handle().try_state::<WindowVisibilityState>() {
                        state
                            .needs_foreground_repaint
                            .store(true, Ordering::Release);
                    }
                }
                tauri::WindowEvent::Focused(true) => {
                    let should_emit = window
                        .app_handle()
                        .try_state::<WindowVisibilityState>()
                        .map(|state| state.needs_foreground_repaint.swap(false, Ordering::AcqRel))
                        .unwrap_or(false);
                    if should_emit {
                        let _ = window.emit(WINDOW_FOREGROUND_EVENT, ());
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_projects,
            commands::upsert_project,
            commands::prepare_project_removal,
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
            commands::run_hygiene_action,
            commands::check_repository_integrity,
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
            commands::get_index_flags,
            commands::set_index_flag,
            commands::get_status_files,
            commands::get_file_diff,
            commands::git_fetch,
            commands::git_fetch_interactive,
            commands::git_check_push,
            git::transfer::cancel_git_transfer,
            commands::git_pull,
            commands::git_push,
            commands::git_card_sync,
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
            commands::preview_remote_reset,
            commands::git_reset_to_remote,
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
            commands::hide_main_window,
            commands::check_for_updates,
            updater::install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show_main_window(app_handle);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::tray_menu_labels;

    #[test]
    fn tray_menu_labels_respects_explicit_language() {
        assert_eq!(tray_menu_labels("zh-CN"), ("显示 GitTree", "退出 GitTree"));
        assert_eq!(tray_menu_labels("en-US"), ("Show GitTree", "Quit GitTree"));
    }
}
