use crate::models::{
    normalize_labels, Project, ProjectStatus, RemoteHost, MAX_LABEL_CHARS,
};
use anyhow::{Context, Result};
use serde::Deserialize;
use std::collections::HashSet;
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

fn fnv1a_hash(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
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

pub struct SourceTreeImporter;

fn sanitize_group_label(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .map(|ch| {
            if ch == ' ' || ch == '-' || ch.is_alphanumeric() {
                ch
            } else if ch == '_' || ch == '/' || ch == '\\' || ch == '.' {
                '-'
            } else {
                ' '
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return None;
    }
    let truncated: String = trimmed.chars().take(MAX_LABEL_CHARS).collect();
    normalize_labels(&[truncated])
        .ok()
        .and_then(|mut v| v.pop())
}

fn deref<'a>(objects: &'a [plist::Value], val: &'a plist::Value) -> Option<&'a plist::Value> {
    match val {
        plist::Value::Uid(uid) => objects.get(uid.get() as usize),
        other => Some(other),
    }
}

fn dict_get_deref<'a>(
    objects: &'a [plist::Value],
    dict: &'a plist::Dictionary,
    key: &str,
) -> Option<&'a plist::Value> {
    dict.get(key).and_then(|v| deref(objects, v))
}

fn value_as_bool_num(val: &plist::Value) -> bool {
    match val {
        plist::Value::Boolean(b) => *b,
        plist::Value::Integer(n) => n.as_signed().is_some_and(|i| i != 0),
        _ => false,
    }
}

fn walk_sourcetree_node(
    objects: &[plist::Value],
    node_val: &plist::Value,
    group_stack: &mut Vec<String>,
    seen_paths: &mut HashSet<String>,
    out: &mut Vec<Project>,
) {
    let Some(node) = deref(objects, node_val) else {
        return;
    };

    // Array container (NS.objects inside NSMutableArray / NSArray)
    if let Some(arr) = node.as_array() {
        for item in arr {
            walk_sourcetree_node(objects, item, group_stack, seen_paths, out);
        }
        return;
    }

    let Some(dict) = node.as_dictionary() else {
        return;
    };

    // If this is an NSArray/NSMutableArray wrapper object
    if let Some(ns_objs) = dict_get_deref(objects, dict, "NS.objects") {
        if let Some(arr) = ns_objs.as_array() {
            for item in arr {
                walk_sourcetree_node(objects, item, group_stack, seen_paths, out);
            }
            return;
        }
    }

    let name = dict_get_deref(objects, dict, "name")
        .and_then(|v| v.as_string())
        .unwrap_or("")
        .trim()
        .to_string();

    let is_leaf = dict_get_deref(objects, dict, "isLeaf").is_some_and(value_as_bool_num);
    let path_str = dict_get_deref(objects, dict, "path")
        .and_then(|v| v.as_string())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "$null");

    let repo_type = dict_get_deref(objects, dict, "repositoryType")
        .and_then(|v| v.as_signed_integer())
        .unwrap_or(1);

    if is_leaf {
        if let Some(local_path) = path_str {
            // Skip non-Git repo types (e.g. Mercurial) unless `.git` actually exists
            let repo_dir = Path::new(&local_path);
            let is_git = (repo_type == 1 || repo_dir.join(".git").exists())
                && repo_dir.exists()
                && git2::Repository::open(repo_dir).is_ok();

            if is_git && seen_paths.insert(local_path.clone()) {
                let remote_url = git2::Repository::open(repo_dir)
                    .ok()
                    .and_then(|repo| {
                        repo.find_remote("origin")
                            .ok()
                            .and_then(|r| r.url().map(|u| u.to_string()))
                    });

                let display_name = if name.is_empty() {
                    repo_dir
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("unknown")
                        .to_string()
                } else {
                    name
                };

                let labels: Vec<String> = group_stack
                    .iter()
                    .filter_map(|g| sanitize_group_label(g))
                    .collect();
                let labels = normalize_labels(&labels).unwrap_or_default();

                let remote_host = RemoteHost::from_url(remote_url.as_deref());
                let id = format!("{:x}", fnv1a_hash(local_path.as_bytes()));

                out.push(Project {
                    id,
                    name: display_name,
                    local_path,
                    remote_url,
                    remote_host,
                    project_status: ProjectStatus::Ready,
                    git_status: None,
                    created_at: chrono::Utc::now().to_rfc3339(),
                    last_synced: None,
                    last_activity: None,
                    favorite: false,
                    archived: false,
                    labels,
                    description: None,
                });
            }
        }
        return;
    }

    // Group node: recurse into children with group name pushed to stack
    if let Some(children) = dict_get_deref(objects, dict, "children") {
        let pushed = !name.is_empty() && name != "$null";
        if pushed {
            group_stack.push(name);
        }
        walk_sourcetree_node(objects, children, group_stack, seen_paths, out);
        if pushed {
            group_stack.pop();
        }
    }
}

impl SourceTreeImporter {
    pub fn locate_sourcetree_cache() -> Option<PathBuf> {
        let mut candidates = vec![
            dirs::home_dir().map(|p| {
                p.join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist")
            }),
            dirs::data_dir().map(|p| p.join("SourceTree").join("browser.plist")),
            dirs::config_dir().map(|p| p.join("SourceTree").join("browser.plist")),
        ];

        // macOS App Store sandboxed container path
        if let Some(home) = dirs::home_dir() {
            candidates.push(Some(
                home.join("Library")
                    .join("Containers")
                    .join("com.torusknot.SourceTreeNotMAS")
                    .join("Data")
                    .join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist"),
            ));
            candidates.push(Some(
                home.join("Library")
                    .join("Containers")
                    .join("com.atlassian.SourceTree")
                    .join("Data")
                    .join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist"),
            ));
        }

        candidates.into_iter().flatten().find(|c| c.exists())
    }

    pub fn import_from_file(path: &Path) -> Result<Vec<Project>> {
        let root_val = plist::Value::from_file(path)
            .with_context(|| format!("Failed to read SourceTree plist at {}", path.display()))?;

        let root_dict = root_val
            .as_dictionary()
            .context("Invalid SourceTree browser.plist root format")?;

        let objects = root_dict
            .get("$objects")
            .and_then(|v| v.as_array())
            .context("Missing $objects in SourceTree NSKeyedArchiver plist")?;

        let top_dict = root_dict
            .get("$top")
            .and_then(|v| v.as_dictionary())
            .context("Missing $top in SourceTree NSKeyedArchiver plist")?;

        let root_ref = top_dict
            .get("root")
            .context("Missing root reference in SourceTree browser.plist")?;

        let mut projects = Vec::new();
        let mut group_stack = Vec::new();
        let mut seen_paths = HashSet::new();

        walk_sourcetree_node(
            objects,
            root_ref,
            &mut group_stack,
            &mut seen_paths,
            &mut projects,
        );

        Ok(projects)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use plist::{Dictionary, Uid, Value};
    use tempfile::tempdir;

    #[test]
    fn test_sourcetree_nskeyedarchiver_import_with_groups() {
        let temp = tempdir().expect("tempdir");
        let valid_repo = temp.path().join("my-st-repo");
        std::fs::create_dir_all(&valid_repo).expect("mkdir");
        git2::Repository::init(&valid_repo).expect("git init");

        let missing_repo = temp.path().join("deleted-repo");

        // Build synthetic NSKeyedArchiver objects:
        // 0: "$null"
        // 1: top array { "NS.objects": [Uid(2)] }
        // 2: group "产研一体化" { isLeaf: 0, name: Uid(3), children: Uid(4) }
        // 3: "产研一体化"
        // 4: children array { "NS.objects": [Uid(5), Uid(8)] }
        // 5: leaf repo { isLeaf: 1, name: Uid(6), path: Uid(7), repositoryType: 1 }
        // 6: "Custom Display Name"
        // 7: valid_repo path
        // 8: missing leaf repo { isLeaf: 1, name: Uid(9), path: Uid(10), repositoryType: 1 }
        // 9: "DeletedRepo"
        // 10: missing_repo path

        let mut top_arr = Dictionary::new();
        top_arr.insert("NS.objects".into(), Value::Array(vec![Value::Uid(Uid::new(2))]));

        let mut group = Dictionary::new();
        group.insert("isLeaf".into(), Value::Integer(0.into()));
        group.insert("name".into(), Value::Uid(Uid::new(3)));
        group.insert("children".into(), Value::Uid(Uid::new(4)));

        let mut children_arr = Dictionary::new();
        children_arr.insert(
            "NS.objects".into(),
            Value::Array(vec![Value::Uid(Uid::new(5)), Value::Uid(Uid::new(8))]),
        );

        let mut leaf_valid = Dictionary::new();
        leaf_valid.insert("isLeaf".into(), Value::Integer(1.into()));
        leaf_valid.insert("name".into(), Value::Uid(Uid::new(6)));
        leaf_valid.insert("path".into(), Value::Uid(Uid::new(7)));
        leaf_valid.insert("repositoryType".into(), Value::Integer(1.into()));

        let mut leaf_missing = Dictionary::new();
        leaf_missing.insert("isLeaf".into(), Value::Integer(1.into()));
        leaf_missing.insert("name".into(), Value::Uid(Uid::new(9)));
        leaf_missing.insert("path".into(), Value::Uid(Uid::new(10)));
        leaf_missing.insert("repositoryType".into(), Value::Integer(1.into()));

        let objects = vec![
            Value::String("$null".into()),
            Value::Dictionary(top_arr),
            Value::Dictionary(group),
            Value::String("产研一体化".into()),
            Value::Dictionary(children_arr),
            Value::Dictionary(leaf_valid),
            Value::String("Custom Display Name".into()),
            Value::String(valid_repo.to_string_lossy().to_string()),
            Value::Dictionary(leaf_missing),
            Value::String("DeletedRepo".into()),
            Value::String(missing_repo.to_string_lossy().to_string()),
        ];

        let mut top = Dictionary::new();
        top.insert("root".into(), Value::Uid(Uid::new(1)));

        let mut plist_root = Dictionary::new();
        plist_root.insert("$archiver".into(), Value::String("NSKeyedArchiver".into()));
        plist_root.insert("$version".into(), Value::Integer(100000.into()));
        plist_root.insert("$top".into(), Value::Dictionary(top));
        plist_root.insert("$objects".into(), Value::Array(objects));

        let plist_path = temp.path().join("browser.plist");
        Value::Dictionary(plist_root)
            .to_file_binary(&plist_path)
            .expect("write binary plist");

        let imported = SourceTreeImporter::import_from_file(&plist_path).expect("import");
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].name, "Custom Display Name");
        assert_eq!(imported[0].labels, vec!["产研一体化".to_string()]);
        assert_eq!(
            imported[0].local_path,
            valid_repo.to_string_lossy().to_string()
        );
    }
}
