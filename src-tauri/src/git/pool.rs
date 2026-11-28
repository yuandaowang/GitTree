use crate::git::GitReader;
use crate::models::{GitStatus, Project, ProjectStatus};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Semaphore;

pub struct GitPool {
    semaphore: Arc<Semaphore>,
}

impl GitPool {
    pub fn new(concurrency: usize) -> Self {
        Self {
            semaphore: Arc::new(Semaphore::new(concurrency)),
        }
    }

    pub async fn refresh_project(&self, mut project: Project) -> Project {
        let path = PathBuf::from(&project.local_path);
        let sem = self.semaphore.clone();

        let status_res = tokio::task::spawn_blocking(move || {
            let _permit = sem.try_acquire();
            GitReader::get_repo_status(&path)
        })
        .await;

        match status_res {
            Ok(Ok(status)) => {
                project.project_status = compute_project_status(&status);
                project.git_status = Some(status);
            }
            Ok(Err(_)) | Err(_) => {
                project.project_status = ProjectStatus::Error;
            }
        }

        project
    }

    pub async fn refresh_batch(&self, projects: Vec<Project>) -> Vec<Project> {
        let mut handles = Vec::new();
        for p in projects {
            let sem = self.semaphore.clone();
            let handle = tokio::spawn(async move {
                let path = PathBuf::from(&p.local_path);
                let _permit = sem.acquire().await.ok();
                let status_res =
                    tokio::task::spawn_blocking(move || GitReader::get_repo_status(&path)).await;

                let mut updated = p;
                match status_res {
                    Ok(Ok(status)) => {
                        updated.project_status = compute_project_status(&status);
                        updated.git_status = Some(status);
                    }
                    Ok(Err(_)) | Err(_) => {
                        updated.project_status = ProjectStatus::Error;
                    }
                }
                updated
            });
            handles.push(handle);
        }

        let mut results = Vec::new();
        for h in handles {
            if let Ok(p) = h.await {
                results.push(p);
            }
        }
        results
    }
}

fn compute_project_status(git: &GitStatus) -> ProjectStatus {
    if !git.is_repo {
        return ProjectStatus::NotConfigured;
    }
    if !git.has_remote {
        return ProjectStatus::LocalOnly;
    }
    if git.unpushed_commits > 0 && git.behind_commits > 0 {
        return ProjectStatus::Diverged;
    }
    if git.unpushed_commits > 0 && git.uncommitted_files > 0 {
        return ProjectStatus::NeedsSync;
    }
    if git.unpushed_commits > 0 {
        return ProjectStatus::NeedsPush;
    }
    if git.behind_commits > 0 {
        return ProjectStatus::NeedsPull;
    }
    ProjectStatus::Synced
}
