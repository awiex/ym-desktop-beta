# src-tauri — Локальные правила

## Карта файлов
- `src/main.rs` — точка входа (5 строк): `#![windows_subsystem = "windows"]` + вызов `ym_tauri::run_app()`.
- `src/lib.rs` — **2494 строки**: `UiPayload`, трей, SMTC (`souvlaki`), OAuth callback (`state` проверка), все `#[tauri::command]`, файловый лог `app.log` (`init_file_logging` ~L2109), запуск `run_app()` (~L2148).
- `src/autostart.rs` — автозапуск на Windows.
- `src/wallpaper.rs` / `src/interface_font.rs` / `src/local_file.rs` — обои, шрифты, диалоги файлов.
- `src/android.rs` / `src/android_playback.rs` — Android-интеграция (iOS вынесен в `crates/tauri-plugin-ym-ios`).
- `tauri.conf.json`, `tauri.android.conf.json`, `tauri.ios.conf.json` — конфиги платформ.

## Инварианты и экономия контекста
- Не читай `src/lib.rs` целиком — ищи нужную `#[tauri::command]` или функцию через `Select-String`.
- Сохранять `#![windows_subsystem = "windows"]` в `src/main.rs` и `"transparent": false` во всех `tauri*.conf.json`.
- Для медиа-клавиш Windows использовать только SMTC (`souvlaki`); глобальные хуки клавиатуры (`rdev`, `device_query`, `SetWindowsHookEx`) запрещены.
- Не расширять `assetProtocol.scope` в `tauri.conf.json` без необходимости и сохранять `open_js_links_on_click(false)` в opener-плагине.
- Проверять `state` в `token_from_oauth_callback` при любых правках OAuth.
