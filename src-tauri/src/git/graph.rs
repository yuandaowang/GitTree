use crate::models::CommitInfo;
use git2::{Repository, Sort};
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
    pub pass_through_lanes: Vec<usize>,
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
        let _ = revwalk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME);

        // Push all local and remote branch tips plus HEAD (avoiding refs/stash or non-commit tags)
        if let Ok(branches) = repo.branches(None) {
            for item in branches.flatten() {
                if let Some(oid) = item.0.get().target() {
                    let _ = revwalk.push(oid);
                }
            }
        }
        let _ = revwalk.push_head();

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
                file_path_at_commit: None,
            };
            raw_commits.push(info);
        }

        // Assign topological lanes and calculate connection edges & pass-through lanes
        let mut active_lanes: Vec<Option<String>> = Vec::new();
        let mut nodes = Vec::new();

        for commit in raw_commits {
            let current_lane = if let Some(idx) =
                active_lanes.iter().position(|l| l.as_deref() == Some(&commit.id))
            {
                idx
            } else if let Some(empty_idx) = active_lanes.iter().position(|l| l.is_none()) {
                active_lanes[empty_idx] = Some(commit.id.clone());
                empty_idx
            } else {
                active_lanes.push(Some(commit.id.clone()));
                active_lanes.len() - 1
            };

            // Collect lanes passing straight through this row (excluding current_lane)
            let pass_through_lanes: Vec<usize> = active_lanes
                .iter()
                .enumerate()
                .filter_map(|(idx, slot)| {
                    if idx != current_lane && slot.is_some() {
                        Some(idx)
                    } else {
                        None
                    }
                })
                .collect();

            let mut edges = Vec::new();
            active_lanes[current_lane] = None;

            for (p_idx, parent_id) in commit.parent_ids.iter().enumerate() {
                if let Some(target_lane) = active_lanes
                    .iter()
                    .position(|l| l.as_deref() == Some(parent_id))
                {
                    edges.push(GraphEdge {
                        from_lane: current_lane,
                        to_lane: target_lane,
                    });
                } else {
                    let dest_lane =
                        if p_idx == 0 && active_lanes.get(current_lane).is_none_or(|l| l.is_none())
                        {
                            current_lane
                        } else if let Some(empty_idx) = active_lanes.iter().position(|l| l.is_none())
                        {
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

            while matches!(active_lanes.last(), Some(None)) {
                active_lanes.pop();
            }

            nodes.push(GraphNode {
                commit,
                lane: current_lane,
                edges,
                pass_through_lanes,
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
    fn test_graph_building_with_branches() {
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
        let c1 = repo
            .commit(Some("HEAD"), &sig, &sig, "C1", &tree, &[])
            .expect("c1");
        let c1_commit = repo.find_commit(c1).expect("find c1");

        // Create feature branch on C1
        repo.branch("feature", &c1_commit, false).expect("branch");

        // Commit C2 on main
        let _c2 = repo
            .commit(Some("HEAD"), &sig, &sig, "C2", &tree, &[&c1_commit])
            .expect("c2");

        // Commit C3 on feature
        repo.commit(
            Some("refs/heads/feature"),
            &sig,
            &sig,
            "C3-feature",
            &tree,
            &[&c1_commit],
        )
        .expect("c3");

        let nodes = GitGraph::build_graph(temp.path(), 10, 0).expect("build graph");
        assert_eq!(nodes.len(), 3);
        let summaries: Vec<&str> = nodes.iter().map(|n| n.commit.summary.as_str()).collect();
        assert!(summaries.contains(&"C3-feature"));
        assert!(summaries.contains(&"C2"));
        assert!(summaries.contains(&"C1"));
    }
}
