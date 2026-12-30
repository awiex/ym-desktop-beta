//! Опциональный фоновый скробблинг в ListenBrainz и Last.fm.

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde_json::{Value, json};
use tracing::warn;

use crate::api::models::Track;
use crate::settings::ScrobblerSettings;

const LISTENBRAINZ_SUBMIT_URL: &str = "https://api.listenbrainz.org/1/submit-listens";
const LASTFM_API_URL: &str = "https://ws.audioscrobbler.com/2.0/";

/// Создаёт HTTP-клиент для скробблинга (`native-tls` на десктопе, `rustls` + `webpki-root-certs` на Android).
pub(crate) fn build_http_client() -> Client {
    let builder = Client::builder();
    #[cfg(target_os = "android")]
    let builder = crate::api::configure_android_tls(builder);
    builder
        .user_agent(concat!("ym-desktop-beta/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .unwrap_or_else(|_| Client::new())
}

fn track_metadata(track: &Track) -> Option<(String, String, Option<String>, Option<u64>)> {
    let title = track.title.trim();
    if title.is_empty() {
        return None;
    }
    let artists: Vec<&str> = track
        .artists
        .iter()
        .map(|a| a.name.trim())
        .filter(|name| !name.is_empty() && *name != "Локальный файл")
        .collect();
    if artists.is_empty() {
        return None;
    }
    let artist = artists.join(", ");
    let album = track
        .albums
        .first()
        .map(|a| a.title.trim().to_owned())
        .filter(|s| !s.is_empty());
    let duration_secs = track.duration_ms.map(|ms| ms / 1000).filter(|&s| s > 0);
    Some((artist, title.to_owned(), album, duration_secs))
}

fn unix_timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Отправляет событие `playing_now` во включённые сервисы скробблинга.
pub(crate) async fn submit_now_playing(
    http: &Client,
    settings: &ScrobblerSettings,
    track: &Track,
) {
    let Some((artist, title, album, duration_secs)) = track_metadata(track) else {
        return;
    };

    if settings.listenbrainz_enabled && !settings.listenbrainz_token.trim().is_empty() {
        let mut additional = json!({ "media_player": "YM Desktop Beta" });
        if let Some(secs) = duration_secs {
            additional["duration"] = json!(secs);
        }
        let mut meta = json!({
            "artist_name": artist,
            "track_name": title,
            "additional_info": additional,
        });
        if let Some(ref album_name) = album {
            meta["release_name"] = json!(album_name);
        }
        let payload = json!({
            "listen_type": "playing_now",
            "payload": [{ "track_metadata": meta }],
        });
        if let Err(err) = http
            .post(LISTENBRAINZ_SUBMIT_URL)
            .header(
                "Authorization",
                format!("Token {}", settings.listenbrainz_token.trim()),
            )
            .json(&payload)
            .send()
            .await
        {
            warn!("ListenBrainz playing_now не отправлен: {err}");
        }
    }

    if settings.lastfm_ready() {
        let mut params = BTreeMap::new();
        params.insert("method", "track.updateNowPlaying".to_owned());
        params.insert("artist", artist);
        params.insert("track", title);
        if let Some(album_name) = album {
            params.insert("album", album_name);
        }
        if let Some(secs) = duration_secs {
            params.insert("duration", secs.to_string());
        }
        if let Err(err) = send_lastfm_signed(http, settings, params).await {
            warn!("Last.fm updateNowPlaying не отправлен: {err}");
        }
    }
}

/// Отправляет полноценный скроббл прослушанного трека.
pub(crate) async fn submit_scrobble(
    http: &Client,
    settings: &ScrobblerSettings,
    track: &Track,
    started_at_unix: u64,
) {
    let Some((artist, title, album, duration_secs)) = track_metadata(track) else {
        return;
    };
    let listened_at = if started_at_unix > 0 {
        started_at_unix
    } else {
        unix_timestamp_secs()
    };

    if settings.listenbrainz_enabled && !settings.listenbrainz_token.trim().is_empty() {
        let mut additional = json!({ "media_player": "YM Desktop Beta" });
        if let Some(secs) = duration_secs {
            additional["duration"] = json!(secs);
        }
        let mut meta = json!({
            "artist_name": artist,
            "track_name": title,
            "additional_info": additional,
        });
        if let Some(ref album_name) = album {
            meta["release_name"] = json!(album_name);
        }
        let payload = json!({
            "listen_type": "single",
            "payload": [{
                "listened_at": listened_at,
                "track_metadata": meta,
            }],
        });
        match http
            .post(LISTENBRAINZ_SUBMIT_URL)
            .header(
                "Authorization",
                format!("Token {}", settings.listenbrainz_token.trim()),
            )
            .json(&payload)
            .send()
            .await
        {
            Ok(resp) if !resp.status().is_success() => {
                warn!("ListenBrainz вернул HTTP {} при скроббле", resp.status());
            }
            Err(err) => warn!("ListenBrainz scrobble не отправлен: {err}"),
            _ => {}
        }
    }

    if settings.lastfm_ready() {
        let mut params = BTreeMap::new();
        params.insert("method", "track.scrobble".to_owned());
        params.insert("artist", artist);
        params.insert("track", title);
        params.insert("timestamp", listened_at.to_string());
        if let Some(album_name) = album {
            params.insert("album", album_name);
        }
        if let Some(secs) = duration_secs {
            params.insert("duration", secs.to_string());
        }
        if let Err(err) = send_lastfm_signed(http, settings, params).await {
            warn!("Last.fm scrobble не отправлен: {err}");
        }
    }
}

/// Получает одноразовый токен авторизации Last.fm и URL подтверждения в браузере.
pub async fn lastfm_request_auth_token(api_key: &str) -> Result<(String, String), String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("Укажите Last.fm API Key".into());
    }
    let http = build_http_client();
    let value: Value = http
        .get(LASTFM_API_URL)
        .query(&[("method", "auth.getToken"), ("api_key", key), ("format", "json")])
        .send()
        .await
        .map_err(|err| format!("Ошибка запроса Last.fm: {err}"))?
        .json()
        .await
        .map_err(|err| format!("Некорректный ответ Last.fm: {err}"))?;
    if let Some(msg) = value.get("message").and_then(Value::as_str) {
        return Err(format!("Last.fm: {msg}"));
    }
    let token = value
        .get("token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or("Last.fm не вернул token авторизации")?
        .to_owned();
    let url = format!("https://www.last.fm/api/auth/?api_key={key}&token={token}");
    Ok((token, url))
}

/// Обменивает подтверждённый в браузере токен Last.fm на постоянный `session_key`.
pub async fn lastfm_exchange_session(
    api_key: &str,
    api_secret: &str,
    token: &str,
) -> Result<(String, String), String> {
    let key = api_key.trim();
    let secret = api_secret.trim();
    let tok = token.trim();
    if key.is_empty() || secret.is_empty() || tok.is_empty() {
        return Err("Заполните API Key, API Secret и сначала запросите токен".into());
    }
    let mut params = BTreeMap::new();
    params.insert("method", "auth.getSession".to_owned());
    params.insert("api_key", key.to_owned());
    params.insert("token", tok.to_owned());
    let sig = lastfm_api_sig(&params, secret);
    params.insert("api_sig", sig);
    params.insert("format", "json".to_owned());

    let http = build_http_client();
    let value: Value = http
        .post(LASTFM_API_URL)
        .form(&params)
        .send()
        .await
        .map_err(|err| format!("Ошибка запроса Last.fm: {err}"))?
        .json()
        .await
        .map_err(|err| format!("Некорректный ответ Last.fm: {err}"))?;
    if let Some(msg) = value.get("message").and_then(Value::as_str) {
        return Err(format!("Last.fm: {msg}"));
    }
    let session = value
        .get("session")
        .ok_or("Last.fm не вернул объект session")?;
    let sk = session
        .get("key")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or("Last.fm не вернул session key")?
        .to_owned();
    let name = session
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("Last.fm")
        .to_owned();
    Ok((sk, name))
}

async fn send_lastfm_signed(
    http: &Client,
    settings: &ScrobblerSettings,
    mut params: BTreeMap<&'static str, String>,
) -> Result<(), String> {
    params.insert("api_key", settings.lastfm_api_key.trim().to_owned());
    params.insert("sk", settings.lastfm_session_key.trim().to_owned());
    let sig = lastfm_api_sig(&params, settings.lastfm_api_secret.trim());
    params.insert("api_sig", sig);
    params.insert("format", "json".to_owned());

    let value: Value = http
        .post(LASTFM_API_URL)
        .form(&params)
        .send()
        .await
        .map_err(|err| err.to_string())?
        .json()
        .await
        .map_err(|err| err.to_string())?;
    if let Some(msg) = value.get("message").and_then(Value::as_str) {
        return Err(msg.to_owned());
    }
    Ok(())
}

fn lastfm_api_sig(params: &BTreeMap<&'static str, String>, secret: &str) -> String {
    let mut raw = String::new();
    for (k, v) in params {
        raw.push_str(k);
        raw.push_str(v);
    }
    raw.push_str(secret);
    md5_hex(raw.as_bytes())
}

/// Чистая реализация RFC 1321 MD5 (требуется исключительно для подписи API Last.fm).
fn md5_hex(input: &[u8]) -> String {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
        0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
        0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
        0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
        0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
        0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
        0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ];

    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    let mut a0: u32 = 0x67452301;
    let mut b0: u32 = 0xefcdab89;
    let mut c0: u32 = 0x98badcfe;
    let mut d0: u32 = 0x10325476;

    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for (i, w) in m.iter_mut().enumerate() {
            let off = i * 4;
            *w = u32::from_le_bytes([chunk[off], chunk[off + 1], chunk[off + 2], chunk[off + 3]]);
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let temp = d;
            d = c;
            c = b;
            let sum = a.wrapping_add(f).wrapping_add(K[i]).wrapping_add(m[g]);
            b = b.wrapping_add(sum.rotate_left(S[i]));
            a = temp;
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut out = String::with_capacity(32);
    for word in [a0, b0, c0, d0] {
        for byte in word.to_le_bytes() {
            use std::fmt::Write as _;
            let _ = write!(&mut out, "{byte:02x}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn md5_matches_rfc1321_vectors() {
        assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            md5_hex(b"message digest"),
            "f96b697d7cb7938d525a2f31aaf161d0"
        );
    }
}
