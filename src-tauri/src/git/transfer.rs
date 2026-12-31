//! Interactive Git commands share one cancellable process per working directory.
//! Ordinary reads and unattended operations keep their existing hard deadlines.
use super::cli::sanitize_recorded_text;
use crate::models::GitExecResult;
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

pub type Progress = Channel<String>;
pub const CANCELLED: i32 = -2;
type Registry = HashMap<PathBuf, (u32, Arc<AtomicBool>)>;
type LineFilter = Arc<dyn Fn(&str) -> bool + Send + Sync>;
static ACTIVE: LazyLock<Mutex<Registry>> = LazyLock::new(Default::default);

pub struct Transfer {
    path: PathBuf,
    cancelled: Arc<AtomicBool>,
    progress: Progress,
    deadline: Option<Duration>,
    line_filter: Option<LineFilter>,
}

impl Drop for Transfer {
    fn drop(&mut self) {
        ACTIVE.lock().unwrap().remove(&self.path);
    }
}

impl Transfer {
    fn reserve_internal(
        path: &Path,
        progress: Progress,
        deadline: Option<Duration>,
    ) -> Result<Self, String> {
        let path = path.canonicalize().unwrap_or_else(|_| path.to_owned());
        let mut active = ACTIVE.lock().unwrap();
        if active.contains_key(&path) {
            return Err("A Git transfer is already running for this repository".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(path.clone(), (progress.id(), cancelled.clone()));
        Ok(Self {
            path,
            cancelled,
            progress,
            deadline,
            line_filter: None,
        })
    }

    pub fn reserve(path: &Path, progress: Progress) -> Result<Self, String> {
        Self::reserve_internal(path, progress, None)
    }

    pub fn reserve_with_deadline(
        path: &Path,
        progress: Progress,
        deadline: Duration,
    ) -> Result<Self, String> {
        Self::reserve_internal(path, progress, Some(deadline))
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }

    /// Inspect sanitized stdout and stderr before the bounded log drops older
    /// lines. Return true to forward a line to normal logging and progress IPC.
    pub fn with_line_filter(
        mut self,
        filter: impl Fn(&str) -> bool + Send + Sync + 'static,
    ) -> Self {
        self.line_filter = Some(Arc::new(filter));
        self
    }

    pub fn active(path: &Path) -> bool {
        let path = path.canonicalize().unwrap_or_else(|_| path.to_owned());
        ACTIVE.lock().unwrap().contains_key(&path)
    }

    pub fn execute(&self, cmd: &mut Command) -> GitExecResult {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        let mut child = match cmd.spawn() {
            Ok(child) => child,
            Err(err) => {
                return GitExecResult {
                    success: false,
                    code: -1,
                    stdout: String::new(),
                    stderr: err.to_string(),
                }
            }
        };
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let channel = self.progress.clone();
        let out_filter = self.line_filter.clone();
        let err_filter = self.line_filter.clone();
        let out = std::thread::spawn(move || drain(stdout, None, out_filter));
        let err = std::thread::spawn(move || drain(stderr, Some(channel), err_filter));
        let started = Instant::now();
        let (success, code) = loop {
            match child.try_wait() {
                Ok(Some(status)) => break (status.success(), status.code().unwrap_or(-1)),
                Ok(None)
                    if !self.is_cancelled()
                        && self.deadline.is_none_or(|limit| started.elapsed() < limit) =>
                {
                    std::thread::sleep(Duration::from_millis(40));
                }
                other => {
                    stop_tree(&mut child);
                    let code = match other {
                        Err(_) => -1,
                        Ok(None) if self.is_cancelled() => CANCELLED,
                        _ => -1,
                    };
                    break (false, code);
                }
            }
        };
        GitExecResult {
            success,
            code,
            stdout: out.join().unwrap_or_default(),
            stderr: err.join().unwrap_or_default(),
        }
    }
}

#[tauri::command]
pub fn cancel_git_transfer(id: u32) -> bool {
    for (channel, cancelled) in ACTIVE.lock().unwrap().values() {
        if *channel == id {
            cancelled.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

fn stop_tree(child: &mut Child) {
    #[cfg(unix)]
    {
        // Git can leave SSH, HTTP and pack helpers holding our output pipes.
        // SAFETY: the unreaped child leads a new process group (see process_group above).
        unsafe {
            libc::killpg(child.id() as libc::pid_t, libc::SIGTERM);
        }
        std::thread::sleep(Duration::from_millis(200));
        // SAFETY: the child has not been waited on, so its PID cannot be reused.
        unsafe {
            libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill.exe")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x08000000)
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

// Git overwrites progress with CR and terminates regular output with LF. Only
// publish complete, redacted lines. Coalesce redraws without losing the last one.
fn drain(mut pipe: impl Read, channel: Option<Progress>, filter: Option<LineFilter>) -> String {
    let mut output = String::new();
    let mut line = Vec::new();
    let mut buf = [0; 8192];
    let mut last = Instant::now() - Duration::from_secs(1);
    let mut pending = String::new();
    let mut too_long = false;
    let mut cr_line = None;
    loop {
        let n = match pipe.read(&mut buf) {
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => 0,
        };
        for &byte in buf[..n].iter().chain((n == 0).then_some(&b'\n')) {
            if !matches!(byte, b'\r' | b'\n') {
                if line.len() < 8192 {
                    line.push(byte);
                } else {
                    too_long = true;
                }
                continue;
            }
            // A CRLF pair can straddle reads on Windows. Preserve it as a
            // regular line (especially errors used to detect a rejected push).
            let previous = cr_line.take();
            let sent_cr = line.is_empty() && previous.is_some() && pending.is_empty();
            let text = if line.is_empty() {
                match (byte, previous) {
                    (b'\n', Some(text)) => text,
                    _ => continue,
                }
            } else if too_long {
                "[…]".to_string()
            } else if line.first() == Some(&b'\t') {
                // Git indents paths in overwrite errors. Keep the boundary and filename spaces.
                sanitize_recorded_text(&String::from_utf8_lossy(&line))
            } else {
                sanitize_recorded_text(String::from_utf8_lossy(&line).trim())
            };
            line.clear();
            too_long = false;
            if text.is_empty() || filter.as_ref().is_some_and(|accept| !accept(&text)) {
                continue;
            }
            if byte == b'\n' {
                if output.len() > 65536 {
                    output.drain(..output.find('\n').unwrap_or(0) + 1);
                }
                output.push_str(&text);
                output.push('\n');
            } else {
                cr_line = Some(text.clone());
            }
            if let Some(ch) = &channel {
                if byte == b'\r' {
                    pending.clone_from(&text);
                } else {
                    pending.clear();
                    if !sent_cr {
                        let _ = ch.send(text);
                    }
                }
                if !pending.is_empty() && last.elapsed() >= Duration::from_millis(120) {
                    let _ = ch.send(std::mem::take(&mut pending));
                    last = Instant::now();
                }
            }
        }
        if n == 0 {
            break;
        }
    }
    if let Some(ch) = channel {
        if !pending.is_empty() {
            let _ = ch.send(pending);
        }
    }
    output.trim_end().to_owned()
}

pub enum Execution<'a> {
    Timed(Duration),
    Interactive(Transfer),
    Cancellable(&'a Transfer),
}
impl From<Duration> for Execution<'_> {
    fn from(value: Duration) -> Self {
        Self::Timed(value)
    }
}
impl From<Transfer> for Execution<'_> {
    fn from(value: Transfer) -> Self {
        Self::Interactive(value)
    }
}
impl<'a> From<&'a Transfer> for Execution<'a> {
    fn from(value: &'a Transfer) -> Self {
        Self::Cancellable(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{push_check::Target, GitCli};

    fn channel() -> Progress {
        Channel::new(|_| Ok(()))
    }

    #[test]
    fn stream_handles_split_records_and_sanitizes_before_ipc() {
        let messages = Arc::new(Mutex::new(Vec::new()));
        let received = messages.clone();
        let progress = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(line) = body {
                received.lock().unwrap().push(line);
            }
            Ok(())
        });
        let raw = b"Writing objects: 21%\rWriting objects: 85%\rWriting objects: 100%, done.\r";
        let next = b"\nfatal: https://user:secret@example.org/repo";
        let output = drain(raw.as_slice().chain(next.as_slice()), Some(progress), None);
        assert!(output.starts_with("Writing objects: 100%, done.\n"));
        assert!(output.contains("100%") && !output.contains("secret"));
        let report = messages.lock().unwrap().join("");
        assert!(report.contains("21%") && report.contains("100%") && !report.contains("secret"));
    }

    #[test]
    fn transfer_excludes_same_directory_only_and_releases_on_drop() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let task = Transfer::reserve(a.path(), channel()).unwrap();
        assert!(Transfer::reserve(&a.path().join("."), channel()).is_err());
        assert!(Transfer::reserve(b.path(), channel()).is_ok());
        drop(task);
        assert!(Transfer::reserve(a.path(), channel()).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn cancel_closes_helper_pipes_and_reaps_process() {
        use std::process::Stdio;

        let dir = tempfile::tempdir().unwrap();
        let task = Transfer::reserve(dir.path(), channel()).unwrap();
        let id = task.progress.id();
        let start = Instant::now();
        let handle = std::thread::spawn(move || {
            task.execute(
                Command::new("sh")
                    .args(["-c", "sleep 12 & wait"])
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped()),
            )
        });
        std::thread::sleep(Duration::from_millis(150));
        cancel_git_transfer(id);
        assert_eq!(handle.join().unwrap().code, CANCELLED);
        assert!(start.elapsed() < Duration::from_secs(6));
    }

    #[test]
    fn manual_fetch_all_updates_each_remote_and_reports_partial_failure() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("local");
        let repo = git2::Repository::init(&path).unwrap();
        for name in ["fork", "upstream"] {
            let source_path = root.path().join(name);
            let source = git2::Repository::init(&source_path).unwrap();
            source.set_head("refs/heads/main").unwrap();
            let sig = git2::Signature::now("Test", "test@example.com").unwrap();
            let tree = source
                .find_tree(source.treebuilder(None).unwrap().write().unwrap())
                .unwrap();
            source
                .commit(Some("HEAD"), &sig, &sig, name, &tree, &[])
                .unwrap();
            repo.remote(name, source_path.to_str().unwrap()).unwrap();
        }
        let fetch = || GitCli::fetch_all(&path, true, Transfer::reserve(&path, channel()).unwrap());
        let result = fetch();
        assert!(result.success, "{}", result.stderr);
        for name in ["fork", "upstream"] {
            let mut reference = repo
                .find_reference(&format!("refs/remotes/{name}/main"))
                .unwrap();
            assert_eq!(reference.peel_to_commit().unwrap().summary(), Some(name));
            reference.delete().unwrap();
        }
        repo.remote_set_url("fork", root.path().join("missing").to_str().unwrap())
            .unwrap();
        let result = fetch();
        assert!(!result.success);
        assert!(repo.find_reference("refs/remotes/upstream/main").is_ok());
        repo.remote_delete("fork").unwrap();
        assert!(fetch().success);
    }

    #[test]
    fn checks_exact_pushed_tip_and_skips_ambiguous_targets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let remote = tempfile::tempdir().unwrap();
        let repo = git2::Repository::init(path).unwrap();
        git2::Repository::init_bare(remote.path()).unwrap();
        repo.remote("origin", remote.path().to_str().unwrap())
            .unwrap();
        repo.set_head("refs/heads/main").unwrap();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
            .unwrap();

        let timeout = Duration::from_secs(8);
        let target = Target::snapshot(path, "origin", Some("main")).unwrap();
        assert_eq!(target.check(path, timeout), Some(false));
        let pushed = GitCli::push_with_options(
            path,
            "origin",
            Some("main"),
            true,
            false,
            Transfer::reserve(path, channel()).unwrap(),
        );
        assert!(pushed.success, "{}", pushed.stderr);
        repo.find_reference("refs/remotes/origin/main")
            .unwrap()
            .delete()
            .unwrap();
        assert_eq!(target.check(path, timeout), Some(true));
        assert!(repo.find_reference("refs/remotes/origin/main").is_ok());
        assert!(Target::snapshot(path, "origin", None).is_some());
        let clone_dir = tempfile::tempdir().unwrap();
        let dest = clone_dir.path().join("copy");
        let task = || Transfer::reserve(&dest, channel()).unwrap();
        let cloned = GitCli::clone_repo_with_timeout(path.to_str().unwrap(), &dest, task(), false);
        assert!(cloned.success, "{}", cloned.stderr);
        let fetched = GitCli::fetch_with_options(&dest, "origin", true, task());
        assert!(fetched.success, "{}", fetched.stderr);
        let pulled = GitCli::pull_with_timeout(&dest, "origin", Some("main"), false, true, task());
        assert!(pulled.success, "{}", pulled.stderr);
        let mut config = repo.config().unwrap();
        config
            .set_str("remote.origin.push", "main:alternate")
            .unwrap();
        assert!(Target::snapshot(path, "origin", None).is_none());
        config.remove("remote.origin.push").unwrap();
        config
            .set_str("remote.origin.pushurl", "elsewhere")
            .unwrap();
        assert_eq!(target.check(path, timeout), None);
    }

    #[cfg(unix)]
    #[test]
    fn cancellable_execution_stops_on_deadline_and_cancel() {
        use std::process::Stdio;

        let dir = tempfile::tempdir().unwrap();
        let bounded =
            Transfer::reserve_with_deadline(dir.path(), channel(), Duration::from_millis(120))
                .unwrap();
        let result = bounded.execute(
            Command::new("sh")
                .args(["-c", "sleep 5"])
                .stdout(Stdio::piped())
                .stderr(Stdio::piped()),
        );
        assert!(!result.success);
        assert_eq!(result.code, -1);
        drop(bounded);

        let check = Transfer::reserve_with_deadline(dir.path(), channel(), Duration::from_secs(10))
            .unwrap();
        let id = check.progress.id();
        let handle = std::thread::spawn(move || {
            check.execute(
                Command::new("sh")
                    .args(["-c", "sleep 10 & wait"])
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped()),
            )
        });
        std::thread::sleep(Duration::from_millis(100));
        assert!(cancel_git_transfer(id));
        assert_eq!(handle.join().unwrap().code, CANCELLED);
    }
}
