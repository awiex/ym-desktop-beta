---
trigger: always_on
description: Компактные правила и критические ограничения проекта YM Desktop Beta (Rust + Tauri v2)
---

# Правила рабочей области YM Desktop Beta

- **Экономия контекста:** не читай `PROJECT_CONTEXT.md`, `ui/app.js`, `styles.css`, `crates/ym-core/src/engine/mod.rs`, `api/mod.rs` и `src-tauri/src/lib.rs` целиком. Сначала опирайся на локальные `AGENTS.md` в `crates/ym-core/`, `src-tauri/` и `ui/` и ищи нужные строки через `Select-String` (или скилл `ym-scout`). `PROJECT_CONTEXT.md` открывай по нужной секции только для широкого контекста/истории.
- **Скиллы по запросу:** `ym-scout` (поиск по большим файлам на `flash`), `ym-build-verify` (MSVC-сборка/тесты и короткий разбор логов), `ym-diff-review` (ревью только по `git diff`).
- **Проверка инвариантов (0 токенов):** после правок в коде или конфигах запускай `scripts/check-invariants.ps1 -Scope diff` (или `-Scope full`).

## Архитектура вкратце
- `crates/ym-core`: ядро (`api/`, `auth.rs`, `config.rs`, `settings.rs`, `audio_cache.rs`, `offline.rs`, `player/` вкл. `flac.rs` и `dsp.rs`, `discord/`, `engine/`).
- `src-tauri`: `src/main.rs` (`#![windows_subsystem = "windows"]`) -> `src/lib.rs` (команды Tauri, трей, SMTC `souvlaki`, OAuth, `app.log`, мост `ym://state`), плюс `android*.rs` и `crates/tauri-plugin-ym-ios`.
- `ui/`: ванильный фронтенд без сборщика (`index.html`, `styles.css`, `android.css`, `app.js`, `wave-*.js` через `window.__TAURI__`).
- Очередь плеера (`self.queue`) отделена от просмотра разделов (`ViewTracksLoaded` / `state.browseTracks`) — переключение вкладок не должно сбрасывать активный трек или «Мою волну».

## Критические ограничения (НЕ ЛОМАТЬ)
- Не добавлять глобальные хуки клавиатуры (`rdev`, `device_query`, `SetWindowsHookEx`) и не включать `"transparent": true` в `src-tauri/tauri*.conf.json`.
- В `reqwest` оставлять `native-tls` (Android: `native-tls-vendored`); ответы API Яндекса парсить через `serde_json::Value` (`"error"`, затем `"result"`) без `#[serde(untagged)]`, с `#[serde(default)]` и `Option<T>`.
- В Discord RPC: `discord-rich-presence = "1.1"`, `ActivityType::Listening`, `small_image("ym_logo")`, `DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"`.
- Сохранять Pre-amp `-6 dB` (`0.5`) и пост-лимитер в `crates/ym-core/src/player/dsp.rs`.
- На Windows сборку и тесты запускать в среде MSVC (`vcvars64.bat`): `cargo test --workspace` и `cargo build -p ym-tauri`.
