# PROJECT_CONTEXT — YM Desktop Beta

Актуальная сводка архитектуры, функционала и ограничений десктопного клиента Яндекс Музыки. Рабочая копия находится в `E:\ym-desktop-beta`.

Автор проекта и издатель Windows-пакета — **awiex**. В настройках приложения отображаются авторская подпись и версия из конфигурации Tauri.

> [!NOTE]
> В корне проекта стартовых `.md`-файлов с ТЗ не было — исходные постановки задач передавались напрямую в чат-сессии (включая внешний стилевой промпт и пошаговые ТЗ), здесь объединено итоговое состояние после сверки с реальным кодом `ym-core`, `ym-tauri` и `ui/`.

---

## 1. Стек технологий

- **Workspace:** Rust `edition = "2024"` (`crates/ym-core` + `src-tauri`).
- **GUI:** Tauri v2 (`tauri = "2.12"` в `Cargo.toml`, `"withGlobalTauri": true`) + ванильный фронтенд (`ui/index.html`, `ui/styles.css`, `ui/app.js` через `window.__TAURI__` без JS-сборщика).
- **Асинхронность и сеть:** `tokio = "1.54"`, `reqwest = "0.13"` с **`native-tls`** и `system-proxy`.
- **Аудио и DSP:** `rodio = "0.23"` (`playback`, `symphonia-mp3`, `symphonia-flac`, `symphonia-aac`, `symphonia-isomp4`) + собственный Biquad EQ / лимитер в `player/dsp.rs`.
- **Discord RPC:** `discord-rich-presence = "1.1"` (`1.1.0` в `Cargo.lock`).
- **Системная интеграция Windows:** `souvlaki = "0.9"` (Windows SMTC медиа-клавиши), `keyring = "4.2"` (хранение OAuth-токена в Windows Credential Manager).
- **Внешние ссылки:** Tauri Opener открывает ссылки Яндекса из меню профиля и официальный веб-плеер из настроек Beta.

---

## 2. Архитектура проекта

```text
ym-desktop-beta/
├── Cargo.toml                        # Корень Rust workspace (crates/ym-core, src-tauri)
├── Cargo.lock                        # Зафиксированные зависимости (в т.ч. discord-rich-presence 1.1.0)
├── PROJECT_CONTEXT.md                # Этот файл (актуальный контекст проекта)
├── .agent/rules/project-rules.md     # Always-On правила проекта для Antigravity
├── crates/ym-core/
│   ├── Cargo.toml                    # Библиотека ядра (API, плеер, DSP, Discord, движок)
│   └── src/
│       ├── lib.rs                    # Публичный API ядра и реэкспорты
│       ├── config.rs                 # Константы API (5.130.1 / Android), EQ_BAND_FREQUENCIES, AudioQuality, EqualizerConfig
│       ├── error.rs                  # YmError, ApiError (format_error_chain "{:#}"), AuthError, PlayerError
│       ├── auth.rs                   # TokenStore (keyring) и OAuth URL / извлечение access_token
│       ├── settings.rs               # AppSettings (%AppData%/ym-desktop-beta/settings.json), миграция и effective_discord_client_id()
│       ├── audio_cache.rs            # Дисковый LRU-кэш аудио в %AppData%/ym-desktop-beta/audio_cache
│       ├── offline.rs                # Офлайн-треки и подтверждённый профиль с Плюсом
│       ├── api/
│       │   ├── mod.rs                # YandexMusicClient: send_raw_value, get-file-info (HMAC + AES-CTR encraw), download-info XML, поиск, Wave, lyrics
│       │   ├── landing.rs            # Главная лента, новинки и чарт
│       │   └── models.rs             # Модели Track, Album, Playlist, AccountAbout, SearchResults с #[serde(default)]
│       ├── player/
│       │   ├── mod.rs                # AudioHandle (поток ym-audio-thread), rodio::Player, 250ms тикер, seek/volume
│       │   ├── dsp.rs                # SharedDsp и EqualizerSource (Pre-amp -6 dB, 10x Biquad peaking EQ, RMS norm, пост-лимитер)
│       │   └── queue.rs              # PlayQueue, RepeatMode (None/All/One), insert_next, append_unique_tracks
│       ├── discord/
│       │   └── mod.rs                # DiscordRpcHandle (изолированный blocking worker), DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"
│       └── engine/
│           └── mod.rs                # AppEngine: команды и события, двухуровневый кэш, префетч, дозагрузка Волны
├── src-tauri/
│   ├── Cargo.toml
│   ├── build.rs
│   ├── tauri.conf.json               # ru.awiex.yandexmusic.beta, "transparent": false, пакет NSIS
│   ├── capabilities/default.json
│   ├── icons/                        # Векторный исходник 1024×1024, PNG и Windows ICO
│   └── src/
│       ├── main.rs                   # #![windows_subsystem = "windows"], app.log, SMTC, трей, команды Tauri и ym://state
│       ├── local_file.rs             # Диалоги выбора локальных файлов
│       ├── wallpaper.rs              # Импорт обоев и хранение настроек
│       └── interface_font.rs         # Системный и импортированный шрифт
└── ui/
    ├── index.html                    # Вёрстка: сайдбар, #wave-view, #collection-view, #queue-panel, #lyrics-panel, модалки EQ/настроек/логов
    ├── styles.css                    # Тёмная тема, компактный сайдбар, сфера Волны, glassmorphism-теги, кастомный скроллбар и контекстное меню
    ├── app.js                        # UI-состояние, меню профиля и настройки, LRC-парсер, SVG АЧХ
    └── wave-*.js                     # Визуализация «Моей волны» и отрисовка поля
```

### Поток данных и независимость очереди
- UI вызывает Tauri-команды -> `AppCommand` в `AppEngine` (`tokio::sync::mpsc`) -> `EngineEvent` (`tokio::sync::broadcast`) -> `UiPayload` по событию `"ym://state"`.
- **Просмотр vs Очередь:** загрузка «Мне нравится» (`LoadLikedTracks { autoplay: false }`), плейлистов (`LoadPlaylist { autoplay: false }`), альбомов и артистов отправляет `EngineEvent::ViewTracksLoaded` (`state.browseTracks`) и **не перезаписывает** `self.queue` / `wave_active`. Воспроизведение меняется только при явном клике на трек (`play_tracks`), нажатии Play на карточке (`autoplay: true`), запуске «Моей волны» или переключении её тега.

---

## 3. Реализовано и работает `[x]`

- [x] **Авторизация и безопасность:** вход через встроенное OAuth WebView-окно Яндекс ID или вставку токена/redirect URL, безопасное хранение в системном `keyring`.
- [x] **Аудиопоток и форматы.** Получение потока через подписанный `/get-file-info`, расшифровка `encraw` AES-128-CTR и запасной путь через `/tracks/{id}/download-info` (XML + MD5-подпись). Доступны `Lossless` (FLAC), `Hq` (320 kbps), `Nq` и `Lq`. RAM-кэш хранит до восьми треков и поддерживает предварительную загрузку следующего.
- [x] **Дисковый кэш.** Байты трека после успешного открытия декодером сохраняются в `%AppData%/ym-desktop-beta/audio_cache`. Ключ учитывает аккаунт, ID трека и выбранное качество. При повторном воспроизведении плеер проверяет размер и SHA-256 и передаёт локальные байты декодеру через `Cursor`. Повреждённая запись удаляется, загрузка продолжается по сети. Запись публикуется атомарным переименованием временного файла. Кэш обновляет метку последнего доступа и удаляет самые старые записи при переполнении. В «Системе и аккаунте» виден объём кэша, есть очистка и выбор лимита (Выкл, 512 МБ, 1 ГБ по умолчанию, 2 ГБ, 5 ГБ).
- [x] **Меню профиля.** Показывает аккаунт и статус Плюса, открывает настройки и сайты Яндекса, переключает сторону панели и запрашивает подтверждение перед сменой аккаунта.
- [x] **Офлайн-воспроизведение.** Загруженные треки и обложки хранятся отдельно от LRU-кэша и привязаны к аккаунту с подтверждённой подпиской Плюс.
- [x] **Бесконечная «Моя волна»:** загрузка `/rotor/station/user:onyourwave/tracks`, автодозагрузка при `remaining_after_current() <= 2`, отправка фидбека (`radioStarted`, `trackStarted`, `trackFinished`, `skip`), переключение настроений через `POST /rotor/station/user:onyourwave/settings2` (`Бодрое`, `Популярное`, `Незнакомое`, `Спокойное`, `Для работы`).
- [x] **Экран «Моя волна».** Сохраняет состояние при переходе между вкладками. В центре живого Canvas-облака расположены Play/Pause и кнопка настройки с активными тегами. Фильтры применяются сразу и сбрасываются из капсулы. Дизлайк удаляет трек из «Мне нравится» и переключает воспроизведение на следующий трек.
- [x] **Темы и боковая панель.** Боковая панель сворачивается до 68 px и может располагаться с любой стороны. В настройках есть пресеты и системная палитра для произвольного цвета с пипеткой в поддерживаемом WebView. Цвет акцента применяется сразу, контраст иконок рассчитывается автоматически. Дополнительные переключатели перекрашивают облако и капсулу трека или заменяют анимацию статичным свечением. Настройки оформления хранятся в `localStorage`.
- [x] **Обои.** Изображения, GIF и зацикленные MP4/WebM импортируются через диалог Windows в `%AppData%/ym-desktop-beta/wallpapers` и открываются через Tauri asset-протокол. Настройки затемнения, размытия и прозрачности панелей сохраняются в `wallpaper.json`. Интерфейс показывает предпросмотр, а видео ставится на паузу в трее и при сворачивании окна.
- [x] **Коллекция и плейлисты.** Есть раздел «Мне нравится» с мгновенным обновлением строк и счётчиков, страницы альбомов и артистов и карточки плейлистов в коллекции. Собственный плейлист можно создать с публичной или приватной видимостью и удалить с подтверждением. Треки добавляются через контекстное меню и удаляются из собственного плейлиста с проверкой ревизии и позиции.
- [x] **Очередь и пагинация.** Очередь поддерживает удаление треков, очистку с сохранением текущего и перетаскивание с корректным смещением индекса активного трека. В поиске подгружаются следующие страницы треков, альбомов, артистов и плейлистов. На странице артиста есть подгрузка треков.
- [x] **Системный трей.** Открывает окно, управляет паузой и переключением треков, показывает текущий трек в подсказке. При включённой настройке закрытие окна скрывает его в трей. Выход из меню завершает приложение и закрывает Discord RPC.
- [x] **Сессия плеера.** `player-session.json` хранит очередь, позицию и режимы повтора/перемешивания. Последний раздел хранится отдельно для каждого аккаунта в `localStorage`. При запуске сессия восстанавливается на паузе.
- [x] **Живой караоке-текст (LRC):** загрузка `/tracks/{id}/lyrics` и fallback `/supplement`, разбор таймкодов `[mm:ss.xx]` / `[mm:ss.xxx]` (включая несколько на строку и `[offset:...]`), очистка тегов, подсветка активной строки белым (`opacity: 0.45` у неактивных), автоцентрирование `scrollIntoView({ behavior: 'smooth', block: 'center' })` и перемотка по клику на строку.
- [x] **10-полосный эквалайзер и антиклиппинг:** полосы `60Hz`, `170Hz`, `310Hz`, `600Hz`, `1kHz`, `3kHz`, `6kHz`, `12kHz`, `14kHz`, `16kHz`, интерактивная SVG-кривая АЧХ в реальном времени, выбор качества потока, нормализация, 9 пресетов (вкл. смягчённый `Большой зал`: `[4.5, 3.5, 2.0, 0.0, -1.5, -1.5, 0.0, 2.5, 4.0, 4.5]`), Pre-amp `-6 dB` (`0.5`) при подъёме полос и пост-лимитер (`threshold: -2 dB`, `knee: 6`, `ratio: 12`, `attack: 3 ms`, `release: 150 ms`).
- [x] **Логарифмическая громкость:** кривая `Math.pow(slider_value, 2.5)`, прокрутка колёсиком мыши по зоне громкости и кнопка Mute.
- [x] **Нативный десктоп и логи:** отключённое браузерное контекстное меню, `user-select: none` вне полей ввода, тёмные скроллбары, `#![windows_subsystem = "windows"]` (без окна CMD в debug и release), медиа-клавиши через `souvlaki` SMTC, запись логов в `app.log` рядом с `.exe` и встроенный просмотрщик `Логи` в UI.
- [x] **Discord Rich Presence:** `discord-rich-presence = "1.1"` (`v1.1.0`), `DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"` (поле в настройках пустое по умолчанию как опциональный override), `ActivityType::Listening` с прогресс-баром (`start` / `end` в секундах), `details`, `state`, обложка `https://.../300x300` без дублирования протокола, `.small_image("ym_logo").small_text("Яндекс Музыка")`, `clear_activity()` на паузе и `INFO`-логирование `large_image`.

---

## 4. Критически важные ограничения (НЕ ЛОМАТЬ)

1. **Никаких глобальных low-level хуков клавиатуры и прозрачности окна:**
   - Запрещено добавлять `rdev`, `device_query`, `SetWindowsHookEx` и т.п. — они вызывают фризы `Alt+Tab` и клавиши `Win` на Windows. Для медиа-кнопок использовать только Windows SMTC (`souvlaki`).
   - В `src-tauri/tauri.conf.json` обязательно сохранять `"transparent": false`.
2. **Сеть (`reqwest`) и JSON-парсинг API:**
   - `reqwest` должен собираться с `native-tls` (не `rustls`), с таймаутом `15s` и заголовками `User-Agent: Yandex-Music-API` и `X-Yandex-Music-Client: YandexMusicAndroid/24023621` (и `DESKTOP_CLIENT_HEADER` `YandexMusicDesktopAppWindows/5.130.1` для `/get-file-info`, `/lyrics`, `/collection/sync`).
   - Ошибки сети выводить полной цепочкой через `{:#}` (`format_error_chain` в `error.rs`).
   - Не возвращать `#[serde(untagged)]` для `ApiEnvelope`: парсить ответ сначала в `serde_json::Value`, проверять поле `"error"`, затем извлекать `"result"` через `serde_json::from_value`. Все поля моделей, которые могут отсутствовать, помечать `#[serde(default)]` и `Option<T>`.
3. **Discord RPC:**
   - Не откатывать `discord-rich-presence` ниже `"1.1"` (нужны `ActivityType::Listening` и поля `Assets::small_image` / `small_text`).
   - Не менять `DEFAULT_DISCORD_CLIENT_ID = "1578804661425537216"`.
   - Не вызывать `client.close()`, если `self.connected == false`; не слать фиктивный статус «В меню» при старте; при пустом `cover_uri` у трека опираться на `albums[0].cover_uri` и никогда не отдавать `"https://"`.
4. **Windows-консоль, аудио и очередь:**
   - В `src-tauri/src/main.rs` сохранять `#![windows_subsystem = "windows"]` безусловно.
   - В `player/dsp.rs` не убирать Pre-amp `-6 dB` и пост-лимитер — иначе пресеты с подъёмом баса снова будут клиппить.
   - Не привязывать `LoadLikedTracks` / `LoadPlaylist` (`autoplay = false`) / `OpenAlbum` / `OpenArtist` к перезаписи `self.queue` и сбросу `wave_active`.
   - Сборка и тесты Windows запускаются в окружении MSVC (`vcvars64.bat`). Команда `cargo test --workspace` проверяет весь workspace, а `cargo build --release -p ym-tauri` собирает `target/release/ym-tauri-beta.exe`.

---

## 5. Beta для Windows

Исполняемый файл Beta — E:\ym-desktop-beta\target\release\ym-tauri-beta.exe. Сборка выполняется в E:\ym-desktop-beta в среде MSVC командой cargo build --release.

Beta хранит настройки, обои, сессию, офлайн-библиотеку и аудиокэш в %AppData%/ym-desktop-beta, использует отдельное хранилище OAuth ym-desktop-beta и собственный профиль WebView2 %LocalAppData%/ru.awiex.yandexmusic.beta.

Подписка определяется по /account/status. Режим веб-версии включён для аккаунтов без Плюса и доступен вручную для Plus. В этом режиме выполняется одиночный запрос LQ с лимитом 192 кбит/с, аудио буферизуется в оперативной памяти перед передачей плееру, а скачанное и дисковый кэш недоступны. При отказе сервера можно открыть официальный веб-плеер из настроек Beta.

## 6. Бэклог `[ ]`

- [ ] **Офлайн-каталог.** Сохранение метаданных плейлистов для просмотра всей библиотеки без сети.
- [ ] **Мини-плеер.** Отдельный компактный режим окна.
- [ ] **Новые разделы.** Подкасты и книги.
