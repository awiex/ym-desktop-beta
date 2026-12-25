use std::fs::{self, File};
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{State, WebviewWindow};
use uuid::Uuid;

use crate::local_file::{abandoned_temporary, atomic_write, blocking, is_file, pick_local_file};

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
enum Preference {
    #[default]
    Default,
    File {
        file: String,
        name: String,
    },
    System {
        name: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum FontMode {
    Default,
    File { path: PathBuf, name: String },
    System { name: String },
}

#[derive(Serialize)]
pub struct StagedFont {
    token: String,
    path: PathBuf,
    name: String,
}

struct PendingFont {
    file: String,
    name: String,
}

#[derive(Default)]
struct FontState {
    preference: Preference,
    pending: Option<PendingFont>,
}

pub struct FontStore {
    data_dir: PathBuf,
    state: Mutex<FontState>,
}

impl FontStore {
    pub fn open(data_dir: PathBuf) -> Self {
        let saved = match fs::read(data_dir.join("font.json")) {
            Ok(raw) => serde_json::from_slice::<Preference>(&raw).map_err(io::Error::other),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Preference::Default),
            Err(error) => Err(error),
        };
        let cleanup = saved.is_ok();
        let preference = saved.unwrap_or_else(|error| {
            tracing::warn!("не удалось прочитать настройки шрифта: {error}");
            Preference::Default
        });
        let store = Self {
            data_dir,
            state: Mutex::new(FontState::default()),
        };
        let mut state = store.state.lock().unwrap_or_else(|e| e.into_inner());
        state.preference = match preference {
            Preference::File { ref file, .. }
                if !owned_font(file) || !is_file(&store.fonts_dir().join(file)) =>
            {
                Preference::Default
            }
            Preference::System { name } => system_preference(&name).unwrap_or_default(),
            valid => valid,
        };
        if cleanup {
            store.prune(&state);
        }
        drop(state);
        store
    }

    fn fonts_dir(&self) -> PathBuf {
        self.data_dir.join("fonts")
    }

    fn load(&self) -> Result<std::sync::MutexGuard<'_, FontState>, io::Error> {
        self.state
            .lock()
            .map_err(|_| io::Error::other("Настройки шрифта недоступны"))
    }

    fn selection(&self, preference: &Preference) -> FontMode {
        match preference {
            Preference::File { file, name } => {
                let path = self.fonts_dir().join(file);
                if is_file(&path) {
                    FontMode::File {
                        path,
                        name: name.clone(),
                    }
                } else {
                    FontMode::Default
                }
            }
            Preference::System { name } => FontMode::System { name: name.clone() },
            Preference::Default => FontMode::Default,
        }
    }

    fn stage(&self, source: &Path) -> io::Result<StagedFont> {
        let extension = source
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let mut input = BufReader::new(File::open(source)?);
        if !valid_header(&extension, input.fill_buf()?) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Выберите файл шрифта TTF, OTF, WOFF или WOFF2.",
            ));
        }
        let name = source
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let mut state = self.load()?;
        let directory = self.fonts_dir();
        fs::create_dir_all(&directory)?;
        let file = format!("{}.{extension}", Uuid::new_v4().simple());
        let path = directory.join(&file);
        atomic_write(&path, |output| io::copy(&mut input, output).map(|_| ()))?;
        state.pending = Some(PendingFont {
            file: file.clone(),
            name: name.clone(),
        });
        self.prune(&state);
        Ok(StagedFont {
            token: file,
            path,
            name,
        })
    }

    fn commit(&self, token: &str) -> io::Result<FontMode> {
        let mut state = self.load()?;
        let font = state
            .pending
            .as_ref()
            .filter(|font| font.file == token)
            .ok_or_else(|| io::Error::other("Выбранный файл шрифта недоступен."))?;
        let preference = Preference::File {
            file: font.file.clone(),
            name: font.name.clone(),
        };
        self.save(&mut state, preference)
    }

    fn discard(&self, token: &str) -> io::Result<()> {
        let mut state = self.load()?;
        if state
            .pending
            .as_ref()
            .is_some_and(|font| font.file == token)
        {
            state.pending = None;
            self.prune(&state);
        }
        Ok(())
    }

    fn select(&self, preference: Preference) -> io::Result<FontMode> {
        let mut state = self.load()?;
        self.save(&mut state, preference)
    }

    fn save(&self, state: &mut FontState, preference: Preference) -> io::Result<FontMode> {
        fs::create_dir_all(&self.data_dir)?;
        atomic_write(&self.data_dir.join("font.json"), |file| {
            serde_json::to_writer(file, &preference).map_err(io::Error::other)
        })?;
        state.preference = preference;
        state.pending = None;
        self.prune(state);
        Ok(self.selection(&state.preference))
    }

    fn prune(&self, state: &FontState) {
        let Ok(entries) = fs::read_dir(self.fonts_dir()) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if let Some(name) = name.to_str()
                && (owned_font(name) || abandoned_temporary(name))
                && !matches!(&state.preference, Preference::File { file, .. } if file == name)
                && !state.pending.as_ref().is_some_and(|font| font.file == name)
                && entry.file_type().is_ok_and(|kind| kind.is_file())
                && let Err(error) = fs::remove_file(entry.path())
            {
                tracing::warn!("не удалось удалить старый файл шрифта: {error}");
            }
        }
    }
}

fn system_preference(name: &str) -> io::Result<Preference> {
    let name = name.trim();
    if name.chars().count() > 128 || name.chars().any(char::is_control) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Некорректное название шрифта.",
        ));
    }
    Ok(if name.is_empty() {
        Preference::Default
    } else {
        Preference::System { name: name.into() }
    })
}

fn owned_font(name: &str) -> bool {
    name.split_once('.').is_some_and(|(stem, ext)| {
        stem.len() == 32
            && stem.bytes().all(|byte| byte.is_ascii_hexdigit())
            && matches!(ext, "ttf" | "otf" | "woff" | "woff2")
    })
}

fn valid_header(extension: &str, bytes: &[u8]) -> bool {
    if bytes.len() < 12 {
        return false;
    }
    match extension {
        "ttf" | "otf" => matches!(&bytes[..4], b"\0\x01\0\0" | b"OTTO" | b"true" | b"typ1"),
        "woff" => bytes.starts_with(b"wOFF"),
        "woff2" => bytes.starts_with(b"wOF2"),
        _ => false,
    }
}

#[tauri::command]
pub fn get_interface_font(store: State<'_, Arc<FontStore>>) -> Result<FontMode, String> {
    let state = store.load().map_err(|error| error.to_string())?;
    Ok(store.selection(&state.preference))
}

#[tauri::command]
pub async fn choose_interface_font(
    window: WebviewWindow,
    store: State<'_, Arc<FontStore>>,
) -> Result<Option<StagedFont>, String> {
    let Some(source) = pick_local_file(
        &window,
        "Загрузить шрифт",
        "Шрифты (TTF, OTF, WOFF, WOFF2)",
        "*.ttf;*.otf;*.woff;*.woff2",
    )
    .await?
    else {
        return Ok(None);
    };
    let store = store.inner().clone();
    blocking(move || store.stage(&source).map(Some)).await
}

#[tauri::command]
pub async fn commit_interface_font(
    store: State<'_, Arc<FontStore>>,
    token: String,
) -> Result<FontMode, String> {
    let store = store.inner().clone();
    blocking(move || store.commit(&token)).await
}

#[tauri::command]
pub async fn discard_interface_font(
    store: State<'_, Arc<FontStore>>,
    token: String,
) -> Result<(), String> {
    let store = store.inner().clone();
    blocking(move || store.discard(&token)).await
}

#[tauri::command]
pub async fn set_system_interface_font(
    store: State<'_, Arc<FontStore>>,
    name: String,
) -> Result<FontMode, String> {
    let store = store.inner().clone();
    blocking(move || store.select(system_preference(&name)?)).await
}

#[tauri::command]
pub async fn reset_interface_font(store: State<'_, Arc<FontStore>>) -> Result<FontMode, String> {
    let store = store.inner().clone();
    blocking(move || store.select(Preference::Default)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDirectory(PathBuf);

    impl TestDirectory {
        fn new() -> Self {
            let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../target")
                .join(format!("font-test-{}", Uuid::new_v4().simple()));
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
    fn font_replacement_commits_only_after_the_candidate_is_accepted() {
        let directory = TestDirectory::new();
        let data = directory.0.join("data");
        let store = FontStore::open(data.clone());
        let ttf = directory.0.join("Первый.ttf");
        let woff2 = directory.0.join("Второй.woff2");
        fs::write(&ttf, b"\0\x01\0\0abcdefgh").unwrap();
        fs::write(&woff2, b"wOF2abcdefgh").unwrap();

        let first = store.stage(&ttf).unwrap();
        assert!(matches!(
            store.selection(&store.load().unwrap().preference),
            FontMode::Default
        ));
        assert!(
            matches!(store.commit(&first.token).unwrap(), FontMode::File { ref name, .. } if name == "Первый.ttf")
        );
        fs::write(store.fonts_dir().join("keep.ttf"), b"keep").unwrap();

        let rejected = store.stage(&woff2).unwrap();
        store.discard(&rejected.token).unwrap();
        assert!(!rejected.path.exists());
        assert!(first.path.is_file());

        let second = store.stage(&woff2).unwrap();
        assert!(store.commit(&rejected.token).is_err());
        assert!(first.path.is_file());
        store.commit(&second.token).unwrap();
        assert!(!first.path.exists());
        let reopened = FontStore::open(data);
        assert!(
            matches!(reopened.selection(&reopened.load().unwrap().preference),
            FontMode::File { path, name } if path == second.path && name == "Второй.woff2")
        );
        assert!(matches!(
            reopened.select(Preference::Default).unwrap(),
            FontMode::Default
        ));
        assert!(!second.path.exists());
        assert!(reopened.fonts_dir().join("keep.ttf").is_file());
    }

    #[test]
    fn saves_system_font_and_rejects_non_font_files_and_unmanaged_paths() {
        let directory = TestDirectory::new();
        let store = FontStore::open(directory.0.clone());
        store
            .select(system_preference("  JetBrains Mono ").unwrap())
            .unwrap();
        let reopened = FontStore::open(directory.0.clone());
        assert!(
            matches!(reopened.selection(&reopened.load().unwrap().preference),
            FontMode::System { name } if name == "JetBrains Mono")
        );
        let wrong_file = directory.0.join("text.ttf");
        fs::write(&wrong_file, b"not a font file").unwrap();
        assert!(reopened.stage(&wrong_file).is_err());
        fs::write(
            directory.0.join("font.json"),
            br#"{"mode":"file","file":"../text.ttf","name":"Unsafe"}"#,
        )
        .unwrap();
        let reopened = FontStore::open(directory.0.clone());
        assert!(matches!(
            reopened.selection(&reopened.load().unwrap().preference),
            FontMode::Default
        ));
        assert!(wrong_file.is_file());
    }
}
