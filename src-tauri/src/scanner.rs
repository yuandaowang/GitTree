use crate::models::{Project, ProjectStatus, RemoteHost};
use std::path::Path;
use walkdir::WalkDir;

pub struct RepositoryScanner {
    max_depth: usize,
    exclude_patterns: Vec<String>,
}

impl Default for RepositoryScanner {
    fn default() -> Self {
        Self {
            max_depth: 3,
            exclude_patterns: vec![
                "node_modules".to_string(),
                "target".to_string(),
                "dist".to_string(),
                ".git".to_string(),
                ".cache".to_string(),
                "build".to_string(),
            ],
        }
    }
}

impl RepositoryScanner {
    pub fn new(max_depth: usize) -> Self {
        Self {
            max_depth,
            ..Default::default()
        }
    }

    pub fn scan_path(&self, root_dir: &Path) -> Vec<Project> {
        let mut results = Vec::new();
        if !root_dir.exists() || !root_dir.is_dir() {
            return results;
        }

        // Check if root_dir itself is a git repository
        if root_dir.join(".git").exists() {
            if let Some(project) = self.inspect_git_dir(root_dir) {
                results.push(project);
            }
            return results;
        }

        let mut it = WalkDir::new(root_dir)
            .max_depth(self.max_depth)
            .follow_links(false)
            .into_iter();

        while let Some(entry_res) = it.next() {
            let Ok(entry) = entry_res else { continue };
            if !entry.file_type().is_dir() {
                continue;
            }

            let file_name = entry.file_name().to_string_lossy();
            if self.exclude_patterns.iter().any(|p| file_name == *p) {
                it.skip_current_dir();
                continue;
            }

            // If this directory contains a .git folder, it's a repository!
            let path = entry.path();
            if path.join(".git").exists() && path != root_dir {
                if let Some(project) = self.inspect_git_dir(path) {
                    results.push(project);
                }
                // Do not recurse into nested directories of an existing repository
                it.skip_current_dir();
            }
        }

        results
    }

    fn inspect_git_dir(&self, dir: &Path) -> Option<Project> {
        let repo = git2::Repository::open(dir).ok()?;
        // Skip linked worktrees so workspace directory scans don't duplicate the main repository card.
        if repo.is_worktree() {
            return None;
        }
        let name = dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let remote_url = repo
            .find_remote("origin")
            .ok()
            .and_then(|r| r.url().map(|u| u.to_string()));

        let remote_host = RemoteHost::from_url(remote_url.as_deref());
        let id = format!("{:x}", md5_hash(dir.to_string_lossy().as_bytes()));

        Some(Project {
            id,
            name,
            local_path: dir.to_string_lossy().to_string(),
            remote_url,
            remote_host,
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
        })
    }
}

// Simple non-cryptographic hash for stable repo ID based on path
fn md5_hash(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_scanner_discovers_repo() {
        let temp = tempdir().expect("tempdir");
        let repo_dir = temp.path().join("my-project");
        std::fs::create_dir_all(&repo_dir).expect("create dir");

        // Init a real git repo
        git2::Repository::init(&repo_dir).expect("git init");

        let scanner = RepositoryScanner::default();
        let found = scanner.scan_path(temp.path());

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "my-project");
    }

    #[test]
    fn test_scanner_skips_linked_worktrees() {
        let temp = tempdir().expect("tempdir");
        let main_dir = temp.path().join("main-repo");
        let wt_dir = temp.path().join("main-repo-wt");
        std::fs::create_dir_all(&main_dir).expect("create dir");

        let repo = git2::Repository::init(&main_dir).expect("git init");
        let sig = git2::Signature::now("Tester", "tester@example.com").expect("sig");
        std::fs::write(main_dir.join("README.md"), b"hello\n").expect("write");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new("README.md")).expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        repo.commit(Some("HEAD"), &sig, &sig, "Init", &tree, &[])
            .expect("commit");

        let out = std::process::Command::new("git")
            .current_dir(&main_dir)
            .args([
                "worktree",
                "add",
                "-b",
                "feat-wt",
                wt_dir.to_string_lossy().as_ref(),
            ])
            .output()
            .expect("git worktree add");
        assert!(out.status.success(), "worktree add failed");

        let scanner = RepositoryScanner::default();
        let found = scanner.scan_path(temp.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "main-repo");
    }
}
