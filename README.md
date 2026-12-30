# Sonata Beta

Независимый клиент для Windows и Android на Rust и Tauri. Общее ядро находится в `crates/ym-core/`, интерфейс — в `ui/`, код и конфигурация приложений — в `src-tauri/`.

> **Правовое уведомление (© 2026 awiex).** **Sonata Beta** — независимый некоммерческий open-source клиент. Проект никак не связан, не одобрен и не аффилирован с ООО «Яндекс» и сервисом «Яндекс Музыка». Все товарные знаки, логотипы, аудиозаписи, обложки и тексты принадлежат их законным правообладателям. Приложение не хранит, не проксирует и не распространяет аудиоконтент, не обходит подписку и технические ограничения — воспроизведение и офлайн-кэш работают напрямую через собственный авторизованный аккаунт пользователя. В приложении нет телеметрии и сторонних серверов; сессия хранится локально в защищённом системном хранилище устройства (`keyring`). Программа распространяется по принципу **«как есть» (AS IS)** без каких-либо гарантий.
>
> **Контакты для правообладателей:** [GitHub Issues](https://github.com/awiex/ym-desktop-beta/issues).
>
> [Пользовательское соглашение и правовое уведомление](LICENSE_EULA_RU.txt)

## Скачать установщики

| Платформа | Предварительный релиз 0.2.0 |
| --- | --- |
| Windows x64 | [Портативный (.exe)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.2.0/Sonata-Beta-windows-x64.exe) |
| Android 8.0 и новее, ARM64 | [Установщик (.apk)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.2.0/Sonata-Beta-android-arm64.apk) |

Другие версии доступны в [Releases](https://github.com/awiex/ym-desktop-beta/releases). Установщики доступны для скачивания без входа в GitHub.

> **Совместимость обновлений:** идентификатор приложения (`ru.awiex.yandexmusic.beta`) временно сохранён для бесшовного обновления поверх ранее установленных тестовых сборок и сохранения локальных данных.

## Подготовка к сборке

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

Установщик `Sonata Beta_0.2.0_x64-setup.exe` появится в `target/release/bundle/nsis/`.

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
& $signer sign --ks 'C:\path\to\beta-signing.jks' --out 'ym-desktop-beta-android-arm64.apk' $apk
& $signer verify --verbose 'ym-desktop-beta-android-arm64.apk'
~~~

APK в релизе `0.2.0` подписан тестовым ключом Android SDK. Для обновления поверх установленной версии Android требуется тот же ключ подписи.
