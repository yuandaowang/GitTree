use crate::models::{
    normalize_labels, AppSettings, Project, WorkspaceBackupBundle, WorkspaceImportResult,
};
use anyhow::{bail, Context, Result};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

static STORE_LOCK: Mutex<()> = Mutex::new(());

fn lock_store() -> MutexGuard<'static, ()> {
    STORE_LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct ProjectStore {
    data_dir: PathBuf,
    removing: Mutex<HashSet<String>>,
}

pub(crate) struct PendingRemoval<'a> {
    store: &'a ProjectStore,
    id: &'a str,
}

impl Drop for PendingRemoval<'_> {
    fn drop(&mut self) {
        self.store.removing_ids().remove(self.id);
    }
}

impl ProjectStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            removing: Mutex::new(HashSet::new()),
        }
    }

    pub fn default_store() -> Result<Self> {
        let base = dirs::data_dir()
            .or_else(dirs::config_dir)
            .context("Could not determine user data directory")?;
        let dir = base.join("gittree");
        if !dir.exists() {
            fs::create_dir_all(&dir)?;
        }
        Ok(Self::new(dir))
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    fn projects_path(&self) -> PathBuf {
        self.data_dir.join("projects.json")
    }

    fn projects_bak_path(&self) -> PathBuf {
        self.data_dir.join("projects.json.bak")
    }

    fn settings_path(&self) -> PathBuf {
        self.data_dir.join("settings.json")
    }

    fn settings_bak_path(&self) -> PathBuf {
        self.data_dir.join("settings.json.bak")
    }

    fn read_projects_unlocked(&self) -> Vec<Project> {
        let path = self.projects_path();
        let bak = self.projects_bak_path();

        if path.exists() {
            if let Ok(bytes) = fs::read(&path) {
                if let Ok(projects) = serde_json::from_slice::<Vec<Project>>(&bytes) {
                    return projects;
                }
            }
        }

        // Try fallback to backup
        if bak.exists() {
            if let Ok(bytes) = fs::read(&bak) {
                if let Ok(projects) = serde_json::from_slice::<Vec<Project>>(&bytes) {
                    // Restore main file from backup
                    let _ = fs::copy(&bak, &path);
                    return projects;
                }
            }
        }

        Vec::new()
    }

    pub fn load_projects(&self) -> Vec<Project> {
        let _guard = lock_store();
        self.read_projects_unlocked()
    }

    fn removing_ids(&self) -> MutexGuard<'_, HashSet<String>> {
        self.removing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn begin_removal<'a>(&'a self, id: &'a str) -> Result<PendingRemoval<'a>> {
        if !self.removing_ids().insert(id.to_owned()) {
            bail!("Project removal is already in progress");
        }
        Ok(PendingRemoval { store: self, id })
    }

    pub(crate) fn active_projects(&self) -> Vec<Project> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let removing = self.removing_ids();
        projects.retain(|p| !removing.contains(&p.id));
        projects
    }

    // A refresh may finish after a project was removed, re-added or edited.
    // Only merge Git fields into registrations that still match the original snapshot.
    pub(crate) fn merge_statuses(&self, updates: Vec<Project>) -> Result<Vec<Project>> {
        let mut by_id: HashMap<_, _> = updates.into_iter().map(|p| (p.id.clone(), p)).collect();
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let removing = self.removing_ids();
        let mut changed = false;
        for project in &mut projects {
            let Some(update) = by_id.remove(&project.id) else {
                continue;
            };
            if removing.contains(&project.id)
                || project.local_path != update.local_path
                || project.created_at != update.created_at
            {
                continue;
            }
            project.remote_url = update.remote_url;
            project.remote_host = update.remote_host;
            project.last_activity = update.last_activity;
            project.project_status = update.project_status;
            project.git_status = update.git_status;
            changed = true;
        }
        drop(removing);
        if changed {
            self.write_projects_unlocked(&projects)?;
        }
        Ok(projects)
    }

    fn write_projects_unlocked(&self, projects: &[Project]) -> Result<()> {
        if !self.data_dir.exists() {
            fs::create_dir_all(&self.data_dir)?;
        }

        let path = self.projects_path();
        let bak = self.projects_bak_path();
        let tmp = self.data_dir.join("projects.json.tmp");

        let serialized = serde_json::to_vec_pretty(projects)?;
        fs::write(&tmp, &serialized)?;

        fs::rename(&tmp, &path)?;
        // Always ensure a valid backup copy of the latest successful write
        let _ = fs::copy(&path, &bak);
        Ok(())
    }

    pub fn save_projects(&self, projects: &[Project]) -> Result<()> {
        let _guard = lock_store();
        self.write_projects_unlocked(projects)
    }

    pub fn upsert_project(&self, mut project: Project) -> Result<()> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        if let Some(existing) = projects
            .iter_mut()
            .find(|p| p.id == project.id || p.local_path == project.local_path)
        {
            // Trust is changed only through set_project_trust, not by saving the card.
            project.trusted = existing.trusted;
            *existing = project;
        } else {
            project.trusted = false;
            projects.push(project);
        }
        self.write_projects_unlocked(&projects)
    }

    /// Merge imported projects by `local_path` (preserving existing flags and merging labels).
    pub fn merge_imported_projects(&self, incoming: Vec<Project>) -> Result<Vec<Project>> {
        let _guard = lock_store();
        self.merge_projects_unlocked(incoming)
    }

    fn merge_projects_unlocked(&self, incoming: Vec<Project>) -> Result<Vec<Project>> {
        let mut projects = self.read_projects_unlocked();
        for mut item in incoming {
            if let Some(existing) = projects
                .iter_mut()
                .find(|p| p.id == item.id || p.local_path == item.local_path)
            {
                let mut merged_labels = existing.labels.clone();
                for lbl in item.labels {
                    if !merged_labels.iter().any(|e| e.eq_ignore_ascii_case(&lbl)) {
                        merged_labels.push(lbl);
                    }
                }
                merged_labels.truncate(crate::models::MAX_LABELS);
                existing.labels = merged_labels;
                if existing.remote_url.is_none() && item.remote_url.is_some() {
                    existing.remote_url = item.remote_url;
                    existing.remote_host = item.remote_host;
                }
                if existing.git_status.is_none() && item.git_status.is_some() {
                    existing.git_status = item.git_status;
                    existing.project_status = item.project_status;
                }
                if existing.last_activity.is_none() && item.last_activity.is_some() {
                    existing.last_activity = item.last_activity;
                }
            } else {
                // Keep newly imported item
                item.labels.truncate(crate::models::MAX_LABELS);
                projects.push(item);
            }
        }
        self.write_projects_unlocked(&projects)?;
        Ok(projects)
    }

    pub fn reorder_projects(&self, ordered_ids: &[String]) -> Result<Vec<Project>> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let mut by_id: std::collections::HashMap<String, Project> =
            projects.drain(..).map(|p| (p.id.clone(), p)).collect();

        let mut reordered = Vec::with_capacity(by_id.len());
        for id in ordered_ids {
            if let Some(p) = by_id.remove(id) {
                reordered.push(p);
            }
        }
        // Preserve any remaining projects (if any) without dropping them
        let mut remaining: Vec<Project> = by_id.into_values().collect();
        remaining.sort_by(|a, b| a.name.cmp(&b.name));
        reordered.extend(remaining);

        self.write_projects_unlocked(&reordered)?;
        Ok(reordered)
    }

    pub fn delete_project(&self, project_id: &str) -> Result<()> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        projects.retain(|p| p.id != project_id);
        self.write_projects_unlocked(&projects)
    }

    pub fn set_project_labels(&self, project_id: &str, labels: Vec<String>) -> Result<()> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        if let Some(p) = projects.iter_mut().find(|p| p.id == project_id) {
            p.labels = labels;
        }
        self.write_projects_unlocked(&projects)
    }

    pub fn set_project_description(
        &self,
        project_id: &str,
        description: Option<String>,
    ) -> Result<()> {
        let cleaned = description
            .map(|s| s.trim().chars().take(240).collect::<String>())
            .filter(|s| !s.is_empty());
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        if let Some(p) = projects.iter_mut().find(|p| p.id == project_id) {
            p.description = cleaned;
        }
        self.write_projects_unlocked(&projects)
    }

    pub fn toggle_favorite(&self, project_id: &str) -> Result<bool> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let mut new_val = false;
        if let Some(p) = projects.iter_mut().find(|p| p.id == project_id) {
            p.favorite = !p.favorite;
            new_val = p.favorite;
        }
        self.write_projects_unlocked(&projects)?;
        Ok(new_val)
    }

    pub fn set_project_trust(&self, project_id: &str, trusted: bool) -> Result<bool> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let Some(project) = projects.iter_mut().find(|p| p.id == project_id) else {
            bail!("Project not found: {project_id}");
        };
        project.trusted = trusted;
        let value = project.trusted;
        self.write_projects_unlocked(&projects)?;
        Ok(value)
    }

    pub fn toggle_archive(&self, project_id: &str) -> Result<bool> {
        let _guard = lock_store();
        let mut projects = self.read_projects_unlocked();
        let mut new_val = false;
        if let Some(p) = projects.iter_mut().find(|p| p.id == project_id) {
            p.archived = !p.archived;
            new_val = p.archived;
        }
        self.write_projects_unlocked(&projects)?;
        Ok(new_val)
    }

    pub fn load_settings(&self) -> AppSettings {
        let _guard = lock_store();
        let path = self.settings_path();
        let bak = self.settings_bak_path();
        if path.exists() {
            if let Ok(bytes) = fs::read(&path) {
                if let Ok(settings) = serde_json::from_slice::<AppSettings>(&bytes) {
                    return settings.normalized();
                }
            }
        }
        if bak.exists() {
            if let Ok(bytes) = fs::read(&bak) {
                if let Ok(settings) = serde_json::from_slice::<AppSettings>(&bytes) {
                    let _ = fs::copy(&bak, &path);
                    return settings.normalized();
                }
            }
        }
        AppSettings::default()
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<()> {
        let _guard = lock_store();
        if !self.data_dir.exists() {
            fs::create_dir_all(&self.data_dir)?;
        }
        let normalized = settings.clone().normalized();
        let path = self.settings_path();
        let bak = self.settings_bak_path();
        let tmp = self.data_dir.join("settings.json.tmp");
        let serialized = serde_json::to_vec_pretty(&normalized)?;
        fs::write(&tmp, serialized)?;
        fs::rename(&tmp, &path)?;
        let _ = fs::copy(&path, &bak);
        Ok(())
    }

    pub fn export_backup_json(&self) -> Result<String> {
        let bundle = WorkspaceBackupBundle {
            version: 1,
            exported_at: chrono::Utc::now().to_rfc3339(),
            settings: self.load_settings(),
            projects: self.load_projects(),
        };
        Ok(serde_json::to_string_pretty(&bundle)?)
    }

    pub fn import_backup_bytes(&self, bytes: &[u8]) -> Result<WorkspaceImportResult> {
        const MAX_BACKUP_BYTES: usize = 10 * 1024 * 1024;
        if bytes.len() > MAX_BACKUP_BYTES {
            bail!("Backup file exceeds 10MB limit");
        }
        let mut bundle: WorkspaceBackupBundle =
            serde_json::from_slice(bytes).context("Invalid backup JSON format")?;
        if bundle.version != 1 {
            bail!("Unsupported backup version: {}", bundle.version);
        }

        for project in &mut bundle.projects {
            if project.local_path.trim().is_empty() || project.id.trim().is_empty() {
                bail!("Backup contains a project with empty id or localPath");
            }
            project.labels = normalize_labels(&project.labels).map_err(anyhow::Error::msg)?;
        }

        let imported_count = bundle.projects.len();
        self.save_settings(&bundle.settings.normalized())?;
        let merged = self.merge_imported_projects(bundle.projects)?;

        Ok(WorkspaceImportResult {
            imported_count,
            total_projects: merged.len(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ProjectStatus, RemoteHost};
    use tempfile::tempdir;

    #[test]
    fn test_store_atomic_save_and_backup_restore() {
        let dir = tempdir().expect("tempdir");
        let store = ProjectStore::new(dir.path().to_path_buf());

        let p1 = Project {
            id: "repo1".to_string(),
            name: "Repo 1".to_string(),
            local_path: "/tmp/repo1".to_string(),
            remote_url: None,
            remote_host: RemoteHost::Local,
            project_status: ProjectStatus::Ready,
            git_status: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            last_synced: None,
            last_activity: None,
            favorite: true,
            archived: false,
            labels: vec!["test".to_string()],
            description: None,
            trusted: true,
        };

        store
            .save_projects(std::slice::from_ref(&p1))
            .expect("save");
        let loaded = store.load_projects();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, "repo1");

        // Corrupt main file
        fs::write(store.projects_path(), b"corrupted json").expect("corrupt");
        // Loading should automatically fallback to backup
        let recovered = store.load_projects();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].name, "Repo 1");
    }

    #[test]
    fn test_reorder_projects_updates_order_without_dropping() {
        let dir = tempdir().expect("tempdir");
        let store = ProjectStore::new(dir.path().to_path_buf());

        let mk = |id: &str| Project {
            id: id.to_string(),
            name: id.to_string(),
            local_path: format!("/tmp/{id}"),
            remote_url: None,
            remote_host: RemoteHost::Local,
            project_status: ProjectStatus::Ready,
            git_status: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            last_synced: None,
            last_activity: None,
            favorite: false,
            archived: false,
            labels: Vec::new(),
            description: None,
            trusted: true,
        };

        store
            .save_projects(&[mk("a"), mk("b"), mk("c")])
            .expect("save");
        let res = store
            .reorder_projects(&["c".to_string(), "a".to_string()])
            .expect("reorder");

        let ids: Vec<&str> = res.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["c", "a", "b"]);
    }

    #[test]
    fn test_export_and_import_workspace_bundle() {
        let dir_a = tempdir().expect("tempdir a");
        let store_a = ProjectStore::new(dir_a.path().to_path_buf());
        let project = Project {
            id: "p1".to_string(),
            name: "RepoOne".to_string(),
            local_path: "/tmp/repo-one".to_string(),
            remote_url: None,
            remote_host: RemoteHost::Local,
            project_status: ProjectStatus::Ready,
            git_status: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            last_synced: None,
            last_activity: None,
            favorite: true,
            archived: false,
            labels: vec!["Backend".to_string()],
            description: None,
            trusted: true,
        };
        store_a.save_projects(&[project]).expect("save projects");
        let custom_settings = AppSettings {
            scan_depth: 4,
            fetch_prune: false,
            ..AppSettings::default()
        };
        store_a
            .save_settings(&custom_settings)
            .expect("save settings");

        let exported = store_a.export_backup_json().expect("export json");

        let dir_b = tempdir().expect("tempdir b");
        let store_b = ProjectStore::new(dir_b.path().to_path_buf());
        let import_res = store_b
            .import_backup_bytes(exported.as_bytes())
            .expect("import backup");

        assert_eq!(import_res.imported_count, 1);
        assert_eq!(import_res.total_projects, 1);
        assert_eq!(store_b.load_settings().scan_depth, 4);
        assert!(!store_b.load_settings().fetch_prune);
        let loaded = store_b.load_projects();
        assert_eq!(loaded[0].labels, vec!["Backend"]);
        assert!(loaded[0].favorite);
    }

    #[test]
    fn test_settings_backup_recovery_and_import_validation() {
        let dir = tempdir().expect("tempdir");
        let store = ProjectStore::new(dir.path().to_path_buf());

        let custom = AppSettings {
            scan_depth: 5,
            default_editor: "cursor".to_string(),
            ..AppSettings::default()
        };
        store.save_settings(&custom).expect("save settings");
        assert!(store.settings_bak_path().exists());

        fs::write(store.settings_path(), b"corrupted settings").expect("corrupt settings");
        let recovered = store.load_settings();
        assert_eq!(recovered.scan_depth, 5);
        assert_eq!(recovered.default_editor, "cursor");

        let bad_version = br#"{"version": 2, "exportedAt": "2026-01-01T00:00:00Z", "settings": {"refreshInterval":60,"scanDirectories":[],"defaultTerminal":"default","theme":"system"}, "projects": []}"#;
        assert!(store.import_backup_bytes(bad_version).is_err());

        let empty_path_bundle = br#"{"version": 1, "exportedAt": "2026-01-01T00:00:00Z", "settings": {"refreshInterval":60,"scanDirectories":[],"defaultTerminal":"default","theme":"system"}, "projects": [{"id":"x","name":"x","localPath":"  ","remoteUrl":null,"remoteHost":"local","projectStatus":"ready","gitStatus":null,"createdAt":"2026-01-01T00:00:00Z","lastSynced":null,"lastActivity":null,"favorite":false,"archived":false,"labels":[]}]}"#;
        assert!(store.import_backup_bytes(empty_path_bundle).is_err());
    }

    #[test]
    fn upsert_cannot_grant_trust() {
        let dir = tempdir().expect("tempdir");
        let store = ProjectStore::new(dir.path().to_path_buf());
        let mut project = Project {
            id: "repo1".to_string(),
            name: "Repo 1".to_string(),
            local_path: "/tmp/repo1".to_string(),
            remote_url: None,
            remote_host: RemoteHost::Local,
            project_status: ProjectStatus::Ready,
            git_status: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            last_synced: None,
            last_activity: None,
            favorite: false,
            archived: false,
            labels: Vec::new(),
            description: None,
            trusted: true,
        };
        store.upsert_project(project.clone()).expect("insert");
        assert!(!store.load_projects()[0].trusted);

        store.set_project_trust("repo1", true).expect("trust");
        project.name = "Renamed".to_string();
        project.trusted = false;
        store.upsert_project(project).expect("update");
        let loaded = store.load_projects();
        assert_eq!(loaded[0].name, "Renamed");
        assert!(loaded[0].trusted);
    }

    #[test]
    fn concurrent_project_updates_keep_both_fields() {
        let dir = tempdir().expect("tempdir");
        let store = std::sync::Arc::new(ProjectStore::new(dir.path().to_path_buf()));
        store
            .save_projects(&[Project {
                id: "repo1".to_string(),
                name: "Repo 1".to_string(),
                local_path: "/tmp/repo1".to_string(),
                remote_url: None,
                remote_host: RemoteHost::Local,
                project_status: ProjectStatus::Ready,
                git_status: None,
                created_at: "2026-01-01T00:00:00Z".to_string(),
                last_synced: None,
                last_activity: None,
                favorite: false,
                archived: false,
                labels: Vec::new(),
                description: None,
                trusted: true,
            }])
            .expect("seed");

        let favorite_store = std::sync::Arc::clone(&store);
        let description_store = std::sync::Arc::clone(&store);
        let favorite = std::thread::spawn(move || {
            for _ in 0..40 {
                favorite_store.toggle_favorite("repo1").expect("favorite");
            }
        });
        let description = std::thread::spawn(move || {
            for index in 0..40 {
                description_store
                    .set_project_description("repo1", Some(format!("note-{index}")))
                    .expect("description");
            }
        });
        favorite.join().expect("favorite thread");
        description.join().expect("description thread");

        let loaded = store.load_projects();
        assert_eq!(loaded.len(), 1);
        assert!(!loaded[0].favorite);
        assert_eq!(loaded[0].description.as_deref(), Some("note-39"));
    }
}
