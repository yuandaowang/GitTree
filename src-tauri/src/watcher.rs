use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub struct RepoWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_roots: Arc<Mutex<HashSet<PathBuf>>>,
}

fn is_noisy_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    s.contains("/.git/objects")
        || s.contains("\\.git\\objects")
        || s.contains("/.git/logs")
        || s.contains("\\.git\\logs")
        || s.contains("/node_modules/")
        || s.contains("\\node_modules\\")
        || s.contains("/target/")
        || s.contains("\\target\\")
        || s.ends_with(".DS_Store")
        || s.ends_with(".lock")
}

fn find_matching_root(changed: &Path, roots: &HashSet<PathBuf>) -> Option<PathBuf> {
    roots
        .iter()
        .find(|root| changed.starts_with(root.as_path()))
        .cloned()
}

impl RepoWatcher {
    pub fn new(app: AppHandle) -> Self {
        let watched_roots: Arc<Mutex<HashSet<PathBuf>>> = Arc::new(Mutex::new(HashSet::new()));
        let pending: Arc<Mutex<HashMap<PathBuf, Instant>>> = Arc::new(Mutex::new(HashMap::new()));

        let roots_cb = watched_roots.clone();
        let pending_cb = pending.clone();

        let watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            let Ok(event) = res else { return };
            if event.paths.iter().all(|p| is_noisy_path(p)) {
                return;
            }
            let Ok(roots) = roots_cb.lock() else { return };
            let mut matched = HashSet::new();
            for p in &event.paths {
                if is_noisy_path(p) {
                    continue;
                }
                if let Some(root) = find_matching_root(p, &roots) {
                    matched.insert(root);
                }
            }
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
                    let path_str = path.to_string_lossy().to_string();
                    let _ = app.emit("repo-changed", path_str);
                }
            }
        });

        Self {
            watcher: Mutex::new(watcher),
            watched_roots,
        }
    }

    pub fn sync_paths(&self, paths: Vec<PathBuf>) {
        let desired: HashSet<PathBuf> = paths.into_iter().filter(|p| p.exists()).collect();
        let Ok(mut current) = self.watched_roots.lock() else {
            return;
        };
        let Ok(mut guard) = self.watcher.lock() else {
            return;
        };
        let Some(ref mut watcher) = *guard else {
            return;
        };

        for old in current.difference(&desired) {
            let _ = watcher.unwatch(old);
        }
        for new_path in desired.difference(&current) {
            let _ = watcher.watch(new_path, RecursiveMode::Recursive);
        }
        *current = desired;
    }
}
