use crate::models::GitExecResult;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

pub struct GitCli;

fn redact_secrets(input: &str) -> String {
    let re = regex::Regex::new(r"([a-zA-Z][a-zA-Z0-9+.-]*://)[^/\s@]*@").unwrap();
    re.replace_all(input, "$1***@").to_string()
}

impl GitCli {
    pub fn run_git(repo_path: &Path, args: &[&str], _timeout: Duration) -> GitExecResult {
        let mut cmd = Command::new("git");
        cmd.current_dir(repo_path);
        cmd.args(["--literal-pathspecs", "-c", "core.quotepath=false"]);
        cmd.args(args);
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        cmd.env("LC_ALL", "C");

        match cmd.output() {
            Ok(output) => {
                let stdout = redact_secrets(&String::from_utf8_lossy(&output.stdout));
                let stderr = redact_secrets(&String::from_utf8_lossy(&output.stderr));
                let code = output.status.code().unwrap_or(-1);
                GitExecResult {
                    success: output.status.success(),
                    code,
                    stdout,
                    stderr,
                }
            }
            Err(e) => GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: format!("Failed to spawn git process: {e}"),
            },
        }
    }

    pub fn fetch(repo_path: &Path, remote: &str) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["fetch", "--prune", remote],
            Duration::from_secs(30),
        )
    }

    pub fn pull(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        rebase: bool,
    ) -> GitExecResult {
        let mut args = vec!["pull"];
        if rebase {
            args.push("--rebase");
        }
        args.push(remote);
        if let Some(b) = branch {
            args.push(b);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(60))
    }

    pub fn push(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        set_upstream: bool,
    ) -> GitExecResult {
        let mut args = vec!["push"];
        if set_upstream {
            args.push("-u");
        }
        args.push(remote);
        if let Some(b) = branch {
            args.push(b);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(120))
    }

    pub fn stage_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        Self::run_git(repo_path, &["add", "--", file_path], Duration::from_secs(10))
    }

    pub fn unstage_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["restore", "--staged", "--", file_path],
            Duration::from_secs(10),
        )
    }

    pub fn discard_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["checkout", "HEAD", "--", file_path],
            Duration::from_secs(10),
        )
    }

    pub fn commit(repo_path: &Path, message: &str, amend: bool) -> GitExecResult {
        let mut args = vec!["commit", "-m", message];
        if amend {
            args.push("--amend");
        }
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn checkout(repo_path: &Path, target: &str, is_new: bool) -> GitExecResult {
        let mut args = vec!["checkout"];
        if is_new {
            args.push("-b");
        }
        args.push(target);
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn create_tag(repo_path: &Path, tag_name: &str, message: Option<&str>) -> GitExecResult {
        let mut args = vec!["tag"];
        if let Some(msg) = message {
            args.push("-a");
            args.push(tag_name);
            args.push("-m");
            args.push(msg);
        } else {
            args.push(tag_name);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(10))
    }

    pub fn stash(repo_path: &Path, message: Option<&str>, include_untracked: bool) -> GitExecResult {
        let mut args = vec!["stash", "push"];
        if include_untracked {
            args.push("-u");
        }
        if let Some(msg) = message {
            args.push("-m");
            args.push(msg);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn delete_branch(repo_path: &Path, branch_name: &str, force: bool) -> GitExecResult {
        let flag = if force { "-D" } else { "-d" };
        Self::run_git(repo_path, &["branch", flag, branch_name], Duration::from_secs(10))
    }

    pub fn delete_tag(repo_path: &Path, tag_name: &str) -> GitExecResult {
        Self::run_git(repo_path, &["tag", "-d", tag_name], Duration::from_secs(10))
    }

    pub fn stash_pop(repo_path: &Path, index: usize) -> GitExecResult {
        let target = format!("stash@{{{index}}}");
        Self::run_git(repo_path, &["stash", "pop", &target], Duration::from_secs(15))
    }

    pub fn stash_drop(repo_path: &Path, index: usize) -> GitExecResult {
        let target = format!("stash@{{{index}}}");
        Self::run_git(repo_path, &["stash", "drop", &target], Duration::from_secs(15))
    }
}
