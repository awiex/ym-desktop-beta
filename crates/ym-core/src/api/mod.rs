pub mod landing;
pub mod models;
pub mod pins;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use aes::Aes128;
use aes::cipher::{BlockCipherEncrypt, KeyInit as AesKeyInit};
use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD};
use chrono::{DateTime, Datelike, NaiveDate, Utc};
use hmac::{Hmac, Mac};
use reqwest::header::{ACCEPT_LANGUAGE, AUTHORIZATION, HeaderMap, HeaderValue};
use reqwest::{Client, Method, RequestBuilder, StatusCode};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::config::{
    ANDROID_CLIENT_HEADER, API_BASE_URL, API_USER_AGENT, AudioQuality, DESKTOP_CLIENT_HEADER,
    FILE_INFO_SECRET_KEY, LEGACY_SIGN_SALT,
};
use crate::error::ApiError;
use crate::player::{FlacBuffer, flac::FlacDownload};
use models::{
    AccountAbout, Album, AlbumWithTracks, ArtistTracksResponse, CollectionSyncRequest,
    CollectionSyncResponse, CollectionSyncScope, DownloadInfo, LegacyDownloadInfoEntry,
    LikedAlbums, LyricsResponse, MixedSearchResponse, Playlist, PlaylistTrackItem,
    RevisionResponse, RotorTracksResponse, SearchArtist, SearchResults, StreamInfo,
    SupplementResponse, Track,
};

type HmacSha256 = Hmac<Sha256>;

pub(crate) const LYRICS_PLUS_REQUIRED_ERR: &str =
    "для просмотра текста песни нужна подписка Яндекс Плюс";

/// Асинхронный клиент неофициального API Яндекс Музыки.
/// Использует `native-tls` (Windows/iOS) или `rustls` (Android), отдельные пулы для API и аудиопотоков
/// с keep-alive и безопасный парсинг через `serde_json::Value`.
#[derive(Clone)]
pub struct YandexMusicClient {
    http: Client,
    audio_http: Client,
    base_url: String,
    token: String,
    device_header: String,
}

impl YandexMusicClient {
    /// Создаёт клиент с указанным OAuth-токеном.
    pub fn new(token: impl Into<String>) -> Result<Self, ApiError> {
        let token = token.into();
        let device_header = build_device_header();

        let mut default_headers = HeaderMap::new();
        default_headers.insert(
            "X-Yandex-Music-Client",
            HeaderValue::from_static(ANDROID_CLIENT_HEADER),
        );
        default_headers.insert(
            "X-Yandex-Music-Device",
            HeaderValue::from_str(&device_header)?,
        );
        default_headers.insert(ACCEPT_LANGUAGE, HeaderValue::from_static("ru"));

        let builder = Client::builder();
        #[cfg(target_os = "android")]
        let builder = configure_android_tls(builder);
        let http = builder
            .user_agent(API_USER_AGENT)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(15))
            .tcp_keepalive(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(90))
            .pool_max_idle_per_host(6)
            .default_headers(default_headers)
            .build()?;

        // Выделенный клиент для аудиопотоков: без общего 15с таймаута (только read_timeout на чанк),
        // чтобы крупные FLAC-файлы и временные просадки сети не обрывали загрузку.
        let audio_builder = Client::builder();
        #[cfg(target_os = "android")]
        let audio_builder = configure_android_tls(audio_builder);
        let audio_http = audio_builder
            .user_agent(API_USER_AGENT)
            .connect_timeout(Duration::from_secs(12))
            .read_timeout(Duration::from_secs(20))
            .tcp_keepalive(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(90))
            .pool_max_idle_per_host(4)
            .build()?;

        Ok(Self {
            http,
            audio_http,
            base_url: API_BASE_URL.to_owned(),
            token,
            device_header,
        })
    }

    /// Проверяет OAuth-токен и возвращает сведения об аккаунте (`uid`, подписка и т.д.).
    pub async fn verify_token(&self) -> Result<AccountAbout, ApiError> {
        let status = self
            .send_raw_value(self.authed_request(Method::GET, "/account/status"))
            .await?;
        profile_from_status(&status)
    }

    pub(crate) async fn account_details(&self) -> Result<AccountAbout, ApiError> {
        let mut profile = self
            .send_raw_value(self.authed_request(Method::GET, "/account/about"))
            .await?;
        if let Some(fields) = profile.as_object_mut() {
            let phone = fields.remove("phone");
            let masked_phone = fields.remove("maskedPhone");
            let phone_mask = fields.remove("phoneMask");
            let mask = [masked_phone, phone_mask, phone]
                .iter()
                .filter_map(|value| value.as_ref()?.as_str())
                .find_map(mask_profile_phone);
            if let Some(mask) = mask {
                fields.insert("maskedPhone".to_owned(), Value::String(mask));
            }
        }
        serde_json::from_value(profile).map_err(|error| ApiError::Json(error.to_string()))
    }

    #[cfg(test)]
    pub(crate) fn with_test_endpoint(base_url: String) -> Self {
        let mut client = Self::new("test-token").unwrap();
        client.base_url = base_url;
        client.http = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap();
        client.audio_http = client.http.clone();
        client
    }

    /// Возвращает список лайкнутых треков («Мне нравится») с полными метаданными.
    pub async fn get_liked_tracks(&self) -> Result<Vec<Track>, ApiError> {
        let body = CollectionSyncRequest {
            liked_tracks: CollectionSyncScope {
                all_values_required: true,
            },
        };

        let sync: CollectionSyncResponse = self
            .send_json(
                self.authed_request(Method::POST, "/collection/sync")
                    .header("X-Yandex-Music-Client", DESKTOP_CLIENT_HEADER)
                    .json(&body),
            )
            .await?;

        let track_ids: Vec<String> = sync
            .values
            .liked_tracks
            .and_then(|block| block.values)
            .map(|vals| vals.liked.into_iter().map(|entry| entry.track_id).collect())
            .unwrap_or_default();

        if track_ids.is_empty() {
            return Ok(Vec::new());
        }

        self.get_tracks_meta(&track_ids).await
    }

    /// Загружает метаданные треков батчами по 100 штук через `POST /tracks`.
    pub async fn get_tracks_meta(&self, track_ids: &[String]) -> Result<Vec<Track>, ApiError> {
        let mut tracks = Vec::with_capacity(track_ids.len());

        for chunk in track_ids.chunks(100) {
            let form_params: Vec<(&str, &str)> = chunk
                .iter()
                .map(|id| ("trackIds", id.as_str()))
                .chain(std::iter::once(("removeDuplicates", "false")))
                .collect();

            let mut batch: Vec<Track> = self
                .send_json(
                    self.authed_request(Method::POST, "/tracks")
                        .form(&form_params),
                )
                .await?;
            tracks.append(&mut batch);
        }

        Ok(tracks)
    }

    /// Возвращает плейлисты, созданные пользователем.
    pub async fn get_created_playlists(&self, uid: u64) -> Result<Vec<Playlist>, ApiError> {
        let path = format!("/users/{uid}/playlists/list");
        let value = self
            .send_raw_value(self.authed_request(Method::GET, &path))
            .await?;
        let normalized: Vec<_> = liked_entries_array(&value, "playlists")
            .iter()
            .map(|entry| with_pin_flag(entry, None))
            .collect();
        let mut playlists: Vec<Playlist> = serde_json::from_value(Value::Array(normalized))
            .map_err(|error| ApiError::Json(error.to_string()))?;
        for playlist in &mut playlists {
            playlist.set_owner_uid(uid);
        }
        Ok(playlists)
    }

    /// Возвращает чужие плейлисты, лайкнутые пользователем.
    pub async fn get_liked_playlists(&self, uid: u64) -> Result<Vec<Playlist>, ApiError> {
        let path = format!("/users/{uid}/likes/playlists");
        let value = self
            .send_raw_value(self.authed_request(Method::GET, &path))
            .await?;
        liked_entries_array(&value, "playlists")
            .iter()
            .map(|entry| {
                let mut playlist: Playlist = serde_json::from_value(with_pin_flag(
                    entry.get("playlist").unwrap_or(entry),
                    pin_flag(entry),
                ))
                .map_err(|error| ApiError::Json(error.to_string()))?;
                playlist.set_owner_uid(0);
                Ok(playlist)
            })
            .collect()
    }

    /// Возвращает исполнителей из раздела «Любимые исполнители» (`/users/{uid}/likes/artists` с гидрацией и `/collection/sync` fallback).
    pub async fn get_liked_artists(&self, uid: u64) -> Result<Vec<SearchArtist>, ApiError> {
        let path = format!("/users/{uid}/likes/artists");
        let attempts = [
            self.authed_request(Method::GET, &path)
                .query(&[("rich", "true")]),
            self.authed_request(Method::GET, &path),
            self.landing_request(Method::GET, &path)
                .query(&[("with-timestamps", "true")]),
        ];

        let mut slots = Vec::new();
        let mut missing_ids = Vec::new();
        let mut last_err: Option<ApiError> = None;

        for (idx, req) in attempts.into_iter().enumerate() {
            match self.send_raw_value(req).await {
                Ok(value) => {
                    let (parsed_slots, parsed_missing) = parse_liked_artist_slots(&value);
                    if !parsed_slots.is_empty() {
                        slots = parsed_slots;
                        missing_ids = parsed_missing;
                        last_err = None;
                        break;
                    }
                    let keys = value
                        .as_object()
                        .map(|m| m.keys().cloned().collect::<Vec<_>>().join(","))
                        .unwrap_or_else(|| {
                            if value.is_array() {
                                "array(0)".to_owned()
                            } else {
                                "non-object".to_owned()
                            }
                        });
                    debug!("likes/artists[{idx}] вернул 0 записей (структура: {keys})");
                    last_err = None;
                }
                Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                Err(err) => {
                    debug!("likes/artists[{idx}] завершился ошибкой: {err}");
                    if last_err.is_none() {
                        last_err = Some(err);
                    }
                }
            }
        }

        if slots.is_empty() {
            match self.get_liked_artist_ids_via_sync().await {
                Ok(sync_ids) if !sync_ids.is_empty() => {
                    info!("collection/sync (likedArtists) вернул {} ID", sync_ids.len());
                    for id in sync_ids {
                        missing_ids.push(id.clone());
                        slots.push(LikedArtistSlot::MissingId(id));
                    }
                }
                Ok(_) => {
                    info!("collection/sync (likedArtists) вернул 0 ID");
                }
                Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                Err(sync_err) => {
                    warn!("collection/sync (likedArtists) завершился ошибкой: {sync_err}");
                    if let Some(err) = last_err {
                        return Err(err);
                    }
                }
            }
        }

        let mut hydrated_by_id: HashMap<String, SearchArtist> = HashMap::new();
        if !missing_ids.is_empty() {
            match self.get_artists_meta(&missing_ids).await {
                Ok(artists) => {
                    for artist in artists {
                        if !artist.id.is_empty() && !artist.name.trim().is_empty() {
                            hydrated_by_id.insert(artist.id.clone(), artist);
                        }
                    }
                }
                Err(err) => {
                    warn!("не удалось батчем загрузить метаданные артистов (/artists): {err}");
                }
            }

            let still_missing: Vec<String> = missing_ids
                .into_iter()
                .filter(|id| !hydrated_by_id.contains_key(id))
                .collect();
            if !still_missing.is_empty() {
                for chunk in still_missing.chunks(6) {
                    let mut set = tokio::task::JoinSet::new();
                    for id in chunk {
                        let client = self.clone();
                        let id = id.clone();
                        set.spawn(async move {
                            let res = client.get_artist_brief_info(&id).await;
                            (id, res)
                        });
                    }
                    while let Some(joined) = set.join_next().await {
                        if let Ok((id, Ok(brief))) = joined
                            && !brief.artist.name.trim().is_empty()
                        {
                            hydrated_by_id.insert(id, brief.artist);
                        }
                    }
                }
            }
        }

        let slots_count = slots.len();
        let mut seen = HashSet::new();
        let mut out = Vec::with_capacity(slots_count);
        for slot in slots {
            let artist = match slot {
                LikedArtistSlot::Ready(artist) => Some(artist),
                LikedArtistSlot::MissingId(id) => hydrated_by_id.get(&id).cloned(),
            };
            if let Some(artist) = artist
                && !artist.id.is_empty()
                && !artist.name.trim().is_empty()
                && seen.insert(artist.id.clone())
            {
                out.push(artist);
            }
        }
        if out.is_empty() {
            out = self.get_history_top_artists(uid).await?;
        }
        info!("get_liked_artists: slots={}, result={}", slots_count, out.len());
        Ok(out)
    }

    async fn get_history_top_artists(&self, uid: u64) -> Result<Vec<SearchArtist>, ApiError> {
        let mut scores: HashMap<String, (u64, SearchArtist)> = HashMap::new();
        let history_path = "/music-history";
        let user_history_path = format!("/users/{uid}/music-history");
        let history_attempts = [
            self.landing_request(Method::GET, history_path)
                .query(&[("fullModelsCount", "50")]),
            self.authed_request(Method::GET, history_path)
                .query(&[("fullModelsCount", "50")]),
            self.landing_request(Method::GET, &user_history_path)
                .query(&[("fullModelsCount", "50")]),
        ];

        for req in history_attempts {
            match self.send_raw_value(req).await {
                Ok(val) => {
                    collect_history_artist_weights(&val, &mut scores);
                    if !scores.is_empty() {
                        break;
                    }
                }
                Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                Err(err) => {
                    debug!("music-history fallback error: {err}");
                }
            }
        }

        if scores.len() < 5
            && let Ok(liked_tracks) = self.get_liked_tracks().await
        {
            for track in &liked_tracks {
                let weight = track.duration_ms.unwrap_or(180_000).clamp(30_000, 600_000);
                for a in &track.artists {
                    if a.id.is_empty() || a.name.trim().is_empty() {
                        continue;
                    }
                    let candidate = SearchArtist {
                        id: a.id.clone(),
                        name: a.name.clone(),
                        cover: a.cover.clone(),
                        covers: a.covers.clone(),
                        og_image: a.og_image.clone(),
                        is_liked: Some(false),
                    };
                    record_artist_weight(&mut scores, candidate, weight);
                }
            }
        }

        if scores.is_empty()
            && let Ok(landing_val) = self
                .send_raw_value(
                    self.landing_request(Method::GET, "/landing3")
                        .query(&[("blocks", "artists")]),
                )
                .await
        {
            collect_landing_artists(&landing_val, &mut scores);
        }

        if scores.is_empty() {
            return Ok(Vec::new());
        }

        let mut ranked: Vec<(u64, SearchArtist)> = scores.into_values().collect();
        ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
        ranked.truncate(24);

        let missing_covers: Vec<String> = ranked
            .iter()
            .filter(|(_, a)| a.cover.is_none() && a.covers.is_empty() && a.og_image.is_none())
            .map(|(_, a)| a.id.clone())
            .collect();

        if !missing_covers.is_empty()
            && let Ok(hydrated) = self.get_artists_meta(&missing_covers).await
        {
            let by_id: HashMap<String, SearchArtist> = hydrated
                .into_iter()
                .filter(|a| !a.id.is_empty())
                .map(|a| (a.id.clone(), a))
                .collect();
            for (_, artist) in &mut ranked {
                if let Some(full) = by_id.get(&artist.id) {
                    if artist.cover.is_none() {
                        artist.cover = full.cover.clone();
                    }
                    if artist.covers.is_empty() {
                        artist.covers = full.covers.clone();
                    }
                    if artist.og_image.is_none() {
                        artist.og_image = full.og_image.clone();
                    }
                }
            }
        }

        let out = ranked
            .into_iter()
            .map(|(_, mut artist)| {
                artist.is_liked = Some(false);
                artist
            })
            .collect();
        Ok(out)
    }

    async fn get_liked_artist_ids_via_sync(&self) -> Result<Vec<String>, ApiError> {
        let sync_body = json!({
            "likedArtists": {
                "allValuesRequired": true
            }
        });
        let primary = self
            .send_raw_value(
                self.authed_request(Method::POST, "/collection/sync")
                    .header("X-Yandex-Music-Client", DESKTOP_CLIENT_HEADER)
                    .json(&sync_body),
            )
            .await;

        let value = match primary {
            Ok(val) => {
                let ids = extract_sync_liked_artist_ids(&val);
                if !ids.is_empty() {
                    return Ok(ids);
                }
                val
            }
            Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
            Err(err) => {
                let fallback = self
                    .send_raw_value(
                        self.landing_request(Method::POST, "/collection/sync")
                            .json(&sync_body),
                    )
                    .await;
                match fallback {
                    Ok(val) => val,
                    Err(_) => return Err(err),
                }
            }
        };

        let mut ids = extract_sync_liked_artist_ids(&value);
        if ids.is_empty()
            && self.base_url == API_BASE_URL
            && let Ok(net_val) = self
                .send_raw_value(
                    self.landing_request(Method::POST, "/collection/sync")
                        .json(&sync_body),
                )
                .await
        {
            ids = extract_sync_liked_artist_ids(&net_val);
        }

        if ids.is_empty() {
            let keys = value
                .pointer("/values/likedArtists")
                .and_then(Value::as_object)
                .map(|m| m.keys().cloned().collect::<Vec<_>>().join(","))
                .unwrap_or_else(|| "none".to_owned());
            info!("collection/sync likedArtists keys: {keys}");
        }
        Ok(ids)
    }

    /// Загружает метаданные исполнителей батчами через `POST /artists`.
    pub async fn get_artists_meta(&self, artist_ids: &[String]) -> Result<Vec<SearchArtist>, ApiError> {
        let mut artists = Vec::with_capacity(artist_ids.len());
        for chunk in artist_ids.chunks(50) {
            let form_params: Vec<(&str, &str)> =
                chunk.iter().map(|id| ("artistIds", id.as_str())).collect();
            let batch_val = match self
                .send_raw_value(
                    self.authed_request(Method::POST, "/artists")
                        .form(&form_params),
                )
                .await
            {
                Ok(val) => Ok(val),
                Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                Err(err) => {
                    let joined = chunk.join(",");
                    self.send_raw_value(
                        self.authed_request(Method::POST, "/artists")
                            .form(&[("artist-ids", joined.as_str())]),
                    )
                    .await
                    .map_err(|_| err)
                }
            }?;
            let entries = liked_entries_array(&batch_val, "artists");
            let mut parsed_chunk = Vec::new();
            for entry in entries {
                if let Some(artist) = parse_search_artist_entry(entry, None) {
                    parsed_chunk.push(artist);
                }
            }
            if parsed_chunk.is_empty() && !chunk.is_empty() {
                let joined = chunk.join(",");
                if let Ok(fallback_val) = self
                    .send_raw_value(
                        self.authed_request(Method::POST, "/artists")
                            .form(&[("artist-ids", joined.as_str())]),
                    )
                    .await
                {
                    for entry in liked_entries_array(&fallback_val, "artists") {
                        if let Some(artist) = parse_search_artist_entry(entry, None) {
                            parsed_chunk.push(artist);
                        }
                    }
                }
            }
            artists.append(&mut parsed_chunk);
        }
        Ok(artists)
    }

    /// Загружает метаданные альбомов батчами через `POST /albums`.
    pub async fn get_albums_meta(&self, album_ids: &[String]) -> Result<Vec<Album>, ApiError> {
        let mut albums = Vec::with_capacity(album_ids.len());
        for chunk in album_ids.chunks(50) {
            let form_params: Vec<(&str, &str)> =
                chunk.iter().map(|id| ("albumIds", id.as_str())).collect();
            let mut batch: Vec<Album> = self
                .send_json(
                    self.authed_request(Method::POST, "/albums")
                        .form(&form_params),
                )
                .await?;
            albums.append(&mut batch);
        }
        Ok(albums)
    }

    /// Возвращает лайкнутые альбомы (`/users/{uid}/likes/albums`) и будущие релизы (пресейвы).
    pub async fn get_liked_albums(&self, uid: u64) -> Result<LikedAlbums, ApiError> {
        let likes_path = format!("/users/{uid}/likes/albums");
        let presaves_path = format!("/users/{uid}/presaves");
        let (likes_res, presaves_res) = tokio::join!(
            self.send_raw_value(
                self.authed_request(Method::GET, &likes_path)
                    .query(&[("rich", "true")]),
            ),
            self.send_raw_value(self.authed_request(Method::GET, &presaves_path)),
        );
        let likes_val = likes_res?;
        let missing_flags: std::collections::HashMap<_, _> =
            liked_entries_array(&likes_val, "albums")
                .iter()
                .filter_map(|entry| {
                    let album = entry.get("album").unwrap_or(entry);
                    let id = album.get("id").or_else(|| entry.get("albumId"))?;
                    Some((
                        extract_json_id(id)?,
                        pin_flag(album).or_else(|| pin_flag(entry))?,
                    ))
                })
                .collect();
        let (mut parsed_albums, missing_ids) = parse_liked_albums_value(likes_val);
        if !missing_ids.is_empty() {
            let mut hydrated = self.get_albums_meta(&missing_ids).await?;
            for album in &mut hydrated {
                album.is_pinned = missing_flags.get(&album.id).copied().or(album.is_pinned);
            }
            parsed_albums.extend(hydrated);
        }
        let (presave_upcoming, presave_released) = presaves_res
            .ok()
            .map(parse_presaves_value)
            .unwrap_or_default();

        Ok(classify_liked_albums(
            parsed_albums,
            presave_upcoming,
            presave_released,
            Utc::now(),
        ))
    }

    /// Загружает конкретный плейлист вместе со списком треков (`kind = 3` — «Мне нравится»).
    pub async fn get_playlist(&self, uid: u64, kind: u64) -> Result<Playlist, ApiError> {
        let path = format!("/users/{uid}/playlists/{kind}");
        self.send_json(
            self.authed_request(Method::GET, &path)
                .query(&[("richTracks", "true")]),
        )
        .await
    }

    pub async fn create_playlist(
        &self,
        uid: u64,
        title: &str,
        public: bool,
    ) -> Result<Playlist, ApiError> {
        let path = format!("/users/{uid}/playlists/create");
        let visibility = if public { "public" } else { "private" };
        let mut playlist: Playlist = self
            .send_json(
                self.authed_request(Method::POST, &path)
                    .form(&[("title", title), ("visibility", visibility)]),
            )
            .await?;
        playlist.set_owner_uid(uid);
        Ok(playlist)
    }

    pub async fn rename_playlist(
        &self,
        uid: u64,
        kind: u64,
        title: &str,
    ) -> Result<Playlist, ApiError> {
        let path = format!("/users/{uid}/playlists/{kind}/name");
        let mut playlist: Playlist = self
            .send_json(
                self.authed_request(Method::POST, &path)
                    .form(&[("value", title)]),
            )
            .await?;
        playlist.set_owner_uid(uid);
        Ok(playlist)
    }

    pub async fn delete_playlist(&self, uid: u64, kind: u64) -> Result<(), ApiError> {
        let path = format!("/users/{uid}/playlists/{kind}/delete");
        let result: String = self
            .send_json(self.authed_request(Method::POST, &path))
            .await?;
        if result == "ok" {
            Ok(())
        } else {
            Err(ApiError::ServerMessage(
                "Не удалось удалить плейлист".into(),
            ))
        }
    }

fn playlist_track_ref_from_entry(entry: &PlaylistTrackItem) -> Value {
    let id = if entry.id.is_empty() {
        entry.track.as_ref().map_or("", |track| track.id.as_str())
    } else {
        &entry.id
    };
    let album_id = entry.album_id.map(|id| id.to_string()).or_else(|| {
        entry
            .track
            .as_ref()?
            .albums
            .first()
            .map(|album| album.id.clone())
    });
    playlist_track_ref(id, album_id.as_deref())
}

    pub async fn remove_playlist_track(
        &self,
        uid: u64,
        kind: u64,
        revision: u64,
        index: usize,
        entry: &PlaylistTrackItem,
    ) -> Result<u64, ApiError> {
        self.change_playlist(
            uid,
            kind,
            revision,
            json!([{
                "op": "delete", "from": index, "to": index + 1,
                "tracks": [Self::playlist_track_ref_from_entry(entry)]
            }]),
        )
        .await
    }

    /// Перемещает трек в плейлисте с позиции `from` на позицию `to`.
    pub async fn move_playlist_track(
        &self,
        uid: u64,
        kind: u64,
        revision: u64,
        from: usize,
        to: usize,
        entry: &PlaylistTrackItem,
    ) -> Result<u64, ApiError> {
        if from == to {
            return Ok(revision);
        }
        let track_ref = Self::playlist_track_ref_from_entry(entry);
        self.change_playlist(
            uid,
            kind,
            revision,
            json!([
                {
                    "op": "delete",
                    "from": from,
                    "to": from + 1,
                    "tracks": [track_ref.clone()]
                },
                {
                    "op": "insert",
                    "at": to,
                    "tracks": [track_ref]
                }
            ]),
        )
        .await
    }

    /// Восстанавливает ID альбома для треков из выдачи с неполными метаданными.
    pub(crate) async fn resolve_playlist_track(
        &self,
        id: &str,
        album_id: Option<String>,
    ) -> Result<(String, Option<String>), ApiError> {
        let (track_id, embedded_album_id) = id.trim().split_once(':').unwrap_or((id.trim(), ""));
        if track_id.is_empty() {
            return Err(ApiError::ServerMessage("Отсутствует ID трека".to_owned()));
        }
        let album_id = (!embedded_album_id.is_empty())
            .then(|| embedded_album_id.to_owned())
            .or_else(|| album_id.filter(|id| !id.is_empty()));
        let track_id = track_id.to_owned();
        if album_id.is_some() {
            return Ok((track_id, album_id));
        }

        let album_id = self
            .get_tracks_meta(std::slice::from_ref(&track_id))
            .await?
            .into_iter()
            .find(|track| track.id.split(':').next() == Some(track_id.as_str()))
            .and_then(|track| track.albums.into_iter().find(|album| !album.id.is_empty()))
            .map(|album| album.id);
        Ok((track_id, album_id))
    }

    /// Добавляет трек в пользовательский плейлист (`change-relative`).
    pub async fn add_track_to_playlist(
        &self,
        uid: u64,
        kind: u64,
        revision: u64,
        track_id: &str,
        album_id: Option<&str>,
    ) -> Result<u64, ApiError> {
        self.change_playlist(
            uid,
            kind,
            revision,
            json!([{
                "op": "insert",
                "at": 0,
                "tracks": [playlist_track_ref(track_id, album_id)]
            }]),
        )
        .await
    }

    /// Пакетно добавляет треки в плейлист с сохранением порядка очереди.
    pub async fn add_tracks_to_playlist(
        &self,
        uid: u64,
        kind: u64,
        mut revision: u64,
        tracks: &[(String, Option<String>)],
    ) -> Result<u64, ApiError> {
        let mut offset = 0usize;
        for chunk in tracks.chunks(100) {
            let refs: Vec<Value> = chunk
                .iter()
                .map(|(id, album_id)| playlist_track_ref(id, album_id.as_deref()))
                .collect();
            revision = self
                .change_playlist(
                    uid,
                    kind,
                    revision,
                    json!([{
                        "op": "insert",
                        "at": offset,
                        "tracks": refs
                    }]),
                )
                .await?;
            offset += chunk.len();
        }
        Ok(revision)
    }

    /// Пакетно удаляет выбранные позиции из плейлиста (индексы обрабатываются с конца).
    pub async fn remove_playlist_tracks_batch(
        &self,
        uid: u64,
        kind: u64,
        mut revision: u64,
        deletions: &[(usize, PlaylistTrackItem)],
    ) -> Result<u64, ApiError> {
        let mut sorted: Vec<&(usize, PlaylistTrackItem)> = deletions.iter().collect();
        sorted.sort_by(|a, b| b.0.cmp(&a.0));
        for chunk in sorted.chunks(50) {
            let ops: Vec<Value> = chunk
                .iter()
                .map(|(index, entry)| {
                    json!({
                        "op": "delete",
                        "from": *index,
                        "to": *index + 1,
                        "tracks": [Self::playlist_track_ref_from_entry(entry)]
                    })
                })
                .collect();
            revision = self.change_playlist(uid, kind, revision, Value::Array(ops)).await?;
        }
        Ok(revision)
    }

    async fn change_playlist(
        &self,
        uid: u64,
        kind: u64,
        revision: u64,
        diff: Value,
    ) -> Result<u64, ApiError> {
        let path = format!("/users/{uid}/playlists/{kind}/change-relative");
        let diff_json = diff.to_string();
        let rev_str = revision.to_string();
        let kind_str = kind.to_string();

        let resp: Playlist = self
            .send_json(self.authed_request(Method::POST, &path).form(&[
                ("diff", diff_json.as_str()),
                ("revision", rev_str.as_str()),
                ("kind", kind_str.as_str()),
            ]))
            .await?;

        Ok(resp.revision.unwrap_or(revision.saturating_add(1)))
    }

    /// Поиск по трекам, альбомам и исполнителям (сырой ответ).
    pub async fn search_mixed(
        &self,
        query: &str,
        page: u32,
    ) -> Result<MixedSearchResponse, ApiError> {
        let page_str = page.to_string();
        self.send_json(
            self.authed_request(Method::GET, "/search/instant/mixed")
                .query(&[
                    ("text", query),
                    ("type", "track,album,artist,playlist"),
                    ("page", page_str.as_str()),
                    ("pageSize", "20"),
                ]),
        )
        .await
    }

    /// Типизированный поиск по трекам, альбомам, исполнителям и плейлистам.
    pub async fn search_all(&self, query: &str, page: u32) -> Result<SearchResults, ApiError> {
        let raw = self.search_mixed(query, page).await?;
        let mut out = SearchResults {
            has_more: !raw.results.is_empty() && !raw.last_page.unwrap_or(raw.results.len() < 20),
            ..SearchResults::default()
        };
        for item in raw.results {
            match item.item_type.as_str() {
                "track" | "ugc_track" => {
                    if let Some(track) = item.track {
                        out.tracks.push(track);
                    }
                }
                "album" => {
                    if let Some(album) = item.album {
                        out.albums.push(album);
                    }
                }
                "artist" => {
                    if let Some(artist) = item.artist {
                        out.artists.push(artist);
                    }
                }
                "playlist" => {
                    if let Some(mut playlist) = item.playlist {
                        playlist.set_owner_uid(0);
                        out.playlists.push(playlist);
                    }
                }
                _ => {}
            }
        }
        Ok(out)
    }

    /// Загружает треки альбома (`GET /albums/{albumId}/with-tracks`).
    pub async fn get_album_with_tracks(&self, album_id: &str) -> Result<AlbumWithTracks, ApiError> {
        let path = format!("/albums/{album_id}/with-tracks");
        self.send_json(
            self.authed_request(Method::GET, &path)
                .query(&[("richTracks", "true")]),
        )
        .await
    }

    /// Загружает популярные треки исполнителя (`GET /artists/{artistId}/tracks`).
    pub async fn get_artist_tracks(
        &self,
        artist_id: &str,
        page: u32,
    ) -> Result<ArtistTracksResponse, ApiError> {
        let path = format!("/artists/{artist_id}/tracks");
        let page_str = page.to_string();
        self.send_json(
            self.authed_request(Method::GET, &path)
                .query(&[("page", page_str.as_str()), ("page-size", "50")]),
        )
        .await
    }

    /// Загружает похожие треки (`GET /tracks/{trackId}/similar`).
    pub async fn get_similar_tracks(&self, track_id: &str) -> Result<Vec<Track>, ApiError> {
        let path = format!("/tracks/{track_id}/similar");
        let value = self
            .send_raw_value(self.authed_request(Method::GET, &path))
            .await?;
        Ok(parse_similar_tracks_value(value))
    }

    /// Загружает карточку и статистику исполнителя (`GET /artists/{artistId}/brief-info`).
    pub async fn get_artist_brief_info(
        &self,
        artist_id: &str,
    ) -> Result<models::ArtistBriefInfo, ApiError> {
        let path = format!("/artists/{artist_id}/brief-info");
        let value = self
            .send_raw_value(self.authed_request(Method::GET, &path))
            .await?;
        parse_artist_brief_value(value)
    }

    /// Ставит или снимает лайк исполнителю.
    pub async fn set_artist_liked(
        &self,
        uid: u64,
        artist_id: &str,
        liked: bool,
    ) -> Result<bool, ApiError> {
        let action = if liked { "add" } else { "remove" };
        let path = format!("/users/{uid}/likes/artists/{action}");
        let result = self
            .send_raw_value(
                self.authed_request(Method::POST, &path)
                    .form(&[("artist-id", artist_id)]),
            )
            .await;
        match result {
            Ok(val) => Ok(val.as_str() == Some("ok")
                || val.as_bool() == Some(true)
                || val.get("revision").is_some()
                || val.is_object()),
            Err(ApiError::UnexpectedStatus {
                status: 400 | 404, ..
            }) if liked => {
                let multi_path = format!("/users/{uid}/likes/artists/add-multiple");
                let val = self
                    .send_raw_value(
                        self.authed_request(Method::POST, &multi_path)
                            .form(&[("artist-ids", artist_id)]),
                    )
                    .await?;
                Ok(val.as_str() == Some("ok")
                    || val.as_bool() == Some(true)
                    || val.get("revision").is_some()
                    || val.is_object())
            }
            Err(err) => Err(err),
        }
    }

    /// Добавляет трек в «Мне нравится».
    pub async fn like_track(&self, uid: u64, track_id: &str) -> Result<bool, ApiError> {
        let path = format!("/users/{uid}/likes/tracks/add-multiple");
        let resp: RevisionResponse = self
            .send_json(
                self.authed_request(Method::POST, &path)
                    .form(&[("track-ids", track_id)]),
            )
            .await?;
        Ok(resp.revision.is_some())
    }

    /// Удаляет трек из «Мне нравится».
    pub async fn unlike_track(&self, uid: u64, track_id: &str) -> Result<bool, ApiError> {
        let path = format!("/users/{uid}/likes/tracks/remove");
        let resp: RevisionResponse = self
            .send_json(
                self.authed_request(Method::POST, &path)
                    .form(&[("track-ids", track_id)]),
            )
            .await?;
        Ok(resp.revision.is_some())
    }

    pub async fn dislike_track(&self, uid: u64, track_id: &str) -> Result<bool, ApiError> {
        let path = format!("/users/{uid}/dislikes/tracks/add-multiple");
        let response: RevisionResponse = self
            .send_json(
                self.authed_request(Method::POST, &path)
                    .form(&[("track-ids", track_id)]),
            )
            .await?;
        Ok(response.revision.is_some())
    }

    fn rotor_request(
        &self,
        method: Method,
        scope: &str,
        id: &str,
        action: &str,
    ) -> Result<RequestBuilder, ApiError> {
        let mut url = reqwest::Url::parse(&self.base_url)
            .map_err(|error| ApiError::ServerMessage(error.to_string()))?;
        url.path_segments_mut()
            .map_err(|_| ApiError::ServerMessage("Адрес станции недоступен".into()))?
            .pop_if_empty()
            .extend(["rotor", scope, id, action]);
        Ok(self.authed_url_request(method, url.to_string()))
    }

    pub async fn get_pinned_wave_tracks(
        &self,
        station: &models::WaveStation,
        session: Option<&str>,
        queue: Option<&str>,
        received: &[String],
    ) -> Result<RotorTracksResponse, ApiError> {
        if !pins::valid_wave_seeds(&station.seeds) {
            return Err(ApiError::ServerMessage(
                "Некорректные настройки станции".into(),
            ));
        }
        if let Some(session) = session {
            return self
                .send_json(
                    self.rotor_request(Method::POST, "session", session, "tracks")?
                        .json(&json!({ "queue": received })),
                )
                .await;
        }
        if station.seeds == ["user:onyourwave"] {
            return self.get_wave_tracks(queue).await;
        }
        let id = &station.seeds[0];
        if queue.is_none() {
            let mut payload = json!({ "seeds": station.seeds, "includeTracksInResponse": true });
            if let Some(filters) = &station.filters {
                payload["settings"] = json!(filters);
            }
            let started = self
                .send_raw_value(
                    self.authed_request(Method::POST, "/rotor/session/new")
                        .json(&payload),
                )
                .await;
            match started {
                Ok(value) => {
                    let mut batch: RotorTracksResponse = serde_json::from_value(value.clone())
                        .map_err(|error| ApiError::Json(error.to_string()))?;
                    let session = batch
                        .radio_session_id
                        .take()
                        .or_else(|| value["id"].as_str().map(str::to_owned))
                        .filter(|id| !id.is_empty())
                        .ok_or_else(|| {
                            ApiError::ServerMessage(
                                "Яндекс Музыка не вернула идентификатор станции".into(),
                            )
                        })?;
                    if batch.sequence.is_empty() {
                        batch = self
                            .send_json(
                                self.rotor_request(Method::POST, "session", &session, "tracks")?
                                    .json(&json!({ "queue": [] })),
                            )
                            .await?;
                    }
                    batch.radio_session_id = Some(session);
                    return Ok(batch);
                }
                Err(ApiError::UnexpectedStatus {
                    status: 404 | 405, ..
                }) if station.seeds.len() == 1 => {}
                Err(error) => return Err(error),
            }
        }
        let mut request = self
            .rotor_request(Method::GET, "station", id, "tracks")?
            .query(&[("settings2", "true")]);
        if let Some(queue) = queue {
            request = request.query(&[("queue", queue)]);
        }
        self.send_json(request).await
    }

    /// Загружает пачку треков «Моей волны» (`GET /rotor/station/user:onyourwave/tracks`).
    /// При передаче `queue` (ID последнего трека) сервер выдаёт следующую порцию рекомендаций.
    pub async fn get_wave_tracks(
        &self,
        queue: Option<&str>,
    ) -> Result<RotorTracksResponse, ApiError> {
        let mut req = self
            .authed_request(Method::GET, "/rotor/station/user:onyourwave/tracks")
            .query(&[("settings2", "true")]);
        if let Some(q) = queue.filter(|s| !s.is_empty()) {
            req = req.query(&[("queue", q)]);
        }
        self.send_json(req).await
    }

    /// Применяет фильтры станции «Моя волна».
    pub async fn set_wave_settings(
        &self,
        station_id: &str,
        filters: &models::WaveFilters,
        clear_activity: bool,
    ) -> Result<(), ApiError> {
        let params = wave_settings_params(filters, clear_activity);
        let payload: serde_json::Map<String, Value> = params
            .iter()
            .map(|(key, value)| ((*key).to_owned(), Value::String((*value).to_owned())))
            .collect();

        let resp = self
            .rotor_request(Method::POST, "station", station_id, "settings2")?
            .json(&Value::Object(payload))
            .send()
            .await?;

        if resp.status().is_success() {
            return Ok(());
        }

        let status = resp.status().as_u16();
        if status == 400 || status == 415 {
            let form_resp = self
                .rotor_request(Method::POST, "station", station_id, "settings2")?
                .form(&params)
                .send()
                .await?;
            if form_resp.status().is_success() {
                return Ok(());
            }
            let f_status = form_resp.status().as_u16();
            let body = form_resp.text().await.unwrap_or_default();
            return Err(ApiError::UnexpectedStatus {
                status: f_status,
                body,
            });
        }

        let body = resp.text().await.unwrap_or_default();
        Err(ApiError::UnexpectedStatus { status, body })
    }

    /// Отправляет фидбек «Моей волне» (`POST /rotor/station/user:onyourwave/feedback`),
    /// чтобы поток адаптировался и продолжал выдавать релевантные треки.
    pub async fn send_wave_feedback(
        &self,
        station_id: &str,
        session: Option<&str>,
        event_type: &str,
        batch_id: Option<&str>,
        track_id: Option<&str>,
        total_played_seconds: Option<f64>,
    ) -> Result<(), ApiError> {
        let mut payload = serde_json::Map::new();
        payload.insert("type".to_owned(), Value::String(event_type.to_owned()));
        payload.insert(
            "timestamp".to_owned(),
            Value::String(Utc::now().to_rfc3339()),
        );
        payload.insert(
            "from".to_owned(),
            Value::String("desktop-user-onyourwave".to_owned()),
        );
        if let Some(tid) = track_id {
            let id = if session.is_some() {
                tid.split(':').next().unwrap_or(tid)
            } else {
                tid
            };
            payload.insert("trackId".to_owned(), Value::String(id.to_owned()));
        }
        if let Some(sec) = total_played_seconds {
            payload.insert("totalPlayedSeconds".to_owned(), json!(sec));
        }

        if let Some(session) = session {
            payload.insert("from".to_owned(), Value::String(station_id.to_owned()));
            return self
                .send_raw_value(
                    self.rotor_request(Method::POST, "session", session, "feedback")?
                        .json(&json!({ "event": payload, "batchId": batch_id })),
                )
                .await
                .map(|_| ());
        }
        let mut req = self
            .rotor_request(Method::POST, "station", station_id, "feedback")?
            .json(&Value::Object(payload));
        if let Some(bid) = batch_id.filter(|s| !s.is_empty()) {
            req = req.query(&[("batch-id", bid)]);
        }

        let resp = req.send().await?;
        let status = resp.status();
        let body = resp.text().await?;
        if !status.is_success() {
            return Err(ApiError::UnexpectedStatus {
                status: status.as_u16(),
                body,
            });
        }
        if let Ok(result) = serde_json::from_str::<Value>(&body)
            && let Some(error) = result.get("error").filter(|value| !value.is_null())
        {
            return Err(ApiError::ServerMessage(error.to_string()));
        }
        Ok(())
    }

    /// Получает текст песни (синхронизированный LRC через `/tracks/{id}/lyrics` либо fallback `/supplement`).
    pub async fn get_track_lyrics(&self, track_id: &str) -> Result<String, ApiError> {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| ApiError::Crypto(e.to_string()))?
            .as_secs();
        let msg = format!("{track_id}{ts}");
        let mut mac = HmacSha256::new_from_slice(FILE_INFO_SECRET_KEY.as_bytes())
            .map_err(|e| ApiError::Crypto(e.to_string()))?;
        mac.update(msg.as_bytes());
        let sign = STANDARD.encode(mac.finalize().into_bytes());
        let ts_str = ts.to_string();

        let mut plus_required = false;
        let path = format!("/tracks/{track_id}/lyrics");
        if let Ok(resp) = self
            .send_json::<LyricsResponse>(
                self.authed_request(Method::GET, &path)
                    .header("X-Yandex-Music-Client", DESKTOP_CLIENT_HEADER)
                    .query(&[
                        ("format", "LRC"),
                        ("timeStamp", ts_str.as_str()),
                        ("sign", sign.as_str()),
                    ]),
            )
            .await
            && let Some(url) = resp.download_url
            && let Ok(response) = self
                .http
                .get(&url)
                .send()
                .await
                .and_then(reqwest::Response::error_for_status)
            && let Ok(text) = response.text().await
            && !text.trim().is_empty()
        {
            if crate::lyrics_cache::is_plus_required_lyrics_stub(&text) {
                plus_required = true;
            } else {
                return Ok(text);
            }
        }

        let sup_path = format!("/tracks/{track_id}/supplement");
        let sup: SupplementResponse = match self
            .send_json(self.authed_request(Method::GET, &sup_path))
            .await
        {
            Ok(sup) => sup,
            Err(err) if plus_required && !matches!(err, ApiError::Unauthorized) => {
                return Err(ApiError::ServerMessage(LYRICS_PLUS_REQUIRED_ERR.to_owned()));
            }
            Err(err) => return Err(err),
        };

        if let Some(text) = sup
            .lyrics
            .and_then(|l| l.full_lyrics)
            .filter(|s| !s.trim().is_empty())
        {
            if crate::lyrics_cache::is_plus_required_lyrics_stub(&text) {
                return Err(ApiError::ServerMessage(LYRICS_PLUS_REQUIRED_ERR.to_owned()));
            }
            return Ok(text);
        }

        Err(ApiError::ServerMessage(if plus_required {
            LYRICS_PLUS_REQUIRED_ERR.to_owned()
        } else {
            "текст песни для этого трека отсутствует".to_owned()
        }))
    }

    /// Получает прямую ссылку на аудиопоток трека.
    /// Для Lossless пытается использовать `/get-file-info` (с десктопным заголовком и расшифровкой `encraw`),
    /// при недоступности или 403 автоматически падает в стабильный Android-эндпоинт `/tracks/{id}/download-info`.
    pub async fn get_stream_info(
        &self,
        track_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ApiError> {
        if matches!(quality, AudioQuality::Lossless) {
            match self.try_desktop_get_file_info(track_id, quality).await {
                Ok(stream) => return Ok(stream),
                Err(err) => {
                    debug!("get-file-info lossless не сработал ({err}), пробую /download-info");
                }
            }
        }

        match self.get_legacy_download_info(track_id, quality).await {
            Ok(stream) => Ok(stream),
            Err(legacy_err) => {
                debug!(
                    "legacy download-info не сработал ({legacy_err}), пробую get-file-info fallback"
                );
                let fallback_quality = if quality == AudioQuality::Lossless {
                    AudioQuality::Hq
                } else {
                    quality
                };
                self.try_desktop_get_file_info(track_id, fallback_quality)
                    .await
            }
        }
    }

    pub(crate) async fn get_web_stream_info(&self, track_id: &str) -> Result<StreamInfo, ApiError> {
        let stream = self
            .fetch_file_info_once(track_id, AudioQuality::Lq, &["mp3", "aac"], &["raw"])
            .await?;
        if stream.decrypt_key_hex.is_some()
            || !matches!(stream.quality.as_str(), "lq" | "nq")
            || !matches!(stream.codec.as_str(), "mp3" | "aac")
            || !stream
                .bitrate_kbps
                .is_some_and(|bitrate| (1..=192).contains(&bitrate))
        {
            return Err(ApiError::WebTrackUnavailable);
        }
        Ok(stream)
    }

    async fn try_desktop_get_file_info(
        &self,
        track_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ApiError> {
        const RAW_CODECS: &[&str] = &["flac", "aac", "he-aac", "mp3"];
        const ENCRAW_CODECS: &[&str] = &[
            "flac",
            "aac",
            "he-aac",
            "mp3",
            "flac-mp4",
            "aac-mp4",
            "he-aac-mp4",
        ];

        let mut last_err: Option<ApiError> = None;

        for &q in quality.fallback_chain() {
            let modes: &[(&[&str], &str)] =
                if matches!(q, AudioQuality::SmartPreview | AudioQuality::Preview) {
                    &[(RAW_CODECS, "raw")]
                } else {
                    &[
                        (RAW_CODECS, "raw"),
                        (RAW_CODECS, "encraw"),
                        (ENCRAW_CODECS, "encraw"),
                    ]
                };

            for &(codecs, transport) in modes {
                match self
                    .fetch_file_info_once(track_id, q, codecs, &[transport])
                    .await
                {
                    Ok(info) => return Ok(info),
                    Err(err @ ApiError::UnexpectedStatus { status: 403, .. }) => {
                        last_err = Some(err);
                    }
                    Err(err @ ApiError::ServerMessage(_)) => {
                        last_err = Some(err);
                    }
                    Err(err) => return Err(err),
                }
            }
        }

        Err(last_err.unwrap_or_else(|| ApiError::NoStreamUrls {
            track_id: track_id.to_owned(),
        }))
    }

    async fn fetch_file_info_once(
        &self,
        track_id: &str,
        quality: AudioQuality,
        codecs: &[&str],
        transports: &[&str],
    ) -> Result<StreamInfo, ApiError> {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| ApiError::Crypto(e.to_string()))?
            .as_secs();

        let quality_str = quality.as_api_str();
        let sign = sign_file_info_request(
            ts,
            track_id,
            quality_str,
            codecs,
            transports,
            FILE_INFO_SECRET_KEY,
        )?;

        let codecs_param = codecs.join(",");
        let transports_param = transports.join(",");
        let ts_str = ts.to_string();

        let root_val = self
            .send_raw_value(
                self.authed_request(Method::GET, "/get-file-info")
                    .header("X-Yandex-Music-Client", DESKTOP_CLIENT_HEADER)
                    .query(&[
                        ("ts", ts_str.as_str()),
                        ("trackId", track_id),
                        ("quality", quality_str),
                        ("codecs", codecs_param.as_str()),
                        ("transports", transports_param.as_str()),
                        ("sign", sign.as_str()),
                    ]),
            )
            .await?;

        let target_val = root_val
            .get("downloadInfo")
            .or_else(|| root_val.get("fileInfo"))
            .unwrap_or(&root_val);

        let info: DownloadInfo = serde_json::from_value(target_val.clone())
            .map_err(|e| ApiError::Json(format!("{e}: {target_val}")))?;

        if let Some(err) = info.error {
            return Err(ApiError::ServerMessage(err));
        }

        let decrypt_key_hex = if info.transport.as_deref() == Some("encraw") {
            Some(info.key.ok_or(ApiError::EncryptedStreamUnsupported)?)
        } else {
            None
        };

        let mut urls = info.urls.into_iter();
        let primary_url = urls.next().ok_or_else(|| ApiError::NoStreamUrls {
            track_id: track_id.to_owned(),
        })?;

        Ok(StreamInfo {
            track_id: info.track_id.unwrap_or_else(|| track_id.to_owned()),
            url: primary_url,
            mirror_urls: urls.collect(),
            codec: info.codec.unwrap_or_else(|| "mp3".to_owned()),
            quality: info.quality.unwrap_or_else(|| quality_str.to_owned()),
            bitrate_kbps: info.bitrate,
            decrypt_key_hex,
        })
    }

    /// Классический метод `GET /tracks/{id}/download-info` -> XML -> прямая ссылка MP3/AAC.
    async fn get_legacy_download_info(
        &self,
        track_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ApiError> {
        let path = format!("/tracks/{track_id}/download-info");
        let mut entries: Vec<LegacyDownloadInfoEntry> = self
            .send_json(self.authed_request(Method::GET, &path))
            .await?;

        if entries.is_empty() {
            return Err(ApiError::NoStreamUrls {
                track_id: track_id.to_owned(),
            });
        }

        entries.sort_by_key(|entry| legacy_stream_priority(entry, quality));
        let chosen = entries.pop().ok_or_else(|| ApiError::NoStreamUrls {
            track_id: track_id.to_owned(),
        })?;

        let xml_text = self
            .http
            .get(&chosen.download_info_url)
            .send()
            .await?
            .text()
            .await?;

        let direct_url = build_legacy_stream_url_from_xml(&xml_text, &chosen.codec)?;

        Ok(StreamInfo {
            track_id: track_id.to_owned(),
            url: direct_url,
            mirror_urls: Vec::new(),
            codec: chosen.codec,
            quality: if chosen.bitrate_in_kbps >= 320 {
                "hq".to_owned()
            } else {
                "nq".to_owned()
            },
            bitrate_kbps: Some(chosen.bitrate_in_kbps),
            decrypt_key_hex: None,
        })
    }

    /// Скачивает аудиофайл по ссылке из `StreamInfo` (с fallback на зеркала и расшифровкой `encraw`).
    pub async fn download_audio_stream(&self, stream: &StreamInfo) -> Result<Vec<u8>, ApiError> {
        let mut last_err = None;
        for url in std::iter::once(&stream.url).chain(stream.mirror_urls.iter()) {
            match self.download_audio_bytes(url).await {
                Ok(mut bytes) => {
                    if let Some(ref key_hex) = stream.decrypt_key_hex {
                        decrypt_encraw_aes_ctr(&mut bytes, key_hex)?;
                    }
                    return Ok(bytes);
                }
                Err(err) => {
                    last_err = Some(err);
                }
            }
        }
        Err(last_err.unwrap_or_else(|| ApiError::NoStreamUrls {
            track_id: stream.track_id.clone(),
        }))
    }

    /// Скачивает аудиофайл по прямой ссылке потока в память с автоматическим retry по `Range`.
    pub async fn download_audio_bytes(&self, stream_url: &str) -> Result<Vec<u8>, ApiError> {
        const MAX_RETRIES: u32 = 3;
        const MAX_INITIAL_CAP: usize = 16 * 1024 * 1024;
        let mut bytes: Vec<u8> = Vec::new();
        let mut expected_len: Option<u64> = None;
        let mut last_error = None;

        for attempt in 0..=MAX_RETRIES {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(150 * u64::from(attempt))).await;
            }
            let offset = bytes.len() as u64;
            let mut resp = match self.audio_response_at(stream_url, offset).await {
                Ok(resp) => resp,
                Err(err) => {
                    last_error = Some(err);
                    continue;
                }
            };
            if offset > 0 && resp.status() != StatusCode::PARTIAL_CONTENT {
                // Сервер не поддержал Range — перезапускаем загрузку с начала.
                bytes.clear();
                expected_len = None;
            }
            if expected_len.is_none() {
                expected_len = resp.content_length();
                if let Some(len) = expected_len {
                    let cap = usize::try_from(len).unwrap_or(MAX_INITIAL_CAP).min(MAX_INITIAL_CAP);
                    bytes.reserve(cap.saturating_sub(bytes.len()));
                }
            }
            let mut stream_err = None;
            loop {
                match resp.chunk().await {
                    Ok(Some(chunk)) => bytes.extend_from_slice(&chunk),
                    Ok(None) => break,
                    Err(err) => {
                        stream_err = Some(ApiError::from(err));
                        break;
                    }
                }
            }
            if let Some(err) = stream_err {
                last_error = Some(err);
                continue;
            }
            if let Some(len) = expected_len
                && (bytes.len() as u64) < len
            {
                last_error = Some(ApiError::ServerMessage(format!(
                    "Преждевременный EOF аудиопотока ({} из {len} байт)",
                    bytes.len()
                )));
                continue;
            }
            return Ok(bytes);
        }

        Err(last_error.unwrap_or_else(|| {
            ApiError::ServerMessage("Не удалось загрузить аудиопоток".into())
        }))
    }

    async fn audio_response_at(
        &self,
        stream_url: &str,
        offset: u64,
    ) -> Result<reqwest::Response, ApiError> {
        let mut req = self.audio_http.get(stream_url);
        if offset > 0 {
            req = req.header(reqwest::header::RANGE, format!("bytes={offset}-"));
        }
        let resp = req.send().await?;
        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(ApiError::UnexpectedStatus {
                status: status.as_u16(),
                body,
            });
        }
        Ok(resp)
    }

    pub(crate) async fn download_for_playback(
        &self,
        stream: &StreamInfo,
        mut publish_buffer: impl FnMut(Arc<FlacBuffer>) -> bool,
    ) -> Result<(Arc<[u8]>, bool), ApiError> {
        const MAX_RETRIES: u32 = 3;
        if !stream.codec.eq_ignore_ascii_case("flac") {
            return self
                .download_audio_stream(stream)
                .await
                .map(|bytes| (Arc::from(bytes), false));
        }
        let cipher = stream
            .decrypt_key_hex
            .as_deref()
            .map(encraw_cipher)
            .transpose()?;
        let mut last_error = None;
        let mut published = false;
        for url in std::iter::once(&stream.url).chain(stream.mirror_urls.iter()) {
            let result = async {
                let initial = self.audio_response_at(url, 0).await?;
                let length = initial.content_length().filter(|length| {
                    // Bound the progressively seekable file to ordinary track sizes.
                    (256 * 1024..=256 * 1024 * 1024).contains(length)
                });
                if published || length.is_none() {
                    let mut bytes = initial.bytes().await?.to_vec();
                    if let Some(cipher) = &cipher {
                        decrypt_encraw_chunk(&mut bytes, cipher, 0);
                    }
                    return Ok((Arc::from(bytes), false));
                }
                let expected_len = length.unwrap();
                let download = FlacDownload::new(expected_len);
                let mut received: u64 = 0;
                let mut response = Some(initial);
                let mut retry_err = None;

                for attempt in 0..=MAX_RETRIES {
                    let mut resp = match response.take() {
                        Some(r) => r,
                        None => {
                            tokio::time::sleep(Duration::from_millis(150 * u64::from(attempt)))
                                .await;
                            match self.audio_response_at(url, received).await {
                                Ok(r) if r.status() == StatusCode::PARTIAL_CONTENT => r,
                                Ok(_) => {
                                    retry_err = Some(ApiError::ServerMessage(
                                        "Сервер не поддержал Range при дозагрузке FLAC".into(),
                                    ));
                                    break;
                                }
                                Err(err) => {
                                    retry_err = Some(err);
                                    continue;
                                }
                            }
                        }
                    };
                    let mut chunk_err = None;
                    loop {
                        match resp.chunk().await {
                            Ok(Some(chunk)) => {
                                let mut chunk = chunk.to_vec();
                                if let Some(cipher) = &cipher {
                                    decrypt_encraw_chunk(&mut chunk, cipher, received);
                                }
                                received += chunk.len() as u64;
                                if let Some(buffer) = download.push(&chunk) {
                                    published = publish_buffer(buffer);
                                }
                            }
                            Ok(None) => break,
                            Err(err) => {
                                chunk_err = Some(ApiError::from(err));
                                break;
                            }
                        }
                    }
                    if received >= expected_len {
                        retry_err = None;
                        break;
                    }
                    retry_err = Some(chunk_err.unwrap_or_else(|| {
                        ApiError::ServerMessage("Получен неполный аудиофайл FLAC".into())
                    }));
                }

                if received != expected_len {
                    return Err(retry_err.unwrap_or_else(|| {
                        ApiError::ServerMessage("Получен неполный аудиофайл FLAC".into())
                    }));
                }
                Ok((download.finish(), published))
            }
            .await;
            match result {
                Ok(audio) => return Ok(audio),
                Err(error) => last_error = Some(error),
            }
        }
        Err(last_error.unwrap_or_else(|| ApiError::NoStreamUrls {
            track_id: stream.track_id.clone(),
        }))
    }

    pub(crate) async fn download_offline_cover(&self, track: &Track) -> Option<Vec<u8>> {
        self.download_cover(track.raw_cover_uri()?).await
    }

    pub(crate) async fn download_cover(&self, uri: &str) -> Option<Vec<u8>> {
        const LIMIT: usize = 2 * 1024 * 1024;
        let url = Self::format_cover_url(uri, Some(200));
        if url.is_empty() {
            return None;
        }
        let mut response = self
            .http
            .get(url)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        if response
            .content_length()
            .is_some_and(|size| size > LIMIT as u64)
        {
            return None;
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if bytes.len() + chunk.len() > LIMIT {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        Some(bytes)
    }

    /// Преобразует шаблон обложки (`avatars.yandex.net/.../%%`) в HTTPS URL нужного размера.
    pub fn format_cover_url(cover_uri: &str, size_px: Option<u16>) -> String {
        let size_token = match size_px {
            None => "orig".to_owned(),
            Some(target) => {
                const ALLOWED: [u16; 10] = [30, 50, 80, 100, 200, 300, 400, 600, 800, 1000];
                let snapped = ALLOWED
                    .into_iter()
                    .min_by_key(|s| s.abs_diff(target))
                    .unwrap_or(1000);
                format!("{snapped}x{snapped}")
            }
        };

        let normalized = cover_uri
            .trim()
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_start_matches("//")
            .replace("%%", &size_token);
        if normalized.is_empty() {
            String::new()
        } else {
            format!("https://{normalized}")
        }
    }

    pub fn device_header(&self) -> &str {
        &self.device_header
    }

    fn authed_request(&self, method: Method, path: &str) -> RequestBuilder {
        self.authed_url_request(method, format!("{}{}", self.base_url, path))
    }

    fn authed_url_request(&self, method: Method, url: String) -> RequestBuilder {
        let auth_value = format!("OAuth {}", self.token);
        self.http
            .request(method, url)
            .header(AUTHORIZATION, auth_value)
    }

    async fn send_raw_value(&self, req: RequestBuilder) -> Result<Value, ApiError> {
        let resp = req.send().await?;
        let status = resp.status();

        if status == StatusCode::UNAUTHORIZED {
            return Err(ApiError::Unauthorized);
        }

        let text = resp.text().await?;
        if !status.is_success() {
            return Err(ApiError::UnexpectedStatus {
                status: status.as_u16(),
                body: text,
            });
        }

        let root: Value = serde_json::from_str(&text).map_err(|e| {
            let preview: String = text.chars().take(240).collect();
            ApiError::Json(format!("{e}; ответ: {preview}"))
        })?;

        if let Some(err_val) = root.get("error").filter(|v| !v.is_null()) {
            let msg = err_val
                .get("message")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| err_val.to_string());
            return Err(ApiError::ServerMessage(msg));
        }

        if let Some(result_val) = root.get("result") {
            return Ok(result_val.clone());
        }

        Ok(root)
    }

    async fn send_json<T: DeserializeOwned>(&self, req: RequestBuilder) -> Result<T, ApiError> {
        let value = self.send_raw_value(req).await?;
        serde_json::from_value(value.clone()).map_err(|e| {
            let preview: String = value.to_string().chars().take(280).collect();
            ApiError::Json(format!("{e}; фрагмент JSON: {preview}"))
        })
    }
}

fn profile_from_status(status: &Value) -> Result<AccountAbout, ApiError> {
    let account = status
        .get("account")
        .ok_or_else(|| ApiError::Json("отсутствует аккаунт".into()))?;
    let mut profile: AccountAbout = serde_json::from_value(account.clone())?;
    if profile.uid == 0 {
        return Err(ApiError::Json("отсутствует UID аккаунта".into()));
    }
    profile.has_plus = status
        .pointer("/plus/hasPlus")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if profile.public_name.is_none() {
        profile.public_name = account
            .get("displayName")
            .and_then(Value::as_str)
            .map(str::to_owned);
    }
    profile.masked_phone = profile
        .masked_phone
        .as_deref()
        .or_else(|| {
            account
                .pointer("/passportPhones/0/phone")
                .and_then(Value::as_str)
        })
        .and_then(mask_profile_phone);
    Ok(profile)
}

fn mask_profile_phone(phone: &str) -> Option<String> {
    let suffix = phone.rsplit(['*', '•']).next()?;
    let digits: String = suffix.chars().filter(char::is_ascii_digit).collect();
    if digits.is_empty() || (suffix == phone && digits.len() < 7) {
        return None;
    }
    Some(format!("••• {}", &digits[digits.len().saturating_sub(4)..]))
}

fn playlist_track_ref(track_id: &str, album_id: Option<&str>) -> Value {
    let mut track = json!({ "id": track_id });
    if let Some(album_id) = album_id.filter(|id| !id.is_empty()) {
        track["albumId"] = json!(album_id);
    }
    track
}

/// Собирает прямой URL из XML `<download-info>` через MD5-подпись.
pub(crate) fn build_legacy_stream_url_from_xml(xml: &str, codec: &str) -> Result<String, ApiError> {
    let host = extract_xml_tag(xml, "host")
        .ok_or_else(|| ApiError::XmlParse("отсутствует тег <host>".to_owned()))?;
    let path = extract_xml_tag(xml, "path")
        .ok_or_else(|| ApiError::XmlParse("отсутствует тег <path>".to_owned()))?;
    let ts = extract_xml_tag(xml, "ts")
        .ok_or_else(|| ApiError::XmlParse("отсутствует тег <ts>".to_owned()))?;
    let s = extract_xml_tag(xml, "s")
        .ok_or_else(|| ApiError::XmlParse("отсутствует тег <s>".to_owned()))?;

    let trimmed_path = path.strip_prefix('/').unwrap_or(&path);
    let sign_input = format!("{LEGACY_SIGN_SALT}{trimmed_path}{s}");
    let sign = md5_hex(sign_input.as_bytes());
    let path_with_slash = if path.starts_with('/') {
        path
    } else {
        format!("/{path}")
    };

    Ok(format!(
        "https://{host}/get-{codec}/{sign}/{ts}{path_with_slash}"
    ))
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)? + start;
    Some(xml[start..end].trim().to_owned())
}

/// Компактная реализация RFC 1321 MD5 без дополнительных крейтов.
fn md5_hex(input: &[u8]) -> String {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5,
        9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10,
        15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613,
        0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193,
        0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d,
        0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
        0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122,
        0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
        0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244,
        0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb,
        0xeb86d391,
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

    for chunk in msg.as_chunks::<64>().0 {
        let mut m = [0u32; 16];
        for (i, word) in m.iter_mut().enumerate() {
            let off = i * 4;
            *word =
                u32::from_le_bytes([chunk[off], chunk[off + 1], chunk[off + 2], chunk[off + 3]]);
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
            out.push_str(&format!("{byte:02x}"));
        }
    }
    out
}

/// Вычисляет подпись `sign` для `/get-file-info` по алгоритму клиента 5.130.1.
pub fn sign_file_info_request(
    ts_seconds: u64,
    track_id: &str,
    quality: &str,
    codecs: &[&str],
    transports: &[&str],
    secret_key: &str,
) -> Result<String, ApiError> {
    let payload = format!(
        "{ts_seconds}{track_id}{quality}{}{}",
        codecs.join(""),
        transports.join("")
    );

    let mut mac = HmacSha256::new_from_slice(secret_key.as_bytes())
        .map_err(|e| ApiError::Crypto(e.to_string()))?;
    mac.update(payload.as_bytes());
    let digest = mac.finalize().into_bytes();

    Ok(STANDARD_NO_PAD.encode(digest))
}

fn build_device_header() -> String {
    let uuid = Uuid::new_v4();
    let os_name = match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        _ => "linux",
    };

    let mut hasher = Sha256::new();
    hasher.update(os_name.as_bytes());
    hasher.update(std::env::consts::ARCH.as_bytes());
    hasher.update(uuid.as_bytes());
    let device_id: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();

    format!(
        "manufacturer=; model=; uuid={uuid}; os={os_name}; os_version=; device_id={device_id}; clid=0"
    )
}

/// Расшифровывает `encraw`-аудиопоток по схеме WebCrypto AES-128-CTR из клиента 5.130.1.
pub fn decrypt_encraw_aes_ctr(data: &mut [u8], key_hex: &str) -> Result<(), ApiError> {
    decrypt_encraw_chunk(data, &encraw_cipher(key_hex)?, 0);
    Ok(())
}

fn encraw_cipher(key_hex: &str) -> Result<Aes128, ApiError> {
    let key_bytes = decode_hex_16(key_hex)?;
    Aes128::new_from_slice(&key_bytes).map_err(|e| ApiError::Crypto(e.to_string()))
}

fn decrypt_encraw_chunk(mut data: &mut [u8], cipher: &Aes128, mut offset: u64) {
    while !data.is_empty() {
        let mut keystream = aes::Block::from(u128::from(offset / 16).to_be_bytes());
        cipher.encrypt_block(&mut keystream);
        let key = &keystream[(offset % 16) as usize..];
        let (chunk, rest) = data.split_at_mut(data.len().min(key.len()));
        for (b, k) in chunk.iter_mut().zip(key) {
            *b ^= *k;
        }
        offset += chunk.len() as u64;
        data = rest;
    }
}

fn decode_hex_16(hex: &str) -> Result<[u8; 16], ApiError> {
    let clean = hex.trim();
    if clean.len() != 32 {
        return Err(ApiError::Crypto(format!(
            "ожидался 32-символьный hex-ключ AES-128, получено {}",
            clean.len()
        )));
    }
    let mut out = [0u8; 16];
    for (i, slot) in out.iter_mut().enumerate() {
        let byte_str = &clean[i * 2..i * 2 + 2];
        *slot = u8::from_str_radix(byte_str, 16)
            .map_err(|e| ApiError::Crypto(format!("невалидный hex в ключе encraw: {e}")))?;
    }
    Ok(out)
}

fn legacy_stream_priority(
    entry: &LegacyDownloadInfoEntry,
    quality: AudioQuality,
) -> (bool, bool, i64, bool) {
    let bitrate = i64::from(entry.bitrate_in_kbps);
    let score = match quality {
        AudioQuality::Lq => -bitrate,
        AudioQuality::Nq => -(bitrate - 192).abs(),
        _ => bitrate,
    };
    (!entry.preview, bitrate > 0, score, entry.codec == "mp3")
}

fn wave_settings_params(filters: &models::WaveFilters, clear_activity: bool) -> Vec<(&str, &str)> {
    let mut params = vec![
        ("moodEnergy", filters.mood_energy.as_str()),
        ("diversity", filters.diversity.as_str()),
        ("language", filters.language.as_str()),
    ];
    if let Some(activity) = filters
        .activity
        .as_deref()
        .or(clear_activity.then_some("any"))
    {
        params.push(("activity", activity));
    }
    params
}

fn liked_entries_array<'a>(value: &'a Value, field: &str) -> &'a [Value] {
    value
        .as_array()
        .or_else(|| value.get(field).and_then(Value::as_array))
        .or_else(|| value.get("likes").and_then(Value::as_array))
        .or_else(|| value.get("likedArtists").and_then(Value::as_array))
        .or_else(|| value.get("items").and_then(Value::as_array))
        .or_else(|| value.get("values").and_then(Value::as_array))
        .or_else(|| {
            value.get(field).and_then(|sub| {
                sub.get("items")
                    .or_else(|| sub.get("values"))
                    .or_else(|| sub.get("liked"))
                    .and_then(Value::as_array)
            })
        })
        .or_else(|| {
            value.get("library").and_then(|lib| {
                lib.get(field)
                    .or_else(|| lib.get("likes"))
                    .or_else(|| lib.get("likedArtists"))
                    .or_else(|| lib.get("items"))
                    .and_then(Value::as_array)
            })
        })
        .or_else(|| {
            value.get("data").and_then(|data| {
                data.get(field)
                    .or_else(|| data.get("items"))
                    .or_else(|| data.get("likes"))
                    .and_then(Value::as_array)
            })
        })
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn extract_sync_liked_artist_ids(value: &Value) -> Vec<String> {
    let mut candidate_slices: Vec<&[Value]> = Vec::new();
    for ptr in [
        "/values/likedArtists/values/liked",
        "/values/likedArtists/values/artists",
        "/values/likedArtists/values/likedArtists",
        "/values/likedArtists/values/items",
        "/values/likedArtists/values",
        "/values/likedArtists/liked",
        "/values/likedArtists/artists",
        "/likedArtists/values/liked",
        "/likedArtists/values/artists",
        "/likedArtists/values",
        "/likedArtists",
    ] {
        if let Some(arr) = value.pointer(ptr).and_then(Value::as_array) {
            candidate_slices.push(arr.as_slice());
        }
    }
    if candidate_slices.is_empty()
        && let Some(values_obj) = value
            .pointer("/values/likedArtists/values")
            .and_then(Value::as_object)
    {
        for (key, val) in values_obj {
            if !key.to_ascii_lowercase().contains("dislike")
                && let Some(arr) = val.as_array()
            {
                candidate_slices.push(arr.as_slice());
            }
        }
    }

    let mut seen = HashSet::new();
    let mut ids = Vec::new();
    for entries in candidate_slices {
        for entry in entries {
            let id = extract_json_id(entry).or_else(|| {
                entry
                    .get("artistId")
                    .or_else(|| entry.get("id"))
                    .or_else(|| entry.get("entityId"))
                    .or_else(|| entry.pointer("/artist/id"))
                    .or_else(|| entry.pointer("/value/artistId"))
                    .or_else(|| entry.pointer("/value/id"))
                    .or_else(|| entry.get("value"))
                    .and_then(extract_json_id)
            });
            if let Some(id) = id
                && seen.insert(id.clone())
            {
                ids.push(id);
            }
        }
        if !ids.is_empty() {
            break;
        }
    }
    ids
}

enum LikedArtistSlot {
    Ready(SearchArtist),
    MissingId(String),
}

fn parse_search_artist_entry(entry: &Value, fallback_id: Option<&str>) -> Option<SearchArtist> {
    let candidate = entry.get("artist").unwrap_or(entry);
    let mut artist = match serde_json::from_value::<SearchArtist>(candidate.clone()) {
        Ok(parsed) => parsed,
        Err(_) => {
            let name = candidate
                .get("name")
                .or_else(|| candidate.get("title"))
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
            let cover_uri = candidate
                .pointer("/cover/uri")
                .or_else(|| candidate.get("cover"))
                .or_else(|| candidate.get("coverUri"))
                .and_then(Value::as_str)
                .map(str::to_owned);
            let og_image = candidate
                .get("ogImage")
                .and_then(Value::as_str)
                .map(str::to_owned);
            SearchArtist {
                id: candidate
                    .get("id")
                    .and_then(extract_json_id)
                    .unwrap_or_default(),
                name,
                cover: cover_uri.map(|uri| models::ArtistCover { uri: Some(uri) }),
                covers: Vec::new(),
                og_image,
                is_liked: None,
            }
        }
    };
    if artist.id.is_empty() {
        if let Some(id) = fallback_id
            .map(str::to_owned)
            .or_else(|| entry.get("artistId").and_then(extract_json_id))
            .or_else(|| entry.get("id").and_then(extract_json_id))
        {
            artist.id = id;
        }
    }
    if artist.id.is_empty() || artist.name.trim().is_empty() {
        return None;
    }
    Some(artist)
}

fn record_artist_weight(
    scores: &mut HashMap<String, (u64, SearchArtist)>,
    artist: SearchArtist,
    weight: u64,
) {
    if artist.id.is_empty() || artist.name.trim().is_empty() || artist.id == "local" {
        return;
    }
    match scores.get_mut(&artist.id) {
        Some((total, existing)) => {
            *total = total.saturating_add(weight);
            if existing.cover.is_none() && artist.cover.is_some() {
                existing.cover = artist.cover;
            }
            if existing.covers.is_empty() && !artist.covers.is_empty() {
                existing.covers = artist.covers;
            }
            if existing.og_image.is_none() && artist.og_image.is_some() {
                existing.og_image = artist.og_image;
            }
        }
        None => {
            scores.insert(artist.id.clone(), (weight, artist));
        }
    }
}

fn collect_history_track_artists(
    track_item: &Value,
    scores: &mut HashMap<String, (u64, SearchArtist)>,
) {
    let track = track_item
        .pointer("/data/fullModel")
        .or_else(|| track_item.get("fullModel"))
        .or_else(|| track_item.get("track"))
        .unwrap_or(track_item);
    let weight = track
        .get("durationMs")
        .and_then(Value::as_u64)
        .unwrap_or(180_000)
        .clamp(30_000, 600_000);
    if let Some(artists) = track.get("artists").and_then(Value::as_array) {
        for entry in artists {
            if let Some(artist) = parse_search_artist_entry(entry, None) {
                record_artist_weight(scores, artist, weight);
            }
        }
    }
}

fn collect_history_artist_weights(
    value: &Value,
    scores: &mut HashMap<String, (u64, SearchArtist)>,
) {
    let tabs = value
        .get("historyTabs")
        .or_else(|| value.get("tabs"))
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .or_else(|| value.as_array().map(Vec::as_slice))
        .unwrap_or(&[]);

    for tab in tabs {
        let items = tab
            .get("items")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        for group in items {
            if let Some(tracks) = group.get("tracks").and_then(Value::as_array) {
                for track_item in tracks {
                    collect_history_track_artists(track_item, scores);
                }
            }
            if group.get("artists").is_some() {
                collect_history_track_artists(group, scores);
            }
            for ctx_ptr in ["/context/fullModel", "/data/fullModel"] {
                if let Some(ctx) = group.pointer(ctx_ptr)
                    && ctx.get("artists").is_none()
                    && ctx.get("tracks").is_none()
                    && let Some(artist) = parse_search_artist_entry(ctx, None)
                {
                    record_artist_weight(scores, artist, 180_000);
                }
            }
        }
    }
}

fn collect_landing_artists(value: &Value, scores: &mut HashMap<String, (u64, SearchArtist)>) {
    let Some(blocks) = value.get("blocks").and_then(Value::as_array) else {
        return;
    };
    for block in blocks {
        let Some(entities) = block.get("entities").and_then(Value::as_array) else {
            continue;
        };
        for entity in entities {
            let candidate = entity.get("data").unwrap_or(entity);
            if candidate.get("artists").is_none()
                && let Some(artist) = parse_search_artist_entry(candidate, None)
            {
                record_artist_weight(scores, artist, 100_000);
            }
        }
    }
}

fn parse_liked_artist_slots(value: &Value) -> (Vec<LikedArtistSlot>, Vec<String>) {
    let mut seen_ids = HashSet::new();
    let mut seen_missing = HashSet::new();
    let mut slots = Vec::new();
    let mut missing_ids = Vec::new();

    for entry in liked_entries_array(value, "artists") {
        if let Some(id) = extract_json_id(entry) {
            if seen_ids.insert(id.clone()) && seen_missing.insert(id.clone()) {
                missing_ids.push(id.clone());
                slots.push(LikedArtistSlot::MissingId(id));
            }
            continue;
        }

        let candidate = entry.get("artist").unwrap_or(entry);
        let fallback_id = candidate
            .get("id")
            .and_then(extract_json_id)
            .or_else(|| entry.get("artistId").and_then(extract_json_id))
            .or_else(|| entry.get("id").and_then(extract_json_id));

        if let Some(artist) = parse_search_artist_entry(entry, fallback_id.as_deref()) {
            if seen_ids.insert(artist.id.clone()) {
                slots.push(LikedArtistSlot::Ready(artist));
            }
            continue;
        }

        if let Some(id) = fallback_id
            && seen_ids.insert(id.clone())
            && seen_missing.insert(id.clone())
        {
            missing_ids.push(id.clone());
            slots.push(LikedArtistSlot::MissingId(id));
        }
    }

    (slots, missing_ids)
}

#[cfg(test)]
fn parse_liked_artists_value(value: Value) -> Vec<SearchArtist> {
    let (slots, _) = parse_liked_artist_slots(&value);
    slots
        .into_iter()
        .filter_map(|slot| match slot {
            LikedArtistSlot::Ready(artist) => Some(artist),
            LikedArtistSlot::MissingId(_) => None,
        })
        .collect()
}

fn extract_json_id(value: &Value) -> Option<String> {
    match value {
        Value::String(s) if !s.trim().is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn pin_flag(value: &Value) -> Option<bool> {
    value["isPinned"]
        .as_bool()
        .or_else(|| value["pinned"].as_bool())
        .or_else(|| {
            value.get("pinnedAt").and_then(|date| match date {
                Value::String(date) => Some(!date.trim().is_empty()),
                Value::Number(date) => Some(date.as_f64().is_some_and(|date| date > 0.0)),
                Value::Null => Some(false),
                _ => None,
            })
        })
}

fn with_pin_flag(value: &Value, fallback: Option<bool>) -> Value {
    let mut result = value.clone();
    if let Some(fields) = result.as_object_mut() {
        fields.remove("pinned");
        if let Some(flag) = pin_flag(value).or(fallback) {
            fields.insert("isPinned".into(), Value::Bool(flag));
        }
    }
    result
}

fn parse_liked_albums_value(value: Value) -> (Vec<Album>, Vec<String>) {
    let mut albums = Vec::new();
    let mut missing_ids = Vec::new();
    let mut seen_missing = std::collections::HashSet::new();
    for entry in liked_entries_array(&value, "albums") {
        let candidate = entry.get("album").unwrap_or(entry);
        if candidate.get("title").and_then(Value::as_str).is_some()
            && let Ok(album) =
                serde_json::from_value::<Album>(with_pin_flag(candidate, pin_flag(entry)))
            && !album.id.is_empty()
        {
            albums.push(album);
            continue;
        }
        if let Some(id) = candidate
            .get("id")
            .or_else(|| entry.get("albumId"))
            .or_else(|| entry.get("id"))
            .and_then(extract_json_id)
            && seen_missing.insert(id.clone())
        {
            missing_ids.push(id);
        }
    }
    (albums, missing_ids)
}

fn parse_presaves_value(value: Value) -> (Vec<Album>, Vec<Album>) {
    let upcoming = value
        .get("upcomingAlbums")
        .or_else(|| value.get("upcoming_albums"))
        .cloned()
        .and_then(|v| serde_json::from_value::<Vec<Album>>(v).ok())
        .unwrap_or_default();
    let released = value
        .get("releasedAlbums")
        .or_else(|| value.get("released_albums"))
        .cloned()
        .and_then(|v| serde_json::from_value::<Vec<Album>>(v).ok())
        .unwrap_or_default();
    (upcoming, released)
}

fn is_upcoming_album(album: &Album, now: DateTime<Utc>) -> bool {
    if let Some(raw_date) = album.release_date.as_deref().map(str::trim) {
        if let Ok(dt) = DateTime::parse_from_rfc3339(raw_date) {
            return dt.with_timezone(&Utc) > now;
        }
        if let Ok(date) = NaiveDate::parse_from_str(raw_date, "%Y-%m-%d") {
            return date > now.date_naive();
        }
    }
    album.available == Some(false) && album.year.is_some_and(|year| year as i32 > now.year())
}

fn classify_liked_albums(
    liked_albums: Vec<Album>,
    presave_upcoming: Vec<Album>,
    presave_released: Vec<Album>,
    now: DateTime<Utc>,
) -> LikedAlbums {
    let mut upcoming_albums = Vec::new();
    let mut upcoming_ids = std::collections::HashSet::new();
    for album in presave_upcoming {
        if !album.id.is_empty() && upcoming_ids.insert(album.id.clone()) {
            upcoming_albums.push(album);
        }
    }

    let mut albums = Vec::new();
    let mut album_ids = std::collections::HashSet::new();
    for album in liked_albums.into_iter().chain(presave_released) {
        if album.id.is_empty() {
            continue;
        }
        if is_upcoming_album(&album, now) {
            if upcoming_ids.insert(album.id.clone()) {
                upcoming_albums.push(album);
            }
        } else if !upcoming_ids.contains(&album.id) && album_ids.insert(album.id.clone()) {
            albums.push(album);
        }
    }

    LikedAlbums {
        albums,
        upcoming_albums,
    }
}

fn detect_image_mime(bytes: &[u8], content_type: Option<&str>) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("image/png");
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    let ct = content_type?.split(';').next()?.trim();
    match ct {
        "image/jpeg" | "image/jpg" => Some("image/jpeg"),
        "image/png" => Some("image/png"),
        "image/webp" => Some("image/webp"),
        "image/gif" => Some("image/gif"),
        _ => None,
    }
}

/// Кодирует байты изображения в `data:` URL для безопасного чтения пикселей без CORS.
pub fn encode_image_data_url(bytes: &[u8], content_type: Option<&str>) -> Option<String> {
    if bytes.is_empty() || bytes.len() > 4 * 1024 * 1024 {
        return None;
    }
    let mime = detect_image_mime(bytes, content_type)?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn cover_http_client() -> Result<&'static Client, ApiError> {
    static COVER_HTTP: OnceLock<Client> = OnceLock::new();
    if let Some(client) = COVER_HTTP.get() {
        return Ok(client);
    }
    let builder = Client::builder();
    #[cfg(target_os = "android")]
    let builder = configure_android_tls(builder);
    let client = builder
        .user_agent(API_USER_AGENT)
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .tcp_keepalive(Duration::from_secs(30))
        .pool_idle_timeout(Duration::from_secs(60))
        .pool_max_idle_per_host(4)
        .build()?;
    Ok(COVER_HTTP.get_or_init(|| client))
}

/// Скачивает обложку на стороне Rust и возвращает `data:` URL без CORS-ограничений WebView.
pub async fn fetch_cover_data_url(url: &str) -> Result<String, ApiError> {
    let parsed = url::Url::parse(url).map_err(|e| ApiError::Json(e.to_string()))?;
    let scheme_ok = parsed.scheme() == "https" || cfg!(test) && parsed.scheme() == "http";
    if !scheme_ok || parsed.host_str().is_none_or(str::is_empty) {
        return Err(ApiError::Json("недопустимый URL обложки".to_owned()));
    }

    let response = cover_http_client()?.get(parsed).send().await?;
    if !response.status().is_success() {
        return Err(ApiError::Json(format!(
            "ошибка загрузки обложки: HTTP {}",
            response.status()
        )));
    }
    if response
        .content_length()
        .is_some_and(|len| len > 4 * 1024 * 1024)
    {
        return Err(ApiError::Json("обложка слишком большая".to_owned()));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let bytes = response.bytes().await?;
    encode_image_data_url(&bytes, content_type.as_deref())
        .ok_or_else(|| ApiError::Json("неподдерживаемый формат изображения обложки".to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_status_uses_current_plus_entitlement() {
        let account = json!({"uid": 7, "displayName": "Музыкант", "hasPlus": true});
        let missing_plus = profile_from_status(&json!({"account": account})).unwrap();
        assert!(!missing_plus.has_plus);
        assert_eq!(missing_plus.public_name.as_deref(), Some("Музыкант"));
        let active =
            profile_from_status(&json!({"account": account, "plus": {"hasPlus": true}})).unwrap();
        assert!(active.has_plus);
        assert!(profile_from_status(&json!({"account": {}})).is_err());
    }

    #[tokio::test]
    async fn web_stream_requests_only_lq_and_respects_server_denials() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        for (status, bitrate, accepted) in [(200, 192, true), (200, 320, false), (403, 192, false)]
        {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let client = YandexMusicClient::with_test_endpoint(format!(
                "http://{}",
                listener.local_addr().unwrap()
            ));
            let server = tokio::spawn(async move {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut request = String::new();
                socket.read_line(&mut request).await.unwrap();
                assert!(request.starts_with("GET /get-file-info?"));
                assert!(request.contains("quality=lq&"));
                assert!(request.contains("transports=raw&"));
                assert!(request.contains("codecs=mp3%2Caac&"));
                loop {
                    request.clear();
                    if socket.read_line(&mut request).await.unwrap() == 0 || request == "\r\n" {
                        break;
                    }
                }
                let body = json!({
                    "result": {"downloadInfo": {"quality": "lq", "codec": "mp3", "bitrate": bitrate,
                        "transport": "raw", "urls": ["https://example.test/track"]}}
                })
                .to_string();
                socket.write_all(format!("HTTP/1.1 {status} test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await.unwrap();
            });
            let result =
                tokio::time::timeout(Duration::from_secs(2), client.get_web_stream_info("track"))
                    .await
                    .unwrap();
            if accepted {
                assert_eq!(result.unwrap().bitrate_kbps, Some(192));
            } else {
                assert!(result.unwrap_err().is_web_access_limited());
            }
            server.await.unwrap();
        }
    }

    #[tokio::test]
    async fn playlist_insert_resolves_album_for_a_track_without_a_like() {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));
        let server = tokio::spawn(async move {
            for (method, response) in [
                (
                    "POST /tracks ",
                    json!({"result": [
                        {"id": 13, "albums": [{"id": 99}]},
                        {"id": 42, "albums": [{"id": 87}]}
                    ]}),
                ),
                (
                    "POST /users/7/playlists/10/change-relative ",
                    json!({"result": {"revision": 6}}),
                ),
            ] {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut line = String::new();
                socket.read_line(&mut line).await.unwrap();
                assert!(line.starts_with(method), "{line}");
                let mut length = 0;
                loop {
                    line.clear();
                    assert_ne!(socket.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = value.trim().parse().unwrap();
                    }
                }
                let mut bytes = vec![0; length];
                socket.read_exact(&mut bytes).await.unwrap();
                let form: std::collections::HashMap<_, _> =
                    url::form_urlencoded::parse(&bytes).into_owned().collect();
                if method == "POST /tracks " {
                    assert_eq!(form["trackIds"], "42");
                } else {
                    assert_eq!(form["revision"], "5");
                    assert_eq!(
                        serde_json::from_str::<Value>(&form["diff"]).unwrap(),
                        json!([{"op": "insert", "at": 0, "tracks": [{"id": "42", "albumId": "87"}]}])
                    );
                }
                let body = response.to_string();
                let reply = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                socket.write_all(reply.as_bytes()).await.unwrap();
            }
        });

        tokio::time::timeout(std::time::Duration::from_secs(5), async {
            assert_eq!(
                client.resolve_playlist_track("42:87", None).await.unwrap(),
                ("42".into(), Some("87".into()))
            );
            let (id, album_id) = client.resolve_playlist_track("42", None).await.unwrap();
            assert_eq!(
                client
                    .add_track_to_playlist(7, 10, 5, &id, album_id.as_deref())
                    .await
                    .unwrap(),
                6
            );
            server.await.unwrap();
        })
        .await
        .unwrap();
    }

    #[test]
    fn profile_phone_keeps_only_the_visible_suffix() {
        assert_eq!(
            mask_profile_phone("+7 (900) 555-12-34").as_deref(),
            Some("••• 1234")
        );
        assert_eq!(
            mask_profile_phone("+7 *** ** 34").as_deref(),
            Some("••• 34")
        );
        assert_eq!(mask_profile_phone("+7 ***"), None);
        assert_eq!(mask_profile_phone("1234"), None);
    }

    #[test]
    fn legacy_quality_keeps_full_tracks_and_uses_the_requested_bitrate_preference() {
        let entry = |bitrate_in_kbps, preview| LegacyDownloadInfoEntry {
            codec: "mp3".into(),
            bitrate_in_kbps,
            preview,
            download_info_url: String::new(),
            direct: false,
        };
        let small = entry(96, false);
        let large = entry(320, false);
        let preview = entry(32, true);
        assert!(
            legacy_stream_priority(&small, AudioQuality::Lq)
                > legacy_stream_priority(&large, AudioQuality::Lq)
        );
        assert!(
            legacy_stream_priority(&large, AudioQuality::Hq)
                > legacy_stream_priority(&small, AudioQuality::Hq)
        );
        assert!(
            legacy_stream_priority(&small, AudioQuality::Lq)
                > legacy_stream_priority(&preview, AudioQuality::Lq)
        );
    }

    #[test]
    fn wave_filter_payload_includes_language_and_clears_previous_activity() {
        let mut filters = models::WaveFilters {
            mood_energy: "fun".into(),
            diversity: "discover".into(),
            language: "not-russian".into(),
            activity: Some("workout".into()),
        };
        assert_eq!(
            wave_settings_params(&filters, false),
            vec![
                ("moodEnergy", "fun"),
                ("diversity", "discover"),
                ("language", "not-russian"),
                ("activity", "workout")
            ]
        );
        filters.activity = None;
        assert!(wave_settings_params(&filters, true).contains(&("activity", "any")));
        assert!(
            !wave_settings_params(&filters, false)
                .iter()
                .any(|(key, _)| *key == "activity")
        );
    }

    #[test]
    fn sign_matches_webcrypto_no_pad_base64() {
        let sign = sign_file_info_request(
            1_700_000_000,
            "123456",
            "lossless",
            &["flac", "aac", "he-aac", "mp3"],
            &["raw"],
            "kzqU4XhfCaY6B6JTHODeq5",
        )
        .expect("HMAC должен вычисляться");
        assert_eq!(sign.len(), 43);
        assert!(!sign.ends_with('='));
    }

    #[test]
    fn cover_url_snaps_to_supported_sizes() {
        let uri = "avatars.yandex.net/get-music-content/49876/abc/%%";
        assert_eq!(
            YandexMusicClient::format_cover_url(uri, Some(950)),
            "https://avatars.yandex.net/get-music-content/49876/abc/1000x1000"
        );
        assert_eq!(
            YandexMusicClient::format_cover_url(&format!("http://{uri}"), None),
            "https://avatars.yandex.net/get-music-content/49876/abc/orig"
        );
    }

    #[test]
    fn encraw_aes_ctr_decrypts_cleanly() {
        let key_hex = "00112233445566778899aabbccddeeff";
        let plaintext = b"FLAC\x00\x00\x00\"test audio payload 12345";
        let mut buf = plaintext.to_vec();
        decrypt_encraw_aes_ctr(&mut buf, key_hex).expect("шифрование");
        assert_ne!(&buf[..], plaintext);
        let cipher = encraw_cipher(key_hex).unwrap();
        for (index, chunk) in buf.chunks_mut(7).enumerate() {
            decrypt_encraw_chunk(chunk, &cipher, (index * 7) as u64);
        }
        assert_eq!(&buf[..], plaintext);
    }

    #[test]
    fn md5_matches_rfc1321_vector() {
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
    }

    #[test]
    fn parses_legacy_download_xml() {
        let xml = "<download-info><host>s123vla.storage.yandex.net</host><path>/rmusic/U2FsdGVk/track.mp3</path><ts>654321</ts><region>-1</region><s>abcdef</s></download-info>";
        let url = build_legacy_stream_url_from_xml(xml, "mp3").expect("XML должен разбираться");
        assert!(url.starts_with("https://s123vla.storage.yandex.net/get-mp3/"));
        assert!(url.ends_with("/654321/rmusic/U2FsdGVk/track.mp3"));
    }

    #[test]
    fn parses_liked_artists_and_deduplicates_shapes() {
        let payload = json!([
            {
                "artist": {
                    "id": 101,
                    "name": "Artist One",
                    "cover": { "uri": "avatars.yandex.net/1/%%" }
                }
            },
            {
                "id": "101",
                "name": "Artist One"
            },
            {
                "id": 202,
                "name": "Artist Two",
                "ogImage": "avatars.yandex.net/2/%%"
            }
        ]);
        let artists = parse_liked_artists_value(payload);
        assert_eq!(artists.len(), 2);
        assert_eq!(artists[0].id, "101");
        assert_eq!(
            artists[1].og_image.as_deref(),
            Some("avatars.yandex.net/2/%%")
        );

        let wrapped = json!({
            "likes": [
                {
                    "id": 303,
                    "artist": {
                        "id": 303,
                        "name": "Null Covers Artist",
                        "covers": null,
                        "cover": { "uri": "avatars.yandex.net/303/%%" }
                    }
                },
                {
                    "artistId": 404,
                    "name": "Object Covers Artist",
                    "covers": { "uri": "avatars.yandex.net/404/%%" }
                },
                { "id": 505, "timestamp": "2026-12-01T00:00:00Z" }
            ]
        });
        let (slots, missing) = parse_liked_artist_slots(&wrapped);
        assert_eq!(slots.len(), 3);
        assert_eq!(missing, vec!["505".to_owned()]);
        let ready = parse_liked_artists_value(wrapped);
        assert_eq!(ready.len(), 2);
        assert_eq!(ready[0].id, "303");
        assert_eq!(ready[1].id, "404");
        assert_eq!(
            ready[1].covers.first().and_then(|c| c.uri.as_deref()),
            Some("avatars.yandex.net/404/%%")
        );
    }

    #[test]
    fn reads_legacy_and_wrapped_pin_flags() {
        let (albums, missing) = parse_liked_albums_value(json!({
            "albums": [
                {"pinnedAt": "2026-03-01", "album": {"id": 11, "title": "Pinned"}},
                {"pinned": true, "isPinned": false, "album": {"id": 12, "title": "Unpinned"}},
                {"album": {"id": 13, "title": "Unknown"}}
            ]
        }));
        assert!(missing.is_empty());
        assert_eq!(
            albums
                .iter()
                .map(|album| album.is_pinned)
                .collect::<Vec<_>>(),
            [Some(true), Some(false), None]
        );
        let playlist: Playlist = serde_json::from_value(with_pin_flag(
            &json!({"uid": 7, "kind": 3, "isPinned": true, "pinned": true, "pinnedAt": null}),
            None,
        ))
        .unwrap();
        assert_eq!(playlist.is_pinned, Some(true));
    }

    #[test]
    fn parses_and_classifies_liked_and_upcoming_albums() {
        let now = DateTime::parse_from_rfc3339("2026-06-01T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let likes_payload = json!([
            {
                "album": {
                    "id": 10,
                    "title": "Released Explicit",
                    "contentWarning": "explicit",
                    "releaseDate": "2025-05-01T00:00:00+03:00",
                    "available": true
                }
            },
            {
                "album": {
                    "id": 20,
                    "title": "Future Release",
                    "releaseDate": "2026-08-15T00:00:00Z",
                    "available": false
                }
            },
            { "id": 30 }
        ]);
        let (albums, missing) = parse_liked_albums_value(likes_payload);
        assert_eq!(albums.len(), 2);
        assert_eq!(albums[0].content_warning.as_deref(), Some("explicit"));
        assert_eq!(missing, vec!["30"]);

        let (presave_up, presave_rel) = parse_presaves_value(json!({
            "upcomingAlbums": [{ "id": 40, "title": "Presave Album" }],
            "releasedAlbums": [{ "id": 10, "title": "Released Explicit" }]
        }));
        let classified = classify_liked_albums(albums, presave_up, presave_rel, now);
        assert_eq!(classified.albums.len(), 1);
        assert_eq!(classified.albums[0].id, "10");
        assert_eq!(classified.upcoming_albums.len(), 2);
        assert_eq!(classified.upcoming_albums[0].id, "40");
        assert_eq!(classified.upcoming_albums[1].id, "20");
    }

    #[test]
    fn parses_similar_tracks_and_artist_brief() {
        let similar = parse_similar_tracks_value(json!({
            "track": { "id": 1, "title": "Base" },
            "similarTracks": [
                { "id": 10, "title": "Match One", "durationMs": 180000 },
                { "id": "", "title": "Missing Id" }
            ]
        }));
        assert_eq!(similar.len(), 1);
        assert_eq!(similar[0].id, "10");

        let brief = parse_artist_brief_value(json!({
            "artist": { "id": 42, "name": "Кино", "likesCount": 999999, "cover": { "uri": "avatars.yandex.net/42/%%" } },
            "stats": { "lastMonthListeners": 5432100 },
            "popularTracks": [{ "id": 77, "title": "Группа крови" }]
        }))
        .unwrap();
        assert_eq!(brief.artist.id, "42");
        assert_eq!(brief.artist.name, "Кино");
        assert_eq!(brief.last_month_listeners, Some(5432100));
        assert_eq!(brief.likes_count, Some(999999));
        assert_eq!(brief.popular_tracks.len(), 1);
    }

    #[tokio::test]
    async fn hydrates_stub_liked_artists_and_falls_back_to_collection_sync() {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));

        let server = tokio::spawn(async move {
            // Сценарий 1: likes/artists возвращает stub IDs + rich artist, далее POST /artists
            // возвращает только 101, а 202 добирается через brief-info.
            // Сценарий 2: likes/artists возвращает [], fallback через /collection/sync -> POST /artists.
            let responses = [
                (
                    "GET /users/7/likes/artists",
                    json!({
                        "result": [
                            { "id": 101, "timestamp": "2026-10-01T00:00:00Z" },
                            { "artistId": 202 },
                            { "artist": { "id": 303, "name": "Direct Artist", "covers": null } }
                        ]
                    }),
                ),
                (
                    "POST /artists",
                    json!({
                        "result": [
                            { "id": 101, "name": "Batch Artist", "cover": { "uri": "avatars.yandex.net/101/%%" } }
                        ]
                    }),
                ),
                (
                    "GET /artists/202/brief-info",
                    json!({
                        "result": {
                            "artist": { "id": 202, "name": "Brief Artist", "covers": null }
                        }
                    }),
                ),
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                (
                    "POST /collection/sync",
                    json!({
                        "result": {
                            "values": {
                                "likedArtists": {
                                    "values": {
                                        "liked": [{ "artistId": 909 }]
                                    }
                                }
                            }
                        }
                    }),
                ),
                (
                    "POST /artists",
                    json!({
                        "result": [
                            { "id": 909, "name": "Synced Artist", "cover": "avatars.yandex.net/909/%%" }
                        ]
                    }),
                ),
            ];

            for (expected_prefix, payload) in responses {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut line = String::new();
                socket.read_line(&mut line).await.unwrap();
                assert!(line.starts_with(expected_prefix), "got `{line}`, expected `{expected_prefix}`");
                let mut content_len = 0usize;
                loop {
                    line.clear();
                    assert_ne!(socket.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(val) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        content_len = val.trim().parse().unwrap_or(0);
                    }
                }
                if content_len > 0 {
                    let mut body_buf = vec![0; content_len];
                    socket.read_exact(&mut body_buf).await.unwrap();
                }
                let body = payload.to_string();
                socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        });

        let first = tokio::time::timeout(Duration::from_secs(3), client.get_liked_artists(7))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(first.len(), 3);
        assert_eq!(first[0].name, "Batch Artist");
        assert_eq!(first[1].name, "Brief Artist");
        assert_eq!(first[2].name, "Direct Artist");

        let second = tokio::time::timeout(Duration::from_secs(3), client.get_liked_artists(7))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].id, "909");
        assert_eq!(second[0].name, "Synced Artist");

        server.await.unwrap();
    }

    #[tokio::test]
    async fn falls_back_to_music_history_artists_when_explicit_likes_are_empty() {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));

        let server = tokio::spawn(async move {
            let responses = [
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                ("GET /users/7/likes/artists", json!({ "result": [] })),
                ("POST /collection/sync", json!({ "result": {} })),
                (
                    "GET /music-history",
                    json!({
                        "result": {
                            "historyTabs": [{
                                "date": "2026-12-29",
                                "items": [{
                                    "tracks": [
                                        { "data": { "fullModel": { "id": "1", "durationMs": 200000, "artists": [{ "id": 11, "name": "CUPSIZE" }] } } },
                                        { "data": { "fullModel": { "id": "2", "durationMs": 250000, "artists": [{ "id": 22, "name": "Dreamkiller" }] } } },
                                        { "data": { "fullModel": { "id": "3", "durationMs": 240000, "artists": [{ "id": 22, "name": "Dreamkiller" }] } } }
                                    ]
                                }]
                            }]
                        }
                    }),
                ),
                ("POST /collection/sync", json!({ "result": {} })),
                (
                    "POST /artists",
                    json!({
                        "result": [
                            { "id": 22, "name": "Dreamkiller", "cover": { "uri": "avatars.yandex.net/22/%%" } },
                            { "id": 11, "name": "CUPSIZE", "cover": "avatars.yandex.net/11/%%" }
                        ]
                    }),
                ),
            ];

            for (expected_prefix, payload) in responses {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut line = String::new();
                socket.read_line(&mut line).await.unwrap();
                assert!(
                    line.starts_with(expected_prefix),
                    "ожидался {expected_prefix}, получен {line}"
                );
                let mut content_len = 0usize;
                loop {
                    let mut header = String::new();
                    socket.read_line(&mut header).await.unwrap();
                    if header == "\r\n" || header.is_empty() {
                        break;
                    }
                    if let Some((name, val)) = header.split_once(':')
                        && name.eq_ignore_ascii_case("content-length")
                    {
                        content_len = val.trim().parse().unwrap_or(0);
                    }
                }
                if content_len > 0 {
                    let mut body_buf = vec![0u8; content_len];
                    socket.read_exact(&mut body_buf).await.unwrap();
                }
                let body = payload.to_string();
                socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        });

        let artists = tokio::time::timeout(Duration::from_secs(3), client.get_liked_artists(7))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(artists.len(), 2);
        assert_eq!(artists[0].id, "22");
        assert_eq!(artists[0].name, "Dreamkiller");
        assert_eq!(artists[0].is_liked, Some(false));
        assert_eq!(
            artists[0].cover.as_ref().and_then(|c| c.uri.as_deref()),
            Some("avatars.yandex.net/22/%%")
        );
        assert_eq!(artists[1].id, "11");
        assert_eq!(artists[1].name, "CUPSIZE");
        assert_eq!(
            artists[1].cover.as_ref().and_then(|c| c.uri.as_deref()),
            Some("avatars.yandex.net/11/%%")
        );

        server.await.unwrap();
    }

    #[tokio::test]
    async fn rejects_plus_required_lyrics_stub_from_api() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!("http://{addr}"));
        let server = tokio::spawn(async move {
            for idx in 0..3 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut request_line = String::new();
                reader.read_line(&mut request_line).await.unwrap();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).await.unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                }
                let (content_type, body) = match idx {
                    0 => (
                        "application/json",
                        json!({"result": {"downloadUrl": format!("http://{addr}/lrc")}})
                            .to_string(),
                    ),
                    1 => (
                        "text/plain; charset=utf-8",
                        "[00:00.00] Подключите подписку на Плюс, чтобы видеть тексты песен"
                            .to_owned(),
                    ),
                    _ => (
                        "application/json",
                        json!({"result": {"lyrics": {"fullLyrics": "Подключите подписку на Плюс, чтобы видеть тексты песен"}}})
                            .to_string(),
                    ),
                };
                socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        });

        let err = tokio::time::timeout(Duration::from_secs(3), client.get_track_lyrics("42"))
            .await
            .unwrap()
            .unwrap_err();
        assert!(matches!(
            err,
            ApiError::ServerMessage(ref msg) if msg == LYRICS_PLUS_REQUIRED_ERR
        ));
        server.await.unwrap();
    }
}

fn parse_similar_tracks_value(value: Value) -> Vec<Track> {
    let entries = value
        .get("similarTracks")
        .or_else(|| value.get("tracks"))
        .and_then(Value::as_array)
        .or_else(|| value.as_array())
        .cloned()
        .unwrap_or_default();
    entries
        .into_iter()
        .filter_map(|entry| serde_json::from_value::<Track>(entry).ok())
        .filter(|track| !track.id.is_empty())
        .collect()
}

fn parse_artist_brief_value(value: Value) -> Result<models::ArtistBriefInfo, ApiError> {
    let artist_val = value.get("artist").cloned().unwrap_or_else(|| value.clone());
    let artist: SearchArtist =
        serde_json::from_value(artist_val).map_err(|err| ApiError::Json(err.to_string()))?;
    let last_month_listeners = value
        .get("stats")
        .and_then(|stats| stats.get("lastMonthListeners"))
        .and_then(Value::as_u64)
        .or_else(|| {
            value
                .get("artist")
                .and_then(|a| a.get("stats"))
                .and_then(|stats| stats.get("lastMonthListeners"))
                .and_then(Value::as_u64)
        });
    let likes_count = value
        .get("artist")
        .and_then(|a| a.get("likesCount"))
        .and_then(Value::as_u64)
        .or_else(|| value.get("likesCount").and_then(Value::as_u64));
    let popular_tracks = value
        .get("popularTracks")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|entry| serde_json::from_value::<Track>(entry).ok())
        .filter(|track| !track.id.is_empty())
        .collect();
    Ok(models::ArtistBriefInfo {
        artist,
        last_month_listeners,
        likes_count,
        popular_tracks,
    })
}

#[cfg(target_os = "android")]
pub(crate) fn configure_android_tls(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    // Use tls_certs_only so reqwest 0.13 bypasses rustls-platform-verifier (which errors on Android
    // when extra roots are merged or JNI is not initialized) and trusts Mozilla + readable system CAs.
    builder.tls_certs_only(android_root_certs().iter().cloned())
}

#[cfg(target_os = "android")]
fn android_root_certs() -> &'static [reqwest::Certificate] {
    static CERTS: std::sync::OnceLock<Vec<reqwest::Certificate>> = std::sync::OnceLock::new();
    CERTS.get_or_init(|| {
        let mut certs: Vec<reqwest::Certificate> = webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .filter_map(|der| reqwest::Certificate::from_der(der.as_ref()).ok())
            .collect();
        let system_certs = [
            "/apex/com.android.conscrypt/cacerts",
            "/system/etc/security/cacerts",
        ]
        .into_iter()
        .find_map(|dir| std::fs::read_dir(dir).ok())
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter_map(|entry| std::fs::read(entry.path()).ok())
        .filter_map(|pem| reqwest::Certificate::from_pem(&pem).ok());
        certs.extend(system_certs);
        certs
    })
}
