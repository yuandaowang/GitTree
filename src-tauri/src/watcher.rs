use crate::store::ProjectStore;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub struct RepoWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_roots: Arc<Mutex<HashSet<PathBuf>>>,
    /// Maps linked-worktree `.git/worktrees/<name>` gitdirs to the watched worktree root,
    /// and tracks extra gitdir paths watched outside the main project roots.
    gitdir_to_root: Arc<Mutex<HashMap<PathBuf, PathBuf>>>,
    watched_gitdirs: Mutex<HashSet<PathBuf>>,
}

/// Read `.git` pointer file (`gitdir: ...`) when `root` is a linked worktree.
fn resolve_linked_gitdir(root: &Path) -> Option<PathBuf> {
    let dot_git = root.join(".git");
    if !dot_git.is_file() {
        return None;
    }
    let content = std::fs::read_to_string(&dot_git).ok()?;
    let raw = content
        .lines()
        .find_map(|line| line.trim().strip_prefix("gitdir:"))?
        .trim();
    if raw.is_empty() {
        return None;
    }
    let target = PathBuf::from(raw);
    let resolved = if target.is_absolute() {
        target
    } else {
        root.join(target)
    };
    Some(resolved.canonicalize().unwrap_or(resolved))
}

fn contains_segment_pair(s: &str, a: &str, b: &str) -> bool {
    let forward = format!("/{a}/{b}");
    let backward = format!("\\{a}\\{b}");
    s.contains(&forward) || s.contains(&backward)
}

fn is_worktree_metadata_path(s: &str) -> bool {
    contains_segment_pair(s, ".git", "worktrees")
}

fn is_noisy_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    if contains_segment_pair(&s, ".git", "objects")
        || contains_segment_pair(&s, ".git", "logs")
        || s.contains("/node_modules/")
        || s.contains("\\node_modules\\")
        || s.contains("/target/")
        || s.contains("\\target\\")
        || s.ends_with(".DS_Store")
        || s.ends_with(".lock")
        || s.ends_with(".tmp")
    {
        return true;
    }

    // Filter transient staging/editor scratch writes inside `.git/worktrees/<name>/...`
    // while keeping structural files (`gitdir`, `HEAD`, `index`) eligible for worktree routing.
    if is_worktree_metadata_path(&s) {
        let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        return matches!(
            file_name,
            "COMMIT_EDITMSG" | "ORIG_HEAD" | "FETCH_HEAD" | "AUTO_MERGE" | "SQUASH_MSG"
        );
    }

    false
}

/// Resolve which watched repository root (if any) owns `changed`.
/// Linked worktree gitdir events take precedence over parent `.git` roots so activity
/// inside `.git/worktrees/<name>` routes to that worktree (or is suppressed if unwatched)
/// instead of triggering spurious main-repo refreshes.
fn find_matching_root(
    changed: &Path,
    roots: &HashSet<PathBuf>,
    gitdir_to_root: &HashMap<PathBuf, PathBuf>,
) -> Option<PathBuf> {
    if let Some((_, wt_root)) = gitdir_to_root
        .iter()
        .filter(|(gitdir, _)| changed.starts_with(gitdir.as_path()))
        .max_by_key(|(gitdir, _)| gitdir.as_os_str().len())
    {
        return Some(wt_root.clone());
    }

    if is_worktree_metadata_path(&changed.to_string_lossy()) {
        // Only emit main-repo event if the worktree directory itself was created/removed (`gitdir`),
        // not on every staging/index/HEAD churn from a parallel linked worktree.
        let file_name = changed.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if file_name != "gitdir" {
            return None;
        }
    }

    roots
        .iter()
        .filter(|root| changed.starts_with(root.as_path()))
        .max_by_key(|root| root.as_os_str().len())
        .cloned()
}

impl RepoWatcher {
    pub fn new(app: AppHandle) -> Self {
        let watched_roots: Arc<Mutex<HashSet<PathBuf>>> = Arc::new(Mutex::new(HashSet::new()));
        let gitdir_to_root: Arc<Mutex<HashMap<PathBuf, PathBuf>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let pending: Arc<Mutex<HashMap<PathBuf, Instant>>> = Arc::new(Mutex::new(HashMap::new()));

        let roots_cb = watched_roots.clone();
        let gitdirs_cb = gitdir_to_root.clone();
        let pending_cb = pending.clone();

        let watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            let Ok(event) = res else { return };
            if event.paths.iter().all(|p| is_noisy_path(p)) {
                return;
            }
            let Ok(roots) = roots_cb.lock() else { return };
            let Ok(gitdirs) = gitdirs_cb.lock() else {
                return;
            };
            let mut matched = HashSet::new();
            for p in &event.paths {
                if is_noisy_path(p) {
                    continue;
                }
                if let Some(root) = find_matching_root(p, &roots, &gitdirs) {
                    matched.insert(root);
                }
            }
            drop(gitdirs);
            drop(roots);

            if !matched.is_empty() {
                if let Ok(mut map) = pending_cb.lock() {
                    let now = Instant::now();
                    for root in matched {
                        map.insert(root, now);
                    }
                }
            }
        })
        .ok();

        // Debounce worker: flush changed repo paths after 350ms quiet window
        let pending_worker = pending;
        let active_roots = watched_roots.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(180)).await;
                let ready: Vec<PathBuf> = {
                    let Ok(mut map) = pending_worker.lock() else {
                        continue;
                    };
                    let now = Instant::now();
                    let due: Vec<PathBuf> = map
                        .iter()
                        .filter(|(_, ts)| now.duration_since(**ts) >= Duration::from_millis(350))
                        .map(|(path, _)| path.clone())
                        .collect();
                    for p in &due {
                        map.remove(p);
                    }
                    due
                };

                for path in ready {
                    if !active_roots.lock().is_ok_and(|roots| roots.contains(&path)) {
                        continue;
                    }
                    let path_str = path.to_string_lossy().to_string();
                    let _ = app.emit("repo-changed", path_str);
                }
            }
        });

        Self {
            watcher: Mutex::new(watcher),
            watched_roots,
            gitdir_to_root,
            watched_gitdirs: Mutex::new(HashSet::new()),
        }
    }

    pub fn sync_projects(&self, store: &ProjectStore) {
        // Serialize the snapshot with watcher changes so a concurrent sync cannot
        // reinstall a watch from an older project list.
        let Ok(mut guard) = self.watcher.lock() else {
            return;
        };
        let Some(ref mut watcher) = *guard else {
            return;
        };
        let desired: HashSet<PathBuf> = store
            .active_projects()
            .into_iter()
            .map(|project| PathBuf::from(project.local_path))
            .filter(|path| path.exists())
            .collect();

        // Resolve linked worktree gitdirs and determine which ones live outside already-watched roots.
        let mut desired_gitdir_map: HashMap<PathBuf, PathBuf> = HashMap::new();
        let mut desired_extra_gitdirs: HashSet<PathBuf> = HashSet::new();
        for root in &desired {
            if let Some(gitdir) = resolve_linked_gitdir(root) {
                let already_covered = desired.iter().any(|r| gitdir.starts_with(r.as_path()));
                if !already_covered && gitdir.exists() {
                    desired_extra_gitdirs.insert(gitdir.clone());
                }
                desired_gitdir_map.insert(gitdir, root.clone());
            }
        }

        let Ok(mut current) = self.watched_roots.lock() else {
            return;
        };
        let Ok(mut current_gitdirs) = self.watched_gitdirs.lock() else {
            return;
        };
        let Ok(mut gitdir_map_guard) = self.gitdir_to_root.lock() else {
            return;
        };
        // notify may wait for its callback during unwatch. Release callback locks first.
        let previous = std::mem::replace(&mut *current, desired.clone());
        *gitdir_map_guard = desired_gitdir_map;
        drop(gitdir_map_guard);
        drop(current);
        for old in previous.difference(&desired) {
            let _ = watcher.unwatch(old);
        }
        for old_gitdir in current_gitdirs.difference(&desired_extra_gitdirs) {
            let _ = watcher.unwatch(old_gitdir);
        }
        for new_path in desired.difference(&previous) {
            let _ = watcher.watch(new_path, RecursiveMode::Recursive);
        }
        for new_gitdir in desired_extra_gitdirs.difference(&current_gitdirs) {
            let _ = watcher.watch(new_gitdir, RecursiveMode::Recursive);
        }

        *current_gitdirs = desired_extra_gitdirs;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn test_is_noisy_path_filters_git_internals_and_worktree_scratch() {
        assert!(is_noisy_path(Path::new("/repo/.git/objects/ab/cdef")));
        assert!(is_noisy_path(Path::new("/repo/.git/logs/HEAD")));
        assert!(is_noisy_path(Path::new(
            "/repo/.git/worktrees/wt-1/COMMIT_EDITMSG"
        )));
        assert!(is_noisy_path(Path::new("/repo/.git/index.lock")));
        assert!(is_noisy_path(Path::new("/repo/node_modules/pkg/index.js")));
        assert!(!is_noisy_path(Path::new("/repo/src/main.rs")));
        assert!(!is_noisy_path(Path::new("/repo/.git/refs/heads/main")));
    }

    #[test]
    fn test_find_matching_root_isolates_linked_worktree_events() {
        let main_root = PathBuf::from("/workspace/app");
        let wt_root = PathBuf::from("/workspace/app-wt");
        let wt_gitdir = PathBuf::from("/workspace/app/.git/worktrees/wt-1");

        let mut roots = HashSet::new();
        roots.insert(main_root.clone());
        roots.insert(wt_root.clone());

        let mut gitdir_to_root = HashMap::new();
        gitdir_to_root.insert(wt_gitdir.clone(), wt_root.clone());

        // Event inside watched linked worktree's gitdir routes ONLY to wt_root, not main_root
        assert_eq!(
            find_matching_root(&wt_gitdir.join("index"), &roots, &gitdir_to_root),
            Some(wt_root.clone())
        );

        // Event inside an UNWATCHED sibling worktree's gitdir does NOT spam main_root
        assert_eq!(
            find_matching_root(
                Path::new("/workspace/app/.git/worktrees/unwatched/index"),
                &roots,
                &gitdir_to_root
            ),
            None
        );

        // Worktree registration file (`gitdir`) still notifies main_root
        assert_eq!(
            find_matching_root(
                Path::new("/workspace/app/.git/worktrees/unwatched/gitdir"),
                &roots,
                &gitdir_to_root
            ),
            Some(main_root)
        );
    }

    #[test]
    fn test_resolve_linked_gitdir_reads_relative_and_absolute_pointer() {
        let temp = TempDir::new().expect("tempdir");
        let main_gitdir = temp.path().join("main/.git/worktrees/feat");
        fs::create_dir_all(&main_gitdir).expect("create gitdir");

        let wt_dir = temp.path().join("wt-feat");
        fs::create_dir_all(&wt_dir).expect("create wt_dir");
        fs::write(
            wt_dir.join(".git"),
            format!("gitdir: {}\n", main_gitdir.display()),
        )
        .expect("write .git file");

        let resolved = resolve_linked_gitdir(&wt_dir).expect("should resolve gitdir");
        assert_eq!(
            resolved,
            main_gitdir.canonicalize().expect("canonicalize gitdir")
        );

        // Regular .git directory returns None
        let regular_repo = temp.path().join("regular");
        fs::create_dir_all(regular_repo.join(".git")).expect("create .git dir");
        assert!(resolve_linked_gitdir(&regular_repo).is_none());
    }
}
