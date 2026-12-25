use std::fs::{self, File};
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{State, WebviewWindow};
use uuid::Uuid;

use crate::local_file::{abandoned_temporary, atomic_write, blocking, is_file, pick_local_file};

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum WallpaperFitMode {
    #[default]
    Auto,
    Contain,
    Cover,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WallpaperOptions {
    dim: u8,
    blur: u8,
    panel_transparency: u8,
    fit_mode: WallpaperFitMode,
    zoom: u16,
    offset_x: i8,
    offset_y: i8,
}

impl Default for WallpaperOptions {
    fn default() -> Self {
        Self {
            dim: 45,
            blur: 0,
            panel_transparency: 55,
            fit_mode: WallpaperFitMode::Auto,
            zoom: 100,
            offset_x: 0,
            offset_y: 0,
        }
    }
}

impl WallpaperOptions {
    fn clamped(self) -> Self {
        Self {
            dim: self.dim.min(85),
            blur: self.blur.min(20),
            panel_transparency: self.panel_transparency.clamp(20, 90),
            zoom: self.zoom.clamp(50, 200),
            offset_x: self.offset_x.clamp(-50, 50),
            offset_y: self.offset_y.clamp(-50, 50),
            ..self
        }
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Preferences {
    file: Option<String>,
    options: WallpaperOptions,
}

#[derive(Serialize)]
pub struct WallpaperState {
    path: Option<PathBuf>,
    video: bool,
    options: WallpaperOptions,
}

#[derive(Clone)]
pub struct WallpaperStore(Arc<Store>);

struct Store {
    directory: PathBuf,
    preferences: Mutex<Preferences>,
}

impl WallpaperStore {
    pub fn open(data_dir: PathBuf) -> Self {
        let config_path = data_dir.join("wallpaper.json");
        let (mut prefs, cleanup) = match fs::read(config_path) {
            Ok(raw) => match serde_json::from_slice::<Preferences>(&raw) {
                Ok(prefs) => (prefs, true),
                Err(error) => {
                    tracing::warn!("не удалось прочитать настройки обоев: {error}");
                    (Preferences::default(), false)
                }
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => (Preferences::default(), true),
            Err(error) => {
                tracing::warn!("не удалось прочитать файл настроек обоев: {error}");
                (Preferences::default(), false)
            }
        };
        let directory = data_dir.join("wallpapers");
        prefs.options = prefs.options.clamped();
        prefs.file = prefs
            .file
            .filter(|name| owned_name(name) && is_file(&directory.join(name)));
        let store = Store {
            directory,
            preferences: Mutex::new(prefs),
        };
        if cleanup {
            let prefs = store.preferences.lock().unwrap_or_else(|e| e.into_inner());
            store.prune(&prefs);
        }
        Self(Arc::new(store))
    }

    fn import(&self, source: &Path) -> io::Result<WallpaperState> {
        let extension = source
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let mut input = BufReader::new(File::open(source)?);
        if !valid_header(&extension, input.fill_buf()?) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Файл не является поддерживаемым изображением или видео",
            ));
        }

        let mut prefs = self.lock()?;
        let root = &self.0.directory;
        fs::create_dir_all(root)?;
        let name = format!("{}.{extension}", Uuid::new_v4().simple());
        let target = root.join(&name);
        atomic_write(&target, |output| io::copy(&mut input, output).map(|_| ()))?;
        let next = Preferences {
            file: Some(name),
            options: prefs.options,
        };
        if let Err(error) = self.0.save(&next) {
            let _ = fs::remove_file(target);
            return Err(error);
        }
        *prefs = next;
        self.0.prune(&prefs);
        Ok(self.0.snapshot(&prefs))
    }

    fn reset(&self) -> io::Result<WallpaperState> {
        let mut prefs = self.lock()?;
        let next = Preferences {
            file: None,
            options: prefs.options,
        };
        self.0.save(&next)?;
        *prefs = next;
        self.0.prune(&prefs);
        Ok(self.0.snapshot(&prefs))
    }

    fn set_options(&self, options: WallpaperOptions) -> io::Result<()> {
        let mut prefs = self.lock()?;
        let next = Preferences {
            file: prefs.file.clone(),
            options: options.clamped(),
        };
        self.0.save(&next)?;
        *prefs = next;
        Ok(())
    }

    fn lock(&self) -> io::Result<std::sync::MutexGuard<'_, Preferences>> {
        self.0
            .preferences
            .lock()
            .map_err(|_| io::Error::other("Настройки обоев недоступны"))
    }
}

impl Store {
    fn save(&self, prefs: &Preferences) -> io::Result<()> {
        let data_dir = self
            .directory
            .parent()
            .ok_or_else(|| io::Error::other("Не удалось определить папку настроек обоев"))?;
        fs::create_dir_all(data_dir)?;
        atomic_write(&data_dir.join("wallpaper.json"), |file| {
            serde_json::to_writer(file, prefs).map_err(io::Error::other)
        })
    }

    fn snapshot(&self, prefs: &Preferences) -> WallpaperState {
        let path = prefs
            .file
            .as_ref()
            .map(|name| self.directory.join(name))
            .filter(|path| is_file(path));
        let video = path
            .as_ref()
            .and_then(|path| path.extension()?.to_str())
            .is_some_and(|ext| matches!(ext, "mp4" | "webm"));
        WallpaperState {
            path,
            video,
            options: prefs.options,
        }
    }

    fn prune(&self, prefs: &Preferences) {
        let Ok(entries) = fs::read_dir(&self.directory) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if let Some(name) = name.to_str()
                && prefs.file.as_deref() != Some(name)
                && (owned_name(name) || abandoned_temporary(name))
                && entry.file_type().is_ok_and(|kind| kind.is_file())
                && let Err(error) = fs::remove_file(entry.path())
            {
                tracing::warn!("не удалось удалить старый файл обоев: {error}");
            }
        }
    }
}

fn owned_name(name: &str) -> bool {
    name.split_once('.').is_some_and(|(stem, ext)| {
        stem.len() == 32
            && stem.bytes().all(|byte| byte.is_ascii_hexdigit())
            && matches!(
                ext,
                "jpg" | "jpeg" | "png" | "webp" | "gif" | "mp4" | "webm"
            )
    })
}

fn valid_header(extension: &str, bytes: &[u8]) -> bool {
    match extension {
        "jpg" | "jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        "gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "mp4" => matches!(
            bytes.get(4..8),
            Some(b"ftyp" | b"moov" | b"mdat" | b"free" | b"wide")
        ),
        "webm" => bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]),
        _ => false,
    }
}

#[tauri::command]
pub fn get_wallpaper(store: State<'_, WallpaperStore>) -> Result<WallpaperState, String> {
    let prefs = store.lock().map_err(|error| error.to_string())?;
    Ok(store.0.snapshot(&prefs))
}

#[tauri::command]
pub async fn choose_wallpaper(
    window: WebviewWindow,
    store: State<'_, WallpaperStore>,
) -> Result<Option<WallpaperState>, String> {
    let Some(source) = pick_local_file(
        &window,
        "Выбрать обои",
        "Обои (JPG, PNG, WebP, GIF, MP4, WebM)",
        "*.jpg;*.jpeg;*.png;*.webp;*.gif;*.mp4;*.webm",
    )
    .await?
    else {
        return Ok(None);
    };
    let store = store.inner().clone();
    blocking(move || store.import(&source).map(Some)).await
}

#[tauri::command]
pub async fn reset_wallpaper(store: State<'_, WallpaperStore>) -> Result<WallpaperState, String> {
    let store = store.inner().clone();
    blocking(move || store.reset()).await
}

#[tauri::command]
pub async fn set_wallpaper_options(
    store: State<'_, WallpaperStore>,
    options: WallpaperOptions,
) -> Result<(), String> {
    let store = store.inner().clone();
    blocking(move || store.set_options(options)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDirectory(PathBuf);

    impl TestDirectory {
        fn new() -> Self {
            let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../target")
                .join(format!("wallpaper-test-{}", Uuid::new_v4().simple()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TestDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn imports_replaces_reopens_and_resets_only_managed_wallpapers() {
        let directory = TestDirectory::new();
        let image = directory.0.join("фон.PNG");
        let video = directory.0.join("видео.webm");
        let corrupt = directory.0.join("не картинка.jpg");
        fs::write(&image, b"\x89PNG\r\n\x1a\n").unwrap();
        fs::write(&video, [0x1a, 0x45, 0xdf, 0xa3]).unwrap();
        fs::write(&corrupt, b"wrong format").unwrap();
        let store = WallpaperStore::open(directory.0.clone());
        let current = store.import(&image).unwrap();
        let imported_image = current.path.unwrap();
        assert!(!current.video);
        assert_eq!(
            fs::read(&imported_image).unwrap(),
            fs::read(&image).unwrap()
        );
        assert!(store.import(&corrupt).is_err());
        assert!(imported_image.is_file());

        let unrelated = directory.0.join("wallpapers/keep.png");
        fs::write(&unrelated, b"keep").unwrap();
        let current = store.import(&video).unwrap();
        let imported_video = current.path.unwrap();
        assert!(current.video);
        assert!(imported_video.is_file());
        assert!(!imported_image.exists());

        store
            .set_options(WallpaperOptions {
                dim: 90,
                blur: 10,
                panel_transparency: 1,
                fit_mode: WallpaperFitMode::Contain,
                zoom: 350,
                offset_x: -90,
                offset_y: 70,
            })
            .unwrap();
        let reopened = WallpaperStore::open(directory.0.clone());
        let state = reopened.0.snapshot(&reopened.lock().unwrap());
        assert_eq!(state.path.as_deref(), Some(imported_video.as_path()));
        assert_eq!(
            (
                state.options.dim,
                state.options.blur,
                state.options.panel_transparency
            ),
            (85, 10, 20)
        );
        assert_eq!(state.options.fit_mode, WallpaperFitMode::Contain);
        assert_eq!(
            (
                state.options.zoom,
                state.options.offset_x,
                state.options.offset_y
            ),
            (200, -50, 50)
        );
        assert!(reopened.reset().unwrap().path.is_none());
        assert!(!imported_video.exists());
        assert!(unrelated.is_file());
        assert!(image.is_file());
        assert!(video.is_file());
    }

    #[test]
    fn legacy_options_keep_their_values_and_get_view_defaults() {
        let saved: Preferences =
            serde_json::from_str(r#"{"options":{"dim":30,"blur":4,"panelTransparency":65}}"#)
                .unwrap();
        let options = saved.options;
        assert_eq!(
            (options.dim, options.blur, options.panel_transparency),
            (30, 4, 65)
        );
        assert_eq!(options.fit_mode, WallpaperFitMode::Auto);
        assert_eq!(
            (options.zoom, options.offset_x, options.offset_y),
            (100, 0, 0)
        );
    }

    #[test]
    fn never_uses_a_path_outside_the_wallpaper_directory() {
        let directory = TestDirectory::new();
        let state = directory.0.join("wallpaper.json");
        fs::write(&state, br#"{"file":"../outside.gif"}"#).unwrap();
        let store = WallpaperStore::open(directory.0.clone());
        assert!(store.0.snapshot(&store.lock().unwrap()).path.is_none());
    }
}
