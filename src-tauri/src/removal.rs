use crate::models::Project;
use crate::store::ProjectStore;
use same_file::Handle;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug)]
pub(crate) enum RemovalError {
    Failed(String),
    InUse,
    Incomplete(String),
    EmptyFolder(Box<RemovalTarget>, String),
    Changed,
}

impl From<String> for RemovalError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum TargetKind {
    Repository,
    Folder,
    EmptyRetry,
}

// Keep a handle from the moment the dialog opens to detect a replacement at the same path.
#[derive(Debug)]
pub(crate) struct RemovalTarget {
    project_id: String,
    created_at: String,
    path: PathBuf,
    handle: Handle,
    pub kind: TargetKind,
}

impl tauri::Resource for RemovalTarget {}

impl RemovalTarget {
    pub fn path_for_display(&self) -> String {
        let path = self.path.to_string_lossy();
        #[cfg(windows)]
        {
            if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
                return format!(r"\\{unc}");
            }
            if let Some(drive) = path.strip_prefix(r"\\?\") {
                return drive.to_string();
            }
        }
        path.into_owned()
    }
}

fn folder_kind(path: &Path) -> io::Result<TargetKind> {
    match path.join(".git").symlink_metadata() {
        Ok(_) => Ok(TargetKind::Repository),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(TargetKind::Folder),
        Err(err) => Err(err),
    }
}

fn project_directory(
    store: &ProjectStore,
    project: &Project,
    projects: &[Project],
) -> Result<PathBuf, String> {
    let others = projects
        .iter()
        .filter(|p| p.id != project.id)
        .map(|p| PathBuf::from(&p.local_path))
        .collect::<Vec<_>>();
    let path = checked_directory(Path::new(&project.local_path), &others)?;
    if store
        .data_dir()
        .canonicalize()
        .is_ok_and(|dir| dir.starts_with(&path))
    {
        return Err("This folder contains GitTree's application data".into());
    }
    Ok(path)
}

pub(crate) fn prepare_target(
    store: &ProjectStore,
    project_id: &str,
) -> Result<Option<RemovalTarget>, String> {
    let projects = store.load_projects();
    let project = projects
        .iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Project not found: {project_id}"))?;
    if !Path::new(&project.local_path)
        .try_exists()
        .map_err(|e| e.to_string())?
    {
        return Ok(None);
    }
    let path = project_directory(store, project, &projects)?;
    let handle = Handle::from_path(&path).map_err(|e| e.to_string())?;
    fs::read_dir(&path).map_err(|e| e.to_string())?;
    let kind = folder_kind(&path).map_err(|e| e.to_string())?;
    Ok(Some(RemovalTarget {
        project_id: project.id.clone(),
        created_at: project.created_at.clone(),
        path,
        handle,
        kind,
    }))
}

pub(crate) fn remove_project(
    store: &ProjectStore,
    project_id: &str,
    delete_files: bool,
    target: Option<&RemovalTarget>,
) -> Result<(), RemovalError> {
    if delete_files {
        let projects = store.load_projects();
        let project = projects
            .iter()
            .find(|p| p.id == project_id)
            .ok_or_else(|| format!("Project not found: {project_id}"))?;
        let original = target.ok_or(RemovalError::Changed)?;
        let path = project_directory(store, project, &projects)?;
        delete_directory(project, path, original)?;
    }
    store
        .delete_project(project_id)
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn checked_directory(path: &Path, other_paths: &[PathBuf]) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Local path must be absolute".into());
    }
    let metadata = path.symlink_metadata().map_err(|e| e.to_string())?;
    if !metadata.is_dir() {
        return Err("Local path is not a directory".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("Refusing to delete a directory reparse point".into());
        }
    }
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("Cannot resolve repository path: {e}"))?;
    if canonical.parent().is_none() || canonical.components().count() < 3 {
        return Err("Refusing to delete a top-level directory".to_string());
    }
    if let Some(home) = dirs::home_dir().and_then(|dir| dir.canonicalize().ok()) {
        if home.starts_with(&canonical) {
            return Err("Refusing to delete the home directory".to_string());
        }
    }
    for other in other_paths {
        let other_path = other.canonicalize().unwrap_or_else(|_| other.clone());
        if other_path == canonical {
            return Err("Another project uses this same folder".to_string());
        }
        if other_path.starts_with(&canonical) || other.starts_with(path) {
            return Err("Another tracked project is inside this folder".to_string());
        }
    }
    Ok(canonical)
}

#[cfg(windows)]
fn check_delete_access(path: &Path) -> Result<fs::File, RemovalError> {
    use std::os::windows::fs::OpenOptionsExt;
    const DELETE: u32 = 0x0001_0000;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    // Ask for DELETE access without setting delete-on-close or changing any files.
    fs::OpenOptions::new()
        .access_mode(DELETE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)
        .map_err(|err| match err.raw_os_error() {
            Some(32 | 33) => RemovalError::InUse,
            _ => RemovalError::Failed(err.to_string()),
        })
}

fn delete_directory(
    project: &Project,
    path: PathBuf,
    original: &RemovalTarget,
) -> Result<(), RemovalError> {
    let empty_only = original.kind == TargetKind::EmptyRetry;
    if original.project_id != project.id
        || original.created_at != project.created_at
        || original.path != path
        || (!empty_only && folder_kind(&path).map_err(|e| e.to_string())? != original.kind)
    {
        return Err(RemovalError::Changed);
    }
    // Keep DELETE access until the recursive operation finishes so a conflicting
    // directory handle cannot slip in after preflight.
    #[cfg(windows)]
    let _access = if !empty_only {
        Some(check_delete_access(&path)?)
    } else {
        None
    };
    let handle = Handle::from_path(&path).map_err(|e| e.to_string())?;
    if original.handle != handle {
        return Err(RemovalError::Changed);
    }
    let result = if empty_only {
        // An empty-folder retry must never recurse, even if a new .git has appeared.
        fs::remove_dir(&path)
    } else {
        fs::remove_dir_all(&path)
    };
    match result {
        Ok(()) => Ok(()),
        Err(err) => classify_failure(project, path, handle, err),
    }
}

fn classify_failure(
    project: &Project,
    path: PathBuf,
    handle: Handle,
    error: io::Error,
) -> Result<(), RemovalError> {
    match fs::read_dir(&path).map(|mut entries| entries.next().is_none()) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Ok(true) => Err(RemovalError::EmptyFolder(
            Box::new(RemovalTarget {
                kind: TargetKind::EmptyRetry,
                project_id: project.id.clone(),
                created_at: project.created_at.clone(),
                path,
                handle,
            }),
            error.to_string(),
        )),
        _ => Err(RemovalError::Incomplete(error.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scanner::RepositoryScanner;
    use tempfile::TempDir;

    fn checkout() -> (TempDir, ProjectStore, Project, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let store = ProjectStore::new(root.path().join("data"));
        let path = root.path().join("checkout");
        git2::Repository::init(&path).unwrap();
        let project = RepositoryScanner::new(1).scan_path(&path).pop().unwrap();
        store.upsert_project(project.clone()).unwrap();
        (root, store, project, path.canonicalize().unwrap())
    }

    fn empty_after_failure(project: &Project, path: &Path) -> RemovalTarget {
        let handle = Handle::from_path(path).unwrap();
        fs::remove_dir_all(path.join(".git")).unwrap();
        let failure = classify_failure(
            project,
            path.to_owned(),
            handle,
            io::Error::from_raw_os_error(32),
        );
        let Err(RemovalError::EmptyFolder(folder, _)) = failure else {
            panic!("expected an empty-folder retry");
        };
        *folder
    }

    #[test]
    fn removal_protects_shared_nested_and_unconfirmed_paths() {
        let (_root, store, project, path) = checkout();
        let nested = path.join("nested");
        git2::Repository::init(&nested).unwrap();
        assert!(checked_directory(&path, &[nested])
            .unwrap_err()
            .contains("inside"));
        assert!(checked_directory(&path, std::slice::from_ref(&path)).is_err());
        fs::remove_dir_all(path.join(".git")).unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, None),
            Err(RemovalError::Changed)
        ));
        assert!(path.exists());
    }

    #[test]
    fn plain_folders_require_explicit_deletion_even_when_empty() {
        for has_files in [true, false] {
            for delete in [true, false] {
                let (_root, store, project, path) = checkout();
                fs::remove_dir_all(path.join(".git")).unwrap();
                if has_files {
                    fs::create_dir(path.join("sub")).unwrap();
                    fs::write(path.join("sub/notes.txt"), "keep").unwrap();
                }
                let target = prepare_target(&store, &project.id).unwrap().unwrap();
                assert_eq!(target.kind, TargetKind::Folder);
                remove_project(&store, &project.id, delete, delete.then_some(&target)).unwrap();
                drop(target);
                assert_eq!(path.exists(), !delete);
                assert_eq!(path.join("sub/notes.txt").exists(), has_files && !delete);
                assert!(store.load_projects().is_empty());
            }
        }
    }

    #[test]
    fn replacing_a_directory_or_changing_its_kind_invalidates_confirmation() {
        let (root, store, project, path) = checkout();
        let repo = prepare_target(&store, &project.id).unwrap().unwrap();
        assert_eq!(repo.kind, TargetKind::Repository);
        fs::remove_dir_all(path.join(".git")).unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&repo)),
            Err(RemovalError::Changed)
        ));
        let folder = prepare_target(&store, &project.id).unwrap().unwrap();
        fs::rename(&path, root.path().join("old")).unwrap();
        fs::create_dir(&path).unwrap();
        fs::write(path.join("unrelated.txt"), "preserve").unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&folder)),
            Err(RemovalError::Changed)
        ));
        assert!(path.join("unrelated.txt").exists());
        assert_eq!(store.load_projects().len(), 1);
    }

    #[test]
    fn newly_registered_nested_project_blocks_confirmed_deletion() {
        let (_root, store, project, path) = checkout();
        fs::remove_dir_all(path.join(".git")).unwrap();
        let folder = prepare_target(&store, &project.id).unwrap().unwrap();
        let nested = path.join("child");
        git2::Repository::init(&nested).unwrap();
        let child = RepositoryScanner::new(1).scan_path(&nested).pop().unwrap();
        store.upsert_project(child).unwrap();
        assert!(remove_project(&store, &project.id, true, Some(&folder)).is_err());
        assert!(nested.join(".git").exists());
        assert_eq!(store.load_projects().len(), 2);
    }

    #[test]
    fn missing_folder_can_only_be_unlisted() {
        let (_root, store, project, path) = checkout();
        fs::remove_dir_all(&path).unwrap();
        assert!(prepare_target(&store, &project.id).unwrap().is_none());
        remove_project(&store, &project.id, false, None).unwrap();
        assert!(store.load_projects().is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn locked_root_preserves_contents_and_allows_retry_after_release() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_root, store, project, path) = checkout();
        fs::write(path.join("notes.txt"), "keep").unwrap();
        let target = prepare_target(&store, &project.id).unwrap().unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(3) // FILE_SHARE_READ | FILE_SHARE_WRITE, no FILE_SHARE_DELETE
            .custom_flags(0x0200_0000)
            .open(&path)
            .unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&target)),
            Err(RemovalError::InUse)
        ));
        assert!(path.join(".git").is_dir());
        assert_eq!(fs::read_to_string(path.join("notes.txt")).unwrap(), "keep");
        assert_eq!(store.load_projects().len(), 1);
        drop(lock);
        remove_project(&store, &project.id, true, Some(&target)).unwrap();
        drop(target);
        assert!(!path.exists());
        assert!(store.load_projects().is_empty());
    }

    #[test]
    #[cfg(windows)]
    fn a_locked_file_reports_incomplete_deletion_and_keeps_the_record() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_root, store, project, path) = checkout();
        let file = path.join("notes.txt");
        fs::write(&file, "keep").unwrap();
        let target = prepare_target(&store, &project.id).unwrap().unwrap();
        let _lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(3)
            .open(&file)
            .unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&target)),
            Err(RemovalError::Incomplete(_))
        ));
        assert_eq!(fs::read_to_string(file).unwrap(), "keep");
        assert_eq!(store.load_projects().len(), 1);
    }

    #[test]
    fn retry_can_only_remove_the_original_empty_directory() {
        let (root, store, project, path) = checkout();
        let retry = empty_after_failure(&project, &path);
        fs::write(path.join("new.txt"), "new").unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&retry)),
            Err(RemovalError::Incomplete(_))
        ));
        assert_eq!(fs::read_to_string(path.join("new.txt")).unwrap(), "new");
        fs::rename(&path, root.path().join("moved")).unwrap();
        fs::create_dir(&path).unwrap();
        assert!(matches!(
            remove_project(&store, &project.id, true, Some(&retry)),
            Err(RemovalError::Changed)
        ));
        assert!(path.is_dir());
        assert_eq!(store.load_projects().len(), 1);
    }

    #[test]
    fn empty_folder_cleanup_can_retry_or_leave_the_directory() {
        for delete_files in [true, false] {
            let (_root, store, project, path) = checkout();
            let retry = empty_after_failure(&project, &path);
            remove_project(&store, &project.id, delete_files, Some(&retry)).unwrap();
            drop(retry);
            assert_eq!(path.exists(), !delete_files);
            assert!(store.load_projects().is_empty());
        }
    }
}
