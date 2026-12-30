use serde::{Deserialize, Deserializer, Serialize};

/// Безопасно десериализует идентификатор из строки, числа или `null` без использования `#[serde(untagged)]`.
fn de_id_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    struct IdVisitor;

    impl<'de> serde::de::Visitor<'de> for IdVisitor {
        type Value = String;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("строка, целое число или null")
        }

        fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
            Ok(v.to_owned())
        }

        fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
            Ok(v)
        }

        fn visit_u64<E: serde::de::Error>(self, v: u64) -> Result<Self::Value, E> {
            Ok(v.to_string())
        }

        fn visit_i64<E: serde::de::Error>(self, v: i64) -> Result<Self::Value, E> {
            Ok(v.to_string())
        }

        fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(String::new())
        }

        fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(String::new())
        }
    }

    deserializer.deserialize_any(IdVisitor)
}

/// Десериализует строку из `string` или `null` (в `null` даёт пустую строку).
fn de_null_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    struct NullStrVisitor;

    impl<'de> serde::de::Visitor<'de> for NullStrVisitor {
        type Value = String;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("строка или null")
        }

        fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
            Ok(v.to_owned())
        }

        fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
            Ok(v)
        }

        fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(String::new())
        }

        fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(String::new())
        }
    }

    deserializer.deserialize_any(NullStrVisitor)
}

/// Десериализует `covers` исполнителя из массива, одиночного объекта или `null`.
fn de_artist_covers<'de, D>(deserializer: D) -> Result<Vec<ArtistCover>, D::Error>
where
    D: Deserializer<'de>,
{
    struct CoversVisitor;

    impl<'de> serde::de::Visitor<'de> for CoversVisitor {
        type Value = Vec<ArtistCover>;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("массив обложек, объект обложки или null")
        }

        fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
            Ok(vec![ArtistCover {
                uri: (!v.trim().is_empty()).then(|| v.to_owned()),
            }])
        }

        fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
            self.visit_str(&v)
        }

        fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(Vec::new())
        }

        fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(Vec::new())
        }

        fn visit_seq<A>(self, mut seq: A) -> Result<Self::Value, A::Error>
        where
            A: serde::de::SeqAccess<'de>,
        {
            let mut out = Vec::new();
            while let Some(item) = seq.next_element::<Option<ArtistCover>>()? {
                if let Some(cover) = item {
                    out.push(cover);
                }
            }
            Ok(out)
        }

        fn visit_map<M>(self, map: M) -> Result<Self::Value, M::Error>
        where
            M: serde::de::MapAccess<'de>,
        {
            let cover =
                ArtistCover::deserialize(serde::de::value::MapAccessDeserializer::new(map))?;
            Ok(vec![cover])
        }
    }

    deserializer.deserialize_any(CoversVisitor)
}

/// Десериализует одиночное поле `cover`, игнорируя `null` и нестандартный массив.
fn de_opt_artist_cover<'de, D>(deserializer: D) -> Result<Option<ArtistCover>, D::Error>
where
    D: Deserializer<'de>,
{
    struct OptCoverVisitor;

    impl<'de> serde::de::Visitor<'de> for OptCoverVisitor {
        type Value = Option<ArtistCover>;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("объект обложки, массив или null")
        }

        fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
            Ok((!v.trim().is_empty()).then(|| ArtistCover {
                uri: Some(v.to_owned()),
            }))
        }

        fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
            self.visit_str(&v)
        }

        fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(None)
        }

        fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(None)
        }

        fn visit_seq<A>(self, mut seq: A) -> Result<Self::Value, A::Error>
        where
            A: serde::de::SeqAccess<'de>,
        {
            let mut first = None;
            while let Some(item) = seq.next_element::<Option<ArtistCover>>()? {
                if first.is_none() {
                    first = item;
                }
            }
            Ok(first)
        }

        fn visit_map<M>(self, map: M) -> Result<Self::Value, M::Error>
        where
            M: serde::de::MapAccess<'de>,
        {
            ArtistCover::deserialize(serde::de::value::MapAccessDeserializer::new(map)).map(Some)
        }
    }

    deserializer.deserialize_any(OptCoverVisitor)
}

/// Профиль пользователя из `GET /account/about`.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AccountAbout {
    pub uid: u64,
    pub login: Option<String>,
    pub public_name: Option<String>,
    pub avatar_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub masked_phone: Option<String>,
    pub has_plus: bool,
    pub service_available: bool,
}

/// Исполнитель трека.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Artist {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    #[serde(deserialize_with = "de_null_string")]
    pub name: String,
    #[serde(
        default,
        deserialize_with = "de_opt_artist_cover",
        skip_serializing_if = "Option::is_none"
    )]
    pub cover: Option<ArtistCover>,
    #[serde(
        default,
        deserialize_with = "de_artist_covers",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub covers: Vec<ArtistCover>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub og_image: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DerivedColors {
    pub accent: Option<String>,
    pub average: Option<String>,
    pub mini_player: Option<String>,
    pub wave_text: Option<String>,
}

/// Альбом трека.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Album {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    pub title: String,
    pub cover_uri: Option<String>,
    #[serde(
        rename = "derivedColors",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub derived_colors: Option<DerivedColors>,
    pub year: Option<u32>,
    pub artists: Vec<Artist>,
    pub track_count: Option<u64>,
    pub content_warning: Option<String>,
    pub release_date: Option<String>,
    pub available: Option<bool>,
    #[serde(rename = "type")]
    pub album_type: Option<String>,
    pub meta_type: Option<String>,
    #[serde(alias = "pinned")]
    pub is_pinned: Option<bool>,
}

/// Альбом с треками по томам (`GET /albums/{id}/with-tracks`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AlbumWithTracks {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    pub title: String,
    pub cover_uri: Option<String>,
    pub volumes: Vec<Vec<Track>>,
}

/// Ответ `GET /artists/{id}/tracks`.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ArtistTracksResponse {
    pub tracks: Vec<Track>,
    pub pager: Option<Pager>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Pager {
    pub page: Option<u32>,
    pub per_page: Option<u32>,
    pub total: Option<u32>,
}

/// Краткая карточка исполнителя в поиске.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SearchArtist {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    #[serde(deserialize_with = "de_null_string")]
    pub name: String,
    #[serde(deserialize_with = "de_opt_artist_cover")]
    pub cover: Option<ArtistCover>,
    #[serde(deserialize_with = "de_artist_covers")]
    pub covers: Vec<ArtistCover>,
    pub og_image: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_liked: Option<bool>,
}

/// Лайкнутые альбомы пользователя и будущие релизы (пресейвы).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LikedAlbums {
    pub albums: Vec<Album>,
    pub upcoming_albums: Vec<Album>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ArtistCover {
    pub uri: Option<String>,
}

/// Краткая сводка по исполнителю из `GET /artists/{id}/brief-info`.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistBriefInfo {
    pub artist: SearchArtist,
    pub last_month_listeners: Option<u64>,
    pub likes_count: Option<u64>,
    pub popular_tracks: Vec<Track>,
}

/// Метаданные аудиотрека.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Track {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    pub title: String,
    pub artists: Vec<Artist>,
    pub albums: Vec<Album>,
    pub duration_ms: Option<u64>,
    pub cover_uri: Option<String>,
    #[serde(
        rename = "backgroundVideoUri",
        alias = "background_video_uri",
        skip_serializing_if = "Option::is_none"
    )]
    pub background_video_uri: Option<String>,
    #[serde(
        rename = "derivedColors",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub derived_colors: Option<DerivedColors>,
    pub available: Option<bool>,
    pub content_warning: Option<String>,
}

impl Track {
    /// Возвращает строку исполнителей через запятую.
    pub fn artists_display(&self) -> String {
        if self.artists.is_empty() {
            return "Неизвестный исполнитель".to_owned();
        }
        self.artists
            .iter()
            .map(|a| a.name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    }

    /// Возвращает ID и имя первого исполнителя (для кликабельного перехода).
    pub fn primary_artist(&self) -> Option<&Artist> {
        self.artists.first()
    }

    /// Возвращает название первого альбома, если оно есть.
    pub fn primary_album(&self) -> Option<&str> {
        self.albums.first().map(|a| a.title.as_str())
    }

    /// Возвращает идентификатор первого альбома.
    pub fn primary_album_id(&self) -> Option<&str> {
        self.albums
            .first()
            .map(|a| a.id.as_str())
            .filter(|id| !id.is_empty())
    }

    /// Возвращает `cover_uri` трека либо обложку первого альбома (игнорируя пустые строки).
    pub fn raw_cover_uri(&self) -> Option<&str> {
        self.cover_uri
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                self.albums
                    .first()
                    .and_then(|a| a.cover_uri.as_deref())
                    .filter(|s| !s.trim().is_empty())
            })
    }

    /// Идентификатор трека в формате `trackId:albumId` для Rotor feedback / queue.
    pub fn feedback_id(&self) -> String {
        match self.primary_album_id() {
            Some(album_id) => format!("{}:{album_id}", self.id),
            None => self.id.clone(),
        }
    }
}

/// Плейлист пользователя.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Playlist {
    pub uid: u64,
    pub owner: Option<PlaylistOwner>,
    pub kind: u64,
    pub title: String,
    pub revision: Option<u64>,
    pub playlist_uuid: Option<String>,
    pub visibility: Option<String>,
    pub track_count: Option<u64>,
    pub cover: Option<PlaylistCover>,
    pub og_image: Option<String>,
    #[serde(alias = "pinned")]
    pub is_pinned: Option<bool>,
    pub tracks: Vec<PlaylistTrackItem>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct PlaylistOwner {
    pub uid: Option<u64>,
    pub login: Option<String>,
}

impl Playlist {
    pub(crate) fn set_owner_uid(&mut self, fallback: u64) {
        self.uid = self
            .owner
            .as_ref()
            .and_then(|owner| owner.uid)
            .filter(|&uid| uid != 0)
            .or((self.uid != 0).then_some(self.uid))
            .unwrap_or(fallback);
    }
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PlaylistCover {
    pub uri: Option<String>,
    pub items_uri: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PlaylistTrackItem {
    #[serde(deserialize_with = "de_id_string")]
    pub id: String,
    pub album_id: Option<u64>,
    pub track: Option<Track>,
}

/// Тело запроса `POST /collection/sync`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CollectionSyncRequest {
    pub liked_tracks: CollectionSyncScope,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CollectionSyncScope {
    pub all_values_required: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct CollectionSyncResponse {
    pub values: CollectionSyncValues,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct CollectionSyncValues {
    pub liked_tracks: Option<LikedTracksSyncBlock>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct LikedTracksSyncBlock {
    pub values: Option<LikedTracksValues>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct LikedTracksValues {
    pub liked: Vec<LikedTrackIdEntry>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct LikedTrackIdEntry {
    #[serde(deserialize_with = "de_id_string")]
    pub track_id: String,
}

/// Ответ `GET /get-file-info` (поля потока).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DownloadInfo {
    pub track_id: Option<String>,
    pub quality: Option<String>,
    pub codec: Option<String>,
    pub bitrate: Option<u32>,
    pub transport: Option<String>,
    pub urls: Vec<String>,
    pub key: Option<String>,
    pub error: Option<String>,
}

/// Ответ классического `GET /tracks/{id}/download-info`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct LegacyDownloadInfoEntry {
    pub codec: String,
    pub bitrate_in_kbps: u32,
    pub preview: bool,
    pub download_info_url: String,
    pub direct: bool,
}

/// Готовая ссылка и параметры аудиопотока трека.
#[derive(Debug, Clone, Serialize)]
pub struct StreamInfo {
    pub track_id: String,
    pub url: String,
    pub mirror_urls: Vec<String>,
    pub codec: String,
    pub quality: String,
    pub bitrate_kbps: Option<u32>,
    pub decrypt_key_hex: Option<String>,
}

/// Смешанный поиск (`GET /search/instant/mixed`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MixedSearchResponse {
    pub results: Vec<MixedSearchItem>,
    #[serde(alias = "isLastPage", alias = "last")]
    pub last_page: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MixedSearchItem {
    #[serde(rename = "type")]
    pub item_type: String,
    pub track: Option<Track>,
    pub album: Option<Album>,
    pub artist: Option<SearchArtist>,
    pub playlist: Option<Playlist>,
}

/// Структурированные результаты поиска для UI.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub has_more: bool,
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<SearchArtist>,
    pub playlists: Vec<Playlist>,
}

/// Ответ `GET /rotor/station/user:onyourwave/tracks` (и аналогичных станций).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RotorTracksResponse {
    pub radio_session_id: Option<String>,
    pub batch_id: Option<String>,
    pub sequence: Vec<RotorSequenceItem>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RotorSequenceItem {
    #[serde(rename = "type")]
    pub item_type: String,
    pub track: Option<Track>,
    #[serde(
        rename = "derivedColors",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub derived_colors: Option<DerivedColors>,
    pub liked: Option<bool>,
}

impl RotorSequenceItem {
    pub fn into_track(self) -> Option<Track> {
        let mut track = self.track?;
        if let Some(colors) = self.derived_colors {
            let track_colors = track
                .derived_colors
                .get_or_insert_with(DerivedColors::default);
            track_colors.accent = track_colors.accent.take().or(colors.accent);
            track_colors.average = track_colors.average.take().or(colors.average);
            track_colors.mini_player = track_colors.mini_player.take().or(colors.mini_player);
            track_colors.wave_text = track_colors.wave_text.take().or(colors.wave_text);
        }
        Some(track)
    }
}

/// Ответ `GET /tracks/{id}/lyrics`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct LyricsResponse {
    pub download_url: Option<String>,
}

/// Ответ `GET /tracks/{id}/supplement`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct SupplementResponse {
    pub lyrics: Option<SupplementLyrics>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct SupplementLyrics {
    pub full_lyrics: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct RevisionResponse {
    pub revision: Option<u64>,
}

#[cfg(test)]
mod wave_colors_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn wave_colors_survive_rotor_conversion_and_serialization() {
        let item: RotorSequenceItem = serde_json::from_value(json!({
            "track": {"id": 42, "derivedColors": {"accent": "#ffee00"},
                "albums": [{"id": 7, "derivedColors": {"average": "#125597"}}]},
            "derivedColors": {"accent": "#aaaaaa", "miniPlayer": "#123456", "waveText": "#ffffff"}
        }))
        .unwrap();
        let track = item.into_track().unwrap();
        let serialized = serde_json::to_value(track).unwrap();
        assert_eq!(serialized["derivedColors"]["accent"], "#ffee00");
        assert_eq!(serialized["derivedColors"]["miniPlayer"], "#123456");
        assert_eq!(serialized["derivedColors"]["waveText"], "#ffffff");
        assert_eq!(
            serialized["albums"][0]["derivedColors"]["average"],
            "#125597"
        );
        let legacy: Track = serde_json::from_value(json!({"id": "43"})).unwrap();
        assert!(legacy.derived_colors.is_none());
    }
}

/// Станция, запущенная с выбранными в аккаунте семенами и настройками.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WaveStation {
    pub seeds: Vec<String>,
    #[serde(default)]
    pub filters: Option<WaveFilters>,
}

/// Фильтры приложения для станции «Моя волна».
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct WaveFilters {
    pub mood_energy: String,
    pub diversity: String,
    pub language: String,
    pub activity: Option<String>,
}

impl Default for WaveFilters {
    fn default() -> Self {
        Self {
            mood_energy: "all".into(),
            diversity: "default".into(),
            language: "any".into(),
            activity: None,
        }
    }
}
