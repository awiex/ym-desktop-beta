use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::sync::watch;

use crate::config::AudioQuality;

pub const DEFAULT_CACHE_LIMIT_MB: u32 = 1024;
pub const CACHE_LIMITS_MB: [u32; 5] = [0, 512, 1024, 2048, 5120];
const MIB: u64 = 1024 * 1024;
const MAGIC: &[u8; 8] = b"YMAUDIO1";
const HEADER_SIZE: u64 = 48;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCacheStatus {
    pub limit_mb: u32,
    pub used_bytes: u64,
}

#[derive(Clone, Debug)]
pub(crate) struct AudioCacheKey(String);

impl AudioCacheKey {
    pub fn new(uid: u64, track_id: &str, quality: AudioQuality) -> Self {
        let mut hash = Sha256::new();
        hash.update(uid.to_le_bytes());
        hash.update(quality.as_api_str().as_bytes());
        hash.update([0]);
        hash.update(track_id.as_bytes());
        let mut filename: String = hash
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        filename.push_str(".audio");
        Self(filename)
    }
}

#[derive(Clone)]
pub(crate) struct DiskAudioCache(Arc<CacheWorker>);

struct CacheWorker {
    files: Mutex<CacheFiles>,
    generation: AtomicU64,
    status: watch::Sender<AudioCacheStatus>,
}

impl DiskAudioCache {
    pub fn new(directory: Option<PathBuf>, limit_mb: u32) -> Self {
        let (status, _) = watch::channel(AudioCacheStatus {
            limit_mb,
            used_bytes: 0,
        });
        Self(Arc::new(CacheWorker {
            files: Mutex::new(CacheFiles {
                directory,
                limit_mb,
            }),
            generation: AtomicU64::new(0),
            status,
        }))
    }

    pub fn status(&self) -> AudioCacheStatus {
        *self.0.status.borrow()
    }

    pub fn subscribe(&self) -> watch::Receiver<AudioCacheStatus> {
        self.0.status.subscribe()
    }

    pub fn generation(&self) -> u64 {
        self.0.generation.load(Ordering::Relaxed)
    }

    pub async fn initialize(&self) -> io::Result<()> {
        self.run(|files, worker| {
            let result = if let Some(directory) = &files.directory {
                fs::create_dir_all(directory).and_then(|_| {
                    files.remove_temps(Duration::from_secs(3600))?;
                    files.trim(files.limit_bytes())
                })
            } else {
                Ok(0)
            };
            files.publish(worker, &result);
            result.map(|_| ())
        })
        .await
    }

    pub async fn set_limit(&self, limit_mb: u32) -> io::Result<()> {
        self.run(move |files, worker| {
            files.limit_mb = limit_mb;
            if limit_mb == 0 {
                worker.generation.fetch_add(1, Ordering::Relaxed);
            }
            let result = files.trim(files.limit_bytes());
            files.publish(worker, &result);
            result.map(|_| ())
        })
        .await
    }

    pub(crate) async fn suspend(&self) -> io::Result<()> {
        self.run(|files, worker| {
            files.limit_mb = 0;
            worker.generation.fetch_add(1, Ordering::Relaxed);
            files.publish(worker, &Ok(0));
            Ok(())
        })
        .await
    }

    pub async fn clear(&self) -> io::Result<()> {
        self.run(|files, worker| {
            worker.generation.fetch_add(1, Ordering::Relaxed);
            let result = files.trim(0);
            files.publish(worker, &result);
            result.and(files.remove_temps(Duration::ZERO)).map(|_| ())
        })
        .await
    }

    #[cfg(test)]
    pub async fn contains(&self, key: AudioCacheKey) -> bool {
        if self.status().limit_mb == 0 {
            return false;
        }
        self.run(move |files, _| {
            Ok(files.path(&key).is_some_and(|path| {
                path.symlink_metadata().is_ok_and(|meta| {
                    meta.is_file() && meta.len() > HEADER_SIZE && meta.len() <= files.limit_bytes()
                })
            }))
        })
        .await
        .unwrap_or(false)
    }

    pub async fn read(&self, key: AudioCacheKey) -> io::Result<Option<Arc<[u8]>>> {
        if self.status().limit_mb == 0 {
            return Ok(None);
        }
        self.run(move |files, worker| {
            let result = files.read(&key);
            if result
                .as_ref()
                .is_err_and(|error| error.kind() == io::ErrorKind::InvalidData)
            {
                let size = files.remove(&key);
                files.publish(worker, &size);
                size?;
                return Ok(None);
            }
            result
        })
        .await
    }

    pub async fn remove(&self, key: AudioCacheKey, generation: u64) -> io::Result<()> {
        self.run(move |files, worker| {
            if worker.generation.load(Ordering::Relaxed) != generation {
                return Ok(());
            }
            let result = files.remove(&key);
            files.publish(worker, &result);
            result.map(|_| ())
        })
        .await
    }

    pub async fn record(
        &self,
        key: AudioCacheKey,
        generation: u64,
        bytes: Arc<[u8]>,
    ) -> io::Result<()> {
        if self.status().limit_mb == 0 {
            return Ok(());
        }
        self.run(move |files, worker| {
            if worker.generation.load(Ordering::Relaxed) != generation || files.limit_mb == 0 {
                return Ok(());
            }
            match files.record(&key, &bytes) {
                Ok(Some(size)) => files.publish(worker, &Ok(size)),
                Ok(None) => {}
                Err(error) => {
                    let result = Err(error);
                    files.publish(worker, &result);
                    return result.map(|_| ());
                }
            }
            Ok(())
        })
        .await
    }

    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce(&mut CacheFiles, &CacheWorker) -> io::Result<T> + Send + 'static,
    ) -> io::Result<T> {
        let worker = self.0.clone();
        tokio::task::spawn_blocking(move || work(&mut worker.files.lock().unwrap(), &worker))
            .await
            .map_err(io::Error::other)?
    }
}

struct CacheFiles {
    directory: Option<PathBuf>,
    limit_mb: u32,
}

struct CacheEntry {
    path: PathBuf,
    size: u64,
    used_at: SystemTime,
}

impl CacheFiles {
    fn limit_bytes(&self) -> u64 {
        u64::from(self.limit_mb) * MIB
    }

    fn path(&self, key: &AudioCacheKey) -> Option<PathBuf> {
        self.directory
            .as_ref()
            .map(|directory| directory.join(&key.0))
    }

    fn publish(&self, worker: &CacheWorker, result: &io::Result<u64>) {
        let status = AudioCacheStatus {
            limit_mb: self.limit_mb,
            used_bytes: result.as_ref().copied().unwrap_or_else(|_| {
                self.entries()
                    .map(|entries| entries.iter().map(|entry| entry.size).sum())
                    .unwrap_or_else(|_| worker.status.borrow().used_bytes)
            }),
        };
        worker.status.send_if_modified(|previous| {
            let changed = *previous != status;
            *previous = status;
            changed
        });
    }

    fn read(&self, key: &AudioCacheKey) -> io::Result<Option<Arc<[u8]>>> {
        let Some(path) = self.path(key).filter(|_| self.limit_mb > 0) else {
            return Ok(None);
        };
        let Some(meta) = file_metadata(&path)? else {
            return Ok(None);
        };
        if meta.len() <= HEADER_SIZE || meta.len() > self.limit_bytes() {
            return Err(invalid_entry());
        }

        let mut file = File::open(&path)?;
        let mut header = [0; HEADER_SIZE as usize];
        file.read_exact(&mut header).map_err(invalid_if_short)?;
        let size = u64::from_le_bytes(header[8..16].try_into().unwrap());
        if &header[..8] != MAGIC || size != meta.len() - HEADER_SIZE {
            return Err(invalid_entry());
        }
        let mut bytes = vec![0; usize::try_from(size).map_err(|_| invalid_entry())?];
        file.read_exact(&mut bytes).map_err(invalid_if_short)?;
        if Sha256::digest(&bytes)[..] != header[16..] {
            return Err(invalid_entry());
        }
        drop(file);
        if let Err(error) = touch(&path) {
            tracing::debug!("не удалось обновить время доступа к аудиокэшу: {error}");
        }
        Ok(Some(Arc::from(bytes)))
    }

    fn record(&self, key: &AudioCacheKey, bytes: &[u8]) -> io::Result<Option<u64>> {
        let Some(path) = self.path(key).filter(|_| {
            !bytes.is_empty() && bytes.len() as u64 + HEADER_SIZE <= self.limit_bytes()
        }) else {
            return Ok(None);
        };
        if file_metadata(&path)?.is_some() {
            touch(&path)?;
            return Ok(None);
        }

        fs::create_dir_all(path.parent().unwrap())?;
        let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4().simple()));
        let result = (|| {
            let mut file = File::create_new(&temp)?;
            file.write_all(MAGIC)?;
            file.write_all(&(bytes.len() as u64).to_le_bytes())?;
            file.write_all(&Sha256::digest(bytes))?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temp, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result?;
        self.trim(self.limit_bytes()).map(Some)
    }

    fn remove(&self, key: &AudioCacheKey) -> io::Result<u64> {
        if let Some(path) = self.path(key)
            && file_metadata(&path)?.is_some()
        {
            remove_file(&path)?;
        }
        Ok(self.entries()?.iter().map(|entry| entry.size).sum())
    }

    fn directory_entries(&self) -> io::Result<Option<fs::ReadDir>> {
        match self.directory.as_ref().map(fs::read_dir).transpose() {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            other => other,
        }
    }

    fn entries(&self) -> io::Result<Vec<CacheEntry>> {
        let mut entries = Vec::new();
        for entry in self.directory_entries()?.into_iter().flatten() {
            let entry = entry?;
            let name = entry.file_name();
            if !name
                .to_str()
                .and_then(|name| name.strip_suffix(".audio"))
                .is_some_and(is_digest)
                || !entry.file_type()?.is_file()
            {
                continue;
            }
            if let Some(meta) = file_metadata(&entry.path())? {
                entries.push(CacheEntry {
                    path: entry.path(),
                    size: meta.len(),
                    used_at: meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),
                });
            }
        }
        Ok(entries)
    }

    fn trim(&self, limit: u64) -> io::Result<u64> {
        let mut entries = self.entries()?;
        let mut total: u64 = entries.iter().map(|entry| entry.size).sum();
        if total <= limit && limit != 0 {
            return Ok(total);
        }

        entries.sort_by(|a, b| a.used_at.cmp(&b.used_at).then_with(|| a.path.cmp(&b.path)));
        let mut error = None;
        for entry in entries {
            if total <= limit && limit != 0 {
                break;
            }
            match remove_file(&entry.path) {
                Ok(()) => total -= entry.size,
                Err(err) => {
                    error.get_or_insert(err);
                }
            }
        }
        error.map_or(Ok(total), Err)
    }

    fn remove_temps(&self, age: Duration) -> io::Result<()> {
        for entry in self.directory_entries()?.into_iter().flatten() {
            let entry = entry?;
            let name = entry.file_name();
            let owned = name
                .to_str()
                .and_then(|name| name.strip_suffix(".tmp"))
                .and_then(|stem| stem.split_once('.'))
                .is_some_and(|(digest, uuid)| {
                    is_digest(digest) && uuid::Uuid::parse_str(uuid).is_ok()
                });
            if owned
                && entry.file_type()?.is_file()
                && (age.is_zero()
                    || entry
                        .metadata()?
                        .modified()?
                        .elapsed()
                        .is_ok_and(|elapsed| elapsed >= age))
            {
                remove_file(&entry.path())?;
            }
        }
        Ok(())
    }
}

fn is_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn file_metadata(path: &Path) -> io::Result<Option<fs::Metadata>> {
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => Ok(Some(meta)),
        Ok(_) => Ok(None),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn remove_file(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn touch(path: &Path) -> io::Result<()> {
    File::options()
        .write(true)
        .open(path)?
        .set_modified(SystemTime::now())
}

fn invalid_entry() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "повреждён файл кэша аудио")
}

fn invalid_if_short(error: io::Error) -> io::Error {
    if error.kind() == io::ErrorKind::UnexpectedEof {
        invalid_entry()
    } else {
        error
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDirectory(PathBuf);

    impl TestDirectory {
        fn new() -> Self {
            Self(
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("../../target")
                    .join(format!("cache-test-{}", uuid::Uuid::new_v4())),
            )
        }
    }

    impl Drop for TestDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[tokio::test]
    async fn cache_survives_restart_and_separates_accounts_and_qualities() {
        let directory = TestDirectory::new();
        let cache = DiskAudioCache::new(Some(directory.0.clone()), DEFAULT_CACHE_LIMIT_MB);
        cache.initialize().await.unwrap();
        let track = "../123/я";
        let normal = AudioCacheKey::new(1, track, AudioQuality::Hq);
        let lossless = AudioCacheKey::new(1, track, AudioQuality::Lossless);
        let other_user = AudioCacheKey::new(2, track, AudioQuality::Hq);
        let bytes: Arc<[u8]> = Arc::from(b"downloaded content".as_slice());

        cache
            .record(normal.clone(), cache.generation(), bytes.clone())
            .await
            .unwrap();
        assert_eq!(cache.status().used_bytes, HEADER_SIZE + bytes.len() as u64);
        assert!(normal.0.ends_with(".audio"));
        assert_eq!(fs::read_dir(&directory.0).unwrap().count(), 1);
        assert!(!cache.contains(lossless).await);
        assert!(cache.read(other_user).await.unwrap().is_none());

        let reopened = DiskAudioCache::new(Some(directory.0.clone()), DEFAULT_CACHE_LIMIT_MB);
        reopened.initialize().await.unwrap();
        assert_eq!(reopened.read(normal).await.unwrap(), Some(bytes));
        assert_eq!(reopened.status(), cache.status());
    }

    #[tokio::test]
    async fn a_hit_refreshes_lru_and_corruption_becomes_a_miss() {
        let directory = TestDirectory::new();
        let cache = DiskAudioCache::new(Some(directory.0.clone()), DEFAULT_CACHE_LIMIT_MB);
        let first = AudioCacheKey::new(1, "first", AudioQuality::Hq);
        let second = AudioCacheKey::new(1, "second", AudioQuality::Hq);
        let first_path = directory.0.join(&first.0);
        let second_path = directory.0.join(&second.0);
        let bytes: Arc<[u8]> = Arc::from(b"cache payload".as_slice());

        for (key, path, age) in [(&first, &first_path, 120), (&second, &second_path, 60)] {
            cache
                .record(key.clone(), cache.generation(), bytes.clone())
                .await
                .unwrap();
            File::options()
                .write(true)
                .open(path)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(age))
                .unwrap();
        }
        let bytes_per_entry = HEADER_SIZE + bytes.len() as u64;
        assert_eq!(cache.read(first.clone()).await.unwrap(), Some(bytes));
        {
            let files = cache.0.files.lock().unwrap();
            assert_eq!(files.trim(bytes_per_entry).unwrap(), bytes_per_entry);
        }
        assert!(first_path.exists());
        assert!(!second_path.exists());

        let mut contents = fs::read(&first_path).unwrap();
        *contents.last_mut().unwrap() ^= 1;
        fs::write(&first_path, contents).unwrap();
        assert!(cache.read(first).await.unwrap().is_none());
        assert_eq!(cache.status().used_bytes, 0);
        assert!(!first_path.exists());
    }

    #[tokio::test]
    async fn clear_and_disable_reject_old_writes_and_leave_unrelated_files() {
        let directory = TestDirectory::new();
        let cache = DiskAudioCache::new(Some(directory.0.clone()), DEFAULT_CACHE_LIMIT_MB);
        cache.initialize().await.unwrap();
        let key = AudioCacheKey::new(1, "123", AudioQuality::Lossless);
        let pending = cache.generation();
        let bytes: Arc<[u8]> = Arc::from(b"heard content".as_slice());
        let unfinished = directory
            .0
            .join(&key.0)
            .with_extension(format!("{}.tmp", uuid::Uuid::new_v4().simple()));
        let unrelated = directory.0.join("keep.tmp");
        fs::write(&unfinished, b"partial").unwrap();
        fs::write(&unrelated, b"keep").unwrap();
        cache
            .record(key.clone(), pending, bytes.clone())
            .await
            .unwrap();

        cache.clear().await.unwrap();
        assert_eq!(cache.status().used_bytes, 0);
        assert!(!unfinished.exists());
        assert!(unrelated.exists());
        cache
            .record(key.clone(), pending, bytes.clone())
            .await
            .unwrap();
        assert!(cache.read(key.clone()).await.unwrap().is_none());

        let pending = cache.generation();
        cache
            .record(key.clone(), pending, bytes.clone())
            .await
            .unwrap();
        cache.set_limit(0).await.unwrap();
        assert_eq!(
            cache.status(),
            AudioCacheStatus {
                limit_mb: 0,
                used_bytes: 0
            }
        );
        cache.set_limit(512).await.unwrap();
        cache.record(key.clone(), pending, bytes).await.unwrap();
        assert!(cache.read(key).await.unwrap().is_none());
    }
}
