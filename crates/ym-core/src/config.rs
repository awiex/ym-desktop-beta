use serde::{Deserialize, Serialize};

/// Константы API Яндекс Музыки.
pub const API_BASE_URL: &str = "https://api.music.yandex.ru";
pub const OAUTH_AUTHORIZE_URL: &str = "https://oauth.yandex.ru/authorize";
pub const OAUTH_CLIENT_ID: &str = "97fe03033fa34407ac9bcf91d5afed5b";
pub const PASSPORT_ORIGIN: &str = "music_desktop";

/// Основные заголовки для общих запросов к API.
pub const API_USER_AGENT: &str = "Yandex-Music-API";
pub const ANDROID_CLIENT_HEADER: &str = "YandexMusicAndroid/24023621";

/// Заголовок десктопного клиента 5.130.1 для подписанных запросов `/get-file-info` и `/lyrics`.
#[cfg(target_os = "windows")]
pub const DESKTOP_CLIENT_HEADER: &str = "YandexMusicDesktopAppWindows/5.130.1";
#[cfg(target_os = "macos")]
pub const DESKTOP_CLIENT_HEADER: &str = "YandexMusicDesktopAppMacOS/5.130.1";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub const DESKTOP_CLIENT_HEADER: &str = "YandexMusicDesktopAppLinux/5.130.1";

/// Секретный ключ для HMAC-SHA256 подписи `/get-file-info` и `/lyrics` (версия 5.130.1).
#[cfg(target_os = "windows")]
pub const FILE_INFO_SECRET_KEY: &str = "kzqU4XhfCaY6B6JTHODeq5";
#[cfg(target_os = "macos")]
pub const FILE_INFO_SECRET_KEY: &str = "uz0zSpaYCLmgk6C7YLdo5F";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub const FILE_INFO_SECRET_KEY: &str = "uVNvVMAvdrvjtwN0VlhEt2";

/// Соль MD5 для классического `/tracks/{id}/download-info`.
pub const LEGACY_SIGN_SALT: &str = "XGRlBW9FXlekgbPrRHuSiA";

/// Идентификаторы системного хранилища токена.
pub const APP_DATA_NAME: &str = "ym-desktop-beta";
pub const KEYRING_SERVICE: &str = APP_DATA_NAME;
pub const KEYRING_USER: &str = "yandex-oauth-token";

/// Частоты 10-полосного эквалайзера (Гц).
pub const EQ_BAND_FREQUENCIES: [f32; 10] = [
    60.0, 170.0, 310.0, 600.0, 1000.0, 3000.0, 6000.0, 12000.0, 14000.0, 16000.0,
];

/// Качество аудиопотока.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AudioQuality {
    #[default]
    Lossless,
    Hq,
    Nq,
    Lq,
    SmartPreview,
    Preview,
}

impl AudioQuality {
    pub const fn as_api_str(self) -> &'static str {
        match self {
            Self::Lossless => "lossless",
            Self::Hq => "hq",
            Self::Nq => "nq",
            Self::Lq => "lq",
            Self::SmartPreview => "smart_preview",
            Self::Preview => "preview",
        }
    }

    pub fn fallback_chain(self) -> &'static [AudioQuality] {
        match self {
            Self::Lossless => &[
                Self::Lossless,
                Self::Hq,
                Self::Nq,
                Self::Lq,
                Self::SmartPreview,
                Self::Preview,
            ],
            Self::Hq => &[
                Self::Hq,
                Self::Nq,
                Self::Lq,
                Self::SmartPreview,
                Self::Preview,
            ],
            Self::Nq => &[Self::Nq, Self::Lq, Self::SmartPreview, Self::Preview],
            Self::Lq => &[Self::Lq, Self::SmartPreview, Self::Preview],
            Self::SmartPreview => &[Self::SmartPreview, Self::Preview],
            Self::Preview => &[Self::Preview],
        }
    }
}

/// Параметры 10-полосного эквалайзера и нормализации громкости.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct EqualizerConfig {
    pub enabled: bool,
    pub normalize_volume: bool,
    /// Ручной уровень в дБ перед выходным лимитером.
    pub preamp_db: f32,
    pub preset_name: String,
    /// Усиление в дБ (`-12.0 ..= 12.0`) для полос 60Hz..16kHz.
    pub bands_db: [f32; 10],
}

impl Default for EqualizerConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            normalize_volume: false,
            preamp_db: 0.0,
            preset_name: "По умолчанию".to_owned(),
            bands_db: [0.0; 10],
        }
    }
}
