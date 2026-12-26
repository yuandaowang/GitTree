//! Card counters describe the current branch relative to one tracking ref.
//! Resolve that exact pair after queueing, immediately before running Git.
use super::{
    push_check::{PushResult, Target},
    transfer::Transfer,
    GitCli,
};
use git2::{Repository, RepositoryState};
use serde::Deserialize;
use std::path::Path;

const CHANGED: &str = "CARD_SYNC_CHANGED";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    Push,
    FfOnly,
    Rebase,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    mode: Mode,
    local_branch: String,
    upstream: String,
    head: String,
}

impl Request {
    pub fn execute(self, path: &Path, transfer: Transfer) -> Result<PushResult, String> {
        let repo = Repository::open(path).map_err(|e| e.to_string())?;
        let head = repo.head().map_err(|_| CHANGED)?;
        let source = head.name().ok_or(CHANGED)?;
        let oid = head.target().ok_or(CHANGED)?.to_string();
        if repo.state() != RepositoryState::Clean
            || source.strip_prefix("refs/heads/") != Some(&self.local_branch)
            || self.head.len() < 7
            || !oid.starts_with(&self.head)
        {
            return Err(CHANGED.into());
        }

        // A branch can track a differently named branch on a fork. Never
        // fall back to origin, a same-named branch or push.default here.
        let remote = repo.branch_upstream_remote(source).map_err(|_| CHANGED)?;
        let remote = remote.as_str().ok_or(CHANGED)?;
        let merge = repo.branch_upstream_merge(source).map_err(|_| CHANGED)?;
        let destination = merge.as_str().ok_or(CHANGED)?;
        let short = destination.strip_prefix("refs/heads/").ok_or(CHANGED)?;
        let tracking = repo.branch_upstream_name(source).map_err(|_| CHANGED)?;
        let tracking = tracking.as_str().ok_or(CHANGED)?;
        if remote == "."
            || format!("{remote}/{short}") != self.upstream
            || tracking.strip_prefix("refs/remotes/") != Some(&self.upstream)
            || repo.refname_to_id(tracking).is_err()
        {
            return Err(CHANGED.into());
        }

        match self.mode {
            Mode::Push => {
                let target = if short == self.local_branch {
                    Target::snapshot(path, remote, Some(short))
                } else {
                    None
                };
                let refspec = format!("{source}:{destination}");
                let result =
                    GitCli::push_with_options(path, remote, Some(&refspec), false, false, transfer);
                Ok(PushResult { result, target })
            }
            Mode::FfOnly | Mode::Rebase => {
                let rebase = matches!(self.mode, Mode::Rebase);
                let result = GitCli::pull_with_timeout(
                    path,
                    remote,
                    Some(destination),
                    rebase,
                    !rebase,
                    transfer,
                );
                Ok(PushResult {
                    result,
                    target: None,
                })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use git2::{BranchType, Oid, Signature};

    fn commit(repo: &Repository, message: &str) -> Oid {
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let sig = Signature::now("Test", "test@example.com").unwrap();
        let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        repo.commit(
            Some("HEAD"),
            &sig,
            &sig,
            message,
            &tree,
            &parent.iter().collect::<Vec<_>>(),
        )
        .unwrap()
    }

    #[test]
    fn card_sync_uses_the_reviewed_tracking_pair_and_rejects_stale_cards() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("local");
        let fork_path = dir.path().join("fork.git");
        let fork = Repository::init_bare(&fork_path).unwrap();
        let repo = Repository::init(&path).unwrap();
        repo.set_head("refs/heads/work").unwrap();
        repo.remote("origin", dir.path().join("absent").to_str().unwrap())
            .unwrap();
        repo.remote("fork", fork_path.to_str().unwrap()).unwrap();
        let first = commit(&repo, "first");
        let upstream = "refs/heads/topic/one";
        let initial = GitCli::push_with_options(
            &path,
            "fork",
            Some("refs/heads/work:refs/heads/topic/one"),
            true,
            false,
            std::time::Duration::from_secs(10),
        );
        assert!(initial.success, "{}", initial.stderr);
        repo.config()
            .unwrap()
            .set_str("push.default", "nothing")
            .unwrap();
        let run = |mode, oid: Oid, upstream: &str| {
            let request = Request {
                mode,
                local_branch: "work".into(),
                upstream: upstream.into(),
                head: oid.to_string()[..7].into(),
            };
            request.execute(
                &path,
                Transfer::reserve(&path, tauri::ipc::Channel::new(|_| Ok(()))).unwrap(),
            )
        };
        let second = commit(&repo, "second");
        assert!(matches!(run(Mode::Push,first,"fork/topic/one"), Err(e) if e == CHANGED));
        assert!(matches!(run(Mode::Push,second,"origin/work"), Err(e) if e == CHANGED));
        assert_eq!(fork.refname_to_id(upstream).unwrap(), first);
        let pushed = run(Mode::Push, second, "fork/topic/one").unwrap().result;
        assert!(pushed.success, "{}", pushed.stderr);
        assert_eq!(fork.refname_to_id(upstream).unwrap(), second);
        assert!(fork.find_branch("work", BranchType::Local).is_err());
        fork.set_head(upstream).unwrap();
        let third = commit(&fork, "third");
        let pulled = run(Mode::FfOnly, second, "fork/topic/one").unwrap().result;
        assert!(pulled.success, "{}", pulled.stderr);
        assert_eq!(repo.head().unwrap().target(), Some(third));
        repo.reference("refs/heads/other", third, true, "branch")
            .unwrap();
        repo.set_head("refs/heads/other").unwrap();
        assert!(matches!(run(Mode::Rebase,third,"fork/topic/one"), Err(e) if e == CHANGED));
    }
}
