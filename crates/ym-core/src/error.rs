use std::error::Error as StdError;
use thiserror::Error;

/// Собирает полную цепочку причин ошибки (аналог `format!("{:#}", err)` в `anyhow`),
/// чтобы не терять детали DNS, TLS, прокси или таймаута.
pub fn format_error_chain(err: &dyn StdError) -> String {
    let mut parts = vec![err.to_string()];
    let mut cur = err.source();
    while let Some(src) = cur {
        let msg = src.to_string();
        if parts.last().is_none_or(|prev| prev != &msg) {
            parts.push(msg);
        }
        cur = src.source();
    }
    parts.join(": ")
}

/// Единый тип ошибок ядра приложения.
#[derive(Debug, Error)]
pub enum YmError {
    #[error("ошибка авторизации: {0}")]
    Auth(#[from] AuthError),

    #[error("ошибка API Яндекс Музыки: {0}")]
    Api(#[from] ApiError),

    #[error("ошибка аудиоплеера: {0}")]
    Player(#[from] PlayerError),

    #[error("ошибка Discord RPC: {0}")]
    Discord(#[from] DiscordError),
}

/// Ошибки работы с OAuth-токеном и системным хранилищем ключей.
#[derive(Debug, Error)]
pub enum AuthError {
    #[error("токен не найден в системном хранилище")]
    TokenNotFound,

    #[error("некорректный redirect URL или отсутствует access_token")]
    InvalidRedirectUrl,

    #[error("ошибка доступа к keyring: {0}")]
    Keyring(#[from] keyring::Error),

    #[error("ошибка разбора URL: {0}")]
    UrlParse(#[from] url::ParseError),
}

/// Ошибки HTTP-клиента и протокола API Яндекс Музыки.
#[derive(Debug, Error)]
pub enum ApiError {
    #[error("сетевая ошибка: {0}")]
    HttpChain(String),

    #[error("невалидный HTTP-заголовок: {0}")]
    InvalidHeader(#[from] reqwest::header::InvalidHeaderValue),

    #[error("сервер отклонил токен (401 Unauthorized)")]
    Unauthorized,

    #[error("сервер вернул статус {status}: {body}")]
    UnexpectedStatus { status: u16, body: String },

    #[error("API вернул ошибку: {0}")]
    ServerMessage(String),

    #[error("Трек недоступен в базовом веб-качестве")]
    WebTrackUnavailable,

    #[error("не найден поток для трека {track_id}")]
    NoStreamUrls { track_id: String },

    #[error("поток зашифрован (encraw), но ключ расшифровки отсутствует")]
    EncryptedStreamUnsupported,

    #[error("ошибка разбора JSON: {0}")]
    Json(String),

    #[error("ошибка разбора XML download-info: {0}")]
    XmlParse(String),

    #[error("ошибка криптографии: {0}")]
    Crypto(String),
}

impl ApiError {
    pub(crate) fn is_web_access_limited(&self) -> bool {
        let message = match self {
            Self::WebTrackUnavailable
            | Self::NoStreamUrls { .. }
            | Self::UnexpectedStatus {
                status: 402 | 403 | 404 | 429 | 451,
                ..
            } => return true,
            Self::ServerMessage(message) | Self::UnexpectedStatus { body: message, .. } => {
                message.to_lowercase()
            }
            _ => return false,
        };
        [
            "subscription",
            "not available",
            "unavailable",
            "forbidden",
            "skip",
            "limit",
            "подпис",
            "недоступ",
            "лимит",
        ]
        .iter()
        .any(|hint| message.contains(hint))
    }
}

impl From<reqwest::Error> for ApiError {
    fn from(err: reqwest::Error) -> Self {
        Self::HttpChain(format_error_chain(&err))
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(err: serde_json::Error) -> Self {
        Self::Json(err.to_string())
    }
}

/// Ошибки аудиоподсистемы.
#[derive(Debug, Error)]
pub enum PlayerError {
    #[error("не удалось открыть аудиоустройство: {0}")]
    DeviceInit(String),

    #[error("не удалось декодировать аудиопоток: {0}")]
    Decode(String),

    #[error("перемотка не поддерживается для текущего источника: {0}")]
    Seek(String),

    #[error("внутренний канал аудиопотока закрыт")]
    ChannelClosed,
}

/// Ошибки интеграции с Discord IPC.
#[derive(Debug, Error)]
pub enum DiscordError {
    #[error("не задан DISCORD_CLIENT_ID")]
    MissingClientId,

    #[error("ошибка IPC-соединения с Discord: {0}")]
    Ipc(String),
}
