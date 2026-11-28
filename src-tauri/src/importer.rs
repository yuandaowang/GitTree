use crate::models::{Project, ProjectStatus, RemoteHost};
use anyhow::Result;
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BitGitProjectRaw {
    pub id: String,
    pub name: String,
    pub local_path: Option<String>,
    pub github_url: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    pub favorite: Option<bool>,
    pub archived: Option<bool>,
    pub description: Option<String>,
    pub created_at: Option<String>,
}

pub struct BitGitImporter;

impl BitGitImporter {
    pub fn locate_bitgit_cache() -> Option<PathBuf> {
        let candidates = vec![
            dirs::config_dir().map(|p| p.join("BitGit").join("projects.json")),
            dirs::data_dir().map(|p| p.join("BitGit").join("projects.json")),
            dirs::data_dir().map(|p| p.join("bitgit").join("projects.json")),
            dirs::config_dir().map(|p| p.join("bitgit").join("projects.json")),
            dirs::data_dir().map(|p| p.join("com.bitgit.app").join("projects.json")),
            // macOS standard application support
            dirs::home_dir().map(|p| {
                p.join("Library")
                    .join("Application Support")
                    .join("BitGit")
                    .join("projects.json")
            }),
            dirs::home_dir().map(|p| {
                p.join("Library")
                    .join("Application Support")
                    .join("com.bitgit.app")
                    .join("projects.json")
            }),
            dirs::home_dir().map(|p| {
                p.join("Library")
                    .join("Application Support")
                    .join("bitgit")
                    .join("projects.json")
            }),
        ];

        candidates.into_iter().flatten().find(|c| c.exists())
    }

    pub fn import_from_file(path: &Path) -> Result<Vec<Project>> {
        let content = fs::read(path)?;
        let raw_list: Vec<BitGitProjectRaw> = serde_json::from_slice(&content)?;

        let mut imported = Vec::new();
        for raw in raw_list {
            let Some(local_path) = raw.local_path else {
                continue;
            };
            if !Path::new(&local_path).exists() {
                continue;
            }

            let remote_url = raw.github_url;
            let remote_host = RemoteHost::from_url(remote_url.as_deref());

            imported.push(Project {
                id: raw.id,
                name: raw.name,
                local_path,
                remote_url,
                remote_host,
                project_status: ProjectStatus::Ready,
                git_status: None,
                created_at: raw
                    .created_at
                    .unwrap_or_else(|| chrono::Utc::now().to_rfc3339()),
                last_synced: None,
                last_activity: None,
                favorite: raw.favorite.unwrap_or(false),
                archived: raw.archived.unwrap_or(false),
                labels: raw.labels,
                description: raw.description,
            });
        }

        Ok(imported)
    }
}
