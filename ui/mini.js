// Компактное плавающее мини-окно (Windows Desktop).
(() => {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;

  const cover = document.getElementById("mini-cover");
  const coverFallback = document.getElementById("mini-cover-fallback");
  const titleEl = document.getElementById("mini-title");
  const artistEl = document.getElementById("mini-artist");
  const lyricEl = document.getElementById("mini-lyric");
  const fillEl = document.getElementById("mini-progress-fill");
  const timeEl = document.getElementById("mini-time");
  const btnPlay = document.getElementById("mini-play");
  const btnPrev = document.getElementById("mini-prev");
  const btnNext = document.getElementById("mini-next");
  const btnLike = document.getElementById("mini-like");
  const btnOpenMain = document.getElementById("mini-open-main");

  let currentTrack = null;
  let positionMs = 0;
  let lyricLines = [];
  let lyricsTrackId = null;

  function fmtTime(ms) {
    const total = Math.max(0, Math.floor((ms || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatCover(track) {
    const uri = track?.coverUri || track?.albums?.[0]?.coverUri || "";
    if (!uri) return "";
    return `https://${uri.replace(/^https?:\/\//, "").replace("%%", "200x200")}`;
  }

  function parseLrc(raw) {
    if (!raw || typeof raw !== "string") return [];
    const out = [];
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\[(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\](.*)$/);
      if (!m) continue;
      const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number((m[3] || "0").padEnd(3, "0"));
      const text = m[4].trim();
      if (text) out.push({ ms, text });
    }
    return out;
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
    const frac = duration ? Math.max(0, Math.min(1, positionMs / duration)) : 0;
    fillEl.style.transform = `scaleX(${frac.toFixed(4)})`;
    timeEl.textContent = `${fmtTime(positionMs)} / ${fmtTime(duration)}`;
    syncLyricLine();
  }

  function renderTrack(track, phase) {
    const changed = track?.id !== currentTrack?.id;
    currentTrack = track || null;
    const active = Boolean(track);
    btnPlay.disabled = !active;
    btnPrev.disabled = !active;
    btnNext.disabled = !active;
    btnLike.disabled = !active;
    btnPlay.dataset.playing = String(phase === "playing");
    btnPlay.title = phase === "playing" ? "Пауза" : "Воспроизвести";
    btnPlay.setAttribute("aria-label", btnPlay.title);

    titleEl.textContent = track?.title || "Нет активного трека";
    artistEl.textContent = track
      ? (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || "Неизвестный исполнитель"
      : "Откройте Яндекс Музыку";

    const url = formatCover(track);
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
  }

  cover.onerror = () => {
    cover.classList.add("hidden");
    coverFallback.classList.remove("hidden");
  };

  btnPlay.onclick = () => invoke("toggle_pause").catch(() => {});
  btnPrev.onclick = () => invoke("prev_track").catch(() => {});
  btnNext.onclick = () => invoke("next_track").catch(() => {});
  btnLike.onclick = () => invoke("toggle_current_track_like").catch(() => {});
  btnOpenMain.onclick = () => invoke("show_main_from_mini").catch(() => {});

  window.addEventListener("keydown", (event) => {
    if (event.code === "Space") {
      event.preventDefault();
      invoke("toggle_pause").catch(() => {});
    } else if (event.code === "ArrowRight" && event.shiftKey) {
      invoke("next_track").catch(() => {});
    } else if (event.code === "ArrowLeft" && event.shiftKey) {
      invoke("prev_track").catch(() => {});
    } else if (event.code === "Escape") {
      invoke("toggle_mini_player").catch(() => {});
    }
  });

  listen("ym://state", ({ payload }) => {
    if (payload.type === "playbackState") {
      positionMs = payload.positionMs || 0;
      renderTrack(payload.track, payload.phase);
    } else if (payload.type === "playbackPosition") {
      positionMs = payload.positionMs || 0;
      syncProgress();
    } else if (payload.type === "lyricsLoaded" && payload.trackId === lyricsTrackId) {
      lyricLines = parseLrc(payload.lyrics);
      syncLyricLine();
    }
  }).then(() => invoke("sync_ui").catch(() => {}));
})();
