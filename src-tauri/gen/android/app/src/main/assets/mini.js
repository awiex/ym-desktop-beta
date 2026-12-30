// Компактное плавающее мини-окно (Windows Desktop).
(() => {
  const { convertFileSrc, invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;

  const cover = document.getElementById("mini-cover");
  const coverFallback = document.getElementById("mini-cover-fallback");
  const titleEl = document.getElementById("mini-title");
  const artistEl = document.getElementById("mini-artist");
  const lyricEl = document.getElementById("mini-lyric");
  const progressEl = document.getElementById("mini-progress");
  const fillEl = document.getElementById("mini-progress-fill");
  const timeEl = document.getElementById("mini-time");
  const btnPlay = document.getElementById("mini-play");
  const btnPrev = document.getElementById("mini-prev");
  const btnNext = document.getElementById("mini-next");
  const btnLike = document.getElementById("mini-like");
  const btnPinTop = document.getElementById("mini-pin-top");
  const btnToggleQueue = document.getElementById("mini-toggle-queue");
  const btnToggleCompact = document.getElementById("mini-toggle-compact");
  const btnOpenMain = document.getElementById("mini-open-main");
  const btnClose = document.getElementById("mini-close");
  const queueDrawer = document.getElementById("mini-queue-drawer");

  let currentTrack = null;
  let playbackPhase = "idle";
  let playbackSpeed = 1.0;
  let positionMs = 0;
  let anchorMs = 0;
  let anchorAt = 0;
  let smoothRaf = null;
  let lyricLines = [];
  let lyricsTrackId = null;
  let currentLiked = false;
  let volumePct = 66;
  let volumeFlashTimer = null;
  let isDraggingSeek = false;
  let dragPositionMs = 0;
  let compactMode = false;
  let alwaysOnTop = true;
  let queueOpen = false;
  let currentQueueIndex = null;
  let upcomingTracks = [];

  function stopSmoothLoop() {
    if (smoothRaf !== null) {
      cancelAnimationFrame(smoothRaf);
      smoothRaf = null;
    }
  }

  function tickSmoothLoop() {
    smoothRaf = null;
    const duration = currentTrack?.durationMs || 0;
    if (playbackPhase !== "playing" || isDraggingSeek || document.hidden || duration <= 0) {
      return;
    }
    const now = performance.now();
    positionMs = Math.min(duration, anchorMs + Math.max(0, now - anchorAt) * playbackSpeed);
    syncProgress();
    smoothRaf = requestAnimationFrame(tickSmoothLoop);
  }

  function syncSmoothLoop() {
    const duration = currentTrack?.durationMs || 0;
    if (playbackPhase === "playing" && !isDraggingSeek && !document.hidden && duration > 0) {
      if (smoothRaf === null) {
        anchorMs = positionMs;
        anchorAt = performance.now();
        smoothRaf = requestAnimationFrame(tickSmoothLoop);
      }
    } else {
      stopSmoothLoop();
    }
  }

  function applyAlwaysOnTop(enabled) {
    alwaysOnTop = Boolean(enabled);
    if (btnPinTop) {
      btnPinTop.setAttribute("aria-pressed", String(alwaysOnTop));
      btnPinTop.title = alwaysOnTop ? "Закреплено поверх окон (нажмите, чтобы открепить)" : "Закрепить поверх всех окон";
    }
  }

  function renderMiniQueue() {
    if (!queueDrawer) return;
    queueDrawer.classList.toggle("hidden", !queueOpen || compactMode);
    if (!queueOpen || compactMode) return;
    if (!upcomingTracks.length) {
      const empty = document.createElement("div");
      empty.className = "mini-time";
      empty.style.padding = "6px 4px";
      empty.textContent = "Нет следующих треков в очереди";
      queueDrawer.replaceChildren(empty);
      return;
    }
    const baseIdx = currentQueueIndex !== null ? currentQueueIndex + 1 : 0;
    const nodes = upcomingTracks.map((track, offset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mini-queue-row";
      const t = document.createElement("span");
      t.className = "mini-queue-row-title";
      t.textContent = track?.title || "Трек";
      const a = document.createElement("span");
      a.className = "mini-queue-row-artist";
      a.textContent = (track?.artists || []).map((x) => x?.name).filter(Boolean).join(", ");
      btn.append(t, a);
      btn.onclick = () => {
        invoke("play_at", { index: baseIdx + offset }).catch(() => {});
      };
      return btn;
    });
    queueDrawer.replaceChildren(...nodes);
  }

  function applyQueueOpen(open) {
    queueOpen = Boolean(open) && !compactMode;
    if (btnToggleQueue) {
      btnToggleQueue.setAttribute("aria-pressed", String(queueOpen));
      btnToggleQueue.setAttribute("aria-expanded", String(queueOpen));
    }
    renderMiniQueue();
  }

  function applyCompactMode(enabled) {
    compactMode = Boolean(enabled);
    document.body.classList.toggle("is-compact", compactMode);
    if (compactMode) applyQueueOpen(false);
    if (btnToggleCompact) {
      btnToggleCompact.setAttribute("aria-pressed", String(compactMode));
      btnToggleCompact.title = compactMode ? "Полный вид мини-плеера" : "Компактный режим (полоска)";
    }
  }

  function applyTrackTint(track) {
    const raw = track?.derivedColors?.accent || track?.albums?.[0]?.derivedColors?.accent || "";
    const normalized = typeof raw === "string" ? raw.trim() : "";
    let tint = "";
    if (/^#[\da-f]{6}$/i.test(normalized)) tint = normalized;
    else if (/^[\da-f]{6}$/i.test(normalized)) tint = `#${normalized}`;
    else if (track?.id) {
      let hash = 0;
      const seed = String(track.id);
      for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
      tint = `hsl(${Math.abs(hash) % 360} 58% 44%)`;
    }
    document.documentElement.style.setProperty("--mini-tint", tint || "#28243b");
  }

  function sliderToActualVolume(pct) {
    const normalized = Math.max(0, Math.min(1, pct / 100));
    return Math.pow(normalized, 2.5);
  }

  function actualVolumeToSlider(actual) {
    const clamped = Math.max(0, Math.min(1, actual ?? 0.35));
    return Math.round(Math.pow(clamped, 1 / 2.5) * 100);
  }

  function fmtTime(ms) {
    const total = Math.max(0, Math.floor((ms || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatCover(track) {
    const uri = track?.coverUri || track?.albums?.[0]?.coverUri || "";
    if (!uri) return "";
    if (String(track?.id || "").startsWith("local:") && !/^https?:\/\//i.test(uri)) {
      return convertFileSrc(uri);
    }
    return `https://${uri.replace(/^https?:\/\//, "").replace("%%", "200x200")}`;
  }

  function parseLrcFromResult(parsed, raw) {
    if (parsed && Array.isArray(parsed.lines)) {
      return parsed.synced
        ? parsed.lines.filter((l) => l.timeMs !== null && l.text).map((l) => ({ ms: l.timeMs, text: l.text }))
        : [];
    }
    return [];
  }

  function syncLyricLine() {
    if (!lyricLines.length) {
      lyricEl.textContent = "";
      return;
    }
    const pos = positionMs + 120;
    let active = "";
    for (const item of lyricLines) {
      if (item.ms <= pos) active = item.text;
      else break;
    }
    lyricEl.textContent = active;
  }

  function syncProgress() {
    const duration = currentTrack?.durationMs || 0;
    const displayedMs = isDraggingSeek ? dragPositionMs : positionMs;
    const frac = duration ? Math.max(0, Math.min(1, displayedMs / duration)) : 0;
    fillEl.style.transform = `scaleX(${frac.toFixed(6)})`;
    progressEl.classList.toggle("disabled", !duration);
    progressEl.setAttribute("aria-valuenow", String(Math.round(frac * 100)));
    if (!volumeFlashTimer) {
      timeEl.classList.remove("volume-flash");
      timeEl.textContent = `${fmtTime(displayedMs)} / ${fmtTime(duration)}`;
    }
    syncLyricLine();
  }

  function flashVolumeHud() {
    if (volumeFlashTimer) clearTimeout(volumeFlashTimer);
    timeEl.classList.add("volume-flash");
    timeEl.textContent = `Громкость: ${volumePct}%`;
    volumeFlashTimer = setTimeout(() => {
      volumeFlashTimer = null;
      syncProgress();
    }, 1100);
  }

  function syncLikeBtn(liked) {
    const isLocal = Boolean(currentTrack?.id?.startsWith("local:"));
    currentLiked = Boolean(currentTrack && !isLocal && liked);
    btnLike.disabled = !currentTrack || isLocal;
    btnLike.setAttribute("aria-pressed", String(currentLiked));
    btnLike.title = isLocal
      ? "Недоступно для локального файла"
      : currentLiked ? "Убрать из «Мне нравится»" : "Нравится";
    btnLike.setAttribute("aria-label", btnLike.title);
  }

  function renderTrack(track, phase, trackLiked = currentLiked) {
    const changed = (track?.id ?? null) !== (currentTrack?.id ?? null);
    currentTrack = track || null;
    playbackPhase = phase || "idle";
    if (changed) stopSmoothLoop();
    const active = Boolean(track);
    btnPlay.disabled = !active && phase !== "waitingForWave" && phase !== "error";
    btnPrev.disabled = !active;
    btnNext.disabled = !active;
    syncLikeBtn(changed ? Boolean(trackLiked) : Boolean(trackLiked));
    btnPlay.dataset.playing = String(phase === "playing");
    btnPlay.title = phase === "playing" ? "Пауза" : "Воспроизвести";
    btnPlay.setAttribute("aria-label", btnPlay.title);

    titleEl.textContent = track?.title
      || (phase === "loading" ? "Загрузка..."
        : phase === "error" ? "Ошибка воспроизведения"
        : "Нет активного трека");
    artistEl.textContent = track
      ? (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || "Неизвестный исполнитель"
      : "Откройте Яндекс Музыку";

    const url = formatCover(track);
    applyTrackTint(track);
    if (url) {
      if (cover.getAttribute("src") !== url) cover.src = url;
      cover.classList.remove("hidden");
      coverFallback.classList.add("hidden");
    } else {
      cover.removeAttribute("src");
      cover.classList.add("hidden");
      coverFallback.classList.remove("hidden");
    }

    if (changed) {
      lyricLines = [];
      lyricEl.textContent = "";
      lyricsTrackId = track?.id || null;
      if (lyricsTrackId) {
        invoke("fetch_lyrics", { trackId: lyricsTrackId }).catch(() => {});
      }
    }
    syncProgress();
    syncSmoothLoop();
  }

  function seekFractionFromEvent(clientX) {
    const rect = progressEl.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  progressEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !currentTrack?.durationMs) return;
    isDraggingSeek = true;
    progressEl.classList.add("dragging");
    progressEl.setPointerCapture?.(event.pointerId);
    dragPositionMs = Math.round(seekFractionFromEvent(event.clientX) * currentTrack.durationMs);
    syncProgress();
  });

  progressEl.addEventListener("pointermove", (event) => {
    if (!isDraggingSeek || !currentTrack?.durationMs) return;
    dragPositionMs = Math.round(seekFractionFromEvent(event.clientX) * currentTrack.durationMs);
    syncProgress();
  });

  function commitSeekDrag(event) {
    if (!isDraggingSeek) return;
    const duration = currentTrack?.durationMs || 0;
    const targetMs = duration
      ? Math.round(seekFractionFromEvent(event.clientX) * duration)
      : dragPositionMs;
    isDraggingSeek = false;
    progressEl.classList.remove("dragging");
    if (progressEl.hasPointerCapture?.(event.pointerId)) {
      progressEl.releasePointerCapture(event.pointerId);
    }
    if (duration > 0) {
      positionMs = targetMs;
      syncProgress();
      invoke("seek_ms", { positionMs: targetMs }).catch(() => {});
    }
  }

  progressEl.addEventListener("pointerup", commitSeekDrag);
  progressEl.addEventListener("pointercancel", () => {
    isDraggingSeek = false;
    progressEl.classList.remove("dragging");
    syncProgress();
  });

  progressEl.addEventListener("keydown", (event) => {
    const duration = currentTrack?.durationMs || 0;
    if (!duration) return;
    if (event.code === "ArrowRight") {
      event.preventDefault();
      const targetMs = Math.min(duration, positionMs + 5000);
      positionMs = targetMs;
      syncProgress();
      invoke("seek_ms", { positionMs: targetMs }).catch(() => {});
    } else if (event.code === "ArrowLeft") {
      event.preventDefault();
      const targetMs = Math.max(0, positionMs - 5000);
      positionMs = targetMs;
      syncProgress();
      invoke("seek_ms", { positionMs: targetMs }).catch(() => {});
    }
  });

  window.addEventListener("wheel", (event) => {
    if (!event.deltaY) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? 2 : -2;
    const nextPct = Math.max(0, Math.min(100, volumePct + step));
    if (nextPct !== volumePct) {
      volumePct = nextPct;
      invoke("set_volume", { volume: sliderToActualVolume(volumePct) }).catch(() => {});
    }
    flashVolumeHud();
  }, { passive: false });

  cover.onerror = () => {
    cover.classList.add("hidden");
    coverFallback.classList.remove("hidden");
  };

  btnPlay.onclick = () => invoke("toggle_pause").catch(() => {});
  btnPrev.onclick = () => invoke("prev_track").catch(() => {});
  btnNext.onclick = () => invoke("next_track").catch(() => {});
  btnLike.onclick = () => invoke("toggle_current_track_like").catch(() => {});
  if (btnPinTop) {
    btnPinTop.onclick = () => {
      const next = !alwaysOnTop;
      applyAlwaysOnTop(next);
      invoke("set_mini_always_on_top", { enabled: next }).catch(() => applyAlwaysOnTop(!next));
    };
  }
  if (btnToggleQueue) {
    btnToggleQueue.onclick = () => {
      if (compactMode) return;
      const next = !queueOpen;
      applyQueueOpen(next);
      invoke("set_mini_queue_open", { open: next }).catch(() => {});
      if (next) refreshMiniState();
    };
  }
  if (btnToggleCompact) {
    btnToggleCompact.onclick = () => {
      const next = !compactMode;
      applyCompactMode(next);
      invoke("set_mini_compact_mode", { compact: next }).catch(() => {
        applyCompactMode(!next);
      });
    };
  }
  btnOpenMain.onclick = () => invoke("show_main_from_mini").catch(() => {});
  btnClose.onclick = () => invoke("close_mini_player").catch(() => {});

  function refreshMiniState() {
    return Promise.all([
      invoke("get_mini_state"),
      invoke("export_settings_snapshot").catch(() => null),
    ]).then(([snap, settings]) => {
      if (settings) {
        if (typeof settings.miniCompact === "boolean") applyCompactMode(settings.miniCompact);
        if (typeof settings.miniAlwaysOnTop === "boolean") applyAlwaysOnTop(settings.miniAlwaysOnTop);
        if (typeof settings.playbackSpeed === "number") playbackSpeed = settings.playbackSpeed || 1;
      }
      if (!snap) return;
      positionMs = snap.positionMs || 0;
      anchorMs = positionMs;
      anchorAt = performance.now();
      if (typeof snap.speed === "number") playbackSpeed = snap.speed || 1;
      if (typeof snap.volume === "number") volumePct = actualVolumeToSlider(snap.volume);
      currentQueueIndex = typeof snap.currentIndex === "number" ? snap.currentIndex : null;
      upcomingTracks = Array.isArray(snap.upcoming) ? snap.upcoming : [];
      renderTrack(snap.track, snap.phase, Boolean(snap.trackLiked));
      renderMiniQueue();
    }).catch(() => {});
  }

  window.addEventListener("keydown", (event) => {
    if (event.code === "Space") {
      event.preventDefault();
      invoke("toggle_pause").catch(() => {});
    } else if (event.code === "ArrowRight" && event.shiftKey) {
      invoke("next_track").catch(() => {});
    } else if (event.code === "ArrowLeft" && event.shiftKey) {
      invoke("prev_track").catch(() => {});
    } else if (event.code === "Escape" || (event.code === "KeyM" && event.shiftKey)) {
      event.preventDefault();
      invoke("close_mini_player").catch(() => {});
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopSmoothLoop();
    else refreshMiniState();
  });

  Promise.all([
    listen("ym://state", ({ payload }) => {
      if (payload.type === "playbackState") {
        positionMs = payload.positionMs || 0;
        anchorMs = positionMs;
        anchorAt = performance.now();
        renderTrack(payload.track, payload.phase, Boolean(payload.trackLiked));
      } else if (payload.type === "playbackPosition") {
        const realMs = payload.positionMs || 0;
        const now = performance.now();
        const delta = Math.abs(realMs - positionMs);
        if (smoothRaf !== null && playbackPhase === "playing" && !isDraggingSeek && delta < 300) {
          anchorMs = positionMs + (realMs - positionMs) * 0.35;
          anchorAt = now;
        } else {
          positionMs = realMs;
          anchorMs = realMs;
          anchorAt = now;
          syncProgress();
        }
      } else if (payload.type === "queueUpdated") {
        const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
        currentQueueIndex = typeof payload.currentIndex === "number" ? payload.currentIndex : null;
        upcomingTracks = currentQueueIndex !== null ? tracks.slice(currentQueueIndex + 1, currentQueueIndex + 9) : [];
        renderMiniQueue();
      } else if (payload.type === "trackLikeUpdated" && currentTrack && String(payload.trackId) === String(currentTrack.id)) {
        syncLikeBtn(payload.liked);
      } else if (payload.type === "lyricsLoaded" && payload.trackId === lyricsTrackId) {
        if (payload.plusRequired) {
          lyricLines = [];
          lyricEl.textContent = "Для текста нужна подписка Плюс";
        } else if (payload.parsed) {
          lyricLines = parseLrcFromResult(payload.parsed, payload.lyrics);
          syncLyricLine();
        } else if (payload.lyrics) {
          invoke("parse_lrc_lyrics", { raw: payload.lyrics })
            .then((parsed) => {
              if (payload.trackId === lyricsTrackId) {
                lyricLines = parseLrcFromResult(parsed, payload.lyrics);
                syncLyricLine();
              }
            })
            .catch(() => {});
        } else {
          lyricLines = [];
          syncLyricLine();
        }
      } else if (payload.type === "settingsUpdated") {
        if (typeof payload.settings?.volume === "number") {
          volumePct = actualVolumeToSlider(payload.settings.volume);
        }
        if (typeof payload.settings?.miniCompact === "boolean") {
          applyCompactMode(payload.settings.miniCompact);
        }
        if (typeof payload.settings?.miniAlwaysOnTop === "boolean") {
          applyAlwaysOnTop(payload.settings.miniAlwaysOnTop);
        }
        if (typeof payload.settings?.playbackSpeed === "number") {
          playbackSpeed = payload.settings.playbackSpeed || 1;
        }
      } else if (payload.type === "signedOut") {
        positionMs = 0;
        anchorMs = 0;
        stopSmoothLoop();
        renderTrack(null, "idle", false);
      }
    }),
    listen("ym://volume-changed", ({ payload }) => {
      if (typeof payload === "number") {
        volumePct = actualVolumeToSlider(payload);
      }
    }),
    listen("ym://mini-sync", () => refreshMiniState()),
  ]).then(() => refreshMiniState());
})();
