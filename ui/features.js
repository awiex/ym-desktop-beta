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
    ["Ctrl + P", "Палитра быстрых команд"],
    ["Ctrl / Shift + клик", "Мультивыбор треков"],
    ["Ctrl + A", "Выбрать все треки в списке"],
    ["Shift + M", "Открыть / скрыть мини-плеер"],
    ["[ / ] / \\", "Петля A–B: точка A / B / сброс"],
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

  function isBlockingDialogOpen() {
    if (el.appShell?.classList.contains("hidden")) return true;
    if (el.settingsModal?.open || el.playlistDialog?.open || el.logsModal?.open
        || el.legalDialog?.open || el.windowCloseDialog?.open || el.clearOfflineDialog?.open
        || !el.eqModal?.classList.contains("hidden")) return true;
    const openDialogs = document.querySelectorAll("dialog[open]");
    for (const dlg of openDialogs) {
      if (dlg !== el.lyricsOverlay && dlg !== hotkeysDialog) return true;
    }
    return false;
  }

  if (!mobileApp) {
    window.addEventListener("keydown", (event) => {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      if (bridge.isEditableTarget?.(event.target)) return;
      if (isBlockingDialogOpen()) return;

      if (event.key === "?") {
        event.preventDefault();
        if (hotkeysDialog?.open) hotkeysDialog.close();
        else openHotkeysDialog();
        return;
      }
      if (hotkeysDialog?.open) return;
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
          if (!el.volumeSlider || event.target?.closest("input, select")) return;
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
        case "BracketLeft":
          if (state.currentTrack?.id) {
            event.preventDefault();
            bridge.setAbPointA?.();
          }
          break;
        case "BracketRight":
          if (state.currentTrack?.id) {
            event.preventDefault();
            bridge.setAbPointB?.();
          }
          break;
        case "Backslash":
          if (state.currentTrack?.id) {
            event.preventDefault();
            bridge.clearAbLoop?.();
          }
          break;
        case "Digit1":
          if (el.lyricsOverlay?.open) break;
          event.preventDefault();
          bridge.openScreen({ kind: "wave" });
          break;
        case "Digit2":
          if (el.lyricsOverlay?.open) break;
          event.preventDefault();
          bridge.openScreen({ kind: "landing" });
          break;
        case "Digit3":
          if (el.lyricsOverlay?.open) break;
          event.preventDefault();
          bridge.openScreen({ kind: "collection" });
          break;
        case "Digit4":
          if (el.lyricsOverlay?.open) break;
          event.preventDefault();
          bridge.openScreen({ kind: "offline" });
          break;
      }
    });
  }

  // --- 3. Локальный фильтр треков в плейлистах, альбомах, артистах и «Скачанном» ---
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

  hooks.getBrowseTrackFilterQuery = () => (filterWrap.classList.contains("hidden") ? "" : filterInput.value);
  hooks.updateTrackFilterStatus = (visible, total, active) => {
    filterCount.textContent = active ? `${visible} из ${total}` : "";
  };
  filterInput.addEventListener("input", () => {
    if (bridge.refreshBrowseFilter) {
      bridge.refreshBrowseFilter();
      return;
    }
    if (bridge.renderTracks) {
      bridge.renderTracks();
      return;
    }
    const q = filterInput.value.trim().toLocaleLowerCase();
    const rows = el.tracksList?.querySelectorAll(".track-row") || [];
    let visible = 0;
    for (const row of rows) {
      const match = !q || (row.textContent || "").toLocaleLowerCase().includes(q);
      row.classList.toggle("shared-filter-hidden", !match);
      if (match) visible++;
    }
    filterCount.textContent = q ? `${visible} из ${rows.length}` : "";
  });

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
  };

  // --- 6. История поиска и фильтры результатов для ПК ---
  if (!mobileApp) {
    const SEARCH_KEY = "ym_mobile_search_history_v1";
    let desktopSearchFilter = "all";
    let lastDesktopSearchQuery = "";

    const readHistory = () => {
      if (Array.isArray(state.settings?.searchHistory)) {
        return state.settings.searchHistory.filter((q) => typeof q === "string" && q.trim());
      }
      try {
        const list = JSON.parse(localStorage.getItem(SEARCH_KEY) || "[]");
        return Array.isArray(list) ? list.filter((q) => typeof q === "string" && q.trim()) : [];
      } catch {
        return [];
      }
    };
    const writeHistoryLocal = (list) => {
      const sliced = list.slice(0, 12);
      if (state.settings) state.settings.searchHistory = sliced;
      try {
        localStorage.setItem(SEARCH_KEY, JSON.stringify(sliced));
      } catch {}
      return sliced;
    };
    const saveQuery = (raw) => {
      const q = (raw || "").trim();
      if (q.length < 2) return;
      const lower = q.toLocaleLowerCase();
      writeHistoryLocal([q, ...readHistory().filter((x) => x.toLocaleLowerCase() !== lower)]);
      invoke("record_search_history", { query: q }).catch(() => {});
    };
    const clearAllHistory = () => {
      writeHistoryLocal([]);
      invoke("clear_search_history").catch(() => {});
    };
    const removeHistoryItem = (q) => {
      const lower = q.toLocaleLowerCase();
      const next = writeHistoryLocal(readHistory().filter((item) => item.toLocaleLowerCase() !== lower));
      invoke("clear_search_history")
        .then(async () => {
          for (const item of [...next].reverse()) {
            await invoke("record_search_history", { query: item });
          }
        })
        .catch(() => {});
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
      clear.onclick = () => { clearAllHistory(); wrap.remove(); };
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
          removeHistoryItem(q);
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
      bridge.syncVirtualTrackListsIn?.(el.searchPanel);
    };

    hooks.afterSearchResults = (results) => {
      if (!el.searchPanel || !results) return;
      const currentQuery = (state.lastSearchQuery || "").trim().toLocaleLowerCase();
      if (currentQuery !== lastDesktopSearchQuery) {
        desktopSearchFilter = "all";
        lastDesktopSearchQuery = currentQuery;
      }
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
  const STATIC_UI_PREF_KEYS = new Set([
    "customThemeEnabled",
    "customThemeColor",
    "customThemeSwatch",
    "replacePlayerColors",
    "disableWaveAnimation",
    "sidebarCollapsed",
    "snowfallConfig",
  ]);
  const isPortablePreferenceKey = (key) => Boolean(
    key
    && key !== "ym.ui.mobileWallpaper.data"
    && (key.startsWith("ym_") || key.startsWith("ym.ui.") || key.startsWith("ym.wave.") || STATIC_UI_PREF_KEYS.has(key)),
  );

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
    backupTitle.textContent = "Полный бэкап настроек (JSON)";
    const backupDesc = document.createElement("p");
    backupDesc.textContent = "Сохраняет тему, эквалайзер, параметры звука, скробблинг и UI-настройки перед переустановкой Windows.";
    backupInfo.append(backupTitle, backupDesc);

    const backupActions = document.createElement("div");
    backupActions.className = "shared-settings-actions";

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn-secondary";
    exportBtn.textContent = "Экспорт";
    exportBtn.onclick = async () => {
      exportBtn.disabled = true;
      try {
        const data = {};
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (isPortablePreferenceKey(key)) {
            data[key] = localStorage.getItem(key);
          }
        }
        const appSettings = await invoke("export_settings_snapshot").catch(() => null);
        const payload = JSON.stringify({
          format: "ym-beta-full-backup-v2",
          exportedAt: new Date().toISOString(),
          appSettings,
          localStorage: data,
        }, null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "ym-beta-backup.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        bridge.showToast?.("Полный бэкап настроек экспортирован", true);
      } finally {
        exportBtn.disabled = false;
      }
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
        const validFormat = parsed?.format === "ym-beta-full-backup-v2" || parsed?.format === "ym-beta-settings-v1";
        if (!validFormat || typeof parsed.localStorage !== "object") {
          throw new Error("Неверный формат файла");
        }
        let applied = 0;
        for (const [k, v] of Object.entries(parsed.localStorage)) {
          if (isPortablePreferenceKey(k) && typeof v === "string") {
            localStorage.setItem(k, v);
            applied++;
          }
        }
        if (parsed.appSettings && typeof parsed.appSettings === "object") {
          await invoke("import_settings_snapshot", { snapshot: parsed.appSettings });
          bridge.showToast?.(`Восстановлен полный бэкап (${applied} UI-параметров и настройки звука/клиента)`, true);
        } else {
          bridge.showToast?.(`Импортировано ${applied} параметров (перезапустите клиент)`, true);
        }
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

    let latestReleaseUrl = "";
    function applyUpdateInfo(info, notifyWhenCurrent = false) {
      if (!info) return;
      if (info.hasUpdate) {
        latestReleaseUrl = info.releaseUrl || "";
        updateBtn.textContent = `Обновить до v${info.latestVersion}`;
        updateBtn.classList.add("has-update-badge");
        bridge.showToast?.(`Доступна новая версия v${info.latestVersion} (у вас v${info.currentVersion})`, true);
      } else if (notifyWhenCurrent) {
        bridge.showToast?.(`Установлена актуальная версия v${info.currentVersion}`, true);
      }
    }

    const UPDATE_CHECK_KEY = "ym_last_update_check_v1";
    const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

    updateBtn.onclick = async () => {
      if (latestReleaseUrl) {
        invoke("open_releases_page").catch(() => {
          bridge.copyShareLink?.(latestReleaseUrl, "Ссылка на релизы скопирована");
        });
        return;
      }
      const prevText = updateBtn.textContent;
      updateBtn.disabled = true;
      updateBtn.textContent = "Проверка…";
      try {
        try { localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now())); } catch {}
        const info = await invoke("check_for_updates");
        if (info?.hasUpdate) {
          applyUpdateInfo(info, false);
          invoke("open_releases_page").catch(() => {});
        } else {
          updateBtn.textContent = prevText;
          applyUpdateInfo(info, true);
        }
      } catch (err) {
        updateBtn.textContent = prevText;
        bridge.showToast?.(String(err || "Не удалось проверить обновления"), false);
      } finally {
        updateBtn.disabled = false;
      }
    };

    if (!mobileApp) {
      let shouldAutoCheck = true;
      try {
        const lastCheck = Number(localStorage.getItem(UPDATE_CHECK_KEY) || "0");
        if (Number.isFinite(lastCheck) && lastCheck > 0 && Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) {
          shouldAutoCheck = false;
        }
      } catch {}
      if (shouldAutoCheck) {
        setTimeout(() => {
          try { localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now())); } catch {}
          invoke("check_for_updates")
            .then((info) => applyUpdateInfo(info, false))
            .catch(() => {});
        }, 4200);
      }
    }

    backupActions.append(exportBtn, importBtn, updateBtn, importInput);
    backupRow.append(backupInfo, backupActions);
    group.appendChild(backupRow);
    sysSection.appendChild(group);
  }
})();
