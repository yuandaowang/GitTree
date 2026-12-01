use crate::commands::external_http_url;
use crate::models::UpdateCheckResult;
use serde::Deserialize;
use std::time::Duration;

const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/yuandaowang/GitTree/releases/latest";
const GITHUB_RELEASES_FALLBACK_URL: &str = "https://github.com/yuandaowang/GitTree/releases";
const GITHUB_RELEASES_URL_PREFIX: &str = "https://github.com/yuandaowang/GitTree/releases/";
const REQUEST_TIMEOUT_SECS: u64 = 8;
const MAX_RELEASE_NOTES_CHARS: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SemVer {
    major: u64,
    minor: u64,
    patch: u64,
    is_prerelease: bool,
}

#[derive(Debug, Deserialize)]
pub(crate) struct GitHubReleasePayload {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    pub html_url: String,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
}

fn normalize_version_str(raw: &str) -> &str {
    let trimmed = raw.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
}

fn parse_semver(raw: &str) -> Option<SemVer> {
    let clean = normalize_version_str(raw);
    if clean.is_empty() {
        return None;
    }
    let without_build = clean.split('+').next()?;
    let (core, is_prerelease) = match without_build.split_once('-') {
        Some((core, pre)) if !pre.is_empty() => (core, true),
        Some(_) => return None,
        None => (without_build, false),
    };

    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }

    Some(SemVer {
        major,
        minor,
        patch,
        is_prerelease,
    })
}

/// Compare two version strings and return `Some(true)` only when `latest` is a newer stable release.
pub(crate) fn is_newer_version(current: &str, latest: &str) -> Option<bool> {
    let cur = parse_semver(current)?;
    let lat = parse_semver(latest)?;

    // Never prompt users to upgrade to a pre-release tag via the stable check path.
    if lat.is_prerelease {
        return Some(false);
    }

    let cur_tuple = (cur.major, cur.minor, cur.patch);
    let lat_tuple = (lat.major, lat.minor, lat.patch);
    if lat_tuple > cur_tuple {
        Some(true)
    } else if lat_tuple == cur_tuple {
        Some(cur.is_prerelease)
    } else {
        Some(false)
    }
}

pub(crate) fn sanitize_release_url(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.starts_with(GITHUB_RELEASES_URL_PREFIX)
        && !trimmed.chars().any(char::is_whitespace)
        && external_http_url(trimmed).is_ok()
    {
        trimmed.to_string()
    } else {
        GITHUB_RELEASES_FALLBACK_URL.to_string()
    }
}

fn truncate_release_notes(body: Option<&str>) -> Option<String> {
    let trimmed = body?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut chars = trimmed.chars();
    let truncated: String = chars.by_ref().take(MAX_RELEASE_NOTES_CHARS).collect();
    if chars.next().is_some() {
        Some(format!("{truncated}..."))
    } else {
        Some(truncated)
    }
}

pub(crate) fn evaluate_release(
    current_version: &str,
    payload: GitHubReleasePayload,
) -> Result<UpdateCheckResult, String> {
    let current = normalize_version_str(current_version).to_string();
    let latest = normalize_version_str(&payload.tag_name).to_string();
    let release_url = sanitize_release_url(&payload.html_url);

    if payload.draft || payload.prerelease {
        return Ok(UpdateCheckResult {
            has_update: false,
            current_version: current,
            latest_version: latest,
            release_name: payload.name.filter(|s| !s.trim().is_empty()),
            release_url,
            release_notes: truncate_release_notes(payload.body.as_deref()),
            published_at: payload.published_at,
        });
    }

    let has_update = is_newer_version(&current, &payload.tag_name)
        .ok_or_else(|| format!("Invalid release version format: {}", payload.tag_name))?;

    Ok(UpdateCheckResult {
        has_update,
        current_version: current,
        latest_version: latest,
        release_name: payload
            .name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        release_url,
        release_notes: truncate_release_notes(payload.body.as_deref()),
        published_at: payload.published_at,
    })
}

/// Fetch the latest published GitHub Release and compare it against `current_version`.
pub async fn check_github_latest_release(
    current_version: &str,
) -> Result<UpdateCheckResult, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .user_agent(format!("GitTree/{current_version}"))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let response = client
        .get(GITHUB_LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Update check timed out".to_string()
            } else {
                format!("Network error while checking for updates: {e}")
            }
        })?;

    let status = response.status();
    if !status.is_success() {
        let rate_limited = status.as_u16() == 429
            || (status.as_u16() == 403
                && response
                    .headers()
                    .get("x-ratelimit-remaining")
                    .and_then(|v| v.to_str().ok())
                    == Some("0"));
        if rate_limited {
            return Err("GitHub API rate limit exceeded. Please try again later.".to_string());
        }
        if status.as_u16() == 404 {
            return Err("No published releases found on GitHub.".to_string());
        }
        return Err(format!("GitHub API returned HTTP {}", status.as_u16()));
    }

    let payload = response
        .json::<GitHubReleasePayload>()
        .await
        .map_err(|e| format!("Failed to parse GitHub release response: {e}"))?;

    evaluate_release(current_version, payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_handles_v_prefix_and_ordering() {
        assert_eq!(is_newer_version("1.1.1", "v1.1.2"), Some(true));
        assert_eq!(is_newer_version("1.1.1", "V1.2.0"), Some(true));
        assert_eq!(is_newer_version("1.1.1", "2.0.0"), Some(true));
        assert_eq!(is_newer_version("1.1.1", "v1.1.1"), Some(false));
        assert_eq!(is_newer_version("1.1.1", "v1.1.0"), Some(false));
        assert_eq!(is_newer_version("1.1.1", "v1.0.9"), Some(false));
    }

    #[test]
    fn semver_comparison_skips_prereleases_and_promotes_matching_stable() {
        assert_eq!(is_newer_version("1.1.1", "v1.2.0-beta.1"), Some(false));
        assert_eq!(is_newer_version("1.2.0-rc.1", "v1.2.0"), Some(true));
        assert_eq!(is_newer_version("1.1.1", "not-a-version"), None);
        assert_eq!(is_newer_version("1.1.1", "v1.2"), None);
    }

    #[test]
    fn sanitize_release_url_enforces_official_release_prefix() {
        assert_eq!(
            sanitize_release_url("https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2"),
            "https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2"
        );
        assert_eq!(
            sanitize_release_url("https://evil.example.com/releases/tag/v1.1.2"),
            GITHUB_RELEASES_FALLBACK_URL
        );
        assert_eq!(
            sanitize_release_url(
                "https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2\"&calc"
            ),
            GITHUB_RELEASES_FALLBACK_URL
        );
    }

    #[test]
    fn evaluate_release_ignores_draft_and_prerelease_and_truncates_notes() {
        let draft_res = evaluate_release(
            "1.1.1",
            GitHubReleasePayload {
                tag_name: "v1.2.0".to_string(),
                name: Some("v1.2.0".to_string()),
                html_url: "https://github.com/yuandaowang/GitTree/releases/tag/v1.2.0".to_string(),
                body: Some("Draft notes".to_string()),
                published_at: None,
                draft: true,
                prerelease: false,
            },
        )
        .expect("draft evaluates");
        assert!(!draft_res.has_update);

        let long_body = "x".repeat(MAX_RELEASE_NOTES_CHARS + 50);
        let prod_res = evaluate_release(
            "1.1.1",
            GitHubReleasePayload {
                tag_name: "v1.1.2".to_string(),
                name: Some("  GitTree v1.1.2  ".to_string()),
                html_url: "https://github.com/yuandaowang/GitTree/releases/tag/v1.1.2".to_string(),
                body: Some(long_body),
                published_at: Some("2026-12-01T00:00:00Z".to_string()),
                draft: false,
                prerelease: false,
            },
        )
        .expect("release evaluates");
        assert!(prod_res.has_update);
        assert_eq!(prod_res.current_version, "1.1.1");
        assert_eq!(prod_res.latest_version, "1.1.2");
        assert_eq!(prod_res.release_name.as_deref(), Some("GitTree v1.1.2"));
        assert!(prod_res.release_notes.as_deref().is_some_and(
            |s| s.ends_with("...") && s.chars().count() == MAX_RELEASE_NOTES_CHARS + 3
        ));
    }
}
