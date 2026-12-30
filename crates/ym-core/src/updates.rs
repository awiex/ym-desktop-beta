//! Проверка свежих релизов клиента на GitHub Releases.

use serde::Serialize;
use serde_json::Value;

const LATEST_RELEASE_API: &str = "https://api.github.com/repos/awiex/ym-desktop-beta/releases/latest";
const RELEASES_FALLBACK_URL: &str = "https://github.com/awiex/ym-desktop-beta/releases/latest";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub release_name: String,
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let main = trimmed.split(['-', '+']).next()?;
    let mut parts = main.split('.').map(|part| part.parse::<u64>().ok());
    let major = parts.next()??;
    let minor = parts.next().unwrap_or(Some(0))?;
    let patch = parts.next().unwrap_or(Some(0))?;
    Some((major, minor, patch))
}

/// Проверяет, появился ли более свежий релиз на GitHub по сравнению с `current_version`.
pub async fn check_github_latest_release(current_version: &str) -> Result<UpdateCheckInfo, String> {
    let http = crate::scrobbler::build_http_client();
    let resp = http
        .get(LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|err| format!("Не удалось проверить обновления: {err}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API вернул HTTP {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|err| format!("Некорректный ответ GitHub API: {err}"))?;

    let tag = json
        .get("tag_name")
        .and_then(Value::as_str)
        .unwrap_or(current_version)
        .trim();
    let latest_version = tag.trim_start_matches(['v', 'V']).to_owned();
    let release_url = json
        .get("html_url")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or(RELEASES_FALLBACK_URL)
        .to_owned();
    let release_name = json
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(tag)
        .trim()
        .to_owned();

    let has_update = match (parse_semver(current_version), parse_semver(&latest_version)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    };

    Ok(UpdateCheckInfo {
        current_version: current_version.trim().to_owned(),
        latest_version,
        has_update,
        release_url,
        release_name,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_tags_cleanly() {
        assert!(parse_semver("v0.2.1") > parse_semver("0.2.0"));
        assert!(parse_semver("v1.0.0") > parse_semver("0.9.9"));
        assert!(parse_semver("v0.2.0-beta.1") == parse_semver("0.2.0"));
        assert!(parse_semver("v0.2.0") <= parse_semver("0.2.0"));
    }
}
