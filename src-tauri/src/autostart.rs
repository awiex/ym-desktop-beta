use std::path::Path;

use tauri::AppHandle;
#[cfg(target_os = "windows")]
use winreg::RegKey;
#[cfg(target_os = "windows")]
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};

#[cfg(target_os = "windows")]
const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const MINIMIZED_ARG: &str = "--minimized";

pub fn launched_minimized() -> bool {
    std::env::args().any(|arg| arg == MINIMIZED_ARG)
}

pub fn registry_value_name(app: &AppHandle, fallback_name: &str) -> String {
    app.config()
        .product_name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(fallback_name)
        .to_owned()
}

pub fn format_command(exe_path: &Path) -> String {
    format!("\"{}\" {MINIMIZED_ARG}", exe_path.display())
}

pub fn parse_command_executable(command: &str) -> Option<&str> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        return rest
            .split('"')
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty());
    }
    if let Some(pos) = trimmed.to_ascii_lowercase().find(".exe") {
        let candidate = &trimmed[..pos + 4];
        let after = &trimmed[pos + 4..];
        if after.is_empty() || after.starts_with(char::is_whitespace) {
            return Some(candidate);
        }
    }
    trimmed.split_whitespace().next()
}

fn same_executable_path(registered: &str, current_exe: &Path) -> bool {
    let reg_path = Path::new(registered.trim());
    if registered
        .trim()
        .eq_ignore_ascii_case(&current_exe.to_string_lossy())
    {
        return true;
    }
    if !reg_path.exists() {
        return false;
    }
    match (reg_path.canonicalize(), current_exe.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => {
            reg_path
                .file_name()
                .and_then(|s| s.to_str())
                .zip(current_exe.file_name().and_then(|s| s.to_str()))
                .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
        }
    }
}

#[cfg(target_os = "windows")]
pub fn is_enabled(app: &AppHandle, fallback_name: &str) -> Result<bool, String> {
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let run_key = match hkcu.open_subkey_with_flags(RUN_SUBKEY, KEY_READ) {
        Ok(key) => key,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(format!("Не удалось открыть автозапуск Windows: {err}")),
    };
    let name = registry_value_name(app, fallback_name);
    let raw: String = match run_key.get_value(&name) {
        Ok(val) => val,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(format!("Не удалось прочитать параметр автозапуска: {err}")),
    };
    Ok(parse_command_executable(&raw)
        .is_some_and(|exe| same_executable_path(exe, &current_exe)))
}

#[cfg(not(target_os = "windows"))]
pub fn is_enabled(_app: &AppHandle, _fallback_name: &str) -> Result<bool, String> {
    Ok(false)
}

#[cfg(target_os = "windows")]
pub fn set_enabled(app: &AppHandle, fallback_name: &str, enabled: bool) -> Result<bool, String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let name = registry_value_name(app, fallback_name);
    if enabled {
        let exe_path = std::env::current_exe().map_err(|e| e.to_string())?;
        let (run_key, _) = hkcu
            .create_subkey_with_flags(RUN_SUBKEY, KEY_WRITE)
            .map_err(|err| format!("Не удалось открыть ветку автозапуска Windows: {err}"))?;
        let command = format_command(&exe_path);
        run_key
            .set_value(&name, &command)
            .map_err(|err| format!("Не удалось записать параметр автозапуска: {err}"))?;
        Ok(true)
    } else {
        match hkcu.open_subkey_with_flags(RUN_SUBKEY, KEY_WRITE) {
            Ok(run_key) => match run_key.delete_value(&name) {
                Ok(()) => Ok(false),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
                Err(err) => Err(format!("Не удалось отключить автозапуск: {err}")),
            },
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(err) => Err(format!("Не удалось открыть ветку автозапуска Windows: {err}")),
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_enabled(_app: &AppHandle, _fallback_name: &str, enabled: bool) -> Result<bool, String> {
    if enabled {
        Err("Автозапуск поддерживается только в Windows".to_owned())
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_quoted_command_with_minimized_flag() {
        let cmd = format_command(Path::new(
            r"C:\Users\awiex\AppData\Local\Яндекс Музыка\ym-tauri.exe",
        ));
        assert_eq!(
            cmd,
            r#""C:\Users\awiex\AppData\Local\Яндекс Музыка\ym-tauri.exe" --minimized"#
        );
    }

    #[test]
    fn parses_quoted_and_unquoted_executable_paths() {
        assert_eq!(
            parse_command_executable(
                r#""C:\Users\awiex\AppData\Local\Яндекс Музыка Beta\ym-tauri-beta.exe" --minimized"#
            ),
            Some(r"C:\Users\awiex\AppData\Local\Яндекс Музыка Beta\ym-tauri-beta.exe")
        );
        assert_eq!(
            parse_command_executable(r"C:\Program Files\YM\ym-tauri.exe --minimized"),
            Some(r"C:\Program Files\YM\ym-tauri.exe")
        );
        assert_eq!(parse_command_executable("   "), None);
    }

    #[test]
    fn recognizes_matching_executable_path_case_insensitively() {
        assert!(same_executable_path(
            r"E:\YM-DESKTOP\ym-tauri.exe",
            Path::new(r"E:\ym-desktop\ym-tauri.exe")
        ));
    }
}
