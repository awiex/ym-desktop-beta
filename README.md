# Sonata Beta

Лёгкий независимый open-source клиент для Яндекс Музыки на Windows и Android (Tauri + ядро на Rust, без Electron).

> Неофициальный некоммерческий клиент, не аффилированный с ООО «Яндекс». [Полное правовое уведомление](#правовое-уведомление)

## Скачать (0.2.1)

| Платформа | Релиз 0.2.1 |
| --- | --- |
| Windows x64 | [Портативный (.exe)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.2.1/Sonata-Beta-windows-x64.exe) (13.3 МБ) |
| Android 8.0 и новее, ARM64 | [Установщик (.apk)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.2.1/Sonata-Beta-android-arm64.apk) (16.5 МБ) |
| iOS (ARM64) | [Пакет (.ipa)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.2.1/Sonata-Beta-ios-arm64.ipa) (4.2 МБ) |

Другие версии доступны в [Releases](https://github.com/awiex/ym-desktop-beta/releases). Установщики доступны для скачивания без входа в GitHub.

> **Установка на iPhone (.ipa):** файл без подписи App Store — ставится через Sideloadly, AltStore, SideStore, TrollStore или ваш сертификат подписи.

> **Windows SmartScreen:** предупреждение «Неизвестный издатель» — это нормально для бесплатного open-source `.exe` без платного EV-сертификата. Нажмите **«Подробнее → Выполнить в любом случае»**. Весь исходный код открыт для проверки в этом репозитории.

> **Совместимость обновлений:** идентификатор приложения (`ru.awiex.yandexmusic.beta`) временно сохранён для бесшовного обновления поверх ранее установленных тестовых сборок и сохранения локальных данных.

## Основные возможности

- **Zero-WebView в трее** — при сворачивании окна WebView выгружается, а звук, сеть и кэш работают нативно на Rust без тяжёлого Chromium.
- **4 WebGL-стиля «Моей волны» и консоль фильтров** — «Шёлк», «Неоновая медуза», «Мембраны» и «Минимал» с быстрым управлением прямо над плеером.
- **4 темы + Liquid Glass** — «Полночь», «OLED Чёрный», «Графит» и «Тёплый винил», эффект жидкого стекла и свои акценты.
- **Кроссфейд и эквалайзер** — плавные переходы между треками, 10-полосный EQ с пресетами и защитой от клиппинга.
- **Локальный офлайн-кэш** — дисковый кэш и сохранение треков на устройстве напрямую через ваш аккаунт.
- **Единый стиль на Windows и Android** — общий интерфейс и настройка оформления на ПК и смартфоне.

## Скриншоты

<table>
  <tr>
    <td align="center" width="74%">
      <img src="docs/screenshots/desktop-wave.jpg" alt="Sonata Beta на Windows — экран Моя волна (стиль Шёлк)" width="100%" />
      <br /><sub>Windows — «Моя волна» (стиль «Шёлк»)</sub>
    </td>
    <td align="center" width="26%">
      <img src="docs/screenshots/android-wave.jpg" alt="Sonata Beta на Android — экран Моя волна" width="100%" />
      <br /><sub>Android — «Моя волна»</sub>
    </td>
  </tr>
</table>

## Правовое уведомление

> **Правовое уведомление (© 2026 awiex).** **Sonata Beta** — независимый некоммерческий open-source клиент. Проект никак не связан, не одобрен и не аффилирован с ООО «Яндекс» и сервисом «Яндекс Музыка». Все товарные знаки, логотипы, аудиозаписи, обложки и тексты принадлежат их законным правообладателям. Приложение не хранит, не проксирует и не распространяет аудиоконтент, не обходит подписку и технические ограничения — воспроизведение и офлайн-кэш работают напрямую через собственный авторизованный аккаунт пользователя. В приложении нет телеметрии и сторонних серверов; сессия хранится локально в защищённом системном хранилище устройства (`keyring`). Программа распространяется по принципу **«как есть» (AS IS)** без каких-либо гарантий.
>
> **Контакты для правообладателей:** [GitHub Issues](https://github.com/awiex/ym-desktop-beta/issues).
>
> [Пользовательское соглашение и правовое уведомление](LICENSE_EULA_RU.txt)

## Подготовка к сборке

Общее ядро находится в `crates/ym-core/`, интерфейс — в `ui/`, код и конфигурация приложений — в `src-tauri/`.

Установите Git и Rust через Rustup. Сборки проверены с Rust `1.100.0` и Tauri CLI `2.13.0`. Установите CLI и откройте корень проекта.

~~~powershell
cargo install tauri-cli --version 2.13.0 --locked
git clone https://github.com/awiex/ym-desktop-beta.git
cd ym-desktop-beta
~~~

## Windows x64

Установите Visual Studio Build Tools с компонентом «Разработка классических приложений на C++», Windows SDK и Microsoft Edge WebView2 Runtime. Запустите команды из **Developer PowerShell for VS** с окружением x64. [Требования Tauri для Windows](https://v2.tauri.app/start/prerequisites/#windows)

~~~powershell
rustup target add x86_64-pc-windows-msvc
cargo tauri build --bundles nsis -- --locked
~~~

Установщик `Sonata Beta_0.2.1_x64-setup.exe` появится в `target/release/bundle/nsis/`.

## Android ARM64

Для сборки на Windows установите JDK 21 (или 17) и через Android Studio SDK Manager добавьте **Android SDK Platform 37**, **Build-Tools 37.0.0**, **Platform-Tools**, **Command-line Tools** и **NDK r27d** (`27.3.13750724`). На Android `reqwest` использует `rustls` (отдельный OpenSSL и Perl не требуются). Проект использует Gradle Wrapper из репозитория. [Настройка Android для Tauri](https://v2.tauri.app/start/prerequisites/#android)

Укажите пути к установленному JDK и SDK, затем из корня проекта соберите APK в PowerShell.

~~~powershell
$env:JAVA_HOME = 'C:\path\to\jdk-21'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = Join-Path $env:ANDROID_HOME 'ndk\27.3.13750724'

rustup target add aarch64-linux-android
cargo tauri android build --target aarch64 --apk --ci
~~~

Команда создаст `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk`. Чтобы установить APK, подпишите его своим ключом Android и проверьте подпись. [Подпись Android-сборок](https://v2.tauri.app/distribute/sign/android/)

~~~powershell
$signer = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0\apksigner.bat'
$apk = 'src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk'
& $signer sign --ks 'C:\path\to\beta-signing.jks' --out 'Sonata-Beta-android-arm64.apk' $apk
& $signer verify --verbose 'Sonata-Beta-android-arm64.apk'
~~~

APK в релизах `0.2.0+` подписан отдельным релизным keystore (`CN=Sonata Beta, O=awiex, C=RU`, APK Signature Scheme v2/v3, SHA-256 сертификата: `ad56481fe46b5b14bcb11de9fa48fdd78c5c0cf97f7495b18bc32422cde7bc95`). Для обновления поверх установленной версии Android требуется тот же ключ подписи.
