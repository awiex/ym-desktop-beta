#[cfg(not(any(target_os = "android", target_os = "ios")))]
use keyring::Entry;
#[cfg(any(target_os = "android", target_os = "ios"))]
use keyring_core::Entry;

#[cfg(target_os = "android")]
pub fn init_android_credentials() -> Result<(), AuthError> {
    let store = android_native_keyring_store::Store::new_with_configuration(&Default::default())?;
    keyring_core::set_default_store(store);
    Ok(())
}

#[cfg(target_os = "ios")]
pub fn init_ios_credentials() -> Result<(), AuthError> {
    let store =
        apple_native_keyring_store::protected::Store::new_with_configuration(&Default::default())?;
    keyring_core::set_default_store(store);
    Ok(())
}
use url::Url;

use crate::config::{
    KEYRING_SERVICE, KEYRING_USER, OAUTH_AUTHORIZE_URL, OAUTH_CLIENT_ID, PASSPORT_ORIGIN,
};
use crate::error::AuthError;

/// Безопасное хранилище OAuth-токена поверх нативного менеджера паролей ОС
/// (Windows Credential Manager / macOS Keychain / Secret Service).
pub struct TokenStore {
    service: String,
    user: String,
}

impl Default for TokenStore {
    fn default() -> Self {
        Self::new(KEYRING_SERVICE, KEYRING_USER)
    }
}

impl TokenStore {
    pub fn new(service: impl Into<String>, user: impl Into<String>) -> Self {
        Self {
            service: service.into(),
            user: user.into(),
        }
    }

    /// Сохраняет OAuth-токен в системном хранилище.
    pub fn save_token(&self, token: &str) -> Result<(), AuthError> {
        let entry = Entry::new(&self.service, &self.user)?;
        entry.set_password(token.trim())?;
        Ok(())
    }

    /// Загружает сохранённый OAuth-токен из системного хранилища.
    pub fn load_token(&self) -> Result<String, AuthError> {
        let entry = Entry::new(&self.service, &self.user)?;
        match entry.get_password() {
            Ok(token) if !token.trim().is_empty() => Ok(token),
            Ok(_) => Err(AuthError::TokenNotFound),
            Err(keyring::Error::NoEntry) => Err(AuthError::TokenNotFound),
            Err(err) => Err(AuthError::Keyring(err)),
        }
    }

    /// Удаляет токен при выходе из аккаунта.
    pub fn clear_token(&self) -> Result<(), AuthError> {
        let entry = Entry::new(&self.service, &self.user)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(AuthError::Keyring(err)),
        }
    }
}

/// Формирует URL авторизации Яндекс OAuth для открытия в системном браузере или WebView.
pub fn build_oauth_authorize_url(redirect_uri: &str, state: &str) -> Result<String, AuthError> {
    let mut url = Url::parse(OAUTH_AUTHORIZE_URL)?;
    url.query_pairs_mut()
        .append_pair("response_type", "token")
        .append_pair("display", "popup")
        .append_pair("scope", "music:content")
        .append_pair("scope", "music:read")
        .append_pair("scope", "music:write")
        .append_pair("client_id", OAUTH_CLIENT_ID)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("state", state)
        .append_pair("origin", PASSPORT_ORIGIN)
        .append_pair("language", "ru");
    Ok(url.into())
}

/// Извлекает `access_token` из redirect URL вида `https://...#access_token=y0_...&expires_in=...`.
pub fn extract_token_from_redirect(redirect_url: &str) -> Result<String, AuthError> {
    let parsed = Url::parse(redirect_url)?;
    let fragment = parsed.fragment().ok_or(AuthError::InvalidRedirectUrl)?;
    for (key, value) in url::form_urlencoded::parse(fragment.as_bytes()) {
        if key == "access_token" && !value.is_empty() {
            return Ok(value.into_owned());
        }
    }
    Err(AuthError::InvalidRedirectUrl)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_oauth_token_from_fragment() {
        let url = "https://music.yandex.ru/oauth?redirectUri=/#access_token=y0_AgAAAABtest&token_type=bearer&expires_in=31536000";
        let token = extract_token_from_redirect(url).expect("токен должен извлекаться");
        assert_eq!(token, "y0_AgAAAABtest");
    }

    #[test]
    fn builds_desktop_oauth_url() {
        let url = build_oauth_authorize_url("https://music.yandex.ru/oauth", "state123")
            .expect("URL должен строиться");
        assert!(url.contains("client_id=97fe03033fa34407ac9bcf91d5afed5b"));
        assert!(url.contains("response_type=token"));
        assert!(url.contains("origin=music_desktop"));
        let parsed = Url::parse(&url).unwrap();
        assert!(
            parsed
                .query_pairs()
                .any(|(key, value)| key == "state" && value == "state123")
        );
        assert!(!parsed.query_pairs().any(|(key, _)| key == "force_confirm"));
    }
}
