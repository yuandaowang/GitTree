use crate::models::{normalize_labels, Project, ProjectStatus, RemoteHost, MAX_LABEL_CHARS};
use anyhow::{Context, Result};
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::HashSet;
use std::io::Cursor;
use std::path::{Path, PathBuf};

fn fnv1a_hash(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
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

fn normalize_repo_path(raw: &str) -> String {
    let mut s = raw.trim().to_string();

    #[cfg(target_os = "windows")]
    {
        s = s.replace('/', "\\");
    }

    #[cfg(target_os = "linux")]
    {
        // Map Wine Z:\... paths to native POSIX paths when the Windows-style path does not exist.
        if !Path::new(&s).exists() {
            let bytes = s.as_bytes();
            if bytes.len() >= 3
                && (bytes[0] == b'Z' || bytes[0] == b'z')
                && bytes[1] == b':'
                && (bytes[2] == b'\\' || bytes[2] == b'/')
            {
                let rest = &s[2..];
                let mapped = rest.replace('\\', "/");
                if !mapped.is_empty() {
                    s = mapped;
                }
            }
        }
    }

    while s.len() > 1 && (s.ends_with('/') || s.ends_with('\\')) {
        let bytes = s.as_bytes();
        // Keep drive roots like `C:\` or `C:/` intact.
        if bytes.len() == 3 && bytes[1] == b':' {
            break;
        }
        s.pop();
    }

    s
}

fn dedup_path_key(path: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        path.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_string()
    }
}

fn try_build_project(
    raw_path: &str,
    name: &str,
    is_git_hint: bool,
    group_stack: &[String],
    seen_paths: &mut HashSet<String>,
    out: &mut Vec<Project>,
) {
    let local_path = normalize_repo_path(raw_path);
    if local_path.is_empty() {
        return;
    }

    let repo_dir = Path::new(&local_path);
    if !repo_dir.exists() {
        return;
    }
    if !is_git_hint && !repo_dir.join(".git").exists() {
        return;
    }

    let Ok(repo) = git2::Repository::open(repo_dir) else {
        return;
    };

    if !seen_paths.insert(dedup_path_key(&local_path)) {
        return;
    }

    let remote_url = repo
        .find_remote("origin")
        .ok()
        .and_then(|r| r.url().map(|u| u.to_string()));

    let display_name = if name.trim().is_empty() {
        repo_dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string()
    } else {
        name.trim().to_string()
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
        trusted: false,
    });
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
            try_build_project(
                &local_path,
                &name,
                repo_type == 1,
                group_stack,
                seen_paths,
                out,
            );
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

#[derive(Default)]
struct XmlTreeNode {
    xsi_type: Option<String>,
    name: Option<String>,
    path: Option<String>,
    is_leaf: Option<bool>,
    repo_type: Option<String>,
    children: Vec<XmlTreeNode>,
}

#[derive(Clone, Copy)]
enum XmlField {
    Name,
    Path,
    IsLeaf,
    RepoType,
}

enum XmlFrame {
    Node(XmlTreeNode),
    ChildContainer,
    Field(XmlField, String),
    Other,
}

fn decode_text_bytes(bytes: &[u8]) -> Option<String> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return std::str::from_utf8(&bytes[3..]).ok().map(|s| s.to_string());
    }
    if bytes.starts_with(&[0xFF, 0xFE]) && bytes.len() >= 2 {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&c| u16::from_le_bytes(c))
            .collect();
        return String::from_utf16(&units).ok();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) && bytes.len() >= 2 {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&c| u16::from_be_bytes(c))
            .collect();
        return String::from_utf16(&units).ok();
    }
    std::str::from_utf8(bytes).ok().map(|s| s.to_string())
}

fn extract_xsi_type(tag: &quick_xml::events::BytesStart<'_>) -> Option<String> {
    for attr in tag.attributes().flatten() {
        if attr.key.local_name().as_ref() == "type" {
            if let Ok(val) = attr.normalized_value(quick_xml::XmlVersion::Implicit1_0) {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

fn finish_xml_node(finished: XmlTreeNode, stack: &mut [XmlFrame], roots: &mut Vec<XmlTreeNode>) {
    for frame in stack.iter_mut().rev() {
        if let XmlFrame::Node(parent) = frame {
            parent.children.push(finished);
            return;
        }
    }
    roots.push(finished);
}

fn assign_xml_field(stack: &mut [XmlFrame], field: XmlField, value: String) {
    let trimmed = value.trim().to_string();
    if trimmed.is_empty() {
        return;
    }
    if let Some(XmlFrame::Node(node)) = stack.last_mut() {
        match field {
            XmlField::Name => node.name = Some(trimmed),
            XmlField::Path => node.path = Some(trimmed),
            XmlField::IsLeaf => {
                if trimmed.eq_ignore_ascii_case("true") || trimmed == "1" {
                    node.is_leaf = Some(true);
                } else if trimmed.eq_ignore_ascii_case("false") || trimmed == "0" {
                    node.is_leaf = Some(false);
                }
            }
            XmlField::RepoType => node.repo_type = Some(trimmed),
        }
    }
}

fn parse_windows_bookmarks_xml(xml: &str) -> Result<Vec<XmlTreeNode>> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);

    let mut stack: Vec<XmlFrame> = Vec::new();
    let mut roots: Vec<XmlTreeNode> = Vec::new();
    let mut saw_root = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let local = e.local_name();
                let name = local.as_ref();
                if matches!(name, "ArrayOfTreeViewNode" | "Bookmarks") {
                    saw_root = true;
                    stack.push(XmlFrame::Other);
                } else if matches!(name, "TreeViewNode" | "Node") {
                    saw_root = true;
                    let node = XmlTreeNode {
                        xsi_type: extract_xsi_type(&e),
                        ..Default::default()
                    };
                    stack.push(XmlFrame::Node(node));
                } else if matches!(stack.last(), Some(XmlFrame::Node(_))) {
                    let frame = match name {
                        "Name" => XmlFrame::Field(XmlField::Name, String::new()),
                        "Path" => XmlFrame::Field(XmlField::Path, String::new()),
                        "IsLeaf" => XmlFrame::Field(XmlField::IsLeaf, String::new()),
                        "RepoType" => XmlFrame::Field(XmlField::RepoType, String::new()),
                        "Children" | "Nodes" => XmlFrame::ChildContainer,
                        _ => XmlFrame::Other,
                    };
                    stack.push(frame);
                } else {
                    stack.push(XmlFrame::Other);
                }
            }
            Ok(Event::Empty(e)) => {
                let local = e.local_name();
                let name = local.as_ref();
                if matches!(name, "ArrayOfTreeViewNode" | "Bookmarks") {
                    saw_root = true;
                } else if matches!(name, "TreeViewNode" | "Node") {
                    saw_root = true;
                    let node = XmlTreeNode {
                        xsi_type: extract_xsi_type(&e),
                        ..Default::default()
                    };
                    finish_xml_node(node, &mut stack, &mut roots);
                }
            }
            Ok(Event::Text(e)) => {
                if let Some(XmlFrame::Field(_, buf)) = stack.last_mut() {
                    buf.push_str(&e.xml10_content());
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if let Some(XmlFrame::Field(_, buf)) = stack.last_mut() {
                    if let Ok(Some(ch)) = e.resolve_char_ref() {
                        buf.push(ch);
                    } else if let Some(resolved) =
                        quick_xml::escape::resolve_predefined_entity(e.as_ref())
                    {
                        buf.push_str(resolved);
                    } else {
                        buf.push('&');
                        buf.push_str(e.as_ref());
                        buf.push(';');
                    }
                }
            }
            Ok(Event::CData(e)) => {
                if let Some(XmlFrame::Field(_, buf)) = stack.last_mut() {
                    buf.push_str(e.as_ref());
                }
            }
            Ok(Event::End(_)) => {
                if let Some(frame) = stack.pop() {
                    match frame {
                        XmlFrame::Node(node) => finish_xml_node(node, &mut stack, &mut roots),
                        XmlFrame::Field(field, val) => assign_xml_field(&mut stack, field, val),
                        XmlFrame::ChildContainer | XmlFrame::Other => {}
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(err) => {
                return Err(anyhow::anyhow!(
                    "Invalid SourceTree bookmarks.xml at position {}: {}",
                    reader.error_position(),
                    err
                ));
            }
            _ => {}
        }
    }

    if !saw_root {
        anyhow::bail!("Unrecognized SourceTree bookmarks.xml root element");
    }

    Ok(roots)
}

fn walk_xml_nodes(
    nodes: &[XmlTreeNode],
    group_stack: &mut Vec<String>,
    seen_paths: &mut HashSet<String>,
    out: &mut Vec<Project>,
) {
    for node in nodes {
        let xsi_lower = node
            .xsi_type
            .as_deref()
            .map(|t| t.to_ascii_lowercase())
            .unwrap_or_default();
        let is_folder_type = xsi_lower == "bookmarkfoldernode"
            || xsi_lower == "foldernode"
            || xsi_lower.ends_with("foldernode");
        let is_bookmark_type = xsi_lower == "bookmarknode";

        let is_leaf = is_bookmark_type
            || node.is_leaf == Some(true)
            || (!is_folder_type && node.path.is_some() && node.children.is_empty());

        if is_leaf {
            if let Some(raw_path) = node.path.as_deref() {
                let is_git_hint = node
                    .repo_type
                    .as_deref()
                    .map(|t| t.eq_ignore_ascii_case("git") || t == "1")
                    .unwrap_or(true);
                let name = node.name.as_deref().unwrap_or("");
                try_build_project(raw_path, name, is_git_hint, group_stack, seen_paths, out);
            }
            continue;
        }

        let group_name = node.name.as_deref().map(str::trim).unwrap_or("");
        let pushed = !group_name.is_empty();
        if pushed {
            group_stack.push(group_name.to_string());
        }
        walk_xml_nodes(&node.children, group_stack, seen_paths, out);
        if pushed {
            group_stack.pop();
        }
    }
}

fn push_sourcetree_dir_variants(candidates: &mut Vec<PathBuf>, base: &Path) {
    candidates.push(
        base.join("Atlassian")
            .join("SourceTree")
            .join("bookmarks.xml"),
    );
    candidates.push(base.join("SourceTree").join("bookmarks.xml"));
    candidates.push(base.join("sourcetree").join("bookmarks.xml"));
    candidates.push(
        base.join("Atlassian")
            .join("SourceTree")
            .join("browser.plist"),
    );
    candidates.push(base.join("SourceTree").join("browser.plist"));
    candidates.push(base.join("sourcetree").join("browser.plist"));
}

#[cfg(target_os = "linux")]
fn push_wine_prefix_candidates(candidates: &mut Vec<PathBuf>, prefix: &Path) {
    let users_dir = prefix.join("drive_c").join("users");
    let Ok(entries) = std::fs::read_dir(&users_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let user_dir = entry.path();
        if !user_dir.is_dir() {
            continue;
        }
        push_sourcetree_dir_variants(candidates, &user_dir.join("AppData").join("Local"));
        push_sourcetree_dir_variants(candidates, &user_dir.join("AppData").join("Roaming"));
        push_sourcetree_dir_variants(
            candidates,
            &user_dir.join("Local Settings").join("Application Data"),
        );
    }
}

fn looks_like_windows_bookmarks_xml(path: &Path, decoded: Option<&str>) -> bool {
    if let Some(text) = decoded {
        if text.contains("<plist") {
            return false;
        }
        if text.contains("<ArrayOfTreeViewNode")
            || text.contains("<TreeViewNode")
            || text.contains("<Bookmarks")
        {
            return true;
        }
    }
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("xml"))
}

impl SourceTreeImporter {
    pub fn locate_sourcetree_cache() -> Option<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();

        // Windows standard paths (%LOCALAPPDATA%\Atlassian\SourceTree\bookmarks.xml, etc.)
        if let Some(local_data) = dirs::data_local_dir() {
            push_sourcetree_dir_variants(&mut candidates, &local_data);
        }
        if let Some(local_appdata_env) = std::env::var_os("LOCALAPPDATA") {
            push_sourcetree_dir_variants(&mut candidates, Path::new(&local_appdata_env));
        }

        // macOS Application Support & App Store sandbox containers
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist"),
            );
            candidates.push(
                home.join("Library")
                    .join("Containers")
                    .join("com.torusknot.SourceTreeNotMAS")
                    .join("Data")
                    .join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist"),
            );
            candidates.push(
                home.join("Library")
                    .join("Containers")
                    .join("com.atlassian.SourceTree")
                    .join("Data")
                    .join("Library")
                    .join("Application Support")
                    .join("SourceTree")
                    .join("browser.plist"),
            );
        }

        // Cross-platform data_dir / config_dir (%APPDATA% on Windows, ~/.local/share & ~/.config on Linux)
        if let Some(data_dir) = dirs::data_dir() {
            push_sourcetree_dir_variants(&mut candidates, &data_dir);
        }
        if let Some(config_dir) = dirs::config_dir() {
            push_sourcetree_dir_variants(&mut candidates, &config_dir);
        }

        // Linux Wine prefixes ($WINEPREFIX and ~/.wine)
        #[cfg(target_os = "linux")]
        {
            if let Some(wineprefix) = std::env::var_os("WINEPREFIX") {
                push_wine_prefix_candidates(&mut candidates, Path::new(&wineprefix));
            }
            if let Some(home) = dirs::home_dir() {
                push_wine_prefix_candidates(&mut candidates, &home.join(".wine"));
            }
        }

        candidates.into_iter().find(|c| c.is_file())
    }

    pub fn import_from_file(path: &Path) -> Result<Vec<Project>> {
        let bytes = std::fs::read(path).with_context(|| {
            format!("Failed to read SourceTree bookmarks at {}", path.display())
        })?;

        let decoded = if bytes.starts_with(b"bplist") {
            None
        } else {
            decode_text_bytes(&bytes)
        };

        if looks_like_windows_bookmarks_xml(path, decoded.as_deref()) {
            let xml_text =
                decoded.context("SourceTree bookmarks.xml is not valid UTF-8 or UTF-16")?;
            let roots = parse_windows_bookmarks_xml(&xml_text)?;
            let mut projects = Vec::new();
            let mut group_stack = Vec::new();
            let mut seen_paths = HashSet::new();
            walk_xml_nodes(&roots, &mut group_stack, &mut seen_paths, &mut projects);
            return Ok(projects);
        }

        let root_val = plist::Value::from_reader(Cursor::new(&bytes))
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

        let mut top_arr = Dictionary::new();
        top_arr.insert(
            "NS.objects".into(),
            Value::Array(vec![Value::Uid(Uid::new(2))]),
        );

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

    #[test]
    fn test_windows_bookmarks_xml_import_with_groups_and_filters() {
        let temp = tempdir().expect("tempdir");
        let git_repo = temp.path().join("win-git-repo");
        std::fs::create_dir_all(&git_repo).expect("mkdir");
        git2::Repository::init(&git_repo).expect("git init");

        let root_repo = temp.path().join("standalone-repo");
        std::fs::create_dir_all(&root_repo).expect("mkdir");
        git2::Repository::init(&root_repo).expect("git init");

        let hg_repo = temp.path().join("hg-repo");
        std::fs::create_dir_all(&hg_repo).expect("mkdir");

        let missing_repo = temp.path().join("missing-repo");

        let xml = format!(
            "\u{feff}<?xml version=\"1.0\" encoding=\"utf-8\"?>
<ArrayOfTreeViewNode xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\">
  <TreeViewNode xsi:type=\"BookmarkFolderNode\">
    <Level>0</Level>
    <IsExpanded>true</IsExpanded>
    <IsLeaf>false</IsLeaf>
    <Name>工作项目</Name>
    <Children>
      <TreeViewNode xsi:type=\"FolderNode\">
        <Name>核心组</Name>
        <IsLeaf>false</IsLeaf>
        <Nodes>
          <TreeViewNode xsi:type=\"BookmarkNode\">
            <IsLeaf>true</IsLeaf>
            <Name>R&amp;D Portal</Name>
            <Children />
            <Path>{}/</Path>
            <RepoType>Git</RepoType>
          </TreeViewNode>
          <TreeViewNode xsi:type=\"BookmarkNode\">
            <IsLeaf>true</IsLeaf>
            <Name>LegacyHg</Name>
            <Path>{}</Path>
            <RepoType>Mercurial</RepoType>
          </TreeViewNode>
          <TreeViewNode xsi:type=\"BookmarkNode\">
            <IsLeaf>true</IsLeaf>
            <Name>DeletedWinRepo</Name>
            <Path>{}</Path>
            <RepoType>Git</RepoType>
          </TreeViewNode>
        </Nodes>
      </TreeViewNode>
    </Children>
  </TreeViewNode>
  <TreeViewNode xsi:type=\"BookmarkNode\">
    <IsLeaf>true</IsLeaf>
    <Name>Standalone</Name>
    <Children />
    <Path>{}</Path>
    <RepoType>Git</RepoType>
  </TreeViewNode>
</ArrayOfTreeViewNode>",
            git_repo.display(),
            hg_repo.display(),
            missing_repo.display(),
            root_repo.display(),
        );

        let xml_path = temp.path().join("bookmarks.xml");
        std::fs::write(&xml_path, xml.as_bytes()).expect("write bookmarks.xml");

        let imported = SourceTreeImporter::import_from_file(&xml_path).expect("import xml");
        assert_eq!(imported.len(), 2);
        assert_eq!(imported[0].name, "R&D Portal");
        assert_eq!(
            imported[0].labels,
            vec!["工作项目".to_string(), "核心组".to_string()]
        );
        assert_eq!(
            imported[0].local_path,
            git_repo.to_string_lossy().to_string()
        );
        assert_eq!(imported[1].name, "Standalone");
        assert!(imported[1].labels.is_empty());
        assert_eq!(
            imported[1].local_path,
            root_repo.to_string_lossy().to_string()
        );
    }

    #[test]
    fn test_windows_bookmarks_xml_utf16le_bom() {
        let temp = tempdir().expect("tempdir");
        let git_repo = temp.path().join("utf16-repo");
        std::fs::create_dir_all(&git_repo).expect("mkdir");
        git2::Repository::init(&git_repo).expect("git init");

        let xml = format!(
            "<?xml version=\"1.0\" encoding=\"utf-16\"?>
<ArrayOfTreeViewNode xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">
  <TreeViewNode xsi:type=\"BookmarkNode\">
    <IsLeaf>true</IsLeaf>
    <Name>Utf16Repo</Name>
    <Path>{}</Path>
    <RepoType>Git</RepoType>
  </TreeViewNode>
</ArrayOfTreeViewNode>",
            git_repo.display()
        );

        let mut bytes = vec![0xFFu8, 0xFEu8];
        for unit in xml.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }

        let xml_path = temp.path().join("bookmarks.xml");
        std::fs::write(&xml_path, &bytes).expect("write utf16 xml");

        let imported = SourceTreeImporter::import_from_file(&xml_path).expect("import utf16 xml");
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].name, "Utf16Repo");
    }
}
