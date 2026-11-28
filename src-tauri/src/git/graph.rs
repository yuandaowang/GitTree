use crate::models::CommitInfo;
use git2::Repository;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub from_lane: usize,
    pub to_lane: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub commit: CommitInfo,
    pub lane: usize,
    pub edges: Vec<GraphEdge>,
}

pub struct GitGraph;

impl GitGraph {
    pub fn build_graph(
        repo_path: &Path,
        limit: usize,
        skip: usize,
    ) -> Result<Vec<GraphNode>, String> {
        let repo = Repository::open(repo_path).map_err(|e| e.to_string())?;
        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push_head().map_err(|e| e.to_string())?;

        let mut raw_commits = Vec::new();
        for (i, oid_res) in revwalk.enumerate() {
            if i < skip {
                continue;
            }
            if raw_commits.len() >= limit {
                break;
            }
            let Ok(oid) = oid_res else { continue };
            let Ok(commit) = repo.find_commit(oid) else { continue };

            let author = commit.author();
            let parent_ids: Vec<String> = commit.parent_ids().map(|p| p.to_string()).collect();

            let info = CommitInfo {
                id: oid.to_string(),
                short_id: oid.to_string()[..7.min(oid.to_string().len())].to_string(),
                author_name: author.name().unwrap_or("").to_string(),
                author_email: author.email().unwrap_or("").to_string(),
                timestamp: commit.time().seconds(),
                summary: commit.summary().unwrap_or("").to_string(),
                message: commit.message().unwrap_or("").to_string(),
                parent_ids,
            };
            raw_commits.push(info);
        }

        // Assign topological lanes and calculate connection edges
        let mut active_lanes: Vec<Option<String>> = Vec::new();
        let mut nodes = Vec::new();

        for commit in raw_commits {
            // Find existing lane for this commit
            let current_lane = if let Some(idx) = active_lanes.iter().position(|l| l.as_deref() == Some(&commit.id)) {
                idx
            } else {
                // Find empty slot or push new lane
                if let Some(empty_idx) = active_lanes.iter().position(|l| l.is_none()) {
                    active_lanes[empty_idx] = Some(commit.id.clone());
                    empty_idx
                } else {
                    active_lanes.push(Some(commit.id.clone()));
                    active_lanes.len() - 1
                }
            };

            let mut edges = Vec::new();

            // Clear current commit from this lane
            active_lanes[current_lane] = None;

            // Route parents
            for (p_idx, parent_id) in commit.parent_ids.iter().enumerate() {
                if let Some(target_lane) = active_lanes.iter().position(|l| l.as_deref() == Some(parent_id)) {
                    edges.push(GraphEdge {
                        from_lane: current_lane,
                        to_lane: target_lane,
                    });
                } else {
                    let dest_lane = if p_idx == 0 && active_lanes.get(current_lane).is_none_or(|l| l.is_none()) {
                        current_lane
                    } else if let Some(empty_idx) = active_lanes.iter().position(|l| l.is_none()) {
                        empty_idx
                    } else {
                        active_lanes.push(None);
                        active_lanes.len() - 1
                    };

                    active_lanes[dest_lane] = Some(parent_id.clone());
                    edges.push(GraphEdge {
                        from_lane: current_lane,
                        to_lane: dest_lane,
                    });
                }
            }

            // Compact trailing empty lanes
            while matches!(active_lanes.last(), Some(None)) {
                active_lanes.pop();
            }

            nodes.push(GraphNode {
                commit,
                lane: current_lane,
                edges,
            });
        }

        Ok(nodes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_graph_building() {
        let temp = tempdir().expect("tempdir");
        let repo = Repository::init(temp.path()).expect("git init");

        let sig = git2::Signature::now("Author", "author@example.com").expect("sig");
        let tree_id = {
            let mut index = repo.index().expect("index");
            let file_path = temp.path().join("file.txt");
            std::fs::write(&file_path, b"1").expect("write");
            index.add_path(Path::new("file.txt")).expect("add");
            index.write().expect("write index");
            index.write_tree().expect("write tree")
        };
        let tree = repo.find_tree(tree_id).expect("find tree");
        let c1 = repo.commit(Some("HEAD"), &sig, &sig, "C1", &tree, &[]).expect("c1");

        // Second commit
        let _c2 = repo.commit(Some("HEAD"), &sig, &sig, "C2", &tree, &[&repo.find_commit(c1).unwrap()]).expect("c2");

        let nodes = GitGraph::build_graph(temp.path(), 10, 0).expect("build graph");
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0].commit.summary, "C2");
        assert_eq!(nodes[1].commit.summary, "C1");
    }
}
