// Мобильная оболочка YM Desktop: навигация с историей, шторки, встроенный текст и жесты.
(() => {
  const bridge = window.__ymMobileBridge;
  if (!bridge || !bridge.mobileApp) return;

  const { el, mp, state, invoke } = bridge;
  const hooks = (window.__ymMobileHooks = window.__ymMobileHooks || {});
  hooks.active = true;
  hooks.disableMediaIsland = true;

  const navSearch = document.getElementById("nav-search");
  const btnNavBack = document.getElementById("btn-mobile-nav-back");
  const topbarTitle = document.getElementById("mobile-topbar-title");
  const profileSlot = document.getElementById("mobile-topbar-profile-slot");
  const sheetBackdrop = document.getElementById("mobile-sheet-backdrop");

  const mpTabCover = document.getElementById("mobile-player-tab-cover");
  const mpTabLyrics = document.getElementById("mobile-player-tab-lyrics");
  const mpStage = document.getElementById("mobile-player-stage");
  const mpSections = mp.overlay?.querySelector(".mobile-player-sections") || null;
  const mpLyricsPane = document.getElementById("mobile-player-lyrics-pane");
  const mpLyricsBody = document.getElementById("mobile-player-lyrics-body");
  const mpLyricsTitle = document.getElementById("mobile-player-lyrics-title");
  const mpLyricsArtist = document.getElementById("mobile-player-lyrics-artist");
  const mpLyricsLike = document.getElementById("mobile-player-lyrics-like");
  const mpLyricsPlay = document.getElementById("mobile-player-lyrics-play");
  const mpLyricsFill = document.getElementById("mobile-player-lyrics-progress-fill");

  const lyricsPanelHome = el.lyricsBody?.parentElement || el.lyricsPanel;
  const islandEl = document.getElementById("media-island");
  if (islandEl) islandEl.hidden = true;
  if (el.btnMobileWaveSearch) el.btnMobileWaveSearch.hidden = true;

  // Переносим единый триггер профиля в верхнюю шапку (логика renderProfile не меняется).
  if (profileSlot && el.profileTrigger) {
    profileSlot.appendChild(el.profileTrigger);
  }

  // --- Состояние мобильной навигации и оверлеев ---
  const MAX_STACK = 30;
  const navStack = [];
  let restoringFromBack = false;
  let mobileLyricsMode = false;
  let mobileSettingsPage = "index";
  let settingsOpenedFromProfile = false;
  let lastSettingsTrigger = null;
  const openSheets = new Set();
  const trackRowMeta = new WeakMap();
  let suppressNextClickUntil = 0;

  function createIcon(paths, { viewBox = "0 0 24 24", fill = "none", stroke = "currentColor", strokeWidth = "1.8" } = {}) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", fill);
    if (fill === "none") {
      svg.setAttribute("stroke", stroke);
      svg.setAttribute("stroke-width", strokeWidth);
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
    }
    svg.setAttribute("aria-hidden", "true");
    for (const def of paths) {
      const node = document.createElementNS("http://www.w3.org/2000/svg", def.tag || "path");
      for (const [k, v] of Object.entries(def)) {
        if (k !== "tag") node.setAttribute(k, String(v));
      }
      svg.appendChild(node);
    }
    return svg;
  }

  function vibrate(ms = 10) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      // Вибрация недоступна в части WebView.
    }
  }

  // --- Стек навигации ---
  function isRootScreen(screen) {
    if (!screen) return true;
    switch (screen.kind) {
      case "landing":
      case "wave":
      case "search":
        return true;
      case "collection":
        return !screen.section;
      case "offline":
        return !screen.savedPlaylist;
      default:
        return false;
    }
  }

  function screenKey(screen) {
    if (!screen) return "";
    switch (screen.kind) {
      case "collection":
        return `collection:${screen.section || ""}`;
      case "offline":
        return `offline:${screen.savedPlaylist ? `${screen.savedPlaylist.owner}:${screen.savedPlaylist.kind}` : ""}`;
      case "playlist":
        return `playlist:${screen.pl?.uid}:${screen.pl?.kind}`;
      case "album":
        return `album:${screen.album?.id}`;
      case "artist":
        return `artist:${screen.artist?.id}`;
      case "search":
        return `search:${screen.query || ""}`;
      default:
        return screen.kind;
    }
  }

  function getActiveScroller() {
    switch (state.currentView) {
      case "landing":
        return el.landingView;
      case "collection":
        return el.collectionView;
      case "queue":
        return el.queuePanel;
      case "search":
        return el.searchPanel;
      default:
        return null;
    }
  }

  function cloneScreen(screen) {
    if (!screen) return { kind: "collection" };
    return { ...screen };
  }

  function getScreenTitle(screen) {
    if (!screen) return "";
    switch (screen.kind) {
      case "landing":
        return "Для вас";
      case "wave":
        return "";
      case "collection": {
        if (screen.section === "artists") return "Исполнители";
        if (screen.section === "playlists") return "Плейлисты";
        if (screen.section === "albums") return "Альбомы";
        return "Коллекция";
      }
      case "offline":
        return screen.savedPlaylist?.title || "Скачанное";
      case "liked":
        return "Мне нравится";
      case "recent":
        return "Недавно играло";
      case "playlist":
        return screen.pl?.title || el.queueTitle?.textContent || "Плейлист";
      case "album":
        return screen.album?.title || el.queueTitle?.textContent || "Альбом";
      case "artist":
        return screen.artist?.name || el.queueTitle?.textContent || "Исполнитель";
      case "searchTracks":
        return screen.query ? `Треки: «${screen.query}»` : "Треки";
      default:
        return "";
    }
  }

  function syncNavTabs(screen) {
    const kind = screen?.kind;
    const isSearch = kind === "search" || kind === "searchTracks";
    navSearch?.classList.toggle("active", isSearch);
    if (isSearch) {
      el.navWave?.classList.remove("active");
      el.navLanding?.classList.remove("active");
      el.navCollection?.classList.remove("active");
      el.navOffline?.classList.remove("active");
    }
  }

  function syncMobileTopbar() {
    const screen = state.currentScreen;
    if (!screen) return;
    const isRoot = isRootScreen(screen);
    const hasBack = navStack.length > 0 || !isRoot;
    el.appShell.dataset.mobileScreen = screen.kind;
    el.appShell.dataset.mobileRoot = isRoot ? "true" : "false";
    if (btnNavBack) {
      btnNavBack.hidden = isRoot || screen.kind === "wave" || screen.kind === "search";
      btnNavBack.disabled = !hasBack;
    }
    if (topbarTitle) {
      const title = getScreenTitle(screen);
      topbarTitle.textContent = title;
      topbarTitle.hidden = !title || screen.kind === "wave" || screen.kind === "search";
    }
    syncNavTabs(screen);
    syncTopbarScrollTitle();
  }

  function syncTopbarScrollTitle() {
    const screen = state.currentScreen;
    if (!topbarTitle || !screen) return;
    const scroller = getActiveScroller();
    const scrolled = Boolean(scroller && scroller.scrollTop > 48);
    el.appShell.classList.toggle("mobile-detail-scrolled", !isRootScreen(screen) && scrolled);
  }

  for (const scroller of [el.landingView, el.collectionView, el.queuePanel, el.searchPanel]) {
    scroller?.addEventListener("scroll", syncTopbarScrollTitle, { passive: true });
  }

  function popNavStack() {
    const entry = navStack.pop();
    if (!entry) {
      if (!isRootScreen(state.currentScreen)) {
        restoringFromBack = true;
        try {
          bridge.openScreen(state.currentScreen?.kind === "offline" ? { kind: "offline" } : { kind: "collection" });
        } finally {
          restoringFromBack = false;
        }
        return true;
      }
      return false;
    }
    restoringFromBack = true;
    try {
      bridge.openScreen(entry.screen);
    } finally {
      restoringFromBack = false;
    }
    const scroller = getActiveScroller();
    if (scroller && Number.isFinite(entry.scrollTop)) {
      requestAnimationFrame(() => {
        scroller.scrollTop = entry.scrollTop;
        syncTopbarScrollTitle();
      });
    }
    if (entry.returnToPlayer && state.currentTrack) {
      requestAnimationFrame(() => {
        if (!bridge.isMobilePlayerOpen()) bridge.openMobilePlayer();
      });
    }
    return true;
  }

  hooks.beforeOpenScreen = (nextScreen) => {
    const prev = state.currentScreen;
    const wasPlayerOpen = bridge.isMobilePlayerOpen();
    if (restoringFromBack) return;
    if (isRootScreen(nextScreen) && !(nextScreen.kind === "search" && wasPlayerOpen)) {
      navStack.length = 0;
      return;
    }
    if (!prev) return;
    if (screenKey(prev) === screenKey(nextScreen) && !wasPlayerOpen) return;
    const scroller = getActiveScroller();
    navStack.push({
      screen: cloneScreen(prev),
      scrollTop: scroller ? scroller.scrollTop : 0,
      returnToPlayer: wasPlayerOpen,
    });
    if (navStack.length > MAX_STACK) navStack.shift();
  };

  hooks.afterOpenScreen = (screen) => {
    syncMobileTopbar();
    if (screen.kind === "wave") {
      // Держим кнопку профиля поверх сцены «Моей волны».
      if (el.topbar) el.topbar.dataset.mobileMode = "wave";
    } else if (screen.kind === "search") {
      if (el.topbar) el.topbar.dataset.mobileMode = "search";
    } else if (!isRootScreen(screen)) {
      if (el.topbar) el.topbar.dataset.mobileMode = "detail";
    } else {
      if (el.topbar) el.topbar.dataset.mobileMode = "root";
    }
  };
  hooks.syncMobileTopbar = syncMobileTopbar;

  // Переназначение табов: повторный тап на активном корневом табе скроллит вверх.
  function bindRootTabScrollTop(button, targetKind) {
    if (!button) return;
    button.addEventListener("click", (event) => {
      if (state.currentScreen?.kind === targetKind && isRootScreen(state.currentScreen)) {
        const scroller = getActiveScroller();
        if (scroller && scroller.scrollTop > 12) {
          event.stopImmediatePropagation();
          scroller.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    }, true);
  }
  bindRootTabScrollTop(el.navLanding, "landing");
  bindRootTabScrollTop(el.navCollection, "collection");
  bindRootTabScrollTop(el.navOffline, "offline");

  if (navSearch) {
    navSearch.addEventListener("click", () => {
      const alreadySearch = state.currentScreen?.kind === "search";
      if (alreadySearch) {
        el.searchInput?.focus();
        el.searchInput?.select?.();
        return;
      }
      bridge.openScreen({
        kind: "search",
        query: state.lastSearchQuery || "",
        results: state.lastSearchQuery ? state.lastSearchResults : null,
      });
      if (!state.lastSearchQuery) {
        requestAnimationFrame(() => el.searchInput?.focus());
      }
    });
  }

  if (btnNavBack) {
    btnNavBack.addEventListener("click", () => {
      popNavStack();
    });
  }

  // --- Единая система нижних шторок (bottom sheets) ---
  function syncSheetBackdrop() {
    if (!sheetBackdrop) return;
    const anyOpen = openSheets.size > 0;
    sheetBackdrop.classList.toggle("hidden", !anyOpen);
    document.body.classList.toggle("mobile-sheet-open", anyOpen);
  }

  function markSheetOpen(sheet) {
    if (!sheet) return;
    openSheets.add(sheet);
    syncSheetBackdrop();
  }

  function markSheetClosed(sheet) {
    if (!sheet) return;
    openSheets.delete(sheet);
    sheet.classList.remove("is-sheet-swiping");
    sheet.style.transform = "";
    syncSheetBackdrop();
  }

  function ensureSheetHandle(sheet) {
    if (!sheet || sheet.querySelector(":scope > .mobile-sheet-handle")) return;
    const handle = document.createElement("div");
    handle.className = "mobile-sheet-handle";
    handle.setAttribute("aria-hidden", "true");
    sheet.prepend(handle);
  }

  function attachSheetSwipeDismiss(sheet, onDismiss, { scrollEl = null, allowBody = true } = {}) {
    if (!sheet) return;
    ensureSheetHandle(sheet);
    let gesture = null;

    const reset = () => {
      sheet.classList.remove("is-sheet-swiping");
      sheet.style.transform = "";
    };

    sheet.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 1) return;
      const inHandle = Boolean(event.target.closest(".mobile-sheet-handle, .mobile-sheet-header, .mobile-player-subsheet-header, .wave-settings-header"));
      if (!inHandle && !allowBody) return;
      if (event.target.closest("input, select, textarea, [type='range']")) return;
      const scroller = scrollEl || event.target.closest(".mobile-player-subsheet-body, .wave-settings-body, .context-submenu, .eq-preset-menu, .profile-popover");
      if (!inHandle && scroller && scroller.scrollTop > 2) return;
      const touch = event.touches[0];
      gesture = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        dy: 0,
        active: false,
      };
    }, { passive: true });

    sheet.addEventListener("touchmove", (event) => {
      if (!gesture) return;
      const touch = [...event.touches].find((t) => t.identifier === gesture.id);
      if (!touch) return;
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;
      if (!gesture.active) {
        if (Math.hypot(dx, dy) < 9) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 0.85) {
          gesture = null;
          return;
        }
        gesture.active = true;
        sheet.classList.add("is-sheet-swiping");
      }
      event.preventDefault();
      gesture.dy = Math.max(0, dy);
      sheet.style.transform = `translate3d(0, ${gesture.dy.toFixed(1)}px, 0)`;
    }, { passive: false });

    const finish = (commit) => {
      if (!gesture) return;
      const { active, dy, startTime } = gesture;
      gesture = null;
      if (!active) return;
      const dt = Math.max(1, Date.now() - startTime);
      reset();
      if (commit && (dy > 78 || (dy > 34 && dt < 240))) {
        onDismiss();
      }
    };

    sheet.addEventListener("touchend", () => finish(true));
    sheet.addEventListener("touchcancel", () => finish(false));
  }

  // Заголовок предпросмотра для шторки трека и плейлиста/альбома.
  function ensureSheetPreviewHeader(sheet, id) {
    let header = sheet.querySelector(`#${id}`);
    if (!header) {
      header = document.createElement("div");
      header.id = id;
      header.className = "mobile-sheet-header";
      const handle = sheet.querySelector(":scope > .mobile-sheet-handle");
      if (handle) handle.after(header);
      else sheet.prepend(header);
    }
    return header;
  }

  function renderTrackSheetHeader(track, playlistsOnly = false) {
    const header = ensureSheetPreviewHeader(el.contextMenu, "mobile-track-sheet-header");
    header.replaceChildren();
    if (!track) return;
    if (playlistsOnly) {
      const copy = document.createElement("div");
      copy.className = "mobile-sheet-header-copy";
      const title = document.createElement("strong");
      title.textContent = "Добавить в плейлист";
      const sub = document.createElement("span");
      sub.textContent = track.title || "";
      copy.append(title, sub);
      header.appendChild(copy);
      return;
    }
    const art = document.createElement("div");
    art.className = "mobile-sheet-header-art";
    const cover = bridge.trackCoverUrl(track, 120);
    if (cover) {
      const img = document.createElement("img");
      img.src = cover;
      img.alt = "";
      img.decoding = "async";
      art.appendChild(img);
    } else {
      art.appendChild(createIcon([
        { d: "M9 18V6l10-2v12" },
        { tag: "circle", cx: 6.5, cy: 18, r: 2.5 },
        { tag: "circle", cx: 16.5, cy: 16, r: 2.5 },
      ]));
    }
    const copy = document.createElement("div");
    copy.className = "mobile-sheet-header-copy";
    const title = document.createElement("strong");
    title.textContent = track.title || "Трек";
    const sub = document.createElement("span");
    sub.textContent = (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || "Неизвестный исполнитель";
    copy.append(title, sub);
    header.append(art, copy);
  }

  function renderPlaylistSheetHeader(target) {
    const header = ensureSheetPreviewHeader(el.playlistMenu, "mobile-playlist-sheet-header");
    header.replaceChildren();
    if (!target) return;
    const typeLabels = {
      album: "Альбом",
      artist: "Исполнитель",
      wave: "Моя волна",
    };
    const copy = document.createElement("div");
    copy.className = "mobile-sheet-header-copy";
    const title = document.createElement("strong");
    title.textContent = target.title || target.name || "Элемент";
    const sub = document.createElement("span");
    sub.textContent = typeLabels[target.itemType] || "Плейлист";
    copy.append(title, sub);
    header.appendChild(copy);
  }

  function ensureEqSheetHeader() {
    const header = ensureSheetPreviewHeader(el.eqPresetsMenu, "mobile-eq-preset-header");
    if (!header.childElementCount) {
      const copy = document.createElement("div");
      copy.className = "mobile-sheet-header-copy";
      const title = document.createElement("strong");
      title.textContent = "Пресет эквалайзера";
      copy.appendChild(title);
      header.appendChild(copy);
    }
  }

  hooks.onTrackMenuOpen = (track, playlistsOnly) => {
    renderTrackSheetHeader(track, playlistsOnly);
    markSheetOpen(el.contextMenu);
  };
  hooks.onPlaylistMenuOpen = (target) => {
    renderPlaylistSheetHeader(target);
    markSheetOpen(el.playlistMenu);
  };
  hooks.onProfileOpen = () => markSheetOpen(el.profilePopover);
  hooks.onEqPresetMenuOpen = () => {
    ensureEqSheetHeader();
    markSheetOpen(el.eqPresetsMenu);
  };
  hooks.onSheetClose = (sheet) => markSheetClosed(sheet);

  // Отслеживаем #player-more-menu через class-observer, чтобы не править лишние места в app.js.
  if (el.playerMoreMenu) {
    const moreObserver = new MutationObserver(() => {
      if (el.playerMoreMenu.classList.contains("hidden")) markSheetClosed(el.playerMoreMenu);
      else markSheetOpen(el.playerMoreMenu);
    });
    moreObserver.observe(el.playerMoreMenu, { attributes: true, attributeFilter: ["class"] });
  }

  // Нажатие на затемнённый фон закрывает верхнюю открытую шторку.
  if (sheetBackdrop) {
    const closeTopSheet = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!el.contextMenu.classList.contains("hidden")) bridge.hideContextMenu();
      else if (!el.playlistMenu.classList.contains("hidden")) bridge.closePlaylistMenu(false);
      else if (bridge.isEqPresetMenuOpen()) bridge.closeEqPresetMenu(false);
      else if (!el.playerMoreMenu.classList.contains("hidden")) bridge.setPlayerMoreOpen(false);
      else if (bridge.isProfilePopoverOpen()) bridge.closeProfilePopover(false);
    };
    sheetBackdrop.addEventListener("pointerdown", closeTopSheet);
    sheetBackdrop.addEventListener("click", closeTopSheet);
  }

  // Свайп вниз для закрытия всех шторок.
  attachSheetSwipeDismiss(el.contextMenu, () => bridge.hideContextMenu(), { scrollEl: el.ctxPlaylistsSubmenu });
  attachSheetSwipeDismiss(el.playlistMenu, () => bridge.closePlaylistMenu(false));
  attachSheetSwipeDismiss(el.profilePopover, () => bridge.closeProfilePopover(false), { scrollEl: el.profilePopover });
  attachSheetSwipeDismiss(el.eqPresetsMenu, () => bridge.closeEqPresetMenu(false), { scrollEl: el.eqPresetsMenu });
  attachSheetSwipeDismiss(el.playerMoreMenu, () => bridge.setPlayerMoreOpen(false));
  attachSheetSwipeDismiss(el.wavePills, () => bridge.closeWaveSettings(true), {
    scrollEl: el.wavePills?.querySelector(".wave-settings-body"),
    allowBody: false,
  });
  attachSheetSwipeDismiss(mp.queueSheet, () => bridge.closeMobileQueueSheet(), { scrollEl: mp.queueList });
  attachSheetSwipeDismiss(mp.playlistSheet, () => bridge.closeMobilePlaylistSheet(), {
    scrollEl: mp.playlistSheet?.querySelector(".mobile-player-subsheet-body"),
  });
  attachSheetSwipeDismiss(mp.sleepSheet, () => bridge.closeMobileSleepSheet());

  // --- Встроенная вкладка «Текст» внутри полноэкранного плеера ---
  function syncMobileLyricsMeta() {
    const track = state.currentTrack;
    if (mpLyricsTitle) mpLyricsTitle.textContent = track?.title || "Выберите трек";
    if (mpLyricsArtist) {
      mpLyricsArtist.textContent = track
        ? (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ")
        : "";
    }
    if (mpLyricsPlay) {
      mpLyricsPlay.dataset.icon = el.btnPlay.dataset.icon;
      mpLyricsPlay.setAttribute("aria-label", el.btnPlay.title || "Воспроизвести");
    }
    if (mpLyricsLike) {
      const liked = Boolean(track && state.likedIds.has(String(track.id)));
      mpLyricsLike.disabled = !track;
      mpLyricsLike.setAttribute("aria-pressed", String(liked));
    }
  }

  function restoreLyricsHome() {
    if (!lyricsPanelHome || !el.lyricsBody) return;
    if (el.lyricsHint && el.lyricsHint.parentElement !== lyricsPanelHome) {
      lyricsPanelHome.appendChild(el.lyricsHint);
    }
    if (el.lyricsBody.parentElement !== lyricsPanelHome) {
      lyricsPanelHome.appendChild(el.lyricsBody);
    }
  }

  function setMobilePlayerMode(mode) {
    const lyrics = mode === "lyrics";
    if (!mp.overlay || !mpLyricsPane || !mpLyricsBody) return;
    if (lyrics === mobileLyricsMode) return;
    mobileLyricsMode = lyrics;
    mp.overlay.dataset.playerMode = lyrics ? "lyrics" : "cover";
    mpTabCover?.setAttribute("aria-selected", String(!lyrics));
    mpTabLyrics?.setAttribute("aria-selected", String(lyrics));
    mpStage?.classList.toggle("hidden", lyrics);
    mpSections?.classList.toggle("hidden", lyrics);
    mpLyricsPane.classList.toggle("hidden", !lyrics);
    mp.scroll.scrollTop = 0;

    if (lyrics) {
      bridge.closeMobileQueueSheet();
      bridge.closeMobilePlaylistSheet();
      bridge.closeMobileSleepSheet();
      if (el.lyricsHint) mpLyricsBody.appendChild(el.lyricsHint);
      if (el.lyricsBody) mpLyricsBody.appendChild(el.lyricsBody);
      syncMobileLyricsMeta();
      hooks.syncMobilePosition?.(state.positionMs);
      bridge.loadCurrentLyrics();
      requestAnimationFrame(() => bridge.syncActiveLyric(state.positionMs, true));
    } else {
      restoreLyricsHome();
    }
  }

  hooks.isMobileLyricsVisible = () => mobileLyricsMode && bridge.isMobilePlayerOpen();
  hooks.openMobileLyrics = () => {
    if (!state.currentTrack || !mp.overlay) return false;
    if (!bridge.isMobilePlayerOpen()) {
      bridge.openMobilePlayer();
    }
    setMobilePlayerMode("lyrics");
    return true;
  };
  hooks.beforeCloseMobilePlayer = () => {
    if (mobileLyricsMode) setMobilePlayerMode("cover");
  };
  hooks.syncMobilePlayer = (trackChanged) => {
    syncMobileLyricsMeta();
    syncNativeNotificationLike();
    if (mobileLyricsMode && bridge.isMobilePlayerOpen() && trackChanged) {
      bridge.loadCurrentLyrics();
    }
  };
  hooks.syncLike = (liked) => {
    if (mpLyricsLike) {
      mpLyricsLike.disabled = !state.currentTrack;
      mpLyricsLike.setAttribute("aria-pressed", String(liked));
    }
    syncNativeNotificationLike(liked);
  };
  hooks.syncMobilePosition = (positionMs) => {
    if (!mobileLyricsMode || !mpLyricsFill) return;
    const duration = state.currentTrack?.durationMs || 0;
    const fraction = duration ? Math.max(0, Math.min(1, (positionMs || 0) / duration)) : 0;
    mpLyricsFill.style.transform = `scaleX(${fraction.toFixed(4)})`;
  };

  mpTabCover?.addEventListener("click", () => setMobilePlayerMode("cover"));
  mpTabLyrics?.addEventListener("click", () => setMobilePlayerMode("lyrics"));
  mpLyricsPlay?.addEventListener("click", () => el.btnPlay.click());
  mpLyricsLike?.addEventListener("click", () => el.btnNpLike.click());

  // --- Мобильный экран настроек списком (drill-down) ---
  const SETTINGS_PAGES = [
    {
      id: "account",
      title: "Аккаунт и подписка",
      sub: "Профиль, веб-режим, уведомления",
      icon: [{ tag: "circle", cx: 12, cy: 8, r: 4 }, { d: "M5 20a7 7 0 0 1 14 0" }],
    },
    {
      id: "sound",
      title: "Звук и качество",
      sub: "Качество, кроссфейд, эквалайзер",
      icon: [{ d: "M4 7h3m4 0h9M4 12h9m4 0h3M4 17h3m4 0h9" }, { tag: "circle", cx: 9, cy: 7, r: 2 }, { tag: "circle", cx: 15, cy: 12, r: 2 }, { tag: "circle", cx: 9, cy: 17, r: 2 }],
    },
    {
      id: "appearance",
      title: "Оформление и обои",
      sub: "Тема, акцент, фон, эффекты",
      icon: [{ d: "M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5A4.5 4.5 0 0 0 12 3z" }],
    },
    {
      id: "wave",
      title: "Моя волна",
      sub: "Стиль визуализации, реакция на бит, цвета",
      icon: [{ d: "M3 12c2.4 0 2.4-5 4.8-5s2.4 10 4.8 10 2.4-10 4.8-10 2.4 5 3.6 5" }],
    },
    {
      id: "storage",
      title: "Скачанное и кэш",
      sub: "Лимит и очистка кэша аудио",
      icon: [{ tag: "circle", cx: 12, cy: 12, r: 9 }, { d: "M12 7.5v9m-3.5-3.5 3.5 3.5 3.5-3.5" }],
    },
    {
      id: "about",
      title: "О приложении и логи",
      sub: "Версия, справка, журнал ошибок",
      icon: [{ tag: "circle", cx: 12, cy: 12, r: 9 }, { d: "M12 11v5M12 8h.01" }],
    },
  ];

  let settingsIndexEl = null;
  let eqOpenedFromMobileSettings = false;
  let savedProfileReopenForEq = false;

  function tagMobileSettingsGroups() {
    const iface = document.getElementById("settings-interface");
    if (iface) {
      let currentGroup = "appearance";
      for (const child of iface.children) {
        if (child.tagName === "H4" && child.textContent?.includes("Визуализация волны")) {
          currentGroup = "wave";
        }
        child.dataset.mobileGroup = currentGroup;
      }
    }
    const sys = document.getElementById("settings-system");
    if (sys) {
      const groups = sys.querySelectorAll(":scope > .settings-group");
      if (groups[0]) {
        groups[0].dataset.mobileGroup = "account";
        const logsRow = document.getElementById("btn-open-logs")?.closest(".settings-row");
        if (logsRow) logsRow.dataset.mobileRowGroup = "about";
      }
      if (groups[1]) groups[1].dataset.mobileGroup = "storage";
      if (groups[2]) groups[2].dataset.mobileGroup = "about";
    }
  }

  function buildMobileSettingsIndex() {
    if (!el.settingsModal || settingsIndexEl) return;
    tagMobileSettingsGroups();
    settingsIndexEl = document.createElement("nav");
    settingsIndexEl.id = "mobile-settings-index";
    settingsIndexEl.className = "mobile-settings-index";
    settingsIndexEl.setAttribute("aria-label", "Разделы настроек");

    for (const item of SETTINGS_PAGES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-settings-index-row";
      btn.dataset.mobilePage = item.id;

      const iconWrap = document.createElement("span");
      iconWrap.className = "mobile-settings-index-icon";
      iconWrap.appendChild(createIcon(item.icon));

      const copy = document.createElement("span");
      copy.className = "mobile-settings-index-copy";
      const title = document.createElement("strong");
      title.textContent = item.title;
      const sub = document.createElement("span");
      sub.textContent = item.sub;
      copy.append(title, sub);

      const chevron = document.createElement("span");
      chevron.className = "mobile-settings-index-chevron";
      chevron.appendChild(createIcon([{ d: "m9 18 6-6-6-6" }]));

      btn.append(iconWrap, copy, chevron);
      btn.onclick = () => {
        if (item.id === "sound") {
          eqOpenedFromMobileSettings = true;
          savedProfileReopenForEq = settingsOpenedFromProfile;
          if (el.settingsModal?.open) el.settingsModal.close();
          bridge.openSoundSettings(null);
          return;
        }
        setMobileSettingsPage(item.id);
      };
      settingsIndexEl.appendChild(btn);
    }

    const scroll = el.settingsModal.querySelector(".settings-scroll");
    if (scroll) el.settingsModal.insertBefore(settingsIndexEl, scroll);
    else el.settingsModal.appendChild(settingsIndexEl);
  }

  function setMobileSettingsPage(page) {
    mobileSettingsPage = page;
    el.settingsModal.dataset.mobileSettingsPage = page;
    const titleEl = document.getElementById("settings-title");
    const pageDef = SETTINGS_PAGES.find((item) => item.id === page);
    if (titleEl) titleEl.textContent = page === "index" ? "Настройки" : (pageDef?.title || "Настройки");
    if (page === "appearance" || page === "wave") {
      bridge.selectSettingsTab("interface");
    } else if (page === "account" || page === "storage" || page === "about") {
      bridge.selectSettingsTab("system");
    }
    const scroll = el.settingsModal.querySelector(".settings-scroll");
    if (scroll) scroll.scrollTop = 0;
  }

  el.profileActionSettings?.addEventListener("click", () => {
    settingsOpenedFromProfile = true;
    lastSettingsTrigger = "settings";
  }, true);
  el.profileActionAppearance?.addEventListener("click", () => {
    settingsOpenedFromProfile = true;
    lastSettingsTrigger = "appearance";
  }, true);

  buildMobileSettingsIndex();
  hooks.onSettingsOpen = (tabName) => {
    if (!settingsIndexEl) buildMobileSettingsIndex();
    const openAppearance = lastSettingsTrigger === "appearance" && tabName === "interface";
    lastSettingsTrigger = null;
    const targetPage = tabName === "system" ? "account" : (openAppearance ? "appearance" : "index");
    setMobileSettingsPage(targetPage);
    el.btnSettingsBack?.focus({ preventScroll: true });
    return true;
  };
  hooks.onSettingsBack = () => {
    if (mobileSettingsPage !== "index") {
      setMobileSettingsPage("index");
      return true;
    }
    const reopenProfile = settingsOpenedFromProfile;
    settingsOpenedFromProfile = false;
    el.settingsModal.close();
    if (reopenProfile) bridge.openProfilePopover(false);
    return true;
  };
  hooks.afterCloseSoundSettings = () => {
    if (!eqOpenedFromMobileSettings) return false;
    eqOpenedFromMobileSettings = false;
    const restoreProfile = savedProfileReopenForEq;
    savedProfileReopenForEq = false;
    if (el.settingsModal && !el.settingsModal.open) {
      el.settingsModal.showModal();
      settingsOpenedFromProfile = restoreProfile;
      setMobileSettingsPage("index");
    }
    return true;
  };
  el.settingsModal?.addEventListener("close", () => {
    mobileSettingsPage = "index";
    settingsOpenedFromProfile = false;
  });

  // --- Тач-жесты: long-press для меню, свайп вправо «В очередь», pull-to-refresh ---
  hooks.registerTrackRow = (row, track, meta) => {
    trackRowMeta.set(row, { track, ...meta });
  };

  // Глобальное подавление случайного клика сразу после long-press или свайпа.
  document.addEventListener("click", (event) => {
    if (Date.now() < suppressNextClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  // 1) Long-press → контекстное меню (bottom sheet)
  let lpTimer = null;
  let lpStart = null;
  const cancelLongPress = () => {
    if (lpTimer) {
      clearTimeout(lpTimer);
      lpTimer = null;
    }
    lpStart = null;
  };

  document.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) {
      cancelLongPress();
      return;
    }
    if (event.target.closest("button, input, select, textarea, a")) return;
    const target = event.target.closest(".track-row, .collection-track-tile, .card, #playlists-list .playlist-item");
    if (!target) return;
    const touch = event.touches[0];
    lpStart = { id: touch.identifier, x: touch.clientX, y: touch.clientY, target };
    lpTimer = setTimeout(() => {
      if (!lpStart) return;
      const { x, y, target: elTarget } = lpStart;
      cancelLongPress();
      suppressNextClickUntil = Date.now() + 500;
      vibrate(14);
      elTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    }, 450);
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (!lpStart) return;
    const touch = [...event.touches].find((t) => t.identifier === lpStart.id);
    if (!touch || Math.hypot(touch.clientX - lpStart.x, touch.clientY - lpStart.y) > 10) {
      cancelLongPress();
    }
  }, { passive: true });
  document.addEventListener("touchend", cancelLongPress, { passive: true });
  document.addEventListener("touchcancel", cancelLongPress, { passive: true });

  // 2) Свайп вправо по строке трека → добавить следующим в очередь
  let rowSwipe = null;
  const SWIPE_ENQUEUE_THRESHOLD = 68;

  const ensureSwipeHint = (row) => {
    let hint = row.querySelector(":scope > .mobile-swipe-enqueue-hint");
    if (!hint) {
      hint = document.createElement("span");
      hint.className = "mobile-swipe-enqueue-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.textContent = "В очередь";
      row.prepend(hint);
    }
    return hint;
  };

  const resetRowSwipe = (row) => {
    if (!row) return;
    row.classList.remove("is-row-swiping", "is-row-swipe-armed");
    row.style.transform = "";
    row.querySelector(":scope > .mobile-swipe-enqueue-hint")?.remove();
  };

  document.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    if (event.target.closest("button, input, select, textarea, .landing-cards")) return;
    const row = event.target.closest(".track-row");
    if (!row) return;
    const meta = trackRowMeta.get(row);
    if (!meta || meta.queueMode || !meta.track?.id) return;
    const touch = event.touches[0];
    rowSwipe = {
      id: touch.identifier,
      row,
      track: meta.track,
      startX: touch.clientX,
      startY: touch.clientY,
      dx: 0,
      active: false,
      armed: false,
    };
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (!rowSwipe) return;
    const touch = [...event.touches].find((t) => t.identifier === rowSwipe.id);
    if (!touch) return;
    const dx = touch.clientX - rowSwipe.startX;
    const dy = touch.clientY - rowSwipe.startY;
    if (!rowSwipe.active) {
      if (Math.hypot(dx, dy) < 12) return;
      if (dx <= 0 || Math.abs(dy) > Math.abs(dx) * 0.65) {
        rowSwipe = null;
        return;
      }
      rowSwipe.active = true;
      cancelLongPress();
      ensureSwipeHint(rowSwipe.row);
      rowSwipe.row.classList.add("is-row-swiping");
    }
    event.preventDefault();
    const clamped = Math.max(0, Math.min(96, dx * 0.85));
    rowSwipe.dx = clamped;
    rowSwipe.row.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
    const armed = clamped >= SWIPE_ENQUEUE_THRESHOLD;
    if (armed !== rowSwipe.armed) {
      rowSwipe.armed = armed;
      rowSwipe.row.classList.toggle("is-row-swipe-armed", armed);
      if (armed) vibrate(8);
    }
  }, { passive: false });

  const finishRowSwipe = (commit) => {
    if (!rowSwipe) return;
    const { row, track, active, armed } = rowSwipe;
    rowSwipe = null;
    if (!active) return;
    resetRowSwipe(row);
    suppressNextClickUntil = Date.now() + 260;
    if (commit && armed && track?.id) {
      invoke("enqueue_next", { track })
        .then(() => bridge.showToast?.("Добавлено следующим в очередь", true))
        .catch((err) => bridge.showError?.(err));
    }
  };
  document.addEventListener("touchend", () => finishRowSwipe(true), { passive: true });
  document.addEventListener("touchcancel", () => finishRowSwipe(false), { passive: true });

  // 3) Pull-to-refresh для «Главной», «Коллекции» и «Скачанного»
  const ptrPill = document.createElement("div");
  ptrPill.id = "mobile-ptr-pill";
  ptrPill.className = "mobile-ptr-pill";
  ptrPill.setAttribute("aria-hidden", "true");
  ptrPill.textContent = "Обновление…";
  el.mainContent?.appendChild(ptrPill);

  let ptr = null;
  const PTR_THRESHOLD = 68;

  function canPullRefresh(scroller) {
    if (!scroller || scroller.scrollTop > 0) return false;
    if (openSheets.size > 0 || bridge.isMobilePlayerOpen()) return false;
    if (scroller === el.landingView) return state.currentView === "landing";
    if (scroller === el.collectionView) return state.currentView === "collection" && !state.collectionSection;
    if (scroller === el.queuePanel) return state.currentScreen?.kind === "offline" && !state.currentScreen?.savedPlaylist;
    return false;
  }

  for (const scroller of [el.landingView, el.collectionView, el.queuePanel]) {
    if (!scroller) continue;
    scroller.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 1 || !canPullRefresh(scroller)) return;
      if (event.target.closest(".landing-cards, #android-pins .playlists-list")) return;
      const touch = event.touches[0];
      ptr = { id: touch.identifier, scroller, startX: touch.clientX, startY: touch.clientY, dy: 0, active: false };
    }, { passive: true });

    scroller.addEventListener("touchmove", (event) => {
      if (!ptr || ptr.scroller !== scroller) return;
      const touch = [...event.touches].find((t) => t.identifier === ptr.id);
      if (!touch) return;
      const dx = touch.clientX - ptr.startX;
      const dy = touch.clientY - ptr.startY;
      if (!ptr.active) {
        if (dy < 16 || scroller.scrollTop > 0 || Math.abs(dx) > dy * 0.7) {
          if (dy < 0 || Math.abs(dx) > 14) ptr = null;
          return;
        }
        ptr.active = true;
      }
      const pull = Math.max(0, Math.min(92, (dy - 12) * 0.6));
      ptr.dy = pull;
      ptrPill.classList.add("is-visible");
      ptrPill.classList.toggle("is-armed", pull >= PTR_THRESHOLD);
      ptrPill.textContent = pull >= PTR_THRESHOLD ? "Отпустите, чтобы обновить" : "Потяните для обновления";
      ptrPill.style.transform = `translate(-50%, ${(pull - 48).toFixed(1)}px)`;
    }, { passive: true });

    const finishPtr = (commit) => {
      if (!ptr || ptr.scroller !== scroller) return;
      const { active, dy } = ptr;
      ptr = null;
      if (!active) return;
      if (commit && dy >= PTR_THRESHOLD) {
        vibrate(10);
        ptrPill.textContent = "Обновляем…";
        ptrPill.classList.add("is-refreshing");
        ptrPill.style.transform = "translate(-50%, 10px)";
        if (scroller === el.landingView) el.btnRefreshLanding?.click();
        else if (scroller === el.collectionView) el.btnRefreshCollection?.click();
        else if (scroller === el.queuePanel) bridge.refreshOfflineLibrary?.();
        setTimeout(() => {
          ptrPill.classList.remove("is-visible", "is-armed", "is-refreshing");
          ptrPill.style.transform = "";
        }, 700);
      } else {
        ptrPill.classList.remove("is-visible", "is-armed", "is-refreshing");
        ptrPill.style.transform = "";
      }
    };
    scroller.addEventListener("touchend", () => finishPtr(true), { passive: true });
    scroller.addEventListener("touchcancel", () => finishPtr(false), { passive: true });
  }

  // --- Отслеживание экранной клавиатуры (скрываем bottom nav и мини-плеер) ---
  let baseViewportHeight = window.visualViewport?.height || window.innerHeight;
  let lastOrientation = window.innerWidth > window.innerHeight ? "landscape" : "portrait";

  function syncKeyboardState() {
    const orientation = window.innerWidth > window.innerHeight ? "landscape" : "portrait";
    const vh = window.visualViewport?.height || window.innerHeight;
    if (orientation !== lastOrientation) {
      lastOrientation = orientation;
      baseViewportHeight = vh;
    } else if (vh > baseViewportHeight) {
      baseViewportHeight = vh;
    }
    const active = document.activeElement;
    const isTextInput = Boolean(
      active && (
        active.tagName === "TEXTAREA"
        || (active.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "file"].includes(active.type))
        || active.isContentEditable
      )
    );
    const heightDrop = baseViewportHeight - vh;
    const keyboardOpen = heightDrop > 140 || (isTextInput && heightDrop > 60);
    document.body.classList.toggle("mobile-keyboard-open", keyboardOpen);
  }

  window.__ymSetKeyboardOpen = (open) => {
    document.body.classList.toggle("mobile-keyboard-open", Boolean(open));
  };
  window.visualViewport?.addEventListener("resize", syncKeyboardState);
  document.addEventListener("focusin", () => setTimeout(syncKeyboardState, 120));
  document.addEventListener("focusout", () => setTimeout(syncKeyboardState, 120));

  // --- Системная кнопка «Назад» (Android) ---
  hooks.handleAndroidBack = () => {
    if (!el.contextMenu.classList.contains("hidden")) {
      bridge.hideContextMenu();
      return true;
    }
    if (!el.playlistMenu.classList.contains("hidden")) {
      bridge.closePlaylistMenu(false);
      return true;
    }
    if (bridge.isProfilePopoverOpen()) {
      bridge.closeProfilePopover(false);
      return true;
    }
    if (el.wavePills.matches(":popover-open")) {
      bridge.closeWaveSettings(true);
      return true;
    }
    if (el.lyricsOverlay.open) {
      bridge.closeLyricsOverlay();
      return true;
    }
    if (el.clearOfflineDialog.open) {
      el.clearOfflineDialog.close("cancel");
      return true;
    }
    if (el.playlistDialog.open) {
      el.playlistDialog.close("cancel");
      return true;
    }
    if (el.logsModal.open) {
      el.logsModal.close();
      return true;
    }
    if (!el.eqModal.classList.contains("hidden")) {
      if (bridge.isEqPresetMenuOpen()) bridge.closeEqPresetMenu(false);
      else bridge.closeSoundSettings();
      return true;
    }
    if (el.settingsModal.open) {
      if (mobileSettingsPage !== "index") {
        setMobileSettingsPage("index");
        return true;
      }
      el.settingsModal.close();
      return true;
    }
    if (el.legalDialog.open) {
      if (bridge.isDisclaimerAccepted && !bridge.isDisclaimerAccepted()) return false;
      el.legalDialog.close();
      return true;
    }
    if (bridge.isMobilePlayerOpen()) {
      if (mp.queueSheet && !mp.queueSheet.classList.contains("hidden")) bridge.closeMobileQueueSheet();
      else if (mp.playlistSheet && !mp.playlistSheet.classList.contains("hidden")) bridge.closeMobilePlaylistSheet();
      else if (mp.sleepSheet && !mp.sleepSheet.classList.contains("hidden")) bridge.closeMobileSleepSheet();
      else if (mobileLyricsMode) setMobilePlayerMode("cover");
      else bridge.closeMobilePlayer(false);
      return true;
    }
    if (!el.playerMoreMenu.classList.contains("hidden")) {
      bridge.setPlayerMoreOpen(false);
      return true;
    }
    if (state.rightDrawer !== "none") {
      bridge.setRightDrawer("none");
      return true;
    }
    if (!el.appShell.classList.contains("hidden")) {
      if (popNavStack()) return true;
    }
    return false;
  };

  // --- Синхронизация лайка с уведомлением Android ---
  function syncNativeNotificationLike(forcedLiked) {
    const id = state.currentTrack?.id ? String(state.currentTrack.id) : null;
    const liked = typeof forcedLiked === "boolean"
      ? forcedLiked
      : Boolean(id && state.likedIds.has(id));
    try {
      window.YmAndroidBridge?.setTrackLiked?.(id, liked);
    } catch {
      // На iOS или вне Android WebView мост отсутствует.
    }
  }

  window.__ymToggleCurrentLike = () => {
    if (state.currentTrack) el.btnNpLike?.click();
  };

  // --- История поиска и фильтры результатов ---
  const SEARCH_HISTORY_KEY = "ym_mobile_search_history_v1";
  const MAX_SEARCH_HISTORY = 10;
  let activeSearchFilter = "all";
  let lastMobileSearchQuery = "";

  function readSearchHistory() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((q) => typeof q === "string" && q.trim()) : [];
    } catch {
      return [];
    }
  }

  function saveSearchHistory(list) {
    try {
      localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_SEARCH_HISTORY)));
    } catch {
      // Хранилище может быть переполнено или недоступно.
    }
  }

  function pushSearchHistory(raw) {
    const q = (raw || "").trim();
    if (q.length < 2) return;
    const lower = q.toLocaleLowerCase();
    const next = [q, ...readSearchHistory().filter((item) => item.toLocaleLowerCase() !== lower)];
    saveSearchHistory(next);
  }

  function removeSearchHistoryItem(target) {
    const lower = target.toLocaleLowerCase();
    saveSearchHistory(readSearchHistory().filter((item) => item.toLocaleLowerCase() !== lower));
  }

  function runMobileSearchQuery(query) {
    const q = (query || "").trim();
    if (!q) return;
    pushSearchHistory(q);
    activeSearchFilter = "all";
    el.searchInput.value = q;
    bridge.openScreen({ kind: "search", query: q, results: null });
    el.searchInput.blur();
  }

  el.searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") pushSearchHistory(el.searchInput.value);
  }, true);

  el.searchPanel?.addEventListener("click", (event) => {
    if (event.target.closest(".track-row, .card, .search-genre-wave") && state.lastSearchQuery) {
      pushSearchHistory(state.lastSearchQuery);
    }
  }, true);

  hooks.renderSearchEmptyState = () => {
    if (el.searchInput?.value.trim()) return;
    activeSearchFilter = "all";
    const history = readSearchHistory();
    if (!history.length) return;

    const wrap = document.createElement("section");
    wrap.className = "mobile-search-history";
    wrap.setAttribute("aria-label", "Недавние запросы");

    const head = document.createElement("div");
    head.className = "mobile-search-history-head";
    const title = document.createElement("h3");
    title.textContent = "Недавние запросы";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "mobile-search-history-clear";
    clearBtn.textContent = "Очистить";
    clearBtn.onclick = () => {
      saveSearchHistory([]);
      wrap.remove();
    };
    head.append(title, clearBtn);
    wrap.appendChild(head);

    const list = document.createElement("div");
    list.className = "mobile-search-history-list";
    for (const q of history) {
      const row = document.createElement("div");
      row.className = "mobile-search-history-row";

      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "mobile-search-history-item";
      pick.appendChild(createIcon([
        { tag: "circle", cx: 12, cy: 12, r: 9 },
        { d: "M12 7v5l3 2" },
      ]));
      const label = document.createElement("span");
      label.textContent = q;
      pick.appendChild(label);
      pick.onclick = () => runMobileSearchQuery(q);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "mobile-search-history-del";
      del.setAttribute("aria-label", `Удалить запрос «${q}»`);
      del.appendChild(createIcon([{ d: "M18 6 6 18M6 6l12 12" }]));
      del.onclick = (event) => {
        event.stopPropagation();
        removeSearchHistoryItem(q);
        row.remove();
        if (!list.childElementCount) wrap.remove();
      };

      row.append(pick, del);
      list.appendChild(row);
    }
    wrap.appendChild(list);
    el.searchPanel.appendChild(wrap);
  };

  function applySearchFilter() {
    el.searchPanel?.querySelectorAll("[data-search-section]").forEach((node) => {
      const visible = activeSearchFilter === "all" || node.dataset.searchSection === activeSearchFilter;
      node.classList.toggle("mobile-filter-hidden", !visible);
    });
    el.searchPanel?.querySelectorAll(".mobile-search-chip").forEach((chip) => {
      chip.setAttribute("aria-pressed", String(chip.dataset.filter === activeSearchFilter));
    });
    bridge.syncVirtualTrackListsIn?.(el.searchPanel);
  }

  hooks.afterSearchResults = (results) => {
    if (!el.searchPanel || !results) return;
    const currentQuery = (state.lastSearchQuery || "").trim().toLocaleLowerCase();
    if (currentQuery !== lastMobileSearchQuery) {
      activeSearchFilter = "all";
      lastMobileSearchQuery = currentQuery;
    }
    const sectionMap = {
      "Треки": "tracks",
      "Альбомы": "albums",
      "Исполнители": "artists",
      "Плейлисты": "playlists",
    };
    const present = [];
    const children = [...el.searchPanel.children];
    let currentKey = null;
    for (const child of children) {
      if (child.tagName === "H3" && sectionMap[child.textContent?.trim()]) {
        currentKey = sectionMap[child.textContent.trim()];
        present.push({ key: currentKey, label: child.textContent.trim() });
        child.dataset.searchSection = currentKey;
      } else if (currentKey && (child.classList.contains("tracks-list") || child.classList.contains("cards-grid"))) {
        child.dataset.searchSection = currentKey;
        currentKey = null;
      }
    }
    if (present.length < 2) return;
    if (activeSearchFilter !== "all" && !present.some((p) => p.key === activeSearchFilter)) {
      activeSearchFilter = "all";
    }
    const bar = document.createElement("div");
    bar.className = "mobile-search-filters";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Фильтр результатов поиска");

    const chips = [{ key: "all", label: "Всё" }, ...present];
    for (const item of chips) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-search-chip";
      btn.dataset.filter = item.key;
      btn.textContent = item.label;
      btn.setAttribute("aria-pressed", String(item.key === activeSearchFilter));
      btn.onclick = () => {
        activeSearchFilter = item.key;
        applySearchFilter();
      };
      bar.appendChild(btn);
    }
    el.searchPanel.prepend(bar);
    applySearchFilter();
  };

  // --- Touch drag-and-drop и свайп влево в очереди мобильного плеера ---
  hooks.enhanceMobileQueueList = (listEl) => {
    if (!listEl) return;
    const rows = [...listEl.querySelectorAll(".mobile-player-list-row[data-mobile-queue-idx]")];
    const canReorder = rows.length > 1;

    for (const row of rows) {
      const idx = Number(row.dataset.mobileQueueIdx);
      const isCurrent = idx === state.currentIndex;

      if (canReorder && !row.querySelector(":scope > .mobile-queue-drag-handle")) {
        const handle = document.createElement("button");
        handle.type = "button";
        handle.className = "mobile-queue-drag-handle";
        handle.setAttribute("aria-label", "Перетащить трек в очереди");
        handle.appendChild(createIcon([{ d: "M5 8h14M5 12h14M5 16h14" }]));
        row.prepend(handle);

        let drag = null;
        handle.addEventListener("touchstart", (event) => {
          if (event.touches.length !== 1) return;
          event.stopPropagation();
          const touch = event.touches[0];
          const allRows = [...listEl.querySelectorAll(".mobile-player-list-row[data-mobile-queue-idx]")];
          drag = {
            id: touch.identifier,
            fromIdx: Number(row.dataset.mobileQueueIdx),
            toIdx: Number(row.dataset.mobileQueueIdx),
            startY: touch.clientY,
            rows: allRows,
          };
          row.classList.add("is-queue-dragging");
          vibrate(8);
        }, { passive: true });

        handle.addEventListener("touchmove", (event) => {
          if (!drag) return;
          const touch = [...event.touches].find((t) => t.identifier === drag.id);
          if (!touch) return;
          event.preventDefault();
          event.stopPropagation();
          const dy = touch.clientY - drag.startY;
          row.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;

          const listRect = listEl.getBoundingClientRect();
          if (touch.clientY < listRect.top + 48) listEl.scrollTop -= 8;
          else if (touch.clientY > listRect.bottom - 48) listEl.scrollTop += 8;

          let targetIdx = drag.fromIdx;
          for (const candidate of drag.rows) {
            const rect = candidate.getBoundingClientRect();
            const mid = rect.top + rect.height / 2;
            const cIdx = Number(candidate.dataset.mobileQueueIdx);
            candidate.classList.remove("is-drop-before", "is-drop-after");
            if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
              targetIdx = cIdx;
              if (cIdx !== drag.fromIdx) {
                candidate.classList.add(touch.clientY < mid ? "is-drop-before" : "is-drop-after");
              }
            }
          }
          drag.toIdx = targetIdx;
        }, { passive: false });

        const finishDrag = (commit) => {
          if (!drag) return;
          const { fromIdx, toIdx, rows: allRows } = drag;
          drag = null;
          row.classList.remove("is-queue-dragging");
          row.style.transform = "";
          for (const candidate of allRows) {
            candidate.classList.remove("is-drop-before", "is-drop-after");
          }
          if (commit && toIdx !== fromIdx && Number.isInteger(fromIdx) && Number.isInteger(toIdx)) {
            vibrate(10);
            bridge.editQueue?.({ type: "move", from: fromIdx, to: toIdx }, state.queueRevision);
          }
        };
        handle.addEventListener("touchend", () => finishDrag(true));
        handle.addEventListener("touchcancel", () => finishDrag(false));
      }

      if (!isCurrent) {
        let swipe = null;
        row.addEventListener("touchstart", (event) => {
          if (event.touches.length !== 1) return;
          if (event.target.closest(".mobile-queue-drag-handle, .mobile-player-row-action")) return;
          const touch = event.touches[0];
          swipe = { id: touch.identifier, startX: touch.clientX, startY: touch.clientY, dx: 0, active: false, armed: false };
        }, { passive: true });

        row.addEventListener("touchmove", (event) => {
          if (!swipe) return;
          const touch = [...event.touches].find((t) => t.identifier === swipe.id);
          if (!touch) return;
          const dx = touch.clientX - swipe.startX;
          const dy = touch.clientY - swipe.startY;
          if (!swipe.active) {
            if (Math.hypot(dx, dy) < 10) return;
            if (dx >= 0 || Math.abs(dy) > Math.abs(dx) * 0.7) {
              swipe = null;
              return;
            }
            swipe.active = true;
            row.classList.add("is-queue-swiping");
            let badge = row.querySelector(":scope > .mobile-queue-remove-hint");
            if (!badge) {
              badge = document.createElement("span");
              badge.className = "mobile-queue-remove-hint";
              badge.textContent = "Убрать";
              badge.setAttribute("aria-hidden", "true");
              row.appendChild(badge);
            }
          }
          event.preventDefault();
          const clamped = Math.max(-92, Math.min(0, dx * 0.9));
          swipe.dx = clamped;
          row.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
          const armed = clamped <= -62;
          if (armed !== swipe.armed) {
            swipe.armed = armed;
            row.classList.toggle("is-queue-remove-armed", armed);
            if (armed) vibrate(8);
          }
        }, { passive: false });

        const finishSwipe = (commit) => {
          if (!swipe) return;
          const { active, armed } = swipe;
          swipe = null;
          if (!active) return;
          row.classList.remove("is-queue-swiping", "is-queue-remove-armed");
          row.style.transform = "";
          row.querySelector(":scope > .mobile-queue-remove-hint")?.remove();
          if (commit && armed) {
            suppressNextClickUntil = Date.now() + 260;
            bridge.editQueue?.({ type: "remove", index: idx }, state.queueRevision);
          }
        };
        row.addEventListener("touchend", () => finishSwipe(true));
        row.addEventListener("touchcancel", () => finishSwipe(false));
      }
    }
  };

  // --- Индикатор офлайн-режима с быстрым переходом к скачанным ---
  const offlineBanner = document.createElement("div");
  offlineBanner.id = "mobile-offline-banner";
  offlineBanner.className = "mobile-offline-banner hidden";
  offlineBanner.setAttribute("role", "status");
  const offlineText = document.createElement("span");
  offlineText.textContent = "Нет подключения к интернету";
  const offlineBtn = document.createElement("button");
  offlineBtn.type = "button";
  offlineBtn.className = "mobile-offline-banner-btn";
  offlineBtn.textContent = "Скачанное";
  offlineBtn.onclick = () => bridge.openScreen({ kind: "offline" });
  offlineBanner.append(offlineText, offlineBtn);
  if (el.topbar?.parentElement) {
    el.topbar.after(offlineBanner);
  }

  function syncOfflineBanner() {
    offlineBanner.classList.toggle("hidden", navigator.onLine !== false);
  }
  window.addEventListener("online", syncOfflineBanner);
  window.addEventListener("offline", syncOfflineBanner);
  syncOfflineBanner();

  // --- Ярлыки лаунчера (App Shortcuts) и deep links music.yandex.* ---
  window.__ymOpenShortcut = (id) => {
    switch (id) {
      case "wave":
        bridge.openScreen({ kind: "wave" });
        break;
      case "liked":
        bridge.openScreen({ kind: "liked" });
        break;
      case "search":
        bridge.openScreen({ kind: "search", query: "", results: null });
        requestAnimationFrame(() => el.searchInput?.focus());
        break;
      case "offline":
        bridge.openScreen({ kind: "offline" });
        break;
    }
  };

  window.__ymOpenDeepLink = (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts[0] === "album" && parts[1]) {
        bridge.openAlbumPage?.({ id: parts[1], title: "Альбом" });
        if (parts[2] === "track" && parts[3]) {
          bridge.showToast?.("Открыт альбом по ссылке", true);
        }
        return;
      }
      if (parts[0] === "artist" && parts[1]) {
        bridge.openArtistPage?.({ id: parts[1], name: "Исполнитель" });
        return;
      }
      if (parts[0] === "users" && parts[1] && parts[2] === "playlists" && parts[3]) {
        const uid = Number(parts[1]);
        const kind = Number(parts[3]);
        if (Number.isSafeInteger(uid) && Number.isSafeInteger(kind)) {
          bridge.openPlaylist?.({ uid, kind, title: "Плейлист" }, false);
          return;
        }
      }
      bridge.showToast?.("Ссылка пока не поддерживается напрямую", true);
    } catch {
      // Некорректная ссылка — игнорируем.
    }
  };

  // Первичная синхронизация после инициализации app.js.
  requestAnimationFrame(() => {
    if (state.currentScreen) hooks.afterOpenScreen(state.currentScreen);
    syncNativeNotificationLike();
    try {
      window.YmAndroidBridge?.onUiReady?.();
    } catch {
      // Вне Android мост не зарегистрирован.
    }
  });
})();
