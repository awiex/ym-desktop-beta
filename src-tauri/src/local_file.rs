use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use tauri::WebviewWindow;
use uuid::Uuid;

pub(crate) fn atomic_write(
    target: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    let temporary = target.with_extension(format!("{}.tmp", Uuid::new_v4().simple()));
    let result = (|| {
        let mut output = File::create_new(&temporary)?;
        write(&mut output)?;
        output.sync_all()?;
        drop(output);
        fs::rename(&temporary, target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

pub(crate) fn is_file(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|meta| meta.is_file())
}

pub(crate) fn abandoned_temporary(name: &str) -> bool {
    name.strip_suffix(".tmp")
        .and_then(|stem| stem.split_once('.'))
        .is_some_and(|(file, temporary)| {
            Uuid::parse_str(file).is_ok() && Uuid::parse_str(temporary).is_ok()
        })
}

pub(crate) async fn blocking<T: Send + 'static>(
    operation: impl FnOnce() -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(operation)
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

pub(crate) async fn pick_local_file(
    window: &WebviewWindow,
    title: &'static str,
    label: &'static str,
    patterns: &'static str,
) -> Result<Option<PathBuf>, String> {
    let (send, selected) = tokio::sync::oneshot::channel();
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = send.send(open_file_dialog(&owner, title, label, patterns));
        })
        .map_err(|error| error.to_string())?;
    selected.await.map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn open_file_dialog(
    owner: &WebviewWindow,
    title: &str,
    label: &str,
    patterns: &str,
) -> Result<Option<PathBuf>, String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::UI::Controls::Dialogs::{
        CommDlgExtendedError, GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR,
        OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };

    let filter: Vec<u16> = format!("{label}\0{patterns}\0\0").encode_utf16().collect();
    let title: Vec<u16> = title.encode_utf16().chain([0]).collect();
    let mut buffer = vec![0u16; 32768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner.hwnd().map_err(|error| error.to_string())?.0,
        lpstrFilter: filter.as_ptr(),
        nFilterIndex: 1,
        lpstrFile: buffer.as_mut_ptr(),
        nMaxFile: buffer.len() as u32,
        lpstrTitle: title.as_ptr(),
        Flags: OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
        ..Default::default()
    };
    // The UTF-16 buffers and owner handle remain valid for the modal call.
    if unsafe { GetOpenFileNameW(&mut dialog) } != 0 {
        let end = buffer
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(buffer.len());
        return Ok(Some(PathBuf::from(OsString::from_wide(&buffer[..end]))));
    }
    let code = unsafe { CommDlgExtendedError() };
    if code == 0 {
        Ok(None)
    } else {
        Err(format!(
            "Не удалось открыть диалог выбора файла ({code:#x})"
        ))
    }
}

#[cfg(not(windows))]
fn open_file_dialog(
    _owner: &WebviewWindow,
    _title: &str,
    _label: &str,
    _patterns: &str,
) -> Result<Option<PathBuf>, String> {
    Err("Выбор файла доступен в Windows".into())
}
