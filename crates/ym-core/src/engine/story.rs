use super::{AppEngine, InternalMsg, PlaybackPhase};
use crate::config::AudioQuality;
use crate::error::ApiError;
use crate::player::{AudioCommand, AudioHandle, PlayerEvent};
use serde::Deserialize;
use std::sync::Arc;
use std::time::Duration;
use tokio::{sync::mpsc, task::JoinHandle};
use tracing::warn;

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct StoryPreview {
    pub artist_id: Option<String>,
    pub track_id: Option<String>,
    pub query: Option<String>,
}

impl StoryPreview {
    pub fn is_valid(&self) -> bool {
        let valid_id = |id: &str| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit());
        let has_target = self.artist_id.is_some()
            || self.track_id.is_some()
            || self
                .query
                .as_deref()
                .is_some_and(|text| !text.trim().is_empty());
        has_target
            && self.artist_id.as_deref().is_none_or(valid_id)
            && self.track_id.as_deref().is_none_or(valid_id)
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum StoryAudioMode {
    #[default]
    Idle,
    Paused,
    Playing,
}

#[derive(Default)]
pub(super) struct StoryAudio {
    preview: Option<StoryPreview>,
    generation: u64,
    download: Option<JoinHandle<()>>,
    player: Option<AudioHandle>,
    mode: StoryAudioMode,
    ready: bool,
    playing: bool,
    resume_main_at: Option<u64>,
}

impl AppEngine {
    pub(super) fn set_story_audio(
        &mut self,
        preview: Option<StoryPreview>,
        mode: StoryAudioMode,
        resume: bool,
        tx: &mpsc::Sender<InternalMsg>,
    ) {
        if self.story_audio.preview != preview {
            self.clear_story_audio(resume, tx);
            let (Some(preview), Some(api)) = (preview, self.api.clone()) else {
                return;
            };
            self.story_audio.preview = Some(preview.clone());
            let generation = self.story_audio.generation;
            let tx = tx.clone();
            let web_free = self.is_web_free_mode();
            self.story_audio.download = Some(tokio::spawn(async move {
                let result = async {
                    let id = match preview.track_id {
                        Some(id) => id,
                        None => {
                            let tracks = if let Some(artist_id) = preview.artist_id.as_deref() {
                                api.get_artist_tracks(artist_id, 0).await?.tracks
                            } else if let Some(query) =
                                preview.query.as_deref().map(str::trim).filter(|q| !q.is_empty())
                            {
                                let results = api.search_all(query, 0).await?;
                                if !results.tracks.is_empty() {
                                    results.tracks
                                } else if let Some(artist) = results.artists.first()
                                    && !artist.id.is_empty()
                                {
                                    api.get_artist_tracks(&artist.id, 0).await?.tracks
                                } else {
                                    Vec::new()
                                }
                            } else {
                                Vec::new()
                            };
                            tracks
                                .into_iter()
                                .find(|track| !track.id.is_empty() && track.available != Some(false))
                                .map(|track| track.id.split(':').next().unwrap_or(&track.id).to_owned())
                                .ok_or_else(|| {
                                    ApiError::ServerMessage("Нет доступных треков для превью".into())
                                })?
                        }
                    };
                    let stream = if web_free {
                        api.get_web_stream_info(&id).await?
                    } else {
                        api.get_stream_info(&id, AudioQuality::Lq).await?
                    };
                    let bytes = api.download_audio_stream(&stream).await?;
                    Ok((id, Arc::from(bytes)))
                }
                .await;
                let _ = tx
                    .send(InternalMsg::StoryAudioReady { generation, result })
                    .await;
            }));
        }
        self.story_audio.mode = mode;
        self.sync_story_audio(resume, tx);
    }

    pub(super) fn story_audio_ready(
        &mut self,
        generation: u64,
        result: Result<(String, Arc<[u8]>), ApiError>,
        tx: &mpsc::Sender<InternalMsg>,
    ) {
        if generation != self.story_audio.generation {
            return;
        }
        self.story_audio.download = None;
        let (track_id, bytes) = match result {
            Ok(loaded) => loaded,
            Err(error) => {
                warn!("Не удалось загрузить музыку для «Распаковки»: {error:#}");
                return;
            }
        };
        let (player, mut events) =
            match AudioHandle::spawn(self.settings.equalizer.clone(), self.settings.volume) {
                Ok(output) => output,
                Err(error) => {
                    warn!("Не удалось открыть аудиопоток «Распаковки»: {error}");
                    return;
                }
            };
        if let Err(error) = player.send(AudioCommand::LoadAndPlay {
            playback_id: generation,
            track_id,
            bytes,
            start_paused: true,
            start_position: Duration::ZERO,
        }) {
            warn!("Не удалось подготовить музыку для «Распаковки»: {error}");
            return;
        }
        self.story_audio.player = Some(player);
        let tx = tx.clone();
        tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                if matches!(
                    event,
                    PlayerEvent::Loaded { .. }
                        | PlayerEvent::TrackEnded { .. }
                        | PlayerEvent::Error { .. }
                ) && tx
                    .send(InternalMsg::StoryAudioEvent { generation, event })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });
    }

    pub(super) fn story_audio_event(
        &mut self,
        generation: u64,
        event: PlayerEvent,
        tx: &mpsc::Sender<InternalMsg>,
    ) {
        if generation != self.story_audio.generation {
            return;
        }
        self.story_audio.ready = matches!(event, PlayerEvent::Loaded { .. });
        if let PlayerEvent::Error { message, .. } = event {
            warn!("Ошибка музыки «Распаковки»: {message}");
        }
        if !self.story_audio.ready {
            self.story_audio.mode = StoryAudioMode::Idle;
        }
        self.sync_story_audio(false, tx);
    }

    fn sync_story_audio(&mut self, resume: bool, tx: &mpsc::Sender<InternalMsg>) {
        let should_play =
            self.story_audio.ready && self.story_audio.mode == StoryAudioMode::Playing;
        if should_play != self.story_audio.playing {
            let Some(player) = self.story_audio.player.clone() else {
                if resume && self.story_audio.mode == StoryAudioMode::Idle {
                    self.resume_after_story(tx);
                }
                return;
            };
            if should_play
                && self.play_when_ready
                && matches!(
                    self.phase,
                    PlaybackPhase::Playing | PlaybackPhase::Loading | PlaybackPhase::Paused
                )
            {
                self.story_audio.resume_main_at = Some(self.active_fetch_seq);
                self.set_playing(false, tx);
            }
            let command = if should_play {
                AudioCommand::Play
            } else {
                AudioCommand::Pause
            };
            if let Err(error) = player.send(command) {
                warn!("Не удалось переключить звук «Распаковки»: {error}");
                self.clear_story_audio(resume, tx);
                return;
            }
            self.story_audio.playing = should_play;
        }
        if resume && self.story_audio.mode == StoryAudioMode::Idle {
            self.resume_after_story(tx);
        }
    }

    fn resume_after_story(&mut self, tx: &mpsc::Sender<InternalMsg>) {
        if self.story_audio.resume_main_at.take() == Some(self.active_fetch_seq)
            && matches!(
                self.phase,
                PlaybackPhase::Playing | PlaybackPhase::Loading | PlaybackPhase::Paused
            )
        {
            self.set_playing(true, tx);
        }
    }

    pub(super) fn clear_story_audio(&mut self, resume: bool, tx: &mpsc::Sender<InternalMsg>) {
        if let Some(task) = self.story_audio.download.take() {
            task.abort();
        }
        if let Some(player) = self.story_audio.player.take() {
            let _ = player.send(AudioCommand::Shutdown);
        }
        let resume_main_at = if resume {
            self.resume_after_story(tx);
            None
        } else {
            self.story_audio.resume_main_at
        };
        self.story_audio = StoryAudio {
            generation: self.story_audio.generation.wrapping_add(1),
            resume_main_at,
            ..StoryAudio::default()
        };
    }

    pub(super) fn set_story_volume(&self, volume: f32) {
        if let Some(player) = &self.story_audio.player {
            let _ = player.send(AudioCommand::SetVolume(volume));
        }
    }
}
