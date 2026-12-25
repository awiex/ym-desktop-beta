// Общие улучшения UX для ПК и мобильного клиента (без изменения логики очереди).
(() => {
  const bridge = window.__ymAppBridge;
  if (!bridge) return;

  const { el, state, invoke, mobileApp } = bridge;
  const hooks = (window.__ymFeaturesHooks = window.__ymFeaturesHooks || {});

  // --- 1. Кнопка «Мини-плеер» в меню плеера (ПК) ---
  const btnMiniPlayer = document.getElementById("btn-mini-player");
  if (btnMiniPlayer && !mobileApp) {
    btnMiniPlayer.addEventListener("click", () => {
      el.playerMoreMenu?.classList.add("hidden");
      invoke("toggle_mini_player").catch((err) => bridge.showError?.(err));
    });
  }

  // --- 2. Шпаргалка горячих клавиш (?) и расширенные шорткаты для ПК ---
  const HOTKEYS = [
    ["Space", "Пауза / Продолжить"],
    ["← / →", "Перемотка −5 / +5 сек"],
    ["Shift + ← / →", "Предыдущий / Следующий трек"],
    ["↑ / ↓", "Громкость +5% / −5%"],
    ["M", "Выключить / включить звук"],
    ["L", "Открыть / закрыть текст песни"],
    ["Shift + L", "Лайк / убрать лайк"],
    ["D", "Не нравится (пропустить)"],
    ["S", "Перемешать"],
    ["R", "Режим повтора"],
    ["1 / 2 / 3 / 4", "Волна / Для вас / Коллекция / Скачанное"],
    ["Ctrl + K / F", "Фокус на поиске"],
    ["Shift + M", "Открыть / скрыть мини-плеер"],
    ["?", "Эта шпаргалка"],
  ];

  let hotkeysDialog = null;
  function openHotkeysDialog() {
    if (!hotkeysDialog) {
      hotkeysDialog = document.createElement("dialog");
      hotkeysDialog.className = "hotkeys-dialog";
      hotkeysDialog.setAttribute("aria-label", "Горячие клавиши");

      const head = document.createElement("div");
      head.className = "hotkeys-dialog-head";
      const h2 = document.createElement("h2");
      h2.textContent = "Горячие клавиши";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn-secondary";
      closeBtn.textContent = "Закрыть";
      closeBtn.onclick = () => hotkeysDialog.close();
      head.append(h2, closeBtn);

      const list = document.createElement("div");
      list.className = "hotkeys-list";
      for (const [keys, label] of HOTKEYS) {
        const row = document.createElement("div");
        row.className = "hotkeys-row";
        const span = document.createElement("span");
        span.textContent = label;
        const kbd = document.createElement("kbd");
        kbd.textContent = keys;
        row.append(span, kbd);
        list.appendChild(row);
      }

      hotkeysDialog.append(head, list);
      hotkeysDialog.addEventListener("click", (event) => {
        if (event.target === hotkeysDialog) hotkeysDialog.close();
      });
      document.body.appendChild(hotkeysDialog);
    }
    if (!hotkeysDialog.open) hotkeysDialog.showModal();
  }

  if (!mobileApp) {
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (bridge.isEditableTarget?.(event.target)) return;

      if (event.key === "?") {
        event.preventDefault();
        openHotkeysDialog();
        return;
      }
      if (event.shiftKey && event.code === "KeyM") {
        event.preventDefault();
        invoke("toggle_mini_player").catch((err) => bridge.showError?.(err));
        return;
      }
      if (event.shiftKey && event.code === "KeyL") {
        if (state.currentTrack) {
          event.preventDefault();
          bridge.toggleTrackLike?.(state.currentTrack);
        }
        return;
      }
      if (event.shiftKey) return;

      switch (event.code) {
        case "ArrowUp":
        case "ArrowDown": {
          if (!el.volumeSlider) return;
          event.preventDefault();
          const cur = Number(el.volumeSlider.value) || 0;
          const next = Math.max(0, Math.min(100, cur + (event.code === "ArrowUp" ? 5 : -5)));
          bridge.applySliderVolume?.(next, true);
          bridge.showToast?.(`Громкость: ${next}%`, true);
          break;
        }
        case "KeyD":
          if (state.currentTrack) {
            event.preventDefault();
            bridge.dislikeCurrentTrack?.();
          }
          break;
        case "KeyS":
          event.preventDefault();
          el.btnShuffle?.click();
          break;
        case "KeyR":
          event.preventDefault();
          el.btnRepeat?.click();
          break;
        case "Digit1":
          event.preventDefault();
          bridge.openScreen({ kind: "wave" });
          break;
        case "Digit2":
          event.preventDefault();
          bridge.openScreen({ kind: "landing" });
          break;
        case "Digit3":
          event.preventDefault();
          bridge.openScreen({ kind: "collection" });
          break;
        case "Digit4":
          event.preventDefault();
          bridge.openScreen({ kind: "offline" });
          break;
      }
    });
  }

  // --- 3. Смещение синхронизации LRC (±0.5s) и кнопка «Копировать текст» ---
  const OFFSETS_KEY = "ym_lyrics_offsets_v1";
  const STEP_MS = 500;
  const MAX_OFFSET_MS = 2000;

  function readOffsets() {
    try {
      const parsed = JSON.parse(localStorage.getItem(OFFSETS_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveOffsets(map) {
    try {
      const keys = Object.keys(map);
      if (keys.length > 200) {
        for (const old of keys.slice(0, keys.length - 200)) delete map[old];
      }
      localStorage.setItem(OFFSETS_KEY, JSON.stringify(map));
    } catch {
      // Хранилище недоступно.
    }
  }

  hooks.getLyricOffsetMs = (trackId) => {
    if (!trackId) return 0;
    const val = Number(readOffsets()[String(trackId)] || 0);
    return Number.isFinite(val) ? Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, val)) : 0;
  };

  function buildLyricsToolsBar() {
    const bar = document.createElement("div");
    bar.className = "shared-lyrics-tools";

    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "shared-lyrics-chip";
    minus.textContent = "−0.5с";
    minus.title = "Текст чуть позже";

    const val = document.createElement("span");
    val.className = "shared-lyrics-offset-val";

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "shared-lyrics-chip";
    plus.textContent = "+0.5с";
    plus.title = "Текст чуть раньше";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "shared-lyrics-chip";
    copyBtn.textContent = "Копировать текст";

    const refresh = () => {
      const ms = hooks.getLyricOffsetMs(state.currentTrack?.id);
      const sec = (ms / 1000).toFixed(1);
      val.textContent = `${ms > 0 ? "+" : ""}${sec}с`;
    };

    const bump = (delta) => {
      const id = state.currentTrack?.id;
      if (!id) return;
      const map = readOffsets();
      const next = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, hooks.getLyricOffsetMs(id) + delta));
      if (next === 0) delete map[String(id)];
      else map[String(id)] = next;
      saveOffsets(map);
      refresh();
      bridge.syncActiveLyric?.(state.positionMs, true);
    };

    minus.onclick = () => bump(-STEP_MS);
    plus.onclick = () => bump(STEP_MS);
    copyBtn.onclick = () => {
      const lines = (state.lyrics?.lines || []).map((l) => l.text).filter(Boolean);
      if (!lines.length) {
        bridge.showToast?.("Текст отсутствует", true);
        return;
      }
      navigator.clipboard?.writeText(lines.join("\n"))
        .then(() => bridge.showToast?.("Текст скопирован", true))
        .catch(() => bridge.showError?.("Не удалось скопировать текст"));
    };

    bar.append(minus, val, plus, copyBtn);
    bar._refreshOffset = refresh;
    refresh();
    return bar;
  }

  const desktopLyricsTools = buildLyricsToolsBar();
  const mobileLyricsPane = document.getElementById("mobile-player-lyrics-pane");
  const mobileLyricsTools = mobileLyricsPane ? buildLyricsToolsBar() : null;
  if (el.lyricsOverlayCopy?.parentElement) {
    el.lyricsOverlayCopy.before(desktopLyricsTools);
  }
  if (mobileLyricsPane && mobileLyricsTools) {
    const footer = mobileLyricsPane.querySelector(".mobile-player-lyrics-footer");
    if (footer) mobileLyricsPane.insertBefore(mobileLyricsTools, footer);
  }

  // --- 4. Локальный фильтр треков в плейлистах, альбомах, артистах и «Скачанном» ---
  const filterWrap = document.createElement("div");
  filterWrap.id = "shared-list-filter";
  filterWrap.className = "shared-list-filter hidden";
  const filterInput = document.createElement("input");
  filterInput.type = "search";
  filterInput.className = "shared-list-filter-input";
  filterInput.placeholder = "Фильтр по названию или исполнителю...";
  filterInput.setAttribute("aria-label", "Фильтр списка треков");
  const filterCount = document.createElement("span");
  filterCount.className = "shared-list-filter-count";
  filterWrap.append(filterInput, filterCount);
  if (el.tracksList?.parentElement) {
    el.tracksList.before(filterWrap);
  }

  function applyLocalTrackFilter() {
    const q = filterInput.value.trim().toLocaleLowerCase();
    const rows = el.tracksList?.querySelectorAll(".track-row") || [];
    let visible = 0;
    for (const row of rows) {
      const match = !q || (row.textContent || "").toLocaleLowerCase().includes(q);
      row.classList.toggle("shared-filter-hidden", !match);
      if (match) visible++;
    }
    filterCount.textContent = q ? `${visible} из ${rows.length}` : "";
  }
  filterInput.addEventListener("input", applyLocalTrackFilter);

  // --- 5. Кнопки «Волна по артисту» и «Поделиться» на странице исполнителя ---
  const artistWaveBtn = document.createElement("button");
  artistWaveBtn.id = "btn-shared-artist-wave";
  artistWaveBtn.type = "button";
  artistWaveBtn.className = "btn-secondary hidden";
  artistWaveBtn.textContent = "Волна по артисту";
  artistWaveBtn.onclick = () => {
    const artist = state.currentScreen?.artist;
    if (!artist?.id) return;
    bridge.launchPinnedWave?.({
      kind: "wave",
      seeds: [`artist:${artist.id}`],
      title: artist.name ? `Волна: ${artist.name}` : "Волна по артисту",
      filters: { moodEnergy: "all", diversity: "default", language: "any", activity: null },
    });
  };

  const artistShareBtn = document.createElement("button");
  artistShareBtn.id = "btn-shared-artist-share";
  artistShareBtn.type = "button";
  artistShareBtn.className = "btn-secondary hidden";
  artistShareBtn.textContent = "Поделиться";
  artistShareBtn.onclick = () => {
    const artist = state.currentScreen?.artist;
    if (!artist?.id) return;
    bridge.copyShareLink?.(`https://music.yandex.ru/artist/${encodeURIComponent(artist.id)}`, "Ссылка на артиста скопирована");
  };

  const heroActions = el.heroBanner?.querySelector(".catalog-actions");
  if (heroActions) {
    heroActions.append(artistWaveBtn, artistShareBtn);
  }

  hooks.afterOpenScreen = (screen) => {
    const kind = screen?.kind;
    const showFilter = ["playlist", "album", "artist", "offline", "recent", "searchTracks"].includes(kind);
    filterWrap.classList.toggle("hidden", !showFilter);
    filterInput.value = "";
    filterCount.textContent = "";
    const isArtist = kind === "artist" && Boolean(screen.artist?.id);
    artistWaveBtn.classList.toggle("hidden", !isArtist);
    artistShareBtn.classList.toggle("hidden", !isArtist);
    desktopLyricsTools._refreshOffset?.();
    mobileLyricsTools?._refreshOffset?.();
  };

  // --- 6. История поиска и фильтры результатов для ПК ---
  if (!mobileApp) {
    const SEARCH_KEY = "ym_mobile_search_history_v1";
    let desktopSearchFilter = "all";

    const readHistory = () => {
      try {
        const list = JSON.parse(localStorage.getItem(SEARCH_KEY) || "[]");
        return Array.isArray(list) ? list.filter((q) => typeof q === "string" && q.trim()) : [];
      } catch {
        return [];
      }
    };
    const writeHistory = (list) => {
      try {
        localStorage.setItem(SEARCH_KEY, JSON.stringify(list.slice(0, 10)));
      } catch {}
    };
    const saveQuery = (raw) => {
      const q = (raw || "").trim();
      if (q.length < 2) return;
      const lower = q.toLocaleLowerCase();
      writeHistory([q, ...readHistory().filter((x) => x.toLocaleLowerCase() !== lower)]);
    };

    el.searchInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") saveQuery(el.searchInput.value);
    }, true);
    el.searchPanel?.addEventListener("click", (e) => {
      if (e.target.closest(".track-row, .card, .search-genre-wave") && state.lastSearchQuery) {
        saveQuery(state.lastSearchQuery);
      }
    }, true);

    hooks.renderSearchEmptyState = () => {
      if (el.searchInput?.value.trim()) return;
      desktopSearchFilter = "all";
      const history = readHistory();
      if (!history.length) return;
      const wrap = document.createElement("section");
      wrap.className = "desktop-search-history";
      const head = document.createElement("div");
      head.className = "desktop-search-history-head";
      const h3 = document.createElement("h3");
      h3.textContent = "Недавние запросы";
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn-secondary";
      clear.textContent = "Очистить";
      clear.onclick = () => { writeHistory([]); wrap.remove(); };
      head.append(h3, clear);
      const chips = document.createElement("div");
      chips.className = "desktop-search-history-chips";
      for (const q of history) {
        const chip = document.createElement("span");
        chip.className = "desktop-search-history-chip";
        const label = document.createElement("span");
        label.textContent = q;
        label.onclick = () => {
          saveQuery(q);
          desktopSearchFilter = "all";
          el.searchInput.value = q;
          bridge.openScreen({ kind: "search", query: q, results: null });
        };
        const del = document.createElement("button");
        del.type = "button";
        del.className = "desktop-search-history-x";
        del.textContent = "×";
        del.setAttribute("aria-label", `Удалить «${q}»`);
        del.onclick = (e) => {
          e.stopPropagation();
          writeHistory(readHistory().filter((item) => item.toLocaleLowerCase() !== q.toLocaleLowerCase()));
          chip.remove();
          if (!chips.childElementCount) wrap.remove();
        };
        chip.append(label, del);
        chips.appendChild(chip);
      }
      wrap.append(head, chips);
      el.searchPanel.appendChild(wrap);
    };

    const applyDesktopFilter = () => {
      el.searchPanel?.querySelectorAll("[data-d-search-section]").forEach((node) => {
        const show = desktopSearchFilter === "all" || node.dataset.dSearchSection === desktopSearchFilter;
        node.classList.toggle("shared-filter-hidden", !show);
      });
      el.searchPanel?.querySelectorAll(".desktop-search-filter-btn").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.filter === desktopSearchFilter));
      });
    };

    hooks.afterSearchResults = (results) => {
      if (!el.searchPanel || !results) return;
      const map = { "Треки": "tracks", "Альбомы": "albums", "Исполнители": "artists", "Плейлисты": "playlists" };
      const present = [];
      let cur = null;
      for (const child of [...el.searchPanel.children]) {
        if (child.tagName === "H3" && map[child.textContent?.trim()]) {
          cur = map[child.textContent.trim()];
          present.push({ key: cur, label: child.textContent.trim() });
          child.dataset.dSearchSection = cur;
        } else if (cur && (child.classList.contains("tracks-list") || child.classList.contains("cards-grid"))) {
          child.dataset.dSearchSection = cur;
          cur = null;
        }
      }
      if (present.length < 2) return;
      if (desktopSearchFilter !== "all" && !present.some((p) => p.key === desktopSearchFilter)) {
        desktopSearchFilter = "all";
      }
      const bar = document.createElement("div");
      bar.className = "desktop-search-filters";
      for (const item of [{ key: "all", label: "Всё" }, ...present]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "desktop-search-filter-btn";
        btn.dataset.filter = item.key;
        btn.textContent = item.label;
        btn.setAttribute("aria-pressed", String(item.key === desktopSearchFilter));
        btn.onclick = () => {
          desktopSearchFilter = item.key;
          applyDesktopFilter();
        };
        bar.appendChild(btn);
      }
      el.searchPanel.prepend(bar);
      applyDesktopFilter();
    };
  }

  // --- 7. Экспорт/импорт настроек (JSON) и проверка обновлений ---
  const sysSection = document.getElementById("settings-system");
  if (sysSection && !document.getElementById("shared-backup-row")) {
    const group = document.createElement("div");
    group.className = "settings-group";
    group.dataset.mobileGroup = "about";

    const backupRow = document.createElement("div");
    backupRow.id = "shared-backup-row";
    backupRow.className = "settings-row settings-row-wrap";
    backupRow.dataset.mobileRowGroup = "about";
    const backupInfo = document.createElement("div");
    const backupTitle = document.createElement("strong");
    backupTitle.textContent = "Профиль настроек (JSON)";
    const backupDesc = document.createElement("p");
    backupDesc.textContent = "Перенос темы, истории поиска, сдвигов текста и UI-параметров между ПК и телефоном.";
    backupInfo.append(backupTitle, backupDesc);

    const backupActions = document.createElement("div");
    backupActions.className = "shared-settings-actions";

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn-secondary";
    exportBtn.textContent = "Экспорт";
    exportBtn.onclick = () => {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("ym_")) {
          data[key] = localStorage.getItem(key);
        }
      }
      const payload = JSON.stringify({ format: "ym-beta-settings-v1", exportedAt: new Date().toISOString(), localStorage: data }, null, 2);
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "ym-beta-settings.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      bridge.showToast?.("Настройки экспортированы", true);
    };

    const importInput = document.createElement("input");
    importInput.type = "file";
    importInput.accept = "application/json,.json";
    importInput.hidden = true;
    importInput.onchange = async () => {
      const file = importInput.files?.[0];
      importInput.value = "";
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (parsed?.format !== "ym-beta-settings-v1" || typeof parsed.localStorage !== "object") {
          throw new Error("Неверный формат файла");
        }
        let applied = 0;
        for (const [k, v] of Object.entries(parsed.localStorage)) {
          if (k.startsWith("ym_") && typeof v === "string") {
            localStorage.setItem(k, v);
            applied++;
          }
        }
        bridge.showToast?.(`Импортировано ${applied} параметров (перезапустите клиент)`, true);
      } catch (err) {
        bridge.showError?.(`Ошибка импорта: ${err?.message || err}`);
      }
    };

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn-secondary";
    importBtn.textContent = "Импорт";
    importBtn.onclick = () => importInput.click();

    const updateBtn = document.createElement("button");
    updateBtn.type = "button";
    updateBtn.className = "btn-secondary";
    updateBtn.textContent = "Обновления";
    updateBtn.onclick = () => invoke("open_releases_page").catch(() => {
      bridge.copyShareLink?.("https://github.com/awiex/ym-desktop-beta/releases/latest", "Ссылка на релизы скопирована");
    });

    backupActions.append(exportBtn, importBtn, updateBtn, importInput);
    backupRow.append(backupInfo, backupActions);
    group.appendChild(backupRow);
    sysSection.appendChild(group);
  }
})();
