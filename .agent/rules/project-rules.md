---
trigger: always_on
description: Контекст, архитектура и критические ограничения проекта YM Desktop (Яндекс Музыка на Rust + Tauri v2)
---

# Правила рабочей области YM Desktop

Перед крупными изменениями или отладкой прочитай [PROJECT_CONTEXT.md](../../PROJECT_CONTEXT.md) в корне проекта.

## Архитектура вкратце
- `crates/ym-core`: бизнес-логика и асинхронный движок (`api/`, `auth.rs`, `config.rs`, `settings.rs`, `player/`, `discord/`, `engine/`).
- `src-tauri/src/main.rs`: точка входа Tauri v2 (`#![windows_subsystem = "windows"]`), файловый лог `app.log`, медиа-кнопки Windows SMTC (`souvlaki`) и мост событий `ym://state`.
- `ui/`: фронтенд без сборщика (`index.html`, `styles.css`, `app.js` через `window.__TAURI__`).
- Очередь плеера (`self.queue`) отделена от просмотра разделов (`ViewTracksLoaded` / `state.browseTracks`) — переключение вкладок не должно сбрасывать активный трек или «Мою волну».

## Критические ограничения (НЕ ЛОМАТЬ)
- Не добавлять низкоуровневые глобальные хуки клавиатуры (`rdev`, `device_query`, `SetWindowsHookEx`) и не включать `"transparent": true` в `src-tauri/tauri.conf.json` — иначе ломаются `Alt+Tab` и клавиша `Win`.
- В `reqwest` оставлять `native-tls`; ответы API Яндекса парсить через `serde_json::Value` (проверка `"error"`, затем `"result"`) без `#[serde(untagged)]`, с `#[serde(default)]` и `Option<T>` в моделях.
- В Discord RPC использовать `discord-rich-presence = "1.1"`, `ActivityType::Listening`, `small_image("ym_logo")` и встроенный `DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"`.
- Сохранять Pre-amp `-6 dB` и пост-лимитер в `crates/ym-core/src/player/dsp.rs` для защиты от клиппинга EQ.
- На Windows сборку и тесты запускать в среде MSVC (`vcvars64.bat`): `cargo test --workspace` и `cargo build -p ym-tauri`.
