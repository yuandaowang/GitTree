use super::transfer::Execution;
use crate::models::{
    BisectStateInfo, BlameLineInfo, CommitInfo, DiffHunk, FileBlameResult, GitExecResult,
    GlobalGitIdentity, RebaseStateInfo, RebaseTodoAction, RebaseTodoItem, ReflogEntry,
    WorktreeInfo,
};
use regex::Regex;
use serde::Serialize;
use std::cell::Cell;
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const GIT_CALL_LOG_LIMIT: usize = 200;

/// One sanitized Git invocation kept for the diagnostics export.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCallRecord {
    pub args: Vec<String>,
    pub duration_ms: u64,
    pub code: i32,
    pub stderr: String,
}

/// In-memory ring of recent Git invocations. Tests use their own instance so they
/// do not race the process-wide log.
pub(crate) struct GitCallLog {
    records: Mutex<VecDeque<GitCallRecord>>,
}

impl GitCallLog {
    pub(crate) fn new() -> Self {
        Self {
            records: Mutex::new(VecDeque::new()),
        }
    }

    pub(crate) fn record(&self, record: GitCallRecord) {
        let mut guard = self.records.lock().unwrap_or_else(|err| err.into_inner());
        if guard.len() >= GIT_CALL_LOG_LIMIT {
            guard.pop_front();
        }
        guard.push_back(record);
    }

    pub(crate) fn snapshot(&self) -> Vec<GitCallRecord> {
        self.records
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .iter()
            .cloned()
            .collect()
    }
}

fn global_git_call_log() -> &'static GitCallLog {
    static LOG: OnceLock<GitCallLog> = OnceLock::new();
    LOG.get_or_init(GitCallLog::new)
}

pub struct GitCli;

thread_local! {
    /// When true, the next Git invocation keeps the repository's own config and hooks.
    /// Untrusted repositories leave this false so local `core.fsmonitor`, hooks, and
    /// `ext` transport cannot run.
    static HONOR_REPO_CONFIG: Cell<bool> = const { Cell::new(false) };
}

/// Directory with no hook scripts. Used as `core.hooksPath` for untrusted invocations.
/// A real directory is required: `/dev/null` is not a directory on Windows.
pub(crate) fn isolated_hooks_dir() -> PathBuf {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    DIR.get_or_init(|| {
        let dir = std::env::temp_dir().join(format!("gittree-no-hooks-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        dir
    })
    .clone()
}

/// Config overrides that win over repository-local config.
/// `core.sshCommand=ssh` keeps normal SSH and rejects a repo-supplied command.
pub(crate) fn protective_git_args(hooks_dir: &Path) -> Vec<String> {
    let hooks = hooks_dir.to_string_lossy().replace('\\', "/");
    vec![
        "-c".to_string(),
        "core.fsmonitor=".to_string(),
        "-c".to_string(),
        "core.sshCommand=ssh".to_string(),
        "-c".to_string(),
        "protocol.ext.allow=never".to_string(),
        "-c".to_string(),
        format!("core.hooksPath={hooks}"),
    ]
}

fn secret_regex() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"([a-zA-Z][a-zA-Z0-9+.-]*://)[^/\s@]*@").ok())
        .as_ref()
}

fn invalid_input(message: String) -> GitExecResult {
    GitExecResult {
        success: false,
        code: -1,
        stdout: String::new(),
        stderr: message,
    }
}

/// Submodule paths must stay inside the parent work tree and cannot look like options.
fn validate_submodule_path(path: &str) -> Result<(), String> {
    let candidate = Path::new(path);
    let escapes = candidate.is_absolute()
        || path.starts_with(['/', '\\'])
        || candidate
            .components()
            .any(|part| !matches!(part, std::path::Component::Normal(_)));
    if path.trim().is_empty() || path.starts_with('-') || escapes {
        return Err("Invalid submodule path".to_string());
    }
    Ok(())
}

/// Reject values that Git would parse as options, including a leading `-` or control characters.
fn safe_patch_path(file_path: &str) -> bool {
    if file_path.is_empty()
        || file_path.contains(['\n', '\r', '\0', '\\', '"'])
        || file_path.starts_with(['/', '\\'])
    {
        return false;
    }
    let path = Path::new(file_path);
    if path.is_absolute() {
        return false;
    }
    path.components().all(|component| match component {
        std::path::Component::Normal(part) => part != ".git" && !part.to_string_lossy().is_empty(),
        std::path::Component::CurDir => true,
        _ => false,
    })
}

pub(crate) fn reject_option_token(value: &str) -> Result<&str, String> {
    let value = value.trim();
    if value.is_empty() || value.starts_with('-') || value.chars().any(char::is_control) {
        return Err("Invalid Git argument".to_string());
    }
    Ok(value)
}

/// Arguments for `git push`. `--force-if-includes` is only added together with a lease.
/// The remote and branch come after `--`, so a crafted name cannot become another option.
pub(crate) fn push_arg_list(
    set_upstream: bool,
    force_with_lease: bool,
    include_if_includes: bool,
    remote: &str,
    branch: Option<&str>,
) -> Result<Vec<String>, String> {
    let remote = reject_option_token(remote)?;
    let branch = match branch.map(str::trim).filter(|name| !name.is_empty()) {
        Some(name) => Some(reject_option_token(name)?),
        None => None,
    };
    let mut args = vec!["push".to_string()];
    if force_with_lease {
        args.push("--force-with-lease".to_string());
        if include_if_includes {
            args.push("--force-if-includes".to_string());
        }
    }
    if set_upstream {
        args.push("-u".to_string());
    }
    args.push("--".to_string());
    args.push(remote.to_string());
    if let Some(name) = branch {
        args.push(name.to_string());
    }
    Ok(args)
}

fn git_at_least(major: u32, minor: u32) -> bool {
    static PARSED: OnceLock<(u32, u32)> = OnceLock::new();
    let (found_major, found_minor) =
        PARSED.get_or_init(|| parse_git_version(&GitCli::git_version()).unwrap_or((0, 0)));
    (*found_major, *found_minor) >= (major, minor)
}

/// Major and minor version from `git --version` output such as `git version 2.39.5`.
pub(crate) fn parse_git_version(text: &str) -> Option<(u32, u32)> {
    let mut numbers = text
        .split(|ch: char| !ch.is_ascii_digit())
        .filter(|part| !part.is_empty());
    let major = numbers.next()?.parse().ok()?;
    let minor = numbers.next()?.parse().ok()?;
    Some((major, minor))
}

fn redact_secrets(input: &str) -> String {
    if let Some(re) = secret_regex() {
        re.replace_all(input, "$1***@").to_string()
    } else {
        input.to_string()
    }
}

fn token_regex() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:ghp_|github_pat_|gho_|ghu_|ghs_|glpat-)[A-Za-z0-9_\-]+|Bearer\s+\S+|([?&](?:access_token|token|password)=)[^&\s]+",
        )
        .ok()
    })
    .as_ref()
}

fn redact_tokens(input: &str) -> String {
    let Some(re) = token_regex() else {
        return input.to_string();
    };
    re.replace_all(input, |caps: &regex::Captures| {
        if let Some(prefix) = caps.get(1) {
            format!("{}***", prefix.as_str())
        } else if caps
            .get(0)
            .is_some_and(|matched| matched.as_str().to_ascii_lowercase().starts_with("bearer"))
        {
            "Bearer ***".to_string()
        } else {
            "***".to_string()
        }
    })
    .into_owned()
}

/// Remove URL userinfo, header values, and known token shapes before anything is logged or exported.
pub(crate) fn sanitize_recorded_text(input: &str) -> String {
    redact_tokens(&redact_extra_headers(&redact_secrets(input)))
}

fn redact_extra_headers(input: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let needle = "http.extraheader";
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(rel) = lower[cursor..].find(needle) {
        let start = cursor + rel;
        out.push_str(&input[cursor..start]);
        let after_key = start + needle.len();
        if let Some(eq_rel) = input[after_key..].find('=') {
            let value_start = after_key + eq_rel + 1;
            out.push_str(&input[start..value_start]);
            out.push_str("***");
            let rest = &input[value_start..];
            let value_len = rest.find(['\n', '\r']).unwrap_or(rest.len());
            cursor = value_start + value_len;
        } else {
            out.push_str(&input[start..after_key]);
            cursor = after_key;
        }
    }
    out.push_str(&input[cursor..]);
    out
}

fn posix_shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}

fn normalize_posix_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

struct RebaseScratchDir(std::path::PathBuf);

impl RebaseScratchDir {
    fn create() -> Result<Self, String> {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("gittree-rebase-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(Self(dir))
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn persist(self) -> std::path::PathBuf {
        let p = self.0.clone();
        std::mem::forget(self);
        p
    }
}

fn rebase_scratch_pointer(repo_path: &Path) -> Option<PathBuf> {
    let repo = git2::Repository::open(repo_path).ok()?;
    Some(repo.path().join("gittree-rebase-scratch"))
}

fn remember_rebase_scratch(repo_path: &Path, dir: &Path) {
    let Some(pointer) = rebase_scratch_pointer(repo_path) else {
        return;
    };
    let _ = std::fs::write(pointer, dir.to_string_lossy().as_bytes());
}

fn cleanup_rebase_scratch(repo_path: &Path) {
    let Some(pointer) = rebase_scratch_pointer(repo_path) else {
        return;
    };
    if let Ok(raw) = std::fs::read_to_string(&pointer) {
        let dir = PathBuf::from(raw.trim());
        let temp = std::env::temp_dir();
        let name_ok = dir
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with("gittree-rebase-"));
        if name_ok && dir.starts_with(&temp) {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    let _ = std::fs::remove_file(pointer);
}

impl Drop for RebaseScratchDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl GitCli {
    /// Run `f` while Git is allowed to read this repository's config and hooks.
    /// Callers must already have checked that the repository is trusted.
    pub fn with_repo_config<T>(f: impl FnOnce() -> T) -> T {
        HONOR_REPO_CONFIG.with(|flag| {
            let previous = flag.replace(true);
            struct Restore<'a>(&'a Cell<bool>, bool);
            impl Drop for Restore<'_> {
                fn drop(&mut self) {
                    self.0.set(self.1);
                }
            }
            let _restore = Restore(flag, previous);
            f()
        })
    }

    pub fn run_git<'a>(
        repo_path: &Path,
        args: &[&str],
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        Self::run_git_internal(repo_path, args, None, &[], timeout)
    }

    pub fn run_git_with_stdin(
        repo_path: &Path,
        args: &[&str],
        stdin_data: &str,
        timeout: Duration,
    ) -> GitExecResult {
        Self::run_git_internal(repo_path, args, Some(stdin_data), &[], timeout)
    }

    pub fn run_git_with_env<'a>(
        repo_path: &Path,
        args: &[&str],
        extra_envs: &[(&str, &str)],
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        Self::run_git_internal(repo_path, args, None, extra_envs, timeout)
    }

    /// The newest sanitized Git invocations of this process, oldest first.
    pub fn recent_git_calls() -> Vec<GitCallRecord> {
        global_git_call_log().snapshot()
    }

    fn run_git_internal<'a>(
        repo_path: &Path,
        args: &[&str],
        stdin_data: Option<&str>,
        extra_envs: &[(&str, &str)],
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let started = Instant::now();
        let recorded_args: Vec<String> = args.iter().copied().map(sanitize_recorded_text).collect();
        let finish = |code: i32, result: GitExecResult| -> GitExecResult {
            let stderr = sanitize_recorded_text(&result.stderr)
                .chars()
                .take(500)
                .collect();
            let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            global_git_call_log().record(GitCallRecord {
                args: recorded_args,
                duration_ms,
                code,
                stderr,
            });
            result
        };

        let mut cmd = Command::new("git");
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd.current_dir(repo_path);
        // The checkout can disappear between validation and spawning Git.
        // Never let Git walk up to an enclosing repository in that window.
        if let Some(parent) = repo_path.parent().filter(|p| p.is_absolute()) {
            cmd.env("GIT_CEILING_DIRECTORIES", parent);
        }
        cmd.args(["--literal-pathspecs", "-c", "core.quotepath=false"]);
        let honor_repo_config = HONOR_REPO_CONFIG.with(Cell::get);
        if !honor_repo_config {
            cmd.args(protective_git_args(&isolated_hooks_dir()));
        }
        let execution = timeout.into();
        if matches!(execution, Execution::Interactive(_)) {
            let split = args
                .iter()
                .position(|arg| *arg == "--")
                .unwrap_or(args.len());
            cmd.args(&args[..split])
                .arg("--progress")
                .args(&args[split..]);
        } else {
            cmd.args(args);
        }
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        cmd.env("LC_ALL", "C");
        for (k, v) in extra_envs {
            cmd.env(k, v);
        }
        if stdin_data.is_some() {
            cmd.stdin(Stdio::piped());
        }
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        let timeout = match execution {
            Execution::Timed(limit) => limit,
            Execution::Interactive(transfer) => {
                let result = transfer.execute(&mut cmd);
                return finish(result.code, result);
            }
            Execution::Cancellable(transfer) => {
                let result = transfer.execute(&mut cmd);
                return finish(result.code, result);
            }
        };

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                return finish(
                    -1,
                    GitExecResult {
                        success: false,
                        code: -1,
                        stdout: String::new(),
                        stderr: format!("Failed to spawn git process: {e}"),
                    },
                );
            }
        };

        // Feed stdin in a dedicated thread so large patches never deadlock pipe buffers.
        let stdin_handle = stdin_data.map(|data| {
            let owned = data.as_bytes().to_vec();
            let stdin_pipe = child.stdin.take();
            std::thread::spawn(move || {
                if let Some(mut pipe) = stdin_pipe {
                    let _ = pipe.write_all(&owned);
                }
            })
        });

        // Drain stdout and stderr concurrently to avoid pipe buffer deadlocks.
        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();

        let stdout_handle = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut pipe) = stdout_pipe {
                let _ = pipe.read_to_end(&mut buf);
            }
            buf
        });

        let stderr_handle = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut pipe) = stderr_pipe {
                let _ = pipe.read_to_end(&mut buf);
            }
            buf
        });

        let start = Instant::now();
        let mut timed_out = false;
        let exit_status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Some(status),
                Ok(None) => {
                    if start.elapsed() >= timeout {
                        timed_out = true;
                        let _ = child.kill();
                        let _ = child.wait();
                        break None;
                    }
                    std::thread::sleep(Duration::from_millis(20));
                }
                Err(_) => break None,
            }
        };

        if let Some(handle) = stdin_handle {
            let _ = handle.join();
        }
        let raw_stdout = stdout_handle.join().unwrap_or_default();
        let raw_stderr = stderr_handle.join().unwrap_or_default();
        let stdout = sanitize_recorded_text(&String::from_utf8_lossy(&raw_stdout));
        let mut stderr = sanitize_recorded_text(&String::from_utf8_lossy(&raw_stderr));

        if timed_out {
            let timeout_msg = format!("Git command timed out after {}s", timeout.as_secs());
            if stderr.is_empty() {
                stderr = timeout_msg;
            } else {
                stderr = format!("{stderr}\n{timeout_msg}");
            }
            return finish(
                -1,
                GitExecResult {
                    success: false,
                    code: -1,
                    stdout,
                    stderr,
                },
            );
        }

        let (success, code) = match exit_status {
            Some(status) => (status.success(), status.code().unwrap_or(-1)),
            None => (false, -1),
        };

        finish(
            code,
            GitExecResult {
                success,
                code,
                stdout,
                stderr,
            },
        )
    }

    pub fn clone_repo(url: &str, target_dir: &Path) -> GitExecResult {
        Self::clone_repo_with_timeout(url, target_dir, Duration::from_secs(180), false)
    }

    /// Clone into `target_dir`, creating its parent first. `recurse_submodules` also
    /// checks out every submodule.
    pub fn clone_repo_with_timeout<'a>(
        url: &str,
        target_dir: &Path,
        timeout: impl Into<Execution<'a>>,
        recurse_submodules: bool,
    ) -> GitExecResult {
        let Some(parent) = target_dir.parent() else {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: "Invalid clone target directory".to_string(),
            };
        };
        if !parent.exists() && std::fs::create_dir_all(parent).is_err() {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: "Failed to create parent directory for clone".to_string(),
            };
        }
        if let Err(err) = reject_option_token(url) {
            return invalid_input(err);
        }
        let target_str = target_dir.to_string_lossy();
        if target_str.starts_with('-') {
            return invalid_input("Invalid clone target directory".to_string());
        }
        let mut args = vec![
            "-c",
            "protocol.file.allow=user",
            "-c",
            "protocol.ext.allow=never",
            "clone",
        ];
        if recurse_submodules {
            args.push("--recurse-submodules");
        }
        args.push("--");
        args.push(url);
        args.push(target_str.as_ref());
        Self::run_git(parent, &args, timeout)
    }

    /// Run `git submodule update`, optionally with `--init --recursive` and `--remote`,
    /// for every submodule or just `path`.
    pub fn submodule_update(
        repo_path: &Path,
        init: bool,
        remote: bool,
        path: Option<&str>,
    ) -> GitExecResult {
        Self::submodule_update_with_env(
            repo_path,
            init,
            remote,
            path,
            Duration::from_secs(120),
            &[],
        )
    }

    pub(crate) fn submodule_update_with_env<'a>(
        repo_path: &Path,
        init: bool,
        remote: bool,
        path: Option<&str>,
        timeout: impl Into<Execution<'a>>,
        extra_envs: &[(&str, &str)],
    ) -> GitExecResult {
        if let Some(Err(err)) = path
            .filter(|path| !path.is_empty())
            .map(validate_submodule_path)
        {
            return invalid_input(err);
        }
        let caller_sets_file_protocol = extra_envs.iter().any(|(key, value)| {
            key.starts_with("GIT_CONFIG_KEY_") && *value == "protocol.file.allow"
        });
        let mut args = vec!["-c", "protocol.ext.allow=never"];
        if !caller_sets_file_protocol {
            args.extend_from_slice(&["-c", "protocol.file.allow=user"]);
        }
        args.extend_from_slice(&["submodule", "update"]);
        if remote {
            args.push("--remote");
        }
        if init {
            args.push("--init");
            args.push("--recursive");
        }
        if let Some(path) = path.filter(|path| !path.is_empty()) {
            args.push("--");
            args.push(path);
        }
        Self::run_git_with_env(repo_path, &args, extra_envs, timeout)
    }

    /// Copy submodule URLs from `.gitmodules` into the local config, recursively.
    pub fn submodule_sync(repo_path: &Path) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["submodule", "sync", "--recursive"],
            Duration::from_secs(30),
        )
    }

    /// Clone `url` into `path` and register it as a submodule. Local `file://` sources are
    /// refused unless the user's Git config allows them.
    pub fn submodule_add(repo_path: &Path, url: &str, path: &str) -> GitExecResult {
        Self::submodule_add_with_env(repo_path, url, path, Duration::from_secs(120), &[])
    }

    pub(crate) fn submodule_add_with_env<'a>(
        repo_path: &Path,
        url: &str,
        path: &str,
        timeout: impl Into<Execution<'a>>,
        extra_envs: &[(&str, &str)],
    ) -> GitExecResult {
        let Ok(url) = Self::validate_remote_url(url) else {
            return invalid_input("Invalid submodule URL".to_string());
        };
        if let Err(err) = validate_submodule_path(path) {
            return invalid_input(err);
        }
        Self::run_git_with_env(
            repo_path,
            &["submodule", "add", "--", &url, path],
            extra_envs,
            timeout,
        )
    }

    /// Deinit and unstage a submodule, then delete its cached repository under the
    /// common gitdir's `modules` directory.
    pub fn remove_submodule(repo_path: &Path, sub_path: &str) -> Result<(), String> {
        validate_submodule_path(sub_path)?;
        let repo = git2::Repository::open(repo_path).map_err(|err| err.to_string())?;
        let name = repo
            .submodules()
            .map_err(|err| err.to_string())?
            .iter()
            .find(|module| module.path() == Path::new(sub_path))
            .and_then(|module| module.name().map(str::to_string))
            .unwrap_or_else(|| sub_path.to_string());
        let modules_root = repo.commondir().join("modules");
        let deinit = Self::run_git(
            repo_path,
            &["submodule", "deinit", "-f", "--", sub_path],
            Duration::from_secs(30),
        );
        if !deinit.success {
            return Err(if deinit.stderr.is_empty() {
                "Failed to deinit the submodule".to_string()
            } else {
                deinit.stderr
            });
        }
        let removed = Self::run_git(
            repo_path,
            &["rm", "-f", "--", sub_path],
            Duration::from_secs(30),
        );
        if !removed.success {
            return Err(if removed.stderr.is_empty() {
                "Failed to remove the submodule".to_string()
            } else {
                removed.stderr
            });
        }
        let target = modules_root.join(&name);
        if target.exists() {
            let root = modules_root.canonicalize().map_err(|err| err.to_string())?;
            let canonical = target.canonicalize().map_err(|err| err.to_string())?;
            if canonical == root || !canonical.starts_with(&root) {
                return Err(
                    "Refusing to delete a submodule gitdir outside .git/modules".to_string()
                );
            }
            std::fs::remove_dir_all(canonical).map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    pub fn fetch(repo_path: &Path, remote: &str) -> GitExecResult {
        Self::fetch_with_options(repo_path, remote, true, Duration::from_secs(30))
    }

    pub fn fetch_with_options<'a>(
        repo_path: &Path,
        remote: &str,
        prune: bool,
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let Ok(remote) = reject_option_token(remote) else {
            return invalid_input("Invalid remote name".to_string());
        };
        let mut args = vec!["fetch"];
        if prune {
            args.push("--prune");
        }
        args.push("--");
        args.push(remote);
        Self::run_git(repo_path, &args, timeout)
    }

    pub fn fetch_all<'a>(
        repo_path: &Path,
        prune: bool,
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let remotes = match super::GitReader::get_remotes(repo_path) {
            Ok(remotes) => remotes,
            Err(err) => return invalid_input(err),
        };
        match remotes.as_slice() {
            [] => invalid_input("No remotes configured".into()),
            [remote] => Self::fetch_with_options(repo_path, &remote.name, prune, timeout),
            _ => {
                let mut args = vec!["fetch", "--all"];
                if prune {
                    args.push("--prune");
                }
                Self::run_git(repo_path, &args, timeout)
            }
        }
    }

    pub fn pull(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        rebase: bool,
    ) -> GitExecResult {
        Self::pull_with_timeout(
            repo_path,
            remote,
            branch,
            rebase,
            false,
            Duration::from_secs(60),
        )
    }

    pub fn pull_with_timeout<'a>(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        rebase: bool,
        ff_only: bool,
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let Ok(remote) = reject_option_token(remote) else {
            return invalid_input("Invalid remote name".to_string());
        };
        let branch = match branch.map(str::trim).filter(|name| !name.is_empty()) {
            Some(name) => match reject_option_token(name) {
                Ok(name) => Some(name),
                Err(err) => return invalid_input(err),
            },
            None => None,
        };
        let mut args = vec!["pull"];
        if rebase {
            args.push("--rebase");
        } else if ff_only {
            args.push("--ff-only");
        } else {
            args.extend(["--no-rebase", "--ff"]);
        }
        args.push("--");
        args.push(remote);
        if let Some(name) = branch {
            args.push(name);
        }
        Self::run_git(repo_path, &args, timeout)
    }

    /// Push one branch. A forced push always uses `--force-with-lease`, plus
    /// `--force-if-includes` on Git 2.30 or newer.
    pub fn push_with_options<'a>(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        set_upstream: bool,
        force_with_lease: bool,
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let args = match push_arg_list(
            set_upstream,
            force_with_lease,
            force_with_lease && git_at_least(2, 30),
            remote,
            branch,
        ) {
            Ok(args) => args,
            Err(err) => return invalid_input(err),
        };
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        Self::run_git(repo_path, &refs, timeout)
    }

    pub fn push(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        set_upstream: bool,
    ) -> GitExecResult {
        Self::push_with_timeout(
            repo_path,
            remote,
            branch,
            set_upstream,
            Duration::from_secs(120),
        )
    }

    pub fn push_with_timeout(
        repo_path: &Path,
        remote: &str,
        branch: Option<&str>,
        set_upstream: bool,
        timeout: Duration,
    ) -> GitExecResult {
        Self::push_with_options(repo_path, remote, branch, set_upstream, false, timeout)
    }

    pub fn run_gc(repo_path: &Path) -> GitExecResult {
        Self::run_git(repo_path, &["gc"], Duration::from_secs(120))
    }

    pub fn unset_local_identity(repo_path: &Path) -> GitExecResult {
        // Exit code 5 from `git config --unset-all` means the key was not present.
        let name_res = Self::run_git(
            repo_path,
            &["config", "--local", "--unset-all", "user.name"],
            Duration::from_secs(5),
        );
        if !name_res.success && name_res.code != 5 {
            return name_res;
        }
        let email_res = Self::run_git(
            repo_path,
            &["config", "--local", "--unset-all", "user.email"],
            Duration::from_secs(5),
        );
        if !email_res.success && email_res.code != 5 {
            return email_res;
        }
        GitExecResult {
            success: true,
            code: 0,
            stdout: "Cleared local user.name / user.email overrides".to_string(),
            stderr: String::new(),
        }
    }

    pub fn stage_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["add", "--", file_path],
            Duration::from_secs(10),
        )
    }

    pub fn unstage_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        let has_head = Self::run_git(
            repo_path,
            &["rev-parse", "--verify", "HEAD"],
            Duration::from_secs(5),
        )
        .success;

        if has_head {
            Self::run_git(
                repo_path,
                &["restore", "--staged", "--", file_path],
                Duration::from_secs(10),
            )
        } else {
            Self::run_git(
                repo_path,
                &["rm", "--cached", "-r", "--", file_path],
                Duration::from_secs(10),
            )
        }
    }

    pub fn discard_file(repo_path: &Path, file_path: &str) -> GitExecResult {
        // Check if file is untracked
        let status_res = Self::run_git(
            repo_path,
            &["status", "--porcelain", "--", file_path],
            Duration::from_secs(5),
        );
        if status_res.success && status_res.stdout.starts_with("??") {
            return Self::run_git(
                repo_path,
                &["clean", "-fd", "--", file_path],
                Duration::from_secs(10),
            );
        }

        let restore = Self::run_git(
            repo_path,
            &["restore", "--worktree", "--", file_path],
            Duration::from_secs(10),
        );
        if restore.success {
            return restore;
        }
        Self::run_git(
            repo_path,
            &["checkout", "HEAD", "--", file_path],
            Duration::from_secs(10),
        )
    }

    /// Build a unified diff patch for a whole hunk or a subset of selected line indices.
    /// When `reverse_from_new` is false, the patch applies forward (working tree -> index).
    /// When `reverse_from_new` is true, the patch applies backwards from the new side
    /// (used for unstaging from index toward HEAD, or discarding from worktree toward index).
    pub fn build_hunk_patch(
        file_path: &str,
        hunk: &DiffHunk,
        selected_line_indices: Option<&[usize]>,
        reverse_from_new: bool,
    ) -> Result<(String, u32, u32), String> {
        if !safe_patch_path(file_path) {
            return Err("Invalid file path for patch".to_string());
        }

        let selected_set: Option<HashSet<usize>> =
            selected_line_indices.map(|indices| indices.iter().copied().collect());

        let mut has_selected_change = false;
        let mut old_count: u32 = 0;
        let mut new_count: u32 = 0;
        let mut body = String::new();
        let mut last_emitted_origin: Option<char> = None;

        for (idx, line) in hunk.lines.iter().enumerate() {
            let origin_ch = line.origin.chars().next().unwrap_or(' ');
            match origin_ch {
                '=' | '<' | '>' => {
                    // Emit no-newline marker only when its corresponding line was emitted.
                    let should_emit = matches!(
                        (origin_ch, reverse_from_new, last_emitted_origin),
                        ('=', _, Some(' '))
                            | ('<', false, Some('-' | ' '))
                            | ('>', false, Some('+'))
                            | ('<', true, Some('+'))
                            | ('>', true, Some('-' | ' '))
                    );
                    if should_emit {
                        body.push_str("\\ No newline at end of file\n");
                    }
                    last_emitted_origin = None;
                }
                ' ' => {
                    body.push(' ');
                    body.push_str(&line.content);
                    if !line.content.ends_with('\n') {
                        body.push('\n');
                    }
                    old_count += 1;
                    new_count += 1;
                    last_emitted_origin = Some(' ');
                }
                '-' => {
                    let is_selected = selected_set.as_ref().is_none_or(|s| s.contains(&idx));
                    if is_selected {
                        has_selected_change = true;
                    }
                    if !reverse_from_new {
                        if is_selected {
                            body.push('-');
                            body.push_str(&line.content);
                            if !line.content.ends_with('\n') {
                                body.push('\n');
                            }
                            old_count += 1;
                            last_emitted_origin = Some('-');
                        } else {
                            body.push(' ');
                            body.push_str(&line.content);
                            if !line.content.ends_with('\n') {
                                body.push('\n');
                            }
                            old_count += 1;
                            new_count += 1;
                            last_emitted_origin = Some(' ');
                        }
                    } else if is_selected {
                        body.push('+');
                        body.push_str(&line.content);
                        if !line.content.ends_with('\n') {
                            body.push('\n');
                        }
                        new_count += 1;
                        last_emitted_origin = Some('+');
                    } else {
                        last_emitted_origin = None;
                    }
                }
                '+' => {
                    let is_selected = selected_set.as_ref().is_none_or(|s| s.contains(&idx));
                    if is_selected {
                        has_selected_change = true;
                    }
                    if !reverse_from_new {
                        if is_selected {
                            body.push('+');
                            body.push_str(&line.content);
                            if !line.content.ends_with('\n') {
                                body.push('\n');
                            }
                            new_count += 1;
                            last_emitted_origin = Some('+');
                        } else {
                            last_emitted_origin = None;
                        }
                    } else if is_selected {
                        body.push('-');
                        body.push_str(&line.content);
                        if !line.content.ends_with('\n') {
                            body.push('\n');
                        }
                        old_count += 1;
                        last_emitted_origin = Some('-');
                    } else {
                        body.push(' ');
                        body.push_str(&line.content);
                        if !line.content.ends_with('\n') {
                            body.push('\n');
                        }
                        old_count += 1;
                        new_count += 1;
                        last_emitted_origin = Some(' ');
                    }
                }
                _ => {}
            }
        }

        if !has_selected_change {
            return Err("No changed lines selected in hunk".to_string());
        }

        let start = if reverse_from_new {
            hunk.new_start
        } else {
            hunk.old_start
        };
        let old_start = if old_count == 0 { 0 } else { start.max(1) };
        let new_start = if new_count == 0 { 0 } else { start.max(1) };

        let patch = format!(
            "diff --git a/{file_path} b/{file_path}\n--- a/{file_path}\n+++ b/{file_path}\n@@ -{old_start},{old_count} +{new_start},{new_count} @@\n{body}"
        );
        Ok((patch, old_count, new_count))
    }

    /// Apply a hunk or selected lines with `git apply`.
    /// `action` must be `"stage"`, `"unstage"`, or `"discard"`.
    pub fn apply_hunk_patch(
        repo_path: &Path,
        file_path: &str,
        hunk: &DiffHunk,
        selected_line_indices: Option<&[usize]>,
        action: &str,
    ) -> GitExecResult {
        let (cached, reverse_from_new) = match action {
            "stage" => (true, false),
            "unstage" => (true, true),
            "discard" => (false, true),
            _ => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: format!("Unsupported hunk action: {action}"),
                };
            }
        };

        let (patch, _old_count, new_count) = match Self::build_hunk_patch(
            file_path,
            hunk,
            selected_line_indices,
            reverse_from_new,
        ) {
            Ok(res) => res,
            Err(e) => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: e,
                };
            }
        };

        // If unstaging all lines of a newly added file (not in HEAD), remove it cleanly from the index.
        if action == "unstage" && hunk.old_start == 0 && hunk.old_lines == 0 && new_count == 0 {
            return Self::unstage_file(repo_path, file_path);
        }

        let mut args = vec!["apply", "--whitespace=nowarn"];
        if cached {
            args.push("--cached");
        }
        Self::run_git_with_stdin(repo_path, &args, &patch, Duration::from_secs(10))
    }

    pub fn add_to_gitignore(repo_path: &Path, pattern: &str) -> GitExecResult {
        let clean_pattern = pattern.trim();
        if clean_pattern.is_empty() {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: "Ignore pattern cannot be empty".to_string(),
            };
        }
        let gitignore_path = repo_path.join(".gitignore");
        let existing = std::fs::read_to_string(&gitignore_path).unwrap_or_default();
        if existing.lines().any(|l| l.trim() == clean_pattern) {
            return GitExecResult {
                success: true,
                code: 0,
                stdout: format!("Pattern '{clean_pattern}' is already in .gitignore"),
                stderr: String::new(),
            };
        }

        let mut next = existing;
        if !next.is_empty() && !next.ends_with('\n') {
            next.push('\n');
        }
        next.push_str(clean_pattern);
        next.push('\n');

        match std::fs::write(&gitignore_path, next) {
            Ok(_) => GitExecResult {
                success: true,
                code: 0,
                stdout: format!("Added '{clean_pattern}' to .gitignore"),
                stderr: String::new(),
            },
            Err(e) => GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: format!("Failed to update .gitignore: {e}"),
            },
        }
    }

    pub fn commit(repo_path: &Path, message: &str, amend: bool) -> GitExecResult {
        let mut args = vec!["commit"];
        if amend {
            args.push("--amend");
            if message.trim().is_empty() {
                args.push("--no-edit");
            } else {
                args.push("-m");
                args.push(message);
            }
        } else {
            args.push("-m");
            args.push(message);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn checkout(repo_path: &Path, target: &str, is_new: bool) -> GitExecResult {
        let Ok(target) = reject_option_token(target) else {
            return invalid_input("Invalid checkout target".to_string());
        };
        let mut args = vec!["checkout"];
        if is_new {
            args.push("-b");
        }
        args.push(target);
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn merge_branch(repo_path: &Path, branch_name: &str, no_ff: bool) -> GitExecResult {
        let Ok(branch_name) = reject_option_token(branch_name) else {
            return invalid_input("Invalid branch name".to_string());
        };
        let mut args = vec!["merge"];
        if no_ff {
            args.push("--no-ff");
        }
        args.push("--");
        args.push(branch_name);
        Self::run_git(repo_path, &args, Duration::from_secs(30))
    }

    pub fn rename_branch(repo_path: &Path, old_name: &str, new_name: &str) -> GitExecResult {
        let Ok(old_name) = reject_option_token(old_name) else {
            return invalid_input("Invalid branch name".to_string());
        };
        let Ok(new_name) = reject_option_token(new_name) else {
            return invalid_input("Invalid branch name".to_string());
        };
        Self::run_git(
            repo_path,
            &["branch", "-m", "--", old_name, new_name],
            Duration::from_secs(10),
        )
    }

    pub fn create_tag(
        repo_path: &Path,
        tag_name: &str,
        message: Option<&str>,
        target_commit: Option<&str>,
    ) -> GitExecResult {
        let Ok(tag_name) = reject_option_token(tag_name) else {
            return invalid_input("Invalid tag name".to_string());
        };
        if let Some(target) = target_commit
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            if reject_option_token(target).is_err() {
                return invalid_input("Invalid tag target".to_string());
            }
        }
        let mut args = vec!["tag"];
        if let Some(msg) = message.filter(|m| !m.trim().is_empty()) {
            args.push("-a");
            args.push(tag_name);
            args.push("-m");
            args.push(msg);
        } else {
            args.push(tag_name);
        }
        if let Some(target) = target_commit.filter(|t| !t.trim().is_empty()) {
            args.push(target);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(10))
    }

    pub fn push_tag(repo_path: &Path, remote: &str, tag_name: Option<&str>) -> GitExecResult {
        Self::push_tag_with_timeout(repo_path, remote, tag_name, Duration::from_secs(60))
    }

    pub fn push_tag_with_timeout<'a>(
        repo_path: &Path,
        remote: &str,
        tag_name: Option<&str>,
        timeout: impl Into<Execution<'a>>,
    ) -> GitExecResult {
        let Ok(remote) = reject_option_token(remote) else {
            return invalid_input("Invalid remote name".to_string());
        };
        if let Some(name) = tag_name.map(str::trim).filter(|name| !name.is_empty()) {
            let Ok(name) = reject_option_token(name) else {
                return invalid_input("Invalid tag name".to_string());
            };
            Self::run_git(repo_path, &["push", "--", remote, name], timeout)
        } else {
            Self::run_git(repo_path, &["push", "--tags", "--", remote], timeout)
        }
    }

    pub fn delete_tag(repo_path: &Path, tag_name: &str) -> GitExecResult {
        let Ok(tag_name) = reject_option_token(tag_name) else {
            return invalid_input("Invalid tag name".to_string());
        };
        Self::run_git(
            repo_path,
            &["tag", "-d", "--", tag_name],
            Duration::from_secs(10),
        )
    }

    pub fn delete_remote_tag(repo_path: &Path, remote: &str, tag_name: &str) -> GitExecResult {
        let Ok(remote) = reject_option_token(remote) else {
            return invalid_input("Invalid remote name".to_string());
        };
        let Ok(tag_name) = reject_option_token(tag_name) else {
            return invalid_input("Invalid tag name".to_string());
        };
        let refspec = format!(":refs/tags/{tag_name}");
        Self::run_git(
            repo_path,
            &["push", "--", remote, &refspec],
            Duration::from_secs(30),
        )
    }

    pub fn stash(
        repo_path: &Path,
        message: Option<&str>,
        include_untracked: bool,
    ) -> GitExecResult {
        // Stash uses pathspec magic internally to clean saved untracked files.
        let mut args = vec!["--no-literal-pathspecs", "stash", "push"];
        if include_untracked {
            args.push("-u");
        }
        if let Some(msg) = message.filter(|m| !m.trim().is_empty()) {
            args.push("-m");
            args.push(msg);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn stash_apply(repo_path: &Path, index: usize) -> GitExecResult {
        let target = format!("stash@{{{index}}}");
        Self::run_git(
            repo_path,
            &["stash", "apply", &target],
            Duration::from_secs(15),
        )
    }

    pub fn stash_pop(repo_path: &Path, index: usize) -> GitExecResult {
        let target = format!("stash@{{{index}}}");
        Self::run_git(
            repo_path,
            &["stash", "pop", &target],
            Duration::from_secs(15),
        )
    }

    pub fn stash_drop(repo_path: &Path, index: usize) -> GitExecResult {
        let target = format!("stash@{{{index}}}");
        Self::run_git(
            repo_path,
            &["stash", "drop", &target],
            Duration::from_secs(15),
        )
    }

    pub fn delete_branch(repo_path: &Path, branch_name: &str, force: bool) -> GitExecResult {
        let Ok(branch_name) = reject_option_token(branch_name) else {
            return invalid_input("Invalid branch name".to_string());
        };
        let flag = if force { "-D" } else { "-d" };
        Self::run_git(
            repo_path,
            &["branch", flag, "--", branch_name],
            Duration::from_secs(10),
        )
    }

    /// Trimmed remote name, rejecting option-like names and characters Git refuses in refs.
    pub fn validate_remote_name(name: &str) -> Result<String, String> {
        let name = name.trim();
        if name.is_empty() || name.starts_with('-') || name.len() > 100 {
            return Err("Invalid remote name".to_string());
        }
        if name
            .chars()
            .any(|ch| ch.is_whitespace() || matches!(ch, ':' | '?' | '*' | '[' | '\\' | '^' | '~'))
        {
            return Err("Invalid remote name".to_string());
        }
        Ok(name.to_string())
    }

    /// Trimmed remote URL. Values starting with `-` are refused so they cannot act as options.
    pub fn validate_remote_url(url: &str) -> Result<String, String> {
        let url = url.trim();
        if url.is_empty() || url.starts_with('-') {
            return Err("Invalid remote URL".to_string());
        }
        Ok(url.to_string())
    }

    /// `git remote add` after validating both the name and the URL.
    pub fn add_remote(repo_path: &Path, name: &str, url: &str) -> GitExecResult {
        match (
            Self::validate_remote_name(name),
            Self::validate_remote_url(url),
        ) {
            (Ok(name), Ok(url)) => Self::run_git(
                repo_path,
                &["remote", "add", &name, &url],
                Duration::from_secs(10),
            ),
            (Err(err), _) | (_, Err(err)) => invalid_input(err),
        }
    }

    /// `git remote remove`, which also deletes the remote-tracking branches.
    pub fn remove_remote(repo_path: &Path, name: &str) -> GitExecResult {
        match Self::validate_remote_name(name) {
            Ok(name) => Self::run_git(
                repo_path,
                &["remote", "remove", &name],
                Duration::from_secs(10),
            ),
            Err(err) => invalid_input(err),
        }
    }

    /// `git remote rename`, which also moves remote-tracking branches and upstream config.
    pub fn rename_remote(repo_path: &Path, old_name: &str, new_name: &str) -> GitExecResult {
        match (
            Self::validate_remote_name(old_name),
            Self::validate_remote_name(new_name),
        ) {
            (Ok(old_name), Ok(new_name)) => Self::run_git(
                repo_path,
                &["remote", "rename", &old_name, &new_name],
                Duration::from_secs(10),
            ),
            (Err(err), _) | (_, Err(err)) => invalid_input(err),
        }
    }

    /// `git remote set-url` for the fetch URL of an existing remote.
    pub fn set_remote_url(repo_path: &Path, name: &str, url: &str) -> GitExecResult {
        match (
            Self::validate_remote_name(name),
            Self::validate_remote_url(url),
        ) {
            (Ok(name), Ok(url)) => Self::run_git(
                repo_path,
                &["remote", "set-url", &name, &url],
                Duration::from_secs(10),
            ),
            (Err(err), _) | (_, Err(err)) => invalid_input(err),
        }
    }

    pub fn delete_remote_branch(
        repo_path: &Path,
        remote: &str,
        branch_name: &str,
    ) -> GitExecResult {
        let Ok(remote) = reject_option_token(remote) else {
            return invalid_input("Invalid remote name".to_string());
        };
        let Ok(branch_name) = reject_option_token(branch_name) else {
            return invalid_input("Invalid branch name".to_string());
        };
        Self::run_git(
            repo_path,
            &["push", "--delete", "--", remote, branch_name],
            Duration::from_secs(30),
        )
    }

    pub fn stop_tracking(repo_path: &Path, file_path: &str) -> GitExecResult {
        Self::run_git(
            repo_path,
            &["rm", "--cached", "-f", "--", file_path],
            Duration::from_secs(10),
        )
    }

    pub fn resolve_conflict(repo_path: &Path, file_path: &str, strategy: &str) -> GitExecResult {
        // Git swaps conflict stage meanings during replay operations:
        // - During merge: `--ours` (stage 2) is current HEAD, `--theirs` (stage 3) is merged-in branch.
        // - During rebase / cherry-pick / revert: HEAD is first moved onto the target/upstream commit
        //   (stage 2 = `--ours`), while the user's replayed commit sits in stage 3 (`--theirs`).
        let is_replay_state = git2::Repository::open(repo_path)
            .map(|repo| {
                matches!(
                    repo.state(),
                    git2::RepositoryState::Rebase
                        | git2::RepositoryState::RebaseInteractive
                        | git2::RepositoryState::RebaseMerge
                        | git2::RepositoryState::CherryPick
                        | git2::RepositoryState::CherryPickSequence
                        | git2::RepositoryState::Revert
                        | git2::RepositoryState::RevertSequence
                )
            })
            .unwrap_or(false);

        let checkout_flag = match (strategy, is_replay_state) {
            ("ours", false) | ("theirs", true) => "--ours",
            ("theirs", false) | ("ours", true) => "--theirs",
            (other, _) => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: format!("Unsupported conflict resolution strategy: {other}"),
                };
            }
        };

        let checkout_res = Self::run_git(
            repo_path,
            &["checkout", checkout_flag, "--", file_path],
            Duration::from_secs(10),
        );
        if !checkout_res.success {
            return checkout_res;
        }
        Self::stage_file(repo_path, file_path)
    }

    pub fn get_file_history(
        repo_path: &Path,
        file_path: &str,
        limit: usize,
    ) -> Result<Vec<crate::models::CommitInfo>, String> {
        let limit_str = limit.max(1).to_string();
        // Use ASCII record/group/unit separators so multiline commit bodies and `--name-status`
        // rename paths parse cleanly without breaking on whitespace.
        let res = Self::run_git(
            repo_path,
            &[
                "log",
                "-n",
                &limit_str,
                "--follow",
                "--name-status",
                "--format=%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%ct%x1f%s%x1f%b%x1f%P%x1d",
                "--",
                file_path,
            ],
            Duration::from_secs(15),
        );

        if !res.success {
            if res.stderr.contains("does not have any commits yet")
                || res.stderr.contains("bad default revision 'HEAD'")
            {
                return Ok(Vec::new());
            }
            return Err(res.stderr);
        }

        let mut commits = Vec::new();
        for record in res.stdout.split('\x1e') {
            let trimmed = record.trim_matches(['\r', '\n']);
            if trimmed.is_empty() {
                continue;
            }
            let (meta_part, status_part) = trimmed.split_once('\x1d').unwrap_or((trimmed, ""));
            let fields: Vec<&str> = meta_part.split('\x1f').collect();
            if fields.len() < 8 {
                continue;
            }
            let timestamp = fields[4].trim().parse::<i64>().unwrap_or(0);
            let summary = fields[5].trim().to_string();
            let body = fields[6].trim();
            let message = if body.is_empty() {
                summary.clone()
            } else {
                format!("{summary}\n\n{body}")
            };
            let parent_ids = fields[7]
                .split_whitespace()
                .map(|s| s.to_string())
                .collect();

            // Extract the path of the tracked file at this commit (`R100\told\tnew` -> `new`,
            // `M\tpath` -> `path`), so clicking historical pre-rename commits loads their diff.
            let mut commit_file_path: Option<String> = None;
            for line in status_part.lines() {
                let line_trimmed = line.trim();
                if line_trimmed.is_empty() {
                    continue;
                }
                let cols: Vec<&str> = line_trimmed.split('\t').collect();
                if cols.len() >= 3 && (cols[0].starts_with('R') || cols[0].starts_with('C')) {
                    commit_file_path = Some(cols[2].trim().to_string());
                    break;
                } else if cols.len() >= 2 {
                    commit_file_path = Some(cols[1].trim().to_string());
                    break;
                }
            }

            commits.push(crate::models::CommitInfo {
                id: fields[0].trim().to_string(),
                short_id: fields[1].trim().to_string(),
                author_name: fields[2].trim().to_string(),
                author_email: fields[3].trim().to_string(),
                timestamp,
                summary,
                message,
                parent_ids,
                file_path_at_commit: commit_file_path,
            });
        }

        Ok(commits)
    }

    pub fn cherry_pick(repo_path: &Path, commit_id: &str) -> GitExecResult {
        let Ok(commit_id) = reject_option_token(commit_id) else {
            return invalid_input("Invalid commit id".to_string());
        };
        Self::run_git(
            repo_path,
            &["cherry-pick", "--", commit_id],
            Duration::from_secs(30),
        )
    }

    pub fn revert_commit(
        repo_path: &Path,
        commit_id: &str,
        mainline: Option<u32>,
    ) -> GitExecResult {
        if let Some(parent_idx) = mainline {
            let parent_str = parent_idx.to_string();
            let Ok(commit_id) = reject_option_token(commit_id) else {
                return invalid_input("Invalid commit id".to_string());
            };
            Self::run_git(
                repo_path,
                &["revert", "--no-edit", "-m", &parent_str, "--", commit_id],
                Duration::from_secs(30),
            )
        } else {
            let Ok(commit_id) = reject_option_token(commit_id) else {
                return invalid_input("Invalid commit id".to_string());
            };
            Self::run_git(
                repo_path,
                &["revert", "--no-edit", "--", commit_id],
                Duration::from_secs(30),
            )
        }
    }

    pub fn reset_to_commit(repo_path: &Path, commit_id: &str, mode: &str) -> GitExecResult {
        let flag = match mode {
            "soft" => "--soft",
            "mixed" => "--mixed",
            "keep" => "--keep",
            "hard" => "--hard",
            other => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: format!("Unsupported reset mode: {other}"),
                };
            }
        };
        let Ok(commit_id) = reject_option_token(commit_id) else {
            return invalid_input("Invalid commit id".to_string());
        };
        let target = if matches!(mode, "keep" | "hard") {
            match super::reset::checked_target(repo_path, commit_id, mode == "hard") {
                Ok(oid) => oid.to_string(),
                Err(err) => return invalid_input(err.to_string()),
            }
        } else {
            commit_id.to_owned()
        };
        Self::run_git(
            repo_path,
            &["reset", flag, &target, "--"],
            Duration::from_secs(15),
        )
    }

    pub fn rebase(repo_path: &Path, upstream: &str) -> GitExecResult {
        let Ok(upstream) = reject_option_token(upstream) else {
            return invalid_input("Invalid upstream ref".to_string());
        };
        Self::run_git(
            repo_path,
            &["rebase", "--", upstream],
            Duration::from_secs(30),
        )
    }

    pub fn set_branch_upstream(
        repo_path: &Path,
        branch_name: &str,
        upstream: Option<&str>,
    ) -> GitExecResult {
        let trimmed_branch = branch_name.trim();
        if trimmed_branch.is_empty() || trimmed_branch.starts_with('-') {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: "Invalid branch name".to_string(),
            };
        }
        match upstream.map(str::trim).filter(|u| !u.is_empty()) {
            Some(target) => {
                if target.starts_with('-') {
                    return GitExecResult {
                        success: false,
                        code: -1,
                        stdout: String::new(),
                        stderr: "Invalid upstream ref".to_string(),
                    };
                }
                Self::run_git(
                    repo_path,
                    &["branch", "--set-upstream-to", target, trimmed_branch],
                    Duration::from_secs(10),
                )
            }
            None => Self::run_git(
                repo_path,
                &["branch", "--unset-upstream", trimmed_branch],
                Duration::from_secs(10),
            ),
        }
    }

    pub fn validate_identity_field(value: &str, field_name: &str) -> Result<String, String> {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return Err(format!("{field_name} cannot be empty"));
        }
        if trimmed.len() > 200 {
            return Err(format!("{field_name} exceeds 200 characters"));
        }
        if trimmed.chars().any(|c| c == '\0' || c == '\n' || c == '\r') {
            return Err(format!("{field_name} contains invalid control characters"));
        }
        Ok(trimmed.to_string())
    }

    pub fn get_global_identity() -> Result<GlobalGitIdentity, String> {
        let cwd = std::env::temp_dir();
        let name_res = Self::run_git(
            &cwd,
            &["config", "--global", "--get", "user.name"],
            Duration::from_secs(5),
        );
        let email_res = Self::run_git(
            &cwd,
            &["config", "--global", "--get", "user.email"],
            Duration::from_secs(5),
        );

        // `git config --get` exits with code 1 when a key is simply unset.
        let name = if name_res.success {
            name_res.stdout.trim().to_string()
        } else if name_res.code == 1 {
            String::new()
        } else {
            return Err(name_res.stderr);
        };

        let email = if email_res.success {
            email_res.stdout.trim().to_string()
        } else if email_res.code == 1 {
            String::new()
        } else {
            return Err(email_res.stderr);
        };

        Ok(GlobalGitIdentity { name, email })
    }

    pub fn set_global_identity(name: &str, email: &str) -> Result<(), String> {
        let valid_name = Self::validate_identity_field(name, "user.name")?;
        let valid_email = Self::validate_identity_field(email, "user.email")?;
        let cwd = std::env::temp_dir();

        let name_res = Self::run_git(
            &cwd,
            &["config", "--global", "user.name", &valid_name],
            Duration::from_secs(5),
        );
        if !name_res.success {
            return Err(if name_res.stderr.is_empty() {
                "Failed to update global user.name".to_string()
            } else {
                name_res.stderr
            });
        }

        let email_res = Self::run_git(
            &cwd,
            &["config", "--global", "user.email", &valid_email],
            Duration::from_secs(5),
        );
        if !email_res.success {
            return Err(if email_res.stderr.is_empty() {
                "Failed to update global user.email".to_string()
            } else {
                email_res.stderr
            });
        }

        Ok(())
    }

    pub fn git_version() -> String {
        let cwd = std::env::temp_dir();
        let res = Self::run_git(&cwd, &["--version"], Duration::from_secs(5));
        if res.success {
            let trimmed = res.stdout.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
        "Not found".to_string()
    }

    /// List main and linked worktrees for a repository, enriching each existing worktree with dirty file counts.
    pub fn list_worktrees(repo_path: &Path) -> Result<Vec<WorktreeInfo>, String> {
        let res = Self::run_git(
            repo_path,
            &["worktree", "list", "--porcelain"],
            Duration::from_secs(10),
        );
        if !res.success {
            return Err(if res.stderr.is_empty() {
                "Failed to list worktrees".to_string()
            } else {
                res.stderr
            });
        }

        let mut worktrees = Vec::new();
        let mut current_path: Option<String> = None;
        let mut current_head: Option<String> = None;
        let mut current_branch: Option<String> = None;
        let mut is_locked = false;
        let mut is_prunable = false;

        let flush_entry = |idx: usize,
                           path_opt: &mut Option<String>,
                           head_opt: &mut Option<String>,
                           branch_opt: &mut Option<String>,
                           locked: &mut bool,
                           prunable: &mut bool,
                           out: &mut Vec<WorktreeInfo>| {
            let Some(path) = path_opt.take() else {
                return;
            };
            let wt_path = Path::new(&path);
            let name = wt_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("worktree")
                .to_string();
            let dirty_files = if *prunable || !wt_path.exists() {
                0
            } else {
                crate::git::GitReader::count_dirty_files(wt_path)
            };
            out.push(WorktreeInfo {
                name,
                path,
                branch: branch_opt.take(),
                head_short_id: head_opt.take(),
                is_main: idx == 0,
                is_locked: *locked,
                is_prunable: *prunable,
                dirty_files,
            });
            *locked = false;
            *prunable = false;
        };

        for raw_line in res.stdout.lines() {
            let line = raw_line.trim_end();
            if line.is_empty() {
                let idx = worktrees.len();
                flush_entry(
                    idx,
                    &mut current_path,
                    &mut current_head,
                    &mut current_branch,
                    &mut is_locked,
                    &mut is_prunable,
                    &mut worktrees,
                );
                continue;
            }
            if let Some(p) = line.strip_prefix("worktree ") {
                if current_path.is_some() {
                    let idx = worktrees.len();
                    flush_entry(
                        idx,
                        &mut current_path,
                        &mut current_head,
                        &mut current_branch,
                        &mut is_locked,
                        &mut is_prunable,
                        &mut worktrees,
                    );
                }
                current_path = Some(p.to_string());
            } else if let Some(sha) = line.strip_prefix("HEAD ") {
                let short = if sha.len() > 7 { &sha[..7] } else { sha };
                current_head = Some(short.to_string());
            } else if let Some(branch_ref) = line.strip_prefix("branch ") {
                let clean = branch_ref
                    .strip_prefix("refs/heads/")
                    .unwrap_or(branch_ref)
                    .to_string();
                current_branch = Some(clean);
            } else if line == "detached" {
                current_branch = Some("(detached HEAD)".to_string());
            } else if line == "locked" || line.starts_with("locked ") {
                is_locked = true;
            } else if line == "prunable" || line.starts_with("prunable ") {
                is_prunable = true;
            }
        }

        if current_path.is_some() {
            let idx = worktrees.len();
            flush_entry(
                idx,
                &mut current_path,
                &mut current_head,
                &mut current_branch,
                &mut is_locked,
                &mut is_prunable,
                &mut worktrees,
            );
        }

        Ok(worktrees)
    }

    pub fn add_worktree(
        repo_path: &Path,
        target_path: &str,
        branch: &str,
        create_new_branch: bool,
        base_ref: Option<&str>,
    ) -> GitExecResult {
        let Ok(clean_target) = reject_option_token(target_path) else {
            return invalid_input("Invalid worktree path".to_string());
        };
        let Ok(clean_branch) = reject_option_token(branch) else {
            return invalid_input("Invalid branch name".to_string());
        };
        if let Some(base) = base_ref.map(str::trim).filter(|value| !value.is_empty()) {
            if reject_option_token(base).is_err() {
                return invalid_input("Invalid base ref".to_string());
            }
        }

        let mut args: Vec<&str> = vec!["worktree", "add"];
        if create_new_branch {
            args.push("-b");
            args.push(clean_branch);
            args.push(clean_target);
            if let Some(base) = base_ref.map(str::trim).filter(|s| !s.is_empty()) {
                args.push(base);
            }
        } else {
            args.push(clean_target);
            args.push(clean_branch);
        }
        Self::run_git(repo_path, &args, Duration::from_secs(20))
    }

    pub fn remove_worktree(repo_path: &Path, worktree_path: &str, force: bool) -> GitExecResult {
        let Ok(worktree_path) = reject_option_token(worktree_path) else {
            return invalid_input("Invalid worktree path".to_string());
        };
        let mut args = vec!["worktree", "remove"];
        if force {
            args.push("--force");
        }
        args.push("--");
        args.push(worktree_path);
        Self::run_git(repo_path, &args, Duration::from_secs(15))
    }

    pub fn prune_worktrees(repo_path: &Path) -> GitExecResult {
        Self::run_git(repo_path, &["worktree", "prune"], Duration::from_secs(10))
    }

    /// Read git reflog entries for `HEAD` in a structured NUL-delimited format.
    pub fn get_reflog(repo_path: &Path, limit: usize) -> Result<Vec<ReflogEntry>, String> {
        let limit_str = limit.clamp(1, 500).to_string();
        let res = Self::run_git(
            repo_path,
            &[
                "reflog",
                "show",
                "--format=%gd%x00%H%x00%h%x00%gs%x00%an%x00%ct",
                "-n",
                &limit_str,
                "HEAD",
            ],
            Duration::from_secs(10),
        );

        if !res.success {
            // Unborn repository (no commits yet) has no HEAD reflog; return empty cleanly.
            let lower = res.stderr.to_lowercase();
            if lower.contains("does not have any commits yet")
                || lower.contains("unknown revision")
                || lower.contains("bad default revision")
            {
                return Ok(Vec::new());
            }
            return Err(if res.stderr.is_empty() {
                "Failed to load reflog".to_string()
            } else {
                res.stderr
            });
        }

        let mut entries = Vec::new();
        for (idx, line) in res.stdout.lines().enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let parts: Vec<&str> = line.split('\0').collect();
            if parts.len() < 6 {
                continue;
            }
            let selector = parts[0].to_string();
            let commit_id = parts[1].to_string();
            let short_id = parts[2].to_string();
            let raw_subject = parts[3];
            let author_name = parts[4].to_string();
            let timestamp = parts[5].trim().parse::<i64>().unwrap_or(0);

            let (action, message) = match raw_subject.split_once(": ") {
                Some((act, msg)) => (act.trim().to_string(), msg.trim().to_string()),
                None => ("reflog".to_string(), raw_subject.trim().to_string()),
            };
            let act_lower = action.to_lowercase();
            let is_dangerous = act_lower.starts_with("reset")
                || act_lower.starts_with("rebase")
                || act_lower.contains("amend");

            entries.push(ReflogEntry {
                selector,
                index: idx,
                commit_id,
                short_id,
                action,
                message,
                author_name,
                timestamp,
                is_dangerous,
            });
        }

        Ok(entries)
    }

    /// Run `git blame --line-porcelain` on `file_path` (at optional `revision`) and return
    /// line-by-line attribution with timestamps for age heatmap visualization.
    pub fn get_file_blame(
        repo_path: &Path,
        file_path: &str,
        revision: Option<&str>,
    ) -> Result<FileBlameResult, String> {
        const MAX_BLAME_LINES: usize = 8000;

        let clean_path = file_path.trim();
        if clean_path.is_empty() {
            return Err("File path cannot be empty".to_string());
        }

        let rev_trimmed = revision.map(str::trim).filter(|r| !r.is_empty());
        let mut args: Vec<&str> = vec!["blame", "--line-porcelain"];
        if let Some(rev) = rev_trimmed {
            args.push(rev);
        }
        args.push("--");
        args.push(clean_path);

        let res = Self::run_git(repo_path, &args, Duration::from_secs(20));
        if !res.success {
            return Err(if res.stderr.is_empty() {
                "Failed to run git blame".to_string()
            } else {
                res.stderr
            });
        }

        #[derive(Clone, Default)]
        struct CommitMeta {
            author_name: String,
            author_email: String,
            timestamp: i64,
            summary: String,
        }

        let mut meta_cache: HashMap<String, CommitMeta> = HashMap::new();
        let mut lines_out: Vec<BlameLineInfo> = Vec::new();
        let mut total_lines: usize = 0;
        let mut truncated = false;
        let mut min_ts: Option<i64> = None;
        let mut max_ts: Option<i64> = None;

        let mut cur_sha = String::new();
        let mut cur_line_no: usize = 0;
        let mut cur_meta = CommitMeta::default();

        for raw_line in res.stdout.lines() {
            if let Some(content) = raw_line.strip_prefix('\t') {
                total_lines += 1;
                if lines_out.len() >= MAX_BLAME_LINES {
                    truncated = true;
                    cur_sha.clear();
                    continue;
                }

                let cached = meta_cache
                    .entry(cur_sha.clone())
                    .or_insert_with(|| cur_meta.clone());
                if !cur_meta.author_name.is_empty() {
                    *cached = cur_meta.clone();
                }

                let ts = cached.timestamp;
                if ts > 0 {
                    min_ts = Some(min_ts.map_or(ts, |m| m.min(ts)));
                    max_ts = Some(max_ts.map_or(ts, |m| m.max(ts)));
                }

                let short_id = if cur_sha.len() > 7 {
                    cur_sha[..7].to_string()
                } else {
                    cur_sha.clone()
                };

                lines_out.push(BlameLineInfo {
                    line_no: if cur_line_no > 0 {
                        cur_line_no
                    } else {
                        total_lines
                    },
                    commit_id: cur_sha.clone(),
                    short_id,
                    author_name: if cached.author_name.is_empty() {
                        "Unknown".to_string()
                    } else {
                        cached.author_name.clone()
                    },
                    author_email: cached.author_email.clone(),
                    timestamp: ts,
                    summary: cached.summary.clone(),
                    content: content.to_string(),
                });

                cur_sha.clear();
                cur_meta = CommitMeta::default();
                continue;
            }

            if cur_sha.is_empty() {
                let mut parts = raw_line.split_whitespace();
                if let (Some(sha), Some(_orig), Some(final_ln)) =
                    (parts.next(), parts.next(), parts.next())
                {
                    if sha.len() >= 7 && sha.chars().all(|c| c.is_ascii_hexdigit()) {
                        cur_sha = sha.to_string();
                        cur_line_no = final_ln.parse::<usize>().unwrap_or(0);
                        cur_meta = meta_cache.get(&cur_sha).cloned().unwrap_or_default();
                    }
                }
            } else if let Some(val) = raw_line.strip_prefix("author ") {
                cur_meta.author_name = val.trim().to_string();
            } else if let Some(val) = raw_line.strip_prefix("author-mail ") {
                cur_meta.author_email = val
                    .trim()
                    .trim_start_matches('<')
                    .trim_end_matches('>')
                    .to_string();
            } else if let Some(val) = raw_line.strip_prefix("author-time ") {
                cur_meta.timestamp = val.trim().parse::<i64>().unwrap_or(0);
            } else if let Some(val) = raw_line.strip_prefix("summary ") {
                cur_meta.summary = val.to_string();
            }
        }

        Ok(FileBlameResult {
            file_path: clean_path.to_string(),
            revision: rev_trimmed.unwrap_or("WORKTREE").to_string(),
            total_lines,
            truncated,
            min_timestamp: min_ts.unwrap_or(0),
            max_timestamp: max_ts.unwrap_or(0),
            lines: lines_out,
        })
    }

    /// Inspect whether an interactive or standard rebase is currently in progress.
    pub fn get_rebase_state(repo_path: &Path) -> Result<RebaseStateInfo, String> {
        let repo = git2::Repository::open(repo_path).map_err(|e| e.to_string())?;
        let git_dir = repo.path();
        let merge_dir = git_dir.join("rebase-merge");
        let apply_dir = git_dir.join("rebase-apply");
        let in_progress = merge_dir.exists() || apply_dir.exists();

        let state_dir = if merge_dir.exists() {
            Some(merge_dir)
        } else if apply_dir.exists() {
            Some(apply_dir)
        } else {
            None
        };

        let head_name = state_dir.as_ref().and_then(|dir| {
            std::fs::read_to_string(dir.join("head-name"))
                .ok()
                .map(|s| {
                    s.trim()
                        .strip_prefix("refs/heads/")
                        .unwrap_or(s.trim())
                        .to_string()
                })
                .filter(|s| !s.is_empty())
        });

        let onto = state_dir.as_ref().and_then(|dir| {
            std::fs::read_to_string(dir.join("onto"))
                .ok()
                .map(|s| {
                    let trimmed = s.trim();
                    if trimmed.len() > 7 {
                        trimmed[..7].to_string()
                    } else {
                        trimmed.to_string()
                    }
                })
                .filter(|s| !s.is_empty())
        });

        let mut conflicted_files = Vec::new();
        if in_progress {
            let mut opts = git2::StatusOptions::new();
            opts.include_untracked(false).include_ignored(false);
            if let Ok(statuses) = repo.statuses(Some(&mut opts)) {
                for entry in statuses.iter() {
                    if entry.status().is_conflicted() {
                        if let Some(p) = entry.path() {
                            conflicted_files.push(p.to_string());
                        }
                    }
                }
            }
        }

        Ok(RebaseStateInfo {
            in_progress,
            head_name,
            onto,
            conflicted_files,
        })
    }

    /// Collect commits between `base_commit_id..HEAD` ordered oldest-to-newest for interactive rebase.
    pub fn get_rebase_commits(
        repo_path: &Path,
        base_commit_id: &str,
    ) -> Result<Vec<CommitInfo>, String> {
        let repo = git2::Repository::open(repo_path).map_err(|e| e.to_string())?;
        let base_oid = repo
            .revparse_single(base_commit_id.trim())
            .map_err(|e| format!("Invalid base commit '{base_commit_id}': {e}"))?
            .peel_to_commit()
            .map_err(|e| format!("Cannot resolve '{base_commit_id}' to commit: {e}"))?
            .id();

        let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
        revwalk.push_head().map_err(|e| e.to_string())?;
        let _ = revwalk.hide(base_oid);
        let _ = revwalk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::REVERSE);

        const MAX_REBASE_COMMITS: usize = 500;
        let mut commits = Vec::new();
        for oid_res in revwalk.take(MAX_REBASE_COMMITS + 1) {
            let Ok(oid) = oid_res else { continue };
            if commits.len() >= MAX_REBASE_COMMITS {
                return Err(format!(
                    "Commit range exceeds {MAX_REBASE_COMMITS} commits; pick a closer base commit to prevent truncated interactive rebase plans."
                ));
            }
            let Ok(c) = repo.find_commit(oid) else {
                continue;
            };
            let id_str = oid.to_string();
            let short_id = if id_str.len() > 7 {
                id_str[..7].to_string()
            } else {
                id_str.clone()
            };
            commits.push(CommitInfo {
                id: id_str,
                short_id,
                author_name: c.author().name().unwrap_or("Unknown").to_string(),
                author_email: c.author().email().unwrap_or("").to_string(),
                timestamp: c.time().seconds(),
                summary: c.summary().unwrap_or("").to_string(),
                message: c.message().unwrap_or("").to_string(),
                parent_ids: c.parent_ids().map(|p| p.to_string()).collect(),
                file_path_at_commit: None,
            });
        }

        Ok(commits)
    }

    /// Execute a non-blocking interactive rebase using generated todo and message files.
    pub fn run_interactive_rebase(
        repo_path: &Path,
        base_commit_id: &str,
        items: &[RebaseTodoItem],
    ) -> GitExecResult {
        if items.is_empty() {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: "Rebase todo list cannot be empty".to_string(),
            };
        }

        let first_kept = items.iter().find(|i| i.action != RebaseTodoAction::Drop);
        if let Some(first) = first_kept {
            if matches!(
                first.action,
                RebaseTodoAction::Squash | RebaseTodoAction::Fixup
            ) {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: "First kept commit cannot be squash or fixup".to_string(),
                };
            }
        }

        let scratch = match RebaseScratchDir::create() {
            Ok(d) => d,
            Err(e) => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: e,
                };
            }
        };

        let mut todo_lines: Vec<String> = Vec::new();
        for (idx, item) in items.iter().enumerate() {
            let sha = item.commit_id.trim();
            if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: format!("Invalid commit SHA in rebase plan: {sha}"),
                };
            }
            match item.action {
                RebaseTodoAction::Pick => todo_lines.push(format!("pick {sha}")),
                RebaseTodoAction::Squash => todo_lines.push(format!("squash {sha}")),
                RebaseTodoAction::Fixup => todo_lines.push(format!("fixup {sha}")),
                RebaseTodoAction::Drop => todo_lines.push(format!("drop {sha}")),
                RebaseTodoAction::Reword => {
                    todo_lines.push(format!("pick {sha}"));
                    let msg = item
                        .new_message
                        .as_deref()
                        .map(str::trim)
                        .filter(|m| !m.is_empty());
                    if let Some(m) = msg {
                        let msg_file = scratch.path().join(format!("msg_{idx}.txt"));
                        if let Err(e) = std::fs::write(&msg_file, format!("{m}\n")) {
                            return GitExecResult {
                                success: false,
                                code: -1,
                                stdout: String::new(),
                                stderr: format!("Failed to write reword message: {e}"),
                            };
                        }
                        let msg_quoted = posix_shell_quote(&normalize_posix_path(&msg_file));
                        todo_lines.push(format!("exec git commit --amend -F {msg_quoted}"));
                    }
                }
            }
        }

        let todo_path = scratch.path().join("todo.txt");
        let todo_content = format!("{}\n", todo_lines.join("\n"));
        if let Err(e) = std::fs::write(&todo_path, todo_content) {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: format!("Failed to write rebase todo: {e}"),
            };
        }

        let seq_editor = format!(
            "cp {}",
            posix_shell_quote(&normalize_posix_path(&todo_path))
        );
        let Ok(base_commit_id) = reject_option_token(base_commit_id) else {
            return invalid_input("Invalid rebase base".to_string());
        };
        let res = Self::run_git_with_env(
            repo_path,
            &["rebase", "-i", "--", base_commit_id],
            &[("GIT_SEQUENCE_EDITOR", &seq_editor), ("GIT_EDITOR", "true")],
            Duration::from_secs(60),
        );

        // If rebase paused on a conflict, keep message files until continue/abort.
        if !res.success
            && Self::get_rebase_state(repo_path)
                .map(|s| s.in_progress)
                .unwrap_or(false)
        {
            let kept = scratch.persist();
            remember_rebase_scratch(repo_path, &kept);
        } else {
            cleanup_rebase_scratch(repo_path);
        }

        res
    }

    /// Continue, skip, or abort an in-progress rebase (`--continue`, `--skip`, `--abort`).
    pub fn rebase_action(repo_path: &Path, action: &str) -> GitExecResult {
        let flag = match action {
            "continue" => "--continue",
            "skip" => "--skip",
            "abort" => "--abort",
            _ => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: format!("Unsupported rebase action: {action}"),
                };
            }
        };
        let result = Self::run_git_with_env(
            repo_path,
            &["rebase", flag],
            &[("GIT_EDITOR", "true")],
            Duration::from_secs(60),
        );
        let still_going = Self::get_rebase_state(repo_path)
            .map(|state| state.in_progress)
            .unwrap_or(false);
        if !still_going {
            cleanup_rebase_scratch(repo_path);
        }
        result
    }

    /// Inspect active `git bisect` session state, marked refs, remaining candidate count,
    /// estimated steps, and culprit commit if narrowed down to a single bad commit.
    pub fn get_bisect_state(repo_path: &Path) -> Result<BisectStateInfo, String> {
        let repo = git2::Repository::open(repo_path).map_err(|e| e.to_string())?;
        let git_dir = repo.path();
        let start_file = git_dir.join("BISECT_START");

        if !start_file.exists() {
            return Ok(BisectStateInfo {
                active: false,
                start_ref: None,
                current_commit_id: None,
                current_short_id: None,
                current_summary: None,
                bad_commit_id: None,
                good_commit_ids: Vec::new(),
                skipped_commit_ids: Vec::new(),
                remaining_commits: 0,
                estimated_steps: 0,
                culprit_commit: None,
            });
        }

        let start_ref = std::fs::read_to_string(&start_file)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let head_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        let (current_commit_id, current_short_id, current_summary) =
            if let Some(ref c) = head_commit {
                let id_str = c.id().to_string();
                let short = if id_str.len() > 7 {
                    id_str[..7].to_string()
                } else {
                    id_str.clone()
                };
                (
                    Some(id_str),
                    Some(short),
                    Some(c.summary().unwrap_or("").to_string()),
                )
            } else {
                (None, None, None)
            };

        let bad_oid = repo
            .find_reference("refs/bisect/bad")
            .ok()
            .and_then(|r| r.target());
        let bad_commit_id = bad_oid.map(|o| o.to_string());

        let mut good_oids = Vec::new();
        if let Ok(refs) = repo.references_glob("refs/bisect/good-*") {
            for r in refs.flatten() {
                if let Some(oid) = r.target() {
                    good_oids.push(oid);
                }
            }
        }
        let good_commit_ids: Vec<String> = good_oids.iter().map(|o| o.to_string()).collect();

        let mut skipped_oids = Vec::new();
        if let Ok(refs) = repo.references_glob("refs/bisect/skip-*") {
            for r in refs.flatten() {
                if let Some(oid) = r.target() {
                    skipped_oids.push(oid);
                }
            }
        }
        let skipped_commit_ids: Vec<String> = skipped_oids.iter().map(|o| o.to_string()).collect();

        let mut remaining_commits = 0usize;
        if let Some(bad) = bad_oid {
            if !good_oids.is_empty() {
                if let Ok(mut rw) = repo.revwalk() {
                    if rw.push(bad).is_ok() {
                        for g in &good_oids {
                            let _ = rw.hide(*g);
                        }
                        remaining_commits = rw.count();
                    }
                }
            }
        }

        let unskipped_remaining = remaining_commits.saturating_sub(skipped_oids.len());
        let estimated_steps = if unskipped_remaining <= 1 {
            0
        } else {
            (unskipped_remaining as f64).log2().ceil() as usize
        };

        // When `remaining_commits == 1` (only `bad` itself remains unhidden), `bad` is the first bad commit.
        let culprit_commit = if remaining_commits == 1 {
            bad_oid.and_then(|oid| repo.find_commit(oid).ok()).map(|c| {
                let id_str = c.id().to_string();
                let short_id = if id_str.len() > 7 {
                    id_str[..7].to_string()
                } else {
                    id_str.clone()
                };
                CommitInfo {
                    id: id_str,
                    short_id,
                    author_name: c.author().name().unwrap_or("Unknown").to_string(),
                    author_email: c.author().email().unwrap_or("").to_string(),
                    timestamp: c.time().seconds(),
                    summary: c.summary().unwrap_or("").to_string(),
                    message: c.message().unwrap_or("").to_string(),
                    parent_ids: c.parent_ids().map(|p| p.to_string()).collect(),
                    file_path_at_commit: None,
                }
            })
        } else {
            None
        };

        Ok(BisectStateInfo {
            active: true,
            start_ref,
            current_commit_id,
            current_short_id,
            current_summary,
            bad_commit_id,
            good_commit_ids,
            skipped_commit_ids,
            remaining_commits,
            estimated_steps,
            culprit_commit,
        })
    }

    pub fn bisect_start(repo_path: &Path, bad_ref: &str, good_ref: &str) -> GitExecResult {
        let bad = bad_ref.trim();
        let good = good_ref.trim();
        if reject_option_token(bad).is_err() || reject_option_token(good).is_err() {
            return invalid_input("Invalid bisect reference".to_string());
        }
        Self::run_git(
            repo_path,
            &["bisect", "start", bad, good],
            Duration::from_secs(15),
        )
    }

    pub fn bisect_step(repo_path: &Path, verdict: &str) -> GitExecResult {
        if !matches!(verdict, "good" | "bad" | "skip") {
            return GitExecResult {
                success: false,
                code: -1,
                stdout: String::new(),
                stderr: format!("Invalid bisect verdict: {verdict}"),
            };
        }
        Self::run_git(repo_path, &["bisect", verdict], Duration::from_secs(15))
    }

    pub fn bisect_reset(repo_path: &Path) -> GitExecResult {
        Self::run_git(repo_path, &["bisect", "reset"], Duration::from_secs(15))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::SubmoduleState;
    use tempfile::tempdir;

    #[test]
    fn protective_git_args_disable_repo_hooks_and_ext_transport() {
        let hooks = Path::new("/tmp/gittree-no-hooks");
        let args = protective_git_args(hooks);
        assert!(args
            .windows(2)
            .any(|pair| pair == ["-c", "core.fsmonitor="]));
        assert!(args
            .windows(2)
            .any(|pair| pair == ["-c", "core.sshCommand=ssh"]));
        assert!(args
            .windows(2)
            .any(|pair| pair == ["-c", "protocol.ext.allow=never"]));
        assert!(args
            .windows(2)
            .any(|pair| { pair[0] == "-c" && pair[1] == "core.hooksPath=/tmp/gittree-no-hooks" }));
    }

    #[test]
    fn with_repo_config_restores_the_previous_flag() {
        HONOR_REPO_CONFIG.with(|flag| flag.set(false));
        GitCli::with_repo_config(|| {
            assert!(HONOR_REPO_CONFIG.with(Cell::get));
        });
        assert!(!HONOR_REPO_CONFIG.with(Cell::get));
    }

    /// Local fixture repositories need the `file` transport, which Git disables for submodules.
    const ALLOW_FILE_TRANSPORT: &[(&str, &str)] = &[
        ("GIT_CONFIG_COUNT", "1"),
        ("GIT_CONFIG_KEY_0", "protocol.file.allow"),
        ("GIT_CONFIG_VALUE_0", "always"),
    ];

    #[test]
    fn test_submodule_paths_must_stay_inside_the_work_tree() {
        assert!(validate_submodule_path("libs/child").is_ok());
        assert!(validate_submodule_path("../outside").is_err());
        assert!(validate_submodule_path("libs/../../outside").is_err());
        assert!(validate_submodule_path("/abs/path").is_err());
        assert!(validate_submodule_path("--recursive").is_err());
        assert!(validate_submodule_path("  ").is_err());
    }

    #[test]
    fn test_submodule_add_refuses_local_sources_without_explicit_opt_in() {
        let root = tempdir().expect("tempdir");
        let child = root.path().join("child");
        let parent = root.path().join("parent");
        for dir in [&child, &parent] {
            std::fs::create_dir_all(dir).expect("dir");
            let repo = git2::Repository::init(dir).expect("init");
            let mut config = repo.config().expect("config");
            config.set_str("user.name", "Tester").expect("name");
            config
                .set_str("user.email", "tester@example.com")
                .expect("email");
            std::fs::write(dir.join("README.md"), "x\n").expect("write");
            assert!(GitCli::stage_file(dir, "README.md").success);
            assert!(GitCli::commit(dir, "init", false).success);
        }

        let added = GitCli::submodule_add(&parent, child.to_str().expect("child"), "libs/child");

        assert!(!added.success);
    }

    #[test]
    fn test_submodule_add_lists_status_and_remove_clears_modules() {
        let root = tempdir().expect("tempdir");
        let child = root.path().join("child");
        let parent = root.path().join("parent");
        std::fs::create_dir_all(&child).expect("child");
        let child_repo = git2::Repository::init(&child).expect("init child");
        let mut child_config = child_repo.config().expect("config");
        child_config.set_str("user.name", "Tester").expect("name");
        child_config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        std::fs::write(child.join("README.md"), "child\n").expect("write");
        assert!(GitCli::stage_file(&child, "README.md").success);
        assert!(GitCli::commit(&child, "child", false).success);

        std::fs::create_dir_all(&parent).expect("parent");
        let parent_repo = git2::Repository::init(&parent).expect("init parent");
        let mut parent_config = parent_repo.config().expect("config");
        parent_config.set_str("user.name", "Tester").expect("name");
        parent_config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        std::fs::write(parent.join("README.md"), "parent\n").expect("write");
        assert!(GitCli::stage_file(&parent, "README.md").success);
        assert!(GitCli::commit(&parent, "parent", false).success);

        let added = GitCli::submodule_add_with_env(
            &parent,
            child.to_str().expect("child path"),
            "libs/child",
            crate::git::transfer::Transfer::reserve(&parent, tauri::ipc::Channel::new(|_| Ok(())))
                .unwrap(),
            ALLOW_FILE_TRANSPORT,
        );
        assert!(added.success, "{}", added.stderr);
        assert!(GitCli::commit(&parent, "add submodule", false).success);
        let status = crate::git::GitReader::get_repo_status(&parent).expect("status");
        assert!(status.has_submodules);
        let modules = crate::git::GitReader::get_submodules(&parent).expect("modules");
        assert_eq!(modules.len(), 1);
        assert_eq!(modules[0].path, "libs/child");
        assert_eq!(modules[0].status, SubmoduleState::Clean);

        std::fs::create_dir_all(parent.join("libs/child/node_modules/pkg")).expect("ignored dir");
        std::fs::write(parent.join("libs/child/node_modules/pkg/index.js"), "x\n").expect("dep");
        std::fs::write(parent.join("libs/child/.gitignore"), "node_modules/\n").expect("ignore");
        let child_in_parent = parent.join("libs/child");
        let child_in_parent_repo =
            git2::Repository::open(&child_in_parent).expect("open submodule");
        let mut child_in_parent_config = child_in_parent_repo.config().expect("config");
        child_in_parent_config
            .set_str("user.name", "Tester")
            .expect("name");
        child_in_parent_config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        assert!(GitCli::stage_file(&child_in_parent, ".gitignore").success);
        let child_commit = GitCli::commit(&child_in_parent, "ignore deps", false);
        assert!(child_commit.success, "{}", child_commit.stderr);
        let after_ignore = crate::git::GitReader::get_submodules(&parent).expect("modules");
        assert_eq!(after_ignore[0].status, SubmoduleState::PointerMismatch);
        let changed = crate::git::GitReader::get_status_files(&parent).expect("status files");
        assert!(changed
            .iter()
            .any(|file| file.path == "libs/child" && file.is_submodule));
        assert!(changed
            .iter()
            .filter(|file| file.path != "libs/child")
            .all(|file| !file.is_submodule));

        let deinit = GitCli::run_git(
            &parent,
            &["submodule", "deinit", "-f", "--", "libs/child"],
            Duration::from_secs(30),
        );
        assert!(deinit.success, "{}", deinit.stderr);
        let uninitialized = crate::git::GitReader::get_submodules(&parent).expect("modules");
        assert_eq!(uninitialized[0].status, SubmoduleState::Uninitialized);
        let updated = GitCli::submodule_update_with_env(
            &parent,
            true,
            false,
            Some("libs/child"),
            crate::git::transfer::Transfer::reserve(&parent, tauri::ipc::Channel::new(|_| Ok(())))
                .unwrap(),
            ALLOW_FILE_TRANSPORT,
        );
        assert!(updated.success, "{}", updated.stderr);
        let restored = crate::git::GitReader::get_submodules(&parent).expect("modules");
        assert_eq!(restored[0].status, SubmoduleState::Clean);

        GitCli::remove_submodule(&parent, "libs/child").expect("remove");
        assert!(!parent.join(".git/modules/libs/child").exists());
        assert!(crate::git::GitReader::get_submodules(&parent)
            .expect("after")
            .is_empty());
    }

    #[test]
    fn test_remote_lifecycle_rejects_bad_names_and_updates_url() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        assert!(GitCli::validate_remote_name("-bad").is_err());
        assert!(GitCli::validate_remote_url("-url").is_err());
        assert!(
            GitCli::add_remote(temp.path(), "upstream", "https://example.com/upstream.git").success
        );
        assert!(GitCli::rename_remote(temp.path(), "upstream", "fork").success);
        assert!(
            GitCli::set_remote_url(temp.path(), "fork", "https://example.com/fork.git").success
        );
        let remotes = crate::git::GitReader::get_remotes(temp.path()).expect("remotes");
        assert_eq!(remotes[0].name, "fork");
        assert_eq!(remotes[0].url, "https://example.com/fork.git");
        assert!(GitCli::remove_remote(temp.path(), "fork").success);
        assert!(crate::git::GitReader::get_remotes(temp.path())
            .expect("empty")
            .is_empty());
    }

    #[test]
    fn test_validate_identity_field() {
        assert_eq!(
            GitCli::validate_identity_field("  Alice  ", "user.name").unwrap(),
            "Alice"
        );
        assert!(GitCli::validate_identity_field("   ", "user.name").is_err());
        assert!(GitCli::validate_identity_field("bad\nline", "user.name").is_err());
    }

    #[test]
    fn test_redact_secrets_removes_credentials() {
        let input =
            "fatal: could not read from https://user:secret_tok_123@github.com/org/repo.git";
        let redacted = redact_secrets(input);
        assert!(!redacted.contains("secret_tok_123"));
        assert!(redacted.contains("https://***@github.com/org/repo.git"));
    }

    #[test]
    fn test_discard_untracked_and_gitignore() {
        let temp = tempdir().expect("tempdir");
        git2::Repository::init(temp.path()).expect("init");

        let untracked = temp.path().join("temp_junk.log");
        std::fs::write(&untracked, b"junk").expect("write");
        assert!(untracked.exists());

        let discard = GitCli::discard_file(temp.path(), "temp_junk.log");
        assert!(
            discard.success,
            "discard untracked failed: {}",
            discard.stderr
        );
        assert!(!untracked.exists());

        let ig = GitCli::add_to_gitignore(temp.path(), "*.log");
        assert!(ig.success);
        let content = std::fs::read_to_string(temp.path().join(".gitignore")).expect("read");
        assert!(content.contains("*.log"));
    }

    #[test]
    fn test_stop_tracking_and_file_history() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        let file_path = temp.path().join("notes.txt");
        std::fs::write(&file_path, b"hello\n").expect("write");
        assert!(GitCli::stage_file(temp.path(), "notes.txt").success);
        assert!(GitCli::commit(temp.path(), "Add notes file", false).success);

        let history = GitCli::get_file_history(temp.path(), "notes.txt", 20).expect("history");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].summary, "Add notes file");

        let stop = GitCli::stop_tracking(temp.path(), "notes.txt");
        assert!(stop.success, "stop_tracking failed: {}", stop.stderr);
        assert!(
            file_path.exists(),
            "stop_tracking should keep working tree file"
        );
    }

    fn init_reset_repo(path: &std::path::Path) -> (git2::Repository, git2::Oid) {
        let repo = git2::Repository::init(path).unwrap();
        let mut config = repo.config().unwrap();
        config.set_str("user.name", "Tester").unwrap();
        config.set_str("user.email", "test@example.com").unwrap();
        config.set_bool("core.autocrlf", false).unwrap();
        for version in ["first", "second"] {
            std::fs::write(path.join("example.txt"), version).unwrap();
            assert!(GitCli::stage_file(path, "example.txt").success);
            assert!(GitCli::commit(path, version, false).success);
        }
        let target = repo
            .head()
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .parent_id(0)
            .unwrap();
        (repo, target)
    }

    #[test]
    fn reset_keep_preserves_head_and_conflicting_local_edits() {
        let temp = tempdir().unwrap();
        let path = temp.path();
        let (repo, target) = init_reset_repo(path);
        let head = repo.head().unwrap().target().unwrap();
        let file = path.join("example.txt");
        std::fs::write(&file, "local edit").unwrap();

        let blocked = GitCli::reset_to_commit(path, &target.to_string(), "keep");
        assert!(!blocked.success);
        assert_eq!(repo.head().unwrap().target(), Some(head));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "local edit");
    }

    #[test]
    fn reset_moves_head_and_updates_index_and_worktree_by_mode() {
        for mode in ["soft", "mixed", "hard", "keep"] {
            let temp = tempdir().unwrap();
            let path = temp.path();
            let (repo, target) = init_reset_repo(path);
            let file = path.join("example.txt");
            let result = GitCli::reset_to_commit(path, &target.to_string(), mode);
            assert!(result.success, "{mode}: {}", result.stderr);
            assert_eq!(repo.head().unwrap().target(), Some(target));
            let index = repo
                .index()
                .unwrap()
                .get_path(Path::new("example.txt"), 0)
                .unwrap();
            let staged = repo.find_blob(index.id).unwrap();
            assert_eq!(
                staged.content(),
                if mode == "soft" { "second" } else { "first" }.as_bytes()
            );
            assert_eq!(
                std::fs::read_to_string(&file).unwrap(),
                if matches!(mode, "hard" | "keep") {
                    "first"
                } else {
                    "second"
                }
            );
        }
    }

    #[test]
    fn test_reset_mode_validation_and_revert_commit() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        config.set_bool("core.autocrlf", false).expect("autocrlf");

        let file_path = temp.path().join("app.txt");
        std::fs::write(&file_path, b"v1\n").expect("write v1");
        assert!(GitCli::stage_file(temp.path(), "app.txt").success);
        assert!(GitCli::commit(temp.path(), "Commit v1", false).success);

        std::fs::write(&file_path, b"v2\n").expect("write v2");
        assert!(GitCli::stage_file(temp.path(), "app.txt").success);
        assert!(GitCli::commit(temp.path(), "Commit v2", false).success);

        let head_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();
        let bad_reset = GitCli::reset_to_commit(temp.path(), &head_oid, "bogus");
        assert!(!bad_reset.success);

        let reverted = GitCli::revert_commit(temp.path(), &head_oid, None);
        assert!(reverted.success, "revert failed: {}", reverted.stderr);
        assert_eq!(std::fs::read_to_string(&file_path).expect("read"), "v1\n");
    }

    #[test]
    fn test_set_and_unset_branch_upstream() {
        let temp = tempdir().expect("tempdir");
        let bare_remote = tempdir().expect("bare remote");
        git2::Repository::init_bare(bare_remote.path()).expect("init bare");

        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        std::fs::write(temp.path().join("README.md"), b"init\n").expect("write");
        assert!(GitCli::stage_file(temp.path(), "README.md").success);
        assert!(GitCli::commit(temp.path(), "Initial commit", false).success);

        let remote_url = bare_remote.path().to_string_lossy().to_string();
        repo.remote("origin", &remote_url).expect("add origin");

        let head = repo.head().expect("head");
        let branch_name = head.shorthand().expect("shorthand").to_string();
        assert!(GitCli::push(temp.path(), "origin", Some(&branch_name), false).success);
        assert!(GitCli::fetch(temp.path(), "origin").success);

        let expected_upstream = format!("origin/{branch_name}");
        let set_res =
            GitCli::set_branch_upstream(temp.path(), &branch_name, Some(&expected_upstream));
        assert!(
            set_res.success,
            "set_branch_upstream failed: {}",
            set_res.stderr
        );

        let local_branch = repo
            .find_branch(&branch_name, git2::BranchType::Local)
            .expect("find_branch");
        assert!(local_branch.upstream().is_ok());

        let unset_res = GitCli::set_branch_upstream(temp.path(), &branch_name, None);
        assert!(unset_res.success, "unset failed: {}", unset_res.stderr);
        let local_branch_after = repo
            .find_branch(&branch_name, git2::BranchType::Local)
            .expect("find_branch after");
        assert!(local_branch_after.upstream().is_err());
    }

    #[test]
    fn test_apply_hunk_and_partial_line_stage_unstage_discard() {
        use crate::git::GitReader;

        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        config.set_bool("core.autocrlf", false).expect("autocrlf");

        let file_path = temp.path().join("demo.txt");
        std::fs::write(&file_path, "line1\nline2\nline3\nline4\n").expect("write base");
        assert!(GitCli::stage_file(temp.path(), "demo.txt").success);
        assert!(GitCli::commit(temp.path(), "Base commit", false).success);

        // Modify two lines in one hunk: replace line2 -> line2_a, add line2_b, keep line3, replace line4 -> line4_a
        std::fs::write(&file_path, "line1\nline2_a\nline2_b\nline3\nline4_a\n")
            .expect("write modified");

        let wt_diff =
            GitReader::get_file_diff(temp.path(), "demo.txt", false, false).expect("wt diff");
        assert_eq!(wt_diff.hunks.len(), 1);
        let hunk = &wt_diff.hunks[0];

        // Find indices for '-line2\n' and '+line2_a\n' only (partial stage)
        let partial_indices: Vec<usize> = hunk
            .lines
            .iter()
            .enumerate()
            .filter(|(_, l)| {
                (l.origin == "-" && l.content == "line2\n")
                    || (l.origin == "+" && l.content == "line2_a\n")
            })
            .map(|(i, _)| i)
            .collect();
        assert_eq!(partial_indices.len(), 2);

        let stage_res = GitCli::apply_hunk_patch(
            temp.path(),
            "demo.txt",
            hunk,
            Some(&partial_indices),
            "stage",
        );
        assert!(
            stage_res.success,
            "partial stage failed: {}",
            stage_res.stderr
        );

        // Remaining unstaged diff should contain +line2_b and -line4/+line4_a
        let remaining_wt = GitReader::get_file_diff(temp.path(), "demo.txt", false, false)
            .expect("remaining wt diff");
        assert!(!remaining_wt.hunks.is_empty());

        // Staged diff should contain -line2 and +line2_a
        let staged_diff =
            GitReader::get_file_diff(temp.path(), "demo.txt", true, false).expect("staged diff");
        assert_eq!(staged_diff.hunks.len(), 1);
        let staged_hunk = &staged_diff.hunks[0];
        assert!(staged_hunk
            .lines
            .iter()
            .any(|l| l.origin == "+" && l.content == "line2_a\n"));
        assert!(!staged_hunk
            .lines
            .iter()
            .any(|l| l.origin == "+" && l.content == "line2_b\n"));

        // Unstage the full staged hunk
        let unstage_res =
            GitCli::apply_hunk_patch(temp.path(), "demo.txt", staged_hunk, None, "unstage");
        assert!(
            unstage_res.success,
            "unstage hunk failed: {}",
            unstage_res.stderr
        );

        let staged_after =
            GitReader::get_file_diff(temp.path(), "demo.txt", true, false).expect("staged after");
        assert!(staged_after.hunks.is_empty());

        // Discard only '+line2_b\n' from working tree
        let full_wt =
            GitReader::get_file_diff(temp.path(), "demo.txt", false, false).expect("full wt");
        let full_hunk = &full_wt.hunks[0];
        let discard_idx: Vec<usize> = full_hunk
            .lines
            .iter()
            .enumerate()
            .filter(|(_, l)| l.origin == "+" && l.content == "line2_b\n")
            .map(|(i, _)| i)
            .collect();
        let discard_res = GitCli::apply_hunk_patch(
            temp.path(),
            "demo.txt",
            full_hunk,
            Some(&discard_idx),
            "discard",
        );
        assert!(
            discard_res.success,
            "partial discard failed: {}",
            discard_res.stderr
        );
        let final_content = std::fs::read_to_string(&file_path).expect("read final");
        assert_eq!(final_content, "line1\nline2_a\nline3\nline4_a\n");
    }

    #[test]
    fn test_worktree_lifecycle_and_reflog() {
        let temp = tempdir().expect("tempdir");
        let main_dir = temp.path().join("repo");
        let wt_dir = temp.path().join("repo-wt");
        std::fs::create_dir_all(&main_dir).expect("mkdir");

        let repo = git2::Repository::init(&main_dir).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        std::fs::write(main_dir.join("app.txt"), "v1\n").expect("write v1");
        assert!(GitCli::stage_file(&main_dir, "app.txt").success);
        assert!(GitCli::commit(&main_dir, "First commit", false).success);

        std::fs::write(main_dir.join("app.txt"), "v2\n").expect("write v2");
        assert!(GitCli::stage_file(&main_dir, "app.txt").success);
        assert!(GitCli::commit(&main_dir, "Second commit", false).success);

        // Add linked worktree on a new branch
        let add_res = GitCli::add_worktree(
            &main_dir,
            wt_dir.to_string_lossy().as_ref(),
            "feat/wt-test",
            true,
            None,
        );
        assert!(add_res.success, "add_worktree failed: {}", add_res.stderr);

        let list = GitCli::list_worktrees(&main_dir).expect("list_worktrees");
        assert_eq!(list.len(), 2);
        assert!(list[0].is_main);
        assert!(!list[1].is_main);
        assert_eq!(list[1].branch.as_deref(), Some("feat/wt-test"));

        // Remove linked worktree cleanly
        let rm_res = GitCli::remove_worktree(&main_dir, wt_dir.to_string_lossy().as_ref(), false);
        assert!(rm_res.success, "remove_worktree failed: {}", rm_res.stderr);
        let list_after = GitCli::list_worktrees(&main_dir).expect("list_after");
        assert_eq!(list_after.len(), 1);

        // Check reflog entries exist and contain commits
        let reflog = GitCli::get_reflog(&main_dir, 50).expect("get_reflog");
        assert!(reflog.len() >= 2);
        assert_eq!(reflog[0].selector, "HEAD@{0}");
        assert!(reflog[0].message.contains("Second commit"));

        // Verify git blame line attribution across two commits
        std::fs::write(main_dir.join("blame_demo.txt"), "line one\nline two\n").expect("write 1");
        assert!(GitCli::stage_file(&main_dir, "blame_demo.txt").success);
        assert!(GitCli::commit(&main_dir, "Commit A", false).success);

        std::fs::write(
            main_dir.join("blame_demo.txt"),
            "line one\nline two edited\nline three\n",
        )
        .expect("write 2");
        assert!(GitCli::stage_file(&main_dir, "blame_demo.txt").success);
        assert!(GitCli::commit(&main_dir, "Commit B", false).success);

        let blame = GitCli::get_file_blame(&main_dir, "blame_demo.txt", Some("HEAD"))
            .expect("get_file_blame");
        assert_eq!(blame.lines.len(), 3);
        assert_eq!(blame.lines[0].summary, "Commit A");
        assert_eq!(blame.lines[1].summary, "Commit B");
        assert_eq!(blame.lines[2].content, "line three");
    }

    #[test]
    fn test_interactive_rebase_reorder_reword_fixup_drop() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        std::fs::write(temp.path().join("base.txt"), "base\n").expect("write base");
        assert!(GitCli::stage_file(temp.path(), "base.txt").success);
        assert!(GitCli::commit(temp.path(), "Base commit", false).success);
        let base_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        // Add 3 independent-file commits: C1, C2, C3
        std::fs::write(temp.path().join("f1.txt"), "one\n").expect("w1");
        assert!(GitCli::stage_file(temp.path(), "f1.txt").success);
        assert!(GitCli::commit(temp.path(), "C1", false).success);
        let c1_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        std::fs::write(temp.path().join("f2.txt"), "two\n").expect("w2");
        assert!(GitCli::stage_file(temp.path(), "f2.txt").success);
        assert!(GitCli::commit(temp.path(), "C2", false).success);
        let c2_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        std::fs::write(temp.path().join("f3.txt"), "three\n").expect("w3");
        assert!(GitCli::stage_file(temp.path(), "f3.txt").success);
        assert!(GitCli::commit(temp.path(), "C3", false).success);
        let c3_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        let list = GitCli::get_rebase_commits(temp.path(), &base_oid).expect("get_rebase_commits");
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].summary, "C1");
        assert_eq!(list[2].summary, "C3");

        // Reorder C2 first (with Reword), Fixup C3 into it, Drop C1
        let plan = vec![
            RebaseTodoItem {
                commit_id: c2_oid,
                action: RebaseTodoAction::Reword,
                new_message: Some("feat: combined C2+C3".to_string()),
            },
            RebaseTodoItem {
                commit_id: c3_oid,
                action: RebaseTodoAction::Fixup,
                new_message: None,
            },
            RebaseTodoItem {
                commit_id: c1_oid,
                action: RebaseTodoAction::Drop,
                new_message: None,
            },
        ];

        let rebase_res = GitCli::run_interactive_rebase(temp.path(), &base_oid, &plan);
        assert!(
            rebase_res.success,
            "interactive rebase failed: {}",
            rebase_res.stderr
        );

        let after = GitCli::get_rebase_commits(temp.path(), &base_oid).expect("after");
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].summary, "feat: combined C2+C3");
        assert!(!temp.path().join("f1.txt").exists());
        assert!(temp.path().join("f2.txt").exists());
        assert!(temp.path().join("f3.txt").exists());
    }

    #[test]
    fn test_bisect_wizard_finds_culprit_and_resets() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        let mut oids = Vec::new();
        for idx in 1..=5 {
            std::fs::write(temp.path().join("step.txt"), format!("step {idx}\n")).expect("write");
            assert!(GitCli::stage_file(temp.path(), "step.txt").success);
            assert!(GitCli::commit(temp.path(), &format!("Step {idx}"), false).success);
            oids.push(
                repo.head()
                    .expect("head")
                    .target()
                    .expect("oid")
                    .to_string(),
            );
        }

        // Suppose Step 3 (oids[2]) introduced the bug: Step 1..2 good, Step 3..5 bad.
        let culprit_target = &oids[2];
        let start_res = GitCli::bisect_start(temp.path(), &oids[4], &oids[0]);
        assert!(
            start_res.success,
            "bisect_start failed: {}",
            start_res.stderr
        );

        for _ in 0..6 {
            let state = GitCli::get_bisect_state(temp.path()).expect("bisect state");
            assert!(state.active);
            if let Some(culprit) = state.culprit_commit {
                assert_eq!(&culprit.id, culprit_target);
                break;
            }
            let cur_content = std::fs::read_to_string(temp.path().join("step.txt")).expect("read");
            let step_num: usize = cur_content
                .trim()
                .strip_prefix("step ")
                .expect("prefix")
                .parse()
                .expect("num");
            let verdict = if step_num >= 3 { "bad" } else { "good" };
            assert!(GitCli::bisect_step(temp.path(), verdict).success);
        }

        let final_state = GitCli::get_bisect_state(temp.path()).expect("final state");
        assert_eq!(
            final_state.culprit_commit.as_ref().map(|c| c.id.as_str()),
            Some(culprit_target.as_str())
        );

        let reset_res = GitCli::bisect_reset(temp.path());
        assert!(
            reset_res.success,
            "bisect_reset failed: {}",
            reset_res.stderr
        );
        let after_reset = GitCli::get_bisect_state(temp.path()).expect("after reset");
        assert!(!after_reset.active);
    }

    #[test]
    fn test_resolve_conflict_rebase_swaps_ours_and_theirs() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        config.set_bool("core.autocrlf", false).expect("autocrlf");

        // Base commit
        std::fs::write(temp.path().join("conflict.txt"), "base\n").expect("write base");
        assert!(GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(GitCli::commit(temp.path(), "base", false).success);

        let base_branch = GitCli::run_git(
            temp.path(),
            &["rev-parse", "--abbrev-ref", "HEAD"],
            Duration::from_secs(5),
        )
        .stdout
        .trim()
        .to_string();

        // Create feature branch with local change ("my change")
        assert!(GitCli::checkout(temp.path(), "feature/local", true).success);
        std::fs::write(temp.path().join("conflict.txt"), "my local change\n").expect("write local");
        assert!(GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(GitCli::commit(temp.path(), "local work", false).success);

        // Advance base branch with conflicting upstream change
        assert!(GitCli::checkout(temp.path(), &base_branch, false).success);
        std::fs::write(temp.path().join("conflict.txt"), "upstream change\n")
            .expect("write upstream");
        assert!(GitCli::stage_file(temp.path(), "conflict.txt").success);
        assert!(GitCli::commit(temp.path(), "upstream work", false).success);

        // Switch back to feature branch and trigger rebase conflict onto base_branch
        assert!(GitCli::checkout(temp.path(), "feature/local", false).success);
        let rebase_res = GitCli::run_git(
            temp.path(),
            &["rebase", &base_branch],
            Duration::from_secs(10),
        );
        assert!(!rebase_res.success, "expected rebase conflict");

        // Resolving with "ours" during rebase must keep "my local change\n", NOT "upstream change\n"!
        let resolved = GitCli::resolve_conflict(temp.path(), "conflict.txt", "ours");
        assert!(
            resolved.success,
            "resolve_conflict failed: {}",
            resolved.stderr
        );
        let content = std::fs::read_to_string(temp.path().join("conflict.txt")).expect("read");
        assert_eq!(content, "my local change\n");
    }

    #[test]
    fn test_force_with_lease_rejects_a_remote_updated_by_someone_else() {
        let root = tempdir().expect("tempdir");
        let origin = root.path().join("origin.git");
        let local = root.path().join("local");
        let other = root.path().join("other");
        assert!(
            GitCli::run_git(
                root.path(),
                &["init", "--bare", origin.to_str().expect("origin")],
                Duration::from_secs(10),
            )
            .success
        );
        let origin_url = origin.to_string_lossy().to_string();
        assert!(
            GitCli::clone_repo(&origin_url, &local).success,
            "clone local"
        );
        let repo = git2::Repository::open(&local).expect("open");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");
        std::fs::write(local.join("README.md"), "one\n").expect("write");
        assert!(GitCli::stage_file(&local, "README.md").success);
        assert!(GitCli::commit(&local, "one", false).success);
        let branch = GitCli::run_git(
            &local,
            &["rev-parse", "--abbrev-ref", "HEAD"],
            Duration::from_secs(5),
        )
        .stdout
        .trim()
        .to_string();
        assert!(
            GitCli::push_with_timeout(
                &local,
                "origin",
                Some(&branch),
                true,
                Duration::from_secs(20)
            )
            .success
        );

        assert!(
            GitCli::clone_repo(&origin_url, &other).success,
            "clone other"
        );
        let other_repo = git2::Repository::open(&other).expect("open other");
        let mut other_config = other_repo.config().expect("config");
        other_config.set_str("user.name", "Other").expect("name");
        other_config
            .set_str("user.email", "other@example.com")
            .expect("email");
        std::fs::write(other.join("README.md"), "other\n").expect("write");
        assert!(GitCli::stage_file(&other, "README.md").success);
        assert!(GitCli::commit(&other, "other", false).success);
        assert!(
            GitCli::push_with_timeout(
                &other,
                "origin",
                Some(&branch),
                false,
                Duration::from_secs(20)
            )
            .success
        );

        std::fs::write(local.join("README.md"), "local\n").expect("write");
        assert!(GitCli::stage_file(&local, "README.md").success);
        assert!(GitCli::commit(&local, "local", false).success);
        let forced = GitCli::push_with_options(
            &local,
            "origin",
            Some(&branch),
            false,
            true,
            Duration::from_secs(20),
        );
        assert!(!forced.success, "lease should reject: {}", forced.stderr);
        assert!(
            forced.stderr.to_lowercase().contains("stale")
                || forced.stderr.contains("rejected")
                || forced.stderr.contains("[rejected]")
        );
    }

    #[test]
    fn test_get_rebase_commits_handles_over_100_without_truncation() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        std::fs::write(temp.path().join("c.txt"), "0\n").expect("write");
        assert!(GitCli::stage_file(temp.path(), "c.txt").success);
        assert!(GitCli::commit(temp.path(), "base", false).success);
        let base_oid = repo
            .head()
            .expect("head")
            .target()
            .expect("oid")
            .to_string();

        for i in 1..=105 {
            std::fs::write(temp.path().join("c.txt"), format!("{i}\n")).expect("write");
            assert!(GitCli::stage_file(temp.path(), "c.txt").success);
            assert!(GitCli::commit(temp.path(), &format!("commit {i}"), false).success);
        }

        let list = GitCli::get_rebase_commits(temp.path(), &base_oid).expect("rebase commits");
        assert_eq!(list.len(), 105);
    }

    #[test]
    fn test_get_file_history_tracks_renamed_file_path_at_commit() {
        let temp = tempdir().expect("tempdir");
        let repo = git2::Repository::init(temp.path()).expect("init");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Tester").expect("name");
        config
            .set_str("user.email", "tester@example.com")
            .expect("email");

        std::fs::write(temp.path().join("old_name.txt"), "line1\nline2\n").expect("write");
        assert!(GitCli::stage_file(temp.path(), "old_name.txt").success);
        assert!(GitCli::commit(temp.path(), "feat: initial old_name", false).success);

        let mv_res = GitCli::run_git(
            temp.path(),
            &["mv", "old_name.txt", "new_name.txt"],
            Duration::from_secs(5),
        );
        assert!(mv_res.success);
        std::fs::write(temp.path().join("new_name.txt"), "line1\nline2\nline3\n").expect("edit");
        assert!(GitCli::stage_file(temp.path(), "new_name.txt").success);
        assert!(GitCli::commit(temp.path(), "refactor: rename to new_name", false).success);

        let history = GitCli::get_file_history(temp.path(), "new_name.txt", 20).expect("history");
        assert_eq!(history.len(), 2);
        assert_eq!(
            history[0].file_path_at_commit.as_deref(),
            Some("new_name.txt")
        );
        assert_eq!(
            history[1].file_path_at_commit.as_deref(),
            Some("old_name.txt")
        );

        let rename_diff = crate::git::GitReader::get_commit_file_diff(
            temp.path(),
            &history[0].id,
            history[0].file_path_at_commit.as_deref().expect("path0"),
            false,
        )
        .expect("rename commit diff");
        assert_eq!(rename_diff.added_lines, 1);

        let initial_diff = crate::git::GitReader::get_commit_file_diff(
            temp.path(),
            &history[1].id,
            history[1].file_path_at_commit.as_deref().expect("path1"),
            false,
        )
        .expect("pre-rename commit diff");
        assert_eq!(initial_diff.added_lines, 2);
    }

    #[test]
    fn test_sanitize_recorded_text_strips_credentials_and_headers() {
        let raw = "clone https://user:sekret@github.com/acme/app.git -c http.extraHeader=Authorization: Bearer sekret\n";
        let clean = sanitize_recorded_text(raw);
        assert!(!clean.contains("sekret"));
        assert!(clean.contains("https://***@github.com/acme/app.git"));
        assert!(clean.contains("http.extraHeader=***"));
        assert_eq!(sanitize_recorded_text("status --short"), "status --short");
        let leaked = sanitize_recorded_text(
            "remote: ghp_abcDEF1234567890 token\nhttps://host/repo?access_token=sekret&x=1\nAuthorization: Bearer sekret\n",
        );
        assert!(!leaked.contains("ghp_abcDEF1234567890"), "{leaked}");
        assert!(!leaked.contains("sekret"), "{leaked}");
        assert!(leaked.contains("access_token=***"), "{leaked}");
        assert!(leaked.contains("Bearer ***"), "{leaked}");
    }

    #[test]
    fn test_git_call_log_keeps_the_newest_two_hundred() {
        let log = GitCallLog::new();
        for index in 0..=GIT_CALL_LOG_LIMIT {
            log.record(GitCallRecord {
                args: vec![format!("cmd-{index}")],
                duration_ms: index as u64,
                code: 0,
                stderr: String::new(),
            });
        }
        let snapshot = log.snapshot();
        assert_eq!(snapshot.len(), GIT_CALL_LOG_LIMIT);
        assert_eq!(snapshot[0].args, vec!["cmd-1".to_string()]);
        assert_eq!(
            snapshot.last().map(|record| record.duration_ms),
            Some(GIT_CALL_LOG_LIMIT as u64)
        );
    }

    #[test]
    fn test_force_push_args_add_if_includes_only_with_a_lease() {
        assert_eq!(
            push_arg_list(true, true, true, "origin", Some("main")).expect("push args"),
            [
                "push",
                "--force-with-lease",
                "--force-if-includes",
                "-u",
                "--",
                "origin",
                "main"
            ]
        );
        assert_eq!(
            push_arg_list(false, false, true, "origin", Some(" ")).expect("push args"),
            ["push", "--", "origin"]
        );
        assert_eq!(
            push_arg_list(false, true, false, "origin", Some("dev")).expect("push args"),
            ["push", "--force-with-lease", "--", "origin", "dev"]
        );
        assert!(push_arg_list(false, false, false, "--force", Some("main")).is_err());
    }

    #[test]
    fn patch_paths_reject_traversal() {
        assert!(!safe_patch_path("../etc/passwd"));
        assert!(!safe_patch_path(".git/config"));
        assert!(!safe_patch_path("/abs"));
        assert!(!safe_patch_path("src\\main.rs"));
        assert!(safe_patch_path("src/main.rs"));
    }

    #[test]
    fn clone_and_fetch_reject_option_shaped_inputs() {
        let root = tempdir().expect("tempdir");
        let cloned = GitCli::clone_repo_with_timeout(
            "--upload-pack=/tmp/evil",
            &root.path().join("repo"),
            Duration::from_secs(5),
            false,
        );
        assert!(!cloned.success);
        assert!(cloned.stderr.contains("Invalid Git argument"));
        let fetched = GitCli::fetch(root.path(), "--upload-pack=./payload");
        assert!(!fetched.success);
    }

    #[test]
    fn test_parse_git_version_reads_major_and_minor() {
        assert_eq!(parse_git_version("git version 2.39.5"), Some((2, 39)));
        assert_eq!(
            parse_git_version("git version 2.30.1.windows.1"),
            Some((2, 30))
        );
        assert_eq!(parse_git_version("unknown"), None);
    }

    #[test]
    fn test_protected_branch_wildcards_match_only_child_branches() {
        let patterns = ["main".to_string(), "release/*".to_string()];
        assert!(crate::models::is_protected_branch("main", &patterns));
        assert!(crate::models::is_protected_branch("release/1.2", &patterns));
        assert!(!crate::models::is_protected_branch("release", &patterns));
        assert!(!crate::models::is_protected_branch(
            "feature/main",
            &patterns
        ));
    }
}
