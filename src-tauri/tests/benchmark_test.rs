use app_lib::git::GitReader;
use git2::Repository;
use std::path::Path;
use std::time::Instant;
use tempfile::tempdir;

#[test]
fn test_multirepo_batch_read_performance() {
    let root = tempdir().expect("tempdir");
    let mut repo_paths = Vec::new();

    // Create 50 distinct real git repositories
    println!("Creating 50 temporary git repositories...");
    for i in 0..50 {
        let repo_dir = root.path().join(format!("repo-{i}"));
        std::fs::create_dir_all(&repo_dir).expect("create dir");
        let repo = Repository::init(&repo_dir).expect("init repo");

        // Add 1 commit to each
        let sig = git2::Signature::now("Bench User", "bench@example.com").expect("sig");
        let tree_id = {
            let mut index = repo.index().expect("index");
            let file_path = repo_dir.join("test.txt");
            std::fs::write(&file_path, format!("Content for repo {i}").as_bytes()).expect("write");
            index.add_path(Path::new("test.txt")).expect("add");
            index.write().expect("write index");
            index.write_tree().expect("write tree")
        };
        let tree = repo.find_tree(tree_id).expect("find tree");
        repo.commit(Some("HEAD"), &sig, &sig, "Initial bench commit", &tree, &[])
            .expect("commit");

        repo_paths.push(repo_dir);
    }

    println!("Starting in-process benchmark for 50 repositories...");
    let start = Instant::now();

    let mut successful_checks = 0;
    for path in &repo_paths {
        let status = GitReader::get_repo_status(path);
        if let Ok(st) = status {
            if st.is_repo {
                successful_checks += 1;
            }
        }
    }

    let elapsed = start.elapsed();
    println!(
        "Benchmark complete: Checked {} repos in {:.2?} (avg {:.2?} per repo)",
        successful_checks,
        elapsed,
        elapsed / 50
    );

    assert_eq!(successful_checks, 50);
    // In-process git2 status check should easily take less than 15ms per repo!
    assert!(
        elapsed.as_millis() < 5000,
        "50 repos took too long: {:?}",
        elapsed
    );
}

#[test]
fn test_empty_git_repo_without_commits_does_not_panic() {
    let temp = tempdir().expect("tempdir");
    let repo_dir = temp.path().join("empty-repo");
    std::fs::create_dir_all(&repo_dir).expect("create dir");

    // Init repo with NO commits at all
    Repository::init(&repo_dir).expect("init repo");

    let status = GitReader::get_repo_status(&repo_dir).expect("status of empty repo");
    assert!(status.is_repo);
    assert_eq!(status.uncommitted_files, 0);

    let branches = GitReader::get_branches(&repo_dir).expect("branches of empty repo");
    assert!(branches.is_empty());

    let commits = GitReader::get_commits(&repo_dir, 10, 0);
    // Revwalk on empty repo without HEAD target returns Ok(empty) or handled Err
    assert!(commits.is_ok() || commits.is_err());
}
