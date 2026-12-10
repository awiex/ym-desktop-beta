# Яндекс Музыка Beta

Бета-версия клиента Яндекс Музыки для Windows и Android на Rust и Tauri. Общее ядро находится в `crates/ym-core/`, интерфейс — в `ui/`, код и конфигурация приложений — в `src-tauri/`.

> **Неофициальный проект.** YM Desktop Beta — независимый клиент, который разработал awiex для личного некоммерческого использования. Названия «Яндекс» и «Яндекс Музыка» обозначают сервис и товарные знаки их правообладателей.
>
> [Пользовательское соглашение и правовое уведомление](LICENSE_EULA_RU.txt)


## Скачать установщики

| Платформа | Предварительный релиз 0.1.0 |
| --- | --- |
| Windows x64 | [Установщик NSIS (.exe)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.1.0/ym-desktop-beta-0.1.0-windows-x64-setup.exe) |
| Android 8.0 и новее, ARM64 | [Установщик (.apk)](https://github.com/awiex/ym-desktop-beta/releases/download/v0.1.0/ym-desktop-beta-0.1.0-android-arm64.apk) |

Другие версии доступны в [Releases](https://github.com/awiex/ym-desktop-beta/releases). Для скачивания войдите в GitHub под аккаунтом с доступом к приватному репозиторию.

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

Установщик `Яндекс Музыка Beta_0.1.0_x64-setup.exe` появится в `target/release/bundle/nsis/`.

## Android ARM64

Для сборки на Windows установите JDK 17 и через Android Studio SDK Manager добавьте **Android SDK Platform 37**, **Build-Tools 37.0.0**, **Platform-Tools**, **Command-line Tools** и **NDK r28c** (`28.2.13676358`). Проект использует Gradle Wrapper из репозитория. [Настройка Android для Tauri](https://v2.tauri.app/start/prerequisites/#android)

Для проверенного варианта сборки подготовьте статический OpenSSL 3.6.3 для Android ARM64 с API 26. Готовый каталог должен содержать `include/openssl/`, `lib/libcrypto.a` и `lib/libssl.a`. При сборке OpenSSL из исходников используйте NDK Clang и конфигурацию `android-arm64 -D__ANDROID_API__=26 no-shared`. [Инструкция OpenSSL для Android](https://github.com/openssl/openssl/blob/openssl-3.6.3/NOTES-ANDROID.md)

Укажите пути к установленному JDK, SDK и OpenSSL, затем из корня проекта соберите APK в PowerShell.

~~~powershell
$env:JAVA_HOME = 'C:\path\to\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = Join-Path $env:ANDROID_HOME 'ndk\28.2.13676358'
$env:OPENSSL_DIR = 'C:\path\to\openssl-arm64'
$env:OPENSSL_STATIC = '1'
$env:OPENSSL_NO_VENDOR = '1'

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

APK в релизе `0.1.0` подписан тестовым ключом Android SDK. Для обновления поверх установленной версии Android требуется тот же ключ подписи.
