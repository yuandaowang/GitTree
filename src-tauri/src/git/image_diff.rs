use crate::models::{ImageDiff, ImageDiffSide};
use base64::{engine::general_purpose::STANDARD, Engine};
use git2::{DiffDelta, DiffFile, FileMode, Oid, Repository};
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

const MAX_PREVIEW_BYTES: usize = 10 * 1024 * 1024;

pub(super) fn from_delta(
    repo: &Repository,
    delta: DiffDelta<'_>,
    worktree: bool,
) -> Option<ImageDiff> {
    let old = delta.old_file();
    let new = delta.new_file();
    let old_mime = old.path().and_then(image_mime);
    let new_mime = new.path().and_then(image_mime);
    if old_mime.is_none() && new_mime.is_none() {
        return None;
    }

    Some(ImageDiff {
        before: preview_side(old, old_mime, |file, mime| from_blob(repo, file.id(), mime)),
        after: preview_side(new, new_mime, |file, mime| {
            if worktree {
                from_worktree(repo.workdir()?, file.path()?, mime)
            } else {
                from_blob(repo, file.id(), mime)
            }
        }),
    })
}

fn image_mime(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpe" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "avif" => Some("image/avif"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn preview_side<'a>(
    file: DiffFile<'a>,
    mime: Option<&str>,
    read: impl FnOnce(DiffFile<'a>, &str) -> Option<ImageDiffSide>,
) -> Option<ImageDiffSide> {
    if !file.exists() {
        return None;
    }

    let is_blob = matches!(
        file.mode(),
        FileMode::Blob | FileMode::BlobExecutable | FileMode::BlobGroupWritable
    );
    Some(
        mime.filter(|_| is_blob)
            .and_then(|mime| read(file, mime))
            .unwrap_or(ImageDiffSide::Unavailable),
    )
}

fn from_blob(repo: &Repository, id: Oid, mime: &str) -> Option<ImageDiffSide> {
    let odb = repo.odb().ok()?;
    let (size, _) = odb.read_header(id).ok()?;
    if size > MAX_PREVIEW_BYTES {
        return Some(ImageDiffSide::TooLarge);
    }
    let blob = repo.find_blob(id).ok()?;
    Some(encode(blob.content(), mime))
}

fn from_worktree(root: &Path, path: &Path, mime: &str) -> Option<ImageDiffSide> {
    let path = root.join(path);
    let metadata = fs::symlink_metadata(&path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let path = path.canonicalize().ok()?;
    if !path.starts_with(root.canonicalize().ok()?) {
        return None;
    }
    if metadata.len() > MAX_PREVIEW_BYTES as u64 {
        return Some(ImageDiffSide::TooLarge);
    }
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(MAX_PREVIEW_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(encode(&bytes, mime))
}

fn encode(bytes: &[u8], mime: &str) -> ImageDiffSide {
    if bytes.len() > MAX_PREVIEW_BYTES {
        return ImageDiffSide::TooLarge;
    }
    ImageDiffSide::Ready {
        src: format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
    }
}
