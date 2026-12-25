# ym-core — Локальные правила

## Карта модулей
- `src/lib.rs` — публичные реэкспорты ядра.
- `src/config.rs` — константы API (`5.130.1`), `EQ_BAND_FREQUENCIES`, `AudioQuality`, `EqualizerConfig`.
- `src/error.rs` — `YmError`, `ApiError` (`format_error_chain` `{:#}`), `AuthError`, `PlayerError`.
- `src/auth.rs` — `TokenStore` (`keyring` / Android & iOS native stores), OAuth URL и разбор redirect.
- `src/settings.rs` — `AppSettings` (`%AppData%/ym-desktop-beta/settings.json`).
- `src/audio_cache.rs` — дисковый LRU-кэш аудио (SHA-256, атомарное переименование).
- `src/offline.rs` — офлайн-треки и проверка подписки Плюс.
- `src/api/` — `mod.rs` (2285 строк: HTTP, `get-file-info`, AES-CTR `encraw`, XML fallback, поиск, Wave, lyrics), `landing.rs`, `pins.rs`, `models.rs`.
- `src/player/` — `mod.rs` (1341 строка: `AudioHandle`, `rodio`, кроссфейд/префетч), `dsp.rs` (10-полосный EQ, Pre-amp `-6 dB`, пост-лимитер), `flac.rs` (прогрессивный буфер FLAC), `queue.rs`.
- `src/discord/mod.rs` — Discord RPC worker (`discord-rich-presence = "1.1"`).
- `src/engine/mod.rs` — **4320 строк** (`AppCommand` ~L43, `EngineEvent` ~L447, `SessionWriter` ~L678, `AppEngine` ~L1086, `#[cfg(test)]` ~L4201).

## Правила экономии контекста и инварианты
- Не читай `engine/mod.rs` и `api/mod.rs` целиком: сначала ищи якорь через `Select-String` (или скилл `ym-scout`) и читай узкий диапазон.
- `self.queue` отделена от просмотра разделов (`ViewTracksLoaded`): `LoadLikedTracks` / `LoadPlaylist` (`autoplay = false`) / `OpenAlbum` / `OpenArtist` не должны перезаписывать очередь или сбрасывать `wave_active`.
- `reqwest`: оставлять `native-tls` (на Android — `native-tls-vendored`). Ответы API Яндекса парсить через `serde_json::Value` (проверка `"error"`, затем `"result"`), без `#[serde(untagged)]`; опциональные поля моделей — с `#[serde(default)]` и `Option<T>`.
- `discord/mod.rs`: сохранять `ActivityType::Listening`, `.small_image("ym_logo")`, `DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"`. Не вызывать `client.close()`, если не подключён; при пустом `cover_uri` опираться на `albums[0].cover_uri`.
- `player/dsp.rs`: не убирать Pre-amp `-6 dB` (`0.5` при `has_eq_boost`) и `apply_limiter`.
- В новом коде избегать `.unwrap()` / `.expect()` (кроме тестов) — в release включён `panic = "abort"`.
