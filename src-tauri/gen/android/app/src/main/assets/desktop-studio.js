/* ==========================================================================
   YM Desktop Studio ("Дека") — Toggleable Desktop Shell ("Классический" / "Студия")
   Uses window.__ymAppBridge safely without altering app.js audio/queue logic.
   All DOM built via createElement/textContent/replaceChildren (no raw HTML).
   ========================================================================== */

(() => {
  const bridge = window.__ymAppBridge;
  if (!bridge || bridge.mobileApp) return;

  const { el, state, invoke } = bridge;
  if (!el.appShell || !el.sidebar || !el.mainContent || !el.lyricsPanel || !el.playQueuePanel) return;

  const LAYOUT_KEY = "ym.desktop.layout";
  const INSPECTOR_KEY = "ym.studio.inspectorOpen";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const mainArea = el.mainContent.parentElement;
  let currentLayout = (() => {
    try {
      const saved = localStorage.getItem(LAYOUT_KEY);
      if (saved === "classic" || saved === "studio") return saved;
    } catch { /* ignore */ }
    return "studio";
  })();

  let inspectorOpen = (() => {
    try {
      const saved = localStorage.getItem(INSPECTOR_KEY);
      if (saved === "0") return false;
      if (saved === "1") return true;
    } catch { /* ignore */ }
    return window.innerWidth >= 1040;
  })();

  let activeLibFilter = "all";
  let lastNextSig = "";
  let lastCoverKey = "";
  let mounted = false;
  let unlistenState = null;

  // Refs created only while Studio mode is mounted
  let brandRow = null;
  let libFiltersEl = null;
  let trackHead = null;
  let inspector = null;
  let inspectorToggleBtn = null;
  let attrObserver = null;
  let childObserver = null;
  let layoutPickerEl = null;
  let settingsScaleTilesEl = null;
  let settingsScaleSyncFn = null;
  let settingsNavIcons = [];
  let themeThumbNodes = [];
  let soundTabBtn = null;
  let soundSectionEl = null;
  let soundEqHost = null;
  let eqScrollOrigin = null;
  let eqPresetMenuOrigin = null;
  let settingsModalClickFn = null;
  let settingsModalCloseFn = null;
  let eqRestoreClickFn = null;
  let restoreEqToModalFn = null;
  let dspPill = null;
  let dspBars = [];
  let dspFormatLabel = null;
  let dspFrame = null;
  let dspLastTick = 0;
  let dspLastAt = 0;
  let dspTarget = [0, 0, 0];
  const dspLevels = new Float32Array(5).fill(0.25);
  let dspSpectrumHandler = null;
  let dspVisibilityHandler = null;
  const DSP_WEIGHTS = [
    [1.00, 0.14, 0.00],
    [0.68, 0.62, 0.05],
    [0.22, 1.00, 0.25],
    [0.05, 0.60, 0.78],
    [0.00, 0.16, 1.00],
  ];

  function makeSvg(paths, viewBox = "0 0 24 24", { fill = "none", strokeWidth = "1.75" } = {}) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", fill);
    svg.setAttribute("aria-hidden", "true");
    if (fill === "none") {
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", strokeWidth);
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
    }
    for (const def of paths) {
      const node = document.createElementNS(SVG_NS, def.tag || "path");
      for (const [k, v] of Object.entries(def)) {
        if (k !== "tag") node.setAttribute(k, String(v));
      }
      svg.appendChild(node);
    }
    return svg;
  }

  function fmtTime(ms) {
    const sec = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  }

  function trackCoverSrc(track, size = 200) {
    if (!track) return "";
    const offlinePath = state.offlineTracks?.get?.(String(track.id))?.coverPath;
    const rawUri = track.coverUri || track.albums?.[0]?.coverUri || "";
    const isLocalFile = typeof rawUri === "string"
      && (/^[a-z]:[\\/]/i.test(rawUri) || rawUri.startsWith("/"))
      && !/^https?:\/\//i.test(rawUri);
    const localPath = offlinePath || (isLocalFile ? rawUri : "");
    if (localPath && window.__TAURI__?.core?.convertFileSrc) {
      return window.__TAURI__.core.convertFileSrc(localPath);
    }
    if (!rawUri || isLocalFile) return "";
    if (/^data:/i.test(rawUri)) return rawUri;
    const normalized = rawUri.replace(/^https?:\/\//i, "").replace(/%%/, `${size}x${size}`);
    return `https://${normalized}`;
  }

  function getArtistLabel(track) {
    return (track?.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || "Неизвестный исполнитель";
  }

  function saveLayoutPref(layout) {
    try {
      localStorage.setItem(LAYOUT_KEY, layout);
    } catch { /* ignore */ }
  }

  function saveInspectorPref(val) {
    try {
      localStorage.setItem(INSPECTOR_KEY, val ? "1" : "0");
    } catch { /* ignore */ }
  }

  function syncLayoutPicker() {
    if (!layoutPickerEl) return;
    layoutPickerEl.querySelectorAll("[data-ui-layout-choice]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.uiLayoutChoice === currentLayout));
    });
  }

  // --- Mount Layout Switcher inside Settings -> Интерфейс ---
  function mountSettingsToggle() {
    const group = document.querySelector("#settings-interface .settings-group");
    if (!group || document.getElementById("ui-layout-picker")) return;

    const row = document.createElement("div");
    row.className = "settings-row settings-row-wrap";

    const label = document.createElement("span");
    label.id = "ui-layout-label";
    label.textContent = "Макет интерфейса";

    const picker = document.createElement("div");
    picker.id = "ui-layout-picker";
    picker.className = "base-theme-picker";
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-labelledby", "ui-layout-label");

    const choices = [
      ["classic", "Классический"],
      ["studio", "Студия (Дека)"],
    ];
    for (const [id, text] of choices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "base-theme-chip";
      btn.dataset.uiLayoutChoice = id;
      btn.setAttribute("aria-pressed", String(id === currentLayout));
      btn.textContent = text;
      btn.onclick = () => setLayout(id);
      picker.appendChild(btn);
    }

    row.append(label, picker);
    group.prepend(row);
    layoutPickerEl = picker;
  }

  function buildMiniPreview(kind) {
    const box = document.createElement("span");
    box.className = "studio-theme-thumb";
    box.dataset.preview = kind;
    box.setAttribute("aria-hidden", "true");
    if (kind === "classic") {
      const p1 = document.createElement("span");
      p1.className = "stt-pane";
      const p2 = document.createElement("span");
      p2.className = "stt-pane";
      box.append(p1, p2);
    } else if (kind === "studio") {
      const p1 = document.createElement("span");
      p1.className = "stt-pane";
      const p2 = document.createElement("span");
      p2.className = "stt-pane";
      const p3 = document.createElement("span");
      p3.className = "stt-pane";
      const bar = document.createElement("span");
      bar.className = "stt-bar";
      box.append(p1, p2, p3, bar);
    } else {
      const p1 = document.createElement("span");
      p1.className = "stt-pane";
      const p2 = document.createElement("span");
      p2.className = "stt-pane";
      const p3 = document.createElement("span");
      p3.className = "stt-pane";
      box.append(p1, p2, p3);
    }
    return box;
  }

  function mountEmbeddedSoundSettings() {
    const nav = document.querySelector(".app-settings-dialog .settings-nav");
    const scroll = document.querySelector(".app-settings-dialog .settings-scroll");
    const eqCard = el.eqModal?.querySelector?.(".eq-card");
    const eqScroll = eqCard?.querySelector?.(".eq-scroll");
    const eqPresetMenu = document.getElementById("eq-presets-menu");
    if (!nav || !scroll || !eqCard || !eqScroll) return;

    if (!soundSectionEl) {
      soundSectionEl = document.createElement("section");
      soundSectionEl.id = "settings-sound";
      soundSectionEl.className = "settings-section hidden";
      soundSectionEl.setAttribute("aria-labelledby", "settings-sound-title");
      const h3 = document.createElement("h3");
      h3.id = "settings-sound-title";
      h3.textContent = "Звук и эквалайзер";
      soundEqHost = document.createElement("div");
      soundEqHost.className = "studio-sound-host";
      soundSectionEl.append(h3, soundEqHost);
      const refSec = document.getElementById("settings-discord") || scroll.firstElementChild;
      scroll.insertBefore(soundSectionEl, refSec);
    }

    if (!soundTabBtn) {
      soundTabBtn = document.createElement("button");
      soundTabBtn.type = "button";
      soundTabBtn.dataset.settingsTab = "sound";
      soundTabBtn.setAttribute("aria-controls", "settings-sound");
      soundTabBtn.setAttribute("aria-pressed", "false");
      soundTabBtn.textContent = "Звук";
      const discordBtn = nav.querySelector('[data-settings-tab="discord"]');
      if (discordBtn) nav.insertBefore(soundTabBtn, discordBtn);
      else nav.appendChild(soundTabBtn);
    }

    const pullEqIntoSettings = () => {
      if (!soundEqHost || !eqScroll) return;
      if (eqScroll.parentElement !== soundEqHost) {
        eqScrollOrigin = eqCard;
        soundEqHost.appendChild(eqScroll);
      }
      if (eqPresetMenu && el.settingsModal && eqPresetMenu.parentElement !== el.settingsModal) {
        eqPresetMenuOrigin = eqPresetMenu.parentElement;
        el.settingsModal.appendChild(eqPresetMenu);
      }
      bridge.syncSoundSettingsUi?.();
    };

    const restoreEqToModal = () => {
      if (eqScroll && eqScrollOrigin && eqScroll.parentElement !== eqScrollOrigin) {
        eqScrollOrigin.appendChild(eqScroll);
      }
      if (eqPresetMenu && eqPresetMenuOrigin && eqPresetMenu.parentElement !== eqPresetMenuOrigin) {
        eqPresetMenuOrigin.appendChild(eqPresetMenu);
      }
    };
    restoreEqToModalFn = restoreEqToModal;

    if (!settingsModalClickFn && el.settingsModal) {
      settingsModalClickFn = (event) => {
        const tab = event.target.closest?.("[data-settings-tab]");
        if (!tab) return;
        if (tab.dataset.settingsTab === "sound") pullEqIntoSettings();
      };
      el.settingsModal.addEventListener("click", settingsModalClickFn);
    }

    // Redirect all Studio EQ entrypoints ("...", bottom dock EQ, DSP pill) to the new Settings equalizer.
    const openEmbeddedEqualizer = () => {
      if (!mounted || currentLayout !== "studio") return false;
      bridge.setPlayerMoreOpen?.(false);
      el.eqModal?.classList.add("hidden");
      pullEqIntoSettings();
      if (typeof bridge.openSettingsModal === "function") {
        bridge.openSettingsModal("sound");
      } else if (soundTabBtn) {
        soundTabBtn.click();
      }
      requestAnimationFrame(() => {
        const eqBlock = soundSectionEl?.querySelector(".sound-equalizer") || soundSectionEl;
        eqBlock?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return true;
    };
    window.__ymStudioOpenEqualizer = openEmbeddedEqualizer;

    if (!settingsModalCloseFn && el.settingsModal) {
      settingsModalCloseFn = () => {
        if (!mounted || currentLayout !== "studio") restoreEqToModal();
      };
      el.settingsModal.addEventListener("close", settingsModalCloseFn);
    }
  }

  function enhanceSettingsStudio() {
    mountEmbeddedSoundSettings();

    // 1. Add crisp icons to settings category sidebar buttons
    const navButtons = document.querySelectorAll(".app-settings-dialog .settings-nav button");
    const iconDefs = {
      interface: [{ d: "M12 3a9 9 0 1 0 0 18h1.2a1.8 1.8 0 0 0 1.4-2.9 1.8 1.8 0 0 1 1.4-2.9h1.7a3.3 3.3 0 0 0 3.3-3.3C21 7 17 3 12 3Z" }],
      sound: [{ d: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" }],
      discord: [{ tag: "circle", cx: "12", cy: "12", r: "9" }, { d: "M8 10h.01M16 10h.01M9 15c1 .8 2 1.2 3 1.2s2-.4 3-1.2" }],
      system: [{ tag: "circle", cx: "12", cy: "12", r: "3" }, { d: "M12 2v3m0 14v3m10-10h-3M5 12H2m17.1-7.1-2.1 2.1M7 17l-2.1 2.1m14.2 0L17 17M7 7 4.9 4.9" }],
    };
    navButtons.forEach((btn) => {
      if (btn.querySelector("svg")) return;
      const tab = btn.dataset.settingsTab;
      if (!iconDefs[tab]) return;
      const svg = makeSvg(iconDefs[tab]);
      btn.prepend(svg);
      settingsNavIcons.push(svg);
    });

    // 2. Inject visual miniature thumbnails on layout & theme cards
    document.querySelectorAll("#ui-layout-picker .base-theme-chip").forEach((btn) => {
      if (btn.querySelector(".studio-theme-thumb")) return;
      const thumb = buildMiniPreview(btn.dataset.uiLayoutChoice);
      btn.prepend(thumb);
      themeThumbNodes.push(thumb);
    });
    document.querySelectorAll("#base-theme-picker .base-theme-chip").forEach((btn) => {
      if (btn.querySelector(".studio-theme-thumb")) return;
      const thumb = buildMiniPreview(btn.dataset.baseTheme);
      btn.prepend(thumb);
      themeThumbNodes.push(thumb);
    });

    // 3. Inject SoundCloud-style "Aa" UI scale tiles synced to #desktop-ui-scale
    const scaleRow = document.getElementById("desktop-ui-scale-row");
    const scaleInput = document.getElementById("desktop-ui-scale");
    if (scaleRow && scaleInput && !document.getElementById("studio-scale-tiles")) {
      const tiles = document.createElement("div");
      tiles.id = "studio-scale-tiles";
      tiles.className = "studio-scale-tiles";
      tiles.setAttribute("role", "group");
      tiles.setAttribute("aria-label", "Быстрый выбор масштаба");

      const presets = [80, 90, 100, 110, 120, 130];
      const syncTiles = () => {
        const cur = Number(scaleInput.value || 100);
        tiles.querySelectorAll(".studio-scale-tile").forEach((t) => {
          t.setAttribute("aria-pressed", String(Number(t.dataset.scale) === cur));
        });
      };

      presets.forEach((pct) => {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "studio-scale-tile";
        tile.dataset.scale = String(pct);
        const aa = document.createElement("strong");
        aa.textContent = "Aa";
        aa.style.fontSize = `${Math.round(11 + (pct - 80) * 0.14)}px`;
        const lbl = document.createElement("span");
        lbl.textContent = `${pct}%`;
        tile.append(aa, lbl);
        tile.onclick = () => {
          scaleInput.value = String(pct);
          scaleInput.dispatchEvent(new Event("input", { bubbles: true }));
          scaleInput.dispatchEvent(new Event("change", { bubbles: true }));
          syncTiles();
        };
        tiles.appendChild(tile);
      });

      scaleInput.addEventListener("input", syncTiles);
      scaleInput.addEventListener("change", syncTiles);
      settingsScaleSyncFn = { input: scaleInput, fn: syncTiles };
      syncTiles();

      const ctrl = scaleRow.querySelector(".desktop-scale-controls");
      if (ctrl) ctrl.before(tiles);
      else scaleRow.appendChild(tiles);
      settingsScaleTilesEl = tiles;
    }
  }

  function teardownSettingsStudio() {
    if (soundSectionEl && !soundSectionEl.classList.contains("hidden")) {
      document.querySelector('.app-settings-dialog [data-settings-tab="interface"]')?.click();
    }
    if (eqRestoreClickFn && el.desktopPlayerEq) {
      el.desktopPlayerEq.removeEventListener("click", eqRestoreClickFn, true);
      eqRestoreClickFn = null;
    }
    const eqCard = el.eqModal?.querySelector?.(".eq-card");
    const eqScroll = soundEqHost?.querySelector?.(".eq-scroll");
    if (eqScroll && eqCard) eqCard.appendChild(eqScroll);
    const eqPresetMenu = document.getElementById("eq-presets-menu");
    if (eqPresetMenu && el.eqModal && eqPresetMenu.parentElement !== el.eqModal) {
      el.eqModal.appendChild(eqPresetMenu);
    }
    if (settingsModalClickFn && el.settingsModal) {
      el.settingsModal.removeEventListener("click", settingsModalClickFn);
      settingsModalClickFn = null;
    }
    if (settingsModalCloseFn && el.settingsModal) {
      el.settingsModal.removeEventListener("close", settingsModalCloseFn);
      settingsModalCloseFn = null;
    }
    soundTabBtn?.remove();
    soundTabBtn = null;
    soundSectionEl?.remove();
    soundSectionEl = null;
    soundEqHost = null;
    eqScrollOrigin = null;
    eqPresetMenuOrigin = null;

    settingsNavIcons.forEach((node) => node.remove());
    settingsNavIcons = [];
    themeThumbNodes.forEach((node) => node.remove());
    themeThumbNodes = [];
    if (settingsScaleSyncFn) {
      settingsScaleSyncFn.input.removeEventListener("input", settingsScaleSyncFn.fn);
      settingsScaleSyncFn.input.removeEventListener("change", settingsScaleSyncFn.fn);
      settingsScaleSyncFn = null;
    }
    settingsScaleTilesEl?.remove();
    settingsScaleTilesEl = null;
  }

  // --- Mount / Unmount Studio Mode ---
  function mountStudio() {
    if (mounted) return;
    mounted = true;
    lastNextSig = "";
    lastCoverKey = "";

    // 1. Brand mark header inside sidebar
    if (el.sidebarToggle && !el.sidebar.querySelector(".studio-brand-row")) {
      brandRow = document.createElement("div");
      brandRow.className = "studio-brand-row";

      const brandBtn = document.createElement("button");
      brandBtn.type = "button";
      brandBtn.className = "studio-brand-mark";
      brandBtn.title = "На главную — Коллекция";
      brandBtn.setAttribute("aria-label", "Открыть коллекцию");
      brandBtn.onclick = () => el.navCollection?.click();

      const glyph = document.createElement("span");
      glyph.className = "studio-brand-glyph";
      glyph.appendChild(makeSvg([
        { tag: "rect", x: "4", y: "6", width: "3", height: "12", rx: "1" },
        { tag: "rect", x: "10.5", y: "4", width: "3", height: "16", rx: "1" },
        { tag: "rect", x: "17", y: "9", width: "3", height: "9", rx: "1" },
      ], "0 0 24 24", { fill: "currentColor" }));

      const copy = document.createElement("span");
      copy.className = "studio-brand-copy";
      const name = document.createElement("span");
      name.className = "studio-brand-name";
      name.textContent = "Sonata";
      const sub = document.createElement("span");
      sub.className = "studio-brand-sub";
      sub.textContent = "Студия";
      copy.append(name, sub);

      brandBtn.append(glyph, copy);
      el.sidebar.insertBefore(brandRow, el.sidebarToggle);
      brandRow.append(brandBtn, el.sidebarToggle);
    }

    // 2. Library filter chips
    if (el.playlistsList && !el.sidebar.querySelector(".studio-lib-filters")) {
      libFiltersEl = document.createElement("div");
      libFiltersEl.className = "studio-lib-filters hidden";
      libFiltersEl.setAttribute("role", "group");
      libFiltersEl.setAttribute("aria-label", "Фильтр медиатеки");

      for (const [id, label] of [
        ["all", "Все"],
        ["playlists", "Списки"],
        ["artists", "Артисты"],
        ["waves", "Волны"],
      ]) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "studio-lib-chip";
        chip.dataset.libFilter = id;
        chip.textContent = label;
        chip.setAttribute("aria-pressed", String(id === activeLibFilter));
        chip.onclick = () => {
          activeLibFilter = id;
          applyLibraryFilter();
        };
        libFiltersEl.appendChild(chip);
      }
      el.playlistsList.before(libFiltersEl);
    }

    // 3. Tracklist column legend header
    if (el.tracksList && !document.querySelector(".studio-track-head")) {
      trackHead = document.createElement("div");
      trackHead.className = "studio-track-head";
      trackHead.setAttribute("aria-hidden", "true");

      const idxCol = document.createElement("span");
      idxCol.className = "sth-idx";
      idxCol.textContent = "#";

      const titleCol = document.createElement("span");
      titleCol.className = "sth-title";
      titleCol.textContent = "Трек";

      const timeCol = document.createElement("span");
      timeCol.className = "sth-time";
      timeCol.appendChild(makeSvg([
        { tag: "circle", cx: "12", cy: "12", r: "8.5" },
        { d: "M12 7.5v4.8l3.2 1.8" },
      ]));

      trackHead.append(idxCol, titleCol, timeCol);
      el.tracksList.before(trackHead);
    }

    // 4. Unified Right Inspector Panel ("Дека")
    inspector = document.createElement("div");
    inspector.id = "studio-inspector";
    inspector.className = "studio-inspector";
    inspector.setAttribute("role", "region");
    inspector.setAttribute("aria-label", "Инспектор воспроизведения");

    const insHead = document.createElement("div");
    insHead.className = "studio-inspector-head";

    const tabStrip = document.createElement("div");
    tabStrip.className = "studio-inspector-tabs";
    tabStrip.setAttribute("role", "tablist");
    tabStrip.setAttribute("aria-label", "Разделы инспектора");

    const tabNow = document.createElement("button");
    tabNow.type = "button";
    tabNow.className = "studio-inspector-tab";
    tabNow.setAttribute("role", "tab");
    tabNow.textContent = "Сейчас";

    const tabLyrics = document.createElement("button");
    tabLyrics.type = "button";
    tabLyrics.className = "studio-inspector-tab";
    tabLyrics.setAttribute("role", "tab");
    tabLyrics.textContent = "Текст";

    const tabQueue = document.createElement("button");
    tabQueue.type = "button";
    tabQueue.className = "studio-inspector-tab";
    tabQueue.setAttribute("role", "tab");
    tabQueue.textContent = "Очередь";

    tabStrip.append(tabNow, tabLyrics, tabQueue);

    const btnCloseInspector = document.createElement("button");
    btnCloseInspector.type = "button";
    btnCloseInspector.className = "studio-inspector-close";
    btnCloseInspector.title = "Скрыть правую панель";
    btnCloseInspector.setAttribute("aria-label", "Скрыть правую панель");
    btnCloseInspector.appendChild(makeSvg([{ d: "M6 6 18 18M18 6 6 18" }]));

    insHead.append(tabStrip, btnCloseInspector);

    const insBody = document.createElement("div");
    insBody.className = "studio-inspector-body";

    const npView = document.createElement("div");
    npView.className = "studio-np-view is-idle";

    const npAmbient = document.createElement("div");
    npAmbient.className = "studio-np-ambient";
    npAmbient.setAttribute("aria-hidden", "true");

    const coverBtn = document.createElement("button");
    coverBtn.type = "button";
    coverBtn.className = "studio-np-cover-card";
    coverBtn.title = "Открыть текст на весь экран";
    coverBtn.setAttribute("aria-label", "Открыть текст на весь экран");
    coverBtn.onclick = () => {
      if (state.currentTrack) bridge.openLyricsOverlay?.();
    };

    const coverImg = document.createElement("img");
    coverImg.className = "studio-np-cover-img hidden";
    coverImg.alt = "";
    coverImg.decoding = "async";

    const coverFallback = document.createElement("span");
    coverFallback.className = "studio-np-cover-fallback";
    coverFallback.appendChild(makeSvg([
      { d: "M9 18V6l10-2v12" },
      { tag: "circle", cx: "6.5", cy: "18", r: "2.5" },
      { tag: "circle", cx: "16.5", cy: "16", r: "2.5" },
    ]));

    const coverHint = document.createElement("span");
    coverHint.className = "studio-np-cover-hint";
    coverHint.textContent = "Караоке";

    coverImg.onerror = () => {
      coverImg.classList.add("hidden");
      coverFallback.classList.remove("hidden");
    };
    coverBtn.append(coverImg, coverFallback, coverHint);

    const statusStrip = document.createElement("div");
    statusStrip.className = "studio-np-status-strip";

    const signal = document.createElement("span");
    signal.className = "studio-np-signal";
    const ledBars = document.createElement("span");
    ledBars.className = "studio-np-led-bars";
    ledBars.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i += 1) ledBars.appendChild(document.createElement("i"));
    const signalText = document.createElement("span");
    signalText.textContent = "Ожидание";
    signal.append(ledBars, signalText);

    const codecBadge = document.createElement("span");
    codecBadge.className = "studio-np-codec";
    codecBadge.textContent = "—";
    statusStrip.append(signal, codecBadge);

    const metaBox = document.createElement("div");
    metaBox.className = "studio-np-meta";
    const npTitle = document.createElement("div");
    npTitle.className = "studio-np-title";
    npTitle.textContent = "Ничего не играет";
    const npArtists = document.createElement("div");
    npArtists.className = "studio-np-artists";
    const npAlbumBtn = document.createElement("button");
    npAlbumBtn.type = "button";
    npAlbumBtn.className = "studio-np-album hidden";
    npAlbumBtn.appendChild(makeSvg([
      { tag: "circle", cx: "12", cy: "12", r: "8.5" },
      { tag: "circle", cx: "12", cy: "12", r: "2.3" },
    ]));
    const npAlbumText = document.createElement("span");
    npAlbumBtn.appendChild(npAlbumText);
    npAlbumBtn.onclick = () => el.btnPlayerAlbum?.click();
    metaBox.append(npTitle, npArtists, npAlbumBtn);

    const actionsRow = document.createElement("div");
    actionsRow.className = "studio-np-actions";

    const actLike = document.createElement("button");
    actLike.type = "button";
    actLike.className = "studio-np-action";
    actLike.title = "Нравится";
    actLike.setAttribute("aria-label", "Нравится");
    actLike.setAttribute("aria-pressed", "false");
    actLike.onclick = () => {
      if (state.currentTrack) bridge.toggleTrackLike?.(state.currentTrack);
    };

    const actPlaylist = document.createElement("button");
    actPlaylist.type = "button";
    actPlaylist.className = "studio-np-action";
    actPlaylist.title = "Добавить в плейлист";
    actPlaylist.setAttribute("aria-label", "Добавить в плейлист");
    actPlaylist.appendChild(makeSvg([{ d: "M4 6h12M4 12h12M4 18h7M18 14v7m-3.5-3.5H21.5" }]));
    actPlaylist.onclick = () => el.btnPlayerAddToPlaylist?.click();

    const actEq = document.createElement("button");
    actEq.type = "button";
    actEq.className = "studio-np-action";
    actEq.title = "Эквалайзер";
    actEq.setAttribute("aria-label", "Эквалайзер");
    actEq.appendChild(makeSvg([{ d: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" }]));
    actEq.onclick = () => el.desktopPlayerEq?.click();

    const actExpand = document.createElement("button");
    actExpand.type = "button";
    actExpand.className = "studio-np-action";
    actExpand.title = "Текст во весь экран";
    actExpand.setAttribute("aria-label", "Текст во весь экран");
    actExpand.appendChild(makeSvg([{ d: "M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" }]));
    actExpand.onclick = () => {
      if (state.currentTrack) bridge.openLyricsOverlay?.();
    };

    actionsRow.append(actLike, actPlaylist, actEq, actExpand);

    const idleActions = document.createElement("div");
    idleActions.className = "studio-idle-actions";
    const idleWave = document.createElement("button");
    idleWave.type = "button";
    idleWave.className = "btn-primary";
    idleWave.textContent = "Запустить Мою волну";
    idleWave.onclick = () => {
      el.navWave?.click();
      setTimeout(() => el.wavePlayBtn?.click(), 80);
    };
    const idleColl = document.createElement("button");
    idleColl.type = "button";
    idleColl.className = "btn-secondary";
    idleColl.textContent = "Открыть коллекцию";
    idleColl.onclick = () => el.navCollection?.click();
    idleActions.append(idleWave, idleColl);

    const nextBox = document.createElement("div");
    nextBox.className = "studio-next-box";
    const nextHead = document.createElement("div");
    nextHead.className = "studio-next-head";
    const nextLabel = document.createElement("span");
    nextLabel.className = "studio-next-label";
    nextLabel.textContent = "Далее в очереди";
    const nextMore = document.createElement("button");
    nextMore.type = "button";
    nextMore.className = "studio-next-more";
    nextMore.textContent = "Вся очередь →";
    nextMore.onclick = () => {
      if (state.rightDrawer !== "queue") el.btnPlayQueue?.click();
    };
    nextHead.append(nextLabel, nextMore);

    const nextList = document.createElement("div");
    nextList.className = "studio-next-list";
    nextBox.append(nextHead, nextList);

    npView.append(npAmbient, coverBtn, statusStrip, metaBox, actionsRow, idleActions, nextBox);
    insBody.append(npView, el.lyricsPanel, el.playQueuePanel);
    inspector.append(insHead, insBody);
    mainArea.appendChild(inspector);

    // Bottom bar toggle button for the right inspector
    if (el.desktopPlayerTools && !el.desktopPlayerTools.querySelector(".studio-inspector-toggle")) {
      inspectorToggleBtn = document.createElement("button");
      inspectorToggleBtn.type = "button";
      inspectorToggleBtn.className = "transport-btn studio-inspector-toggle";
      inspectorToggleBtn.title = "Панель «Сейчас играет»";
      inspectorToggleBtn.setAttribute("aria-label", "Показать или скрыть правую панель");
      inspectorToggleBtn.setAttribute("aria-controls", "studio-inspector");
      inspectorToggleBtn.setAttribute("aria-pressed", String(inspectorOpen));
      inspectorToggleBtn.appendChild(makeSvg([
        { tag: "rect", x: "3", y: "4", width: "18", height: "16", rx: "2.5" },
        { d: "M15 4v16" },
      ]));
      inspectorToggleBtn.onclick = () => {
        const drawerActive = !el.lyricsPanel.classList.contains("hidden")
          || !el.playQueuePanel.classList.contains("hidden");
        if (drawerActive) {
          if (!el.lyricsPanel.classList.contains("hidden")) el.btnCloseLyrics?.click();
          if (!el.playQueuePanel.classList.contains("hidden")) el.btnClosePlayQueue?.click();
          setInspectorOpen(false);
        } else {
          setInspectorOpen(!inspectorOpen);
        }
      };
      if (el.playerMoreBox && el.playerMoreBox.parentElement === el.desktopPlayerTools) {
        el.desktopPlayerTools.insertBefore(inspectorToggleBtn, el.playerMoreBox);
      } else if (el.volumeBox && el.volumeBox.parentElement === el.desktopPlayerTools) {
        el.desktopPlayerTools.insertBefore(inspectorToggleBtn, el.volumeBox);
      } else {
        el.desktopPlayerTools.appendChild(inspectorToggleBtn);
      }
    }

    function setInspectorOpen(open) {
      inspectorOpen = Boolean(open);
      saveInspectorPref(inspectorOpen);
      syncInspectorState();
    }

    tabNow.onclick = () => {
      setInspectorOpen(true);
      if (!el.lyricsPanel.classList.contains("hidden")) el.btnCloseLyrics?.click();
      if (!el.playQueuePanel.classList.contains("hidden")) el.btnClosePlayQueue?.click();
      syncInspectorState();
    };

    tabLyrics.onclick = () => {
      setInspectorOpen(true);
      if (el.lyricsPanel.classList.contains("hidden")) el.btnLyrics?.click();
      syncInspectorState();
    };

    tabQueue.onclick = () => {
      setInspectorOpen(true);
      if (el.playQueuePanel.classList.contains("hidden")) el.btnPlayQueue?.click();
      syncInspectorState();
    };

    btnCloseInspector.onclick = () => {
      if (!el.lyricsPanel.classList.contains("hidden")) el.btnCloseLyrics?.click();
      if (!el.playQueuePanel.classList.contains("hidden")) el.btnClosePlayQueue?.click();
      setInspectorOpen(false);
    };

    function renderNextUp() {
      const tracks = Array.isArray(state.queueTracks) ? state.queueTracks : [];
      const curIdx = Number.isInteger(state.currentIndex) ? state.currentIndex : -1;
      const start = curIdx >= 0 ? curIdx + 1 : 0;
      const upcoming = tracks.slice(start, start + 4);
      const sig = `${curIdx}:${state.queueRevision}:${upcoming.map((t) => t?.id || t?.title || "").join(",")}`;
      if (sig === lastNextSig) return;
      lastNextSig = sig;

      nextList.replaceChildren();
      if (!upcoming.length) {
        const empty = document.createElement("div");
        empty.className = "studio-next-empty";
        empty.textContent = state.waveActive
          ? "Следующий трек подберёт «Моя волна»"
          : "Очередь закончилась";
        nextList.appendChild(empty);
        return;
      }

      upcoming.forEach((track, offset) => {
        const targetIdx = start + offset;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "studio-next-row";
        row.onclick = () => invoke("play_at", { index: targetIdx }).catch((err) => bridge.showError?.(err));

        const src = trackCoverSrc(track, 100);
        if (src) {
          const img = document.createElement("img");
          img.className = "studio-next-cover";
          img.src = src;
          img.alt = "";
          img.decoding = "async";
          img.onerror = () => {
            const ph = document.createElement("span");
            ph.className = "studio-next-cover-empty";
            ph.appendChild(makeSvg([{ d: "M9 18V6l10-2v12" }]));
            img.replaceWith(ph);
          };
          row.appendChild(img);
        } else {
          const ph = document.createElement("span");
          ph.className = "studio-next-cover-empty";
          ph.appendChild(makeSvg([{ d: "M9 18V6l10-2v12" }]));
          row.appendChild(ph);
        }

        const meta = document.createElement("span");
        meta.className = "studio-next-meta";
        const t = document.createElement("span");
        t.className = "studio-next-title";
        t.textContent = track?.title || "Без названия";
        const a = document.createElement("span");
        a.className = "studio-next-artist";
        a.textContent = getArtistLabel(track);
        meta.append(t, a);

        const dur = document.createElement("span");
        dur.className = "studio-next-dur";
        dur.textContent = fmtTime(track?.durationMs);

        row.append(meta, dur);
        nextList.appendChild(row);
      });
    }

    function syncNowPlayingCard() {
      const track = state.currentTrack;
      const phase = el.appShell.dataset.playbackPhase || state.playbackPhase || "idle";
      const idle = !track;

      npView.classList.toggle("is-idle", idle);
      idleActions.style.display = idle ? "flex" : "none";
      nextBox.style.display = idle ? "none" : "flex";
      actionsRow.style.display = idle ? "none" : "grid";

      signalText.textContent = idle ? "Ожидание"
        : phase === "playing" ? "В эфире"
        : phase === "loading" ? "Загрузка"
        : phase === "waitingForWave" ? "Подбор волны"
        : phase === "error" ? "Ошибка"
        : "Пауза";

      const qText = (el.playerQualityBadge?.textContent || "").trim();
      const isLossless = el.playerQualityBadge?.dataset?.quality === "lossless";
      codecBadge.textContent = idle ? "ДЕКА" : (qText || "—");
      codecBadge.classList.toggle("is-lossless", !idle && isLossless);

      if (idle) {
        npTitle.textContent = "Готово к воспроизведению";
        npArtists.replaceChildren();
        const hint = document.createElement("span");
        hint.textContent = "Выберите трек, плейлист или запустите «Мою волну»";
        npArtists.appendChild(hint);
        npAlbumBtn.classList.add("hidden");
        coverImg.classList.add("hidden");
        coverFallback.classList.remove("hidden");
        lastCoverKey = "";
        return;
      }

      npTitle.textContent = track.title || el.npTitle?.textContent || "Без названия";
      npArtists.replaceChildren();
      if (el.npArtists && !el.npArtists.classList.contains("hidden") && el.npArtists.childNodes.length) {
        Array.from(el.npArtists.childNodes).forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE && node.matches("button.np-artist-link")) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = node.textContent;
            btn.onclick = () => node.click();
            npArtists.appendChild(btn);
          } else {
            const span = document.createElement("span");
            span.textContent = node.textContent;
            npArtists.appendChild(span);
          }
        });
      } else {
        const span = document.createElement("span");
        span.textContent = getArtistLabel(track);
        npArtists.appendChild(span);
      }

      const album = track.albums?.find((a) => a?.id && a?.title);
      if (album) {
        npAlbumText.textContent = album.year ? `${album.title} · ${album.year}` : album.title;
        npAlbumBtn.classList.remove("hidden");
        npAlbumBtn.disabled = Boolean(el.btnPlayerAlbum?.disabled);
      } else {
        npAlbumBtn.classList.add("hidden");
      }

      const coverSrc = trackCoverSrc(track, 400) || (el.npCover && !el.npCover.classList.contains("hidden") ? el.npCover.src : "");
      const coverKey = `${track.id || ""}|${coverSrc}`;
      if (coverKey !== lastCoverKey) {
        lastCoverKey = coverKey;
        if (coverSrc) {
          coverImg.src = coverSrc;
          coverImg.classList.remove("hidden");
          coverFallback.classList.add("hidden");
        } else {
          coverImg.classList.add("hidden");
          coverFallback.classList.remove("hidden");
        }
      }

      const liked = el.btnNpLike?.getAttribute("aria-pressed") === "true";
      actLike.setAttribute("aria-pressed", String(liked));
      actLike.disabled = Boolean(el.btnNpLike?.disabled);
      actLike.replaceChildren(makeSvg(
        [{ d: "M12 20.1 4.7 13a4.6 4.6 0 0 1 6.5-6.5l.8.8.8-.8a4.6 4.6 0 0 1 6.5 6.5z" }],
        "0 0 24 24",
        { fill: liked ? "currentColor" : "none" },
      ));
      actPlaylist.disabled = Boolean(el.btnPlayerAddToPlaylist?.disabled);
      renderNextUp();
    }

    function formatDspBadge(text, isLossless) {
      if (isLossless) return "LOSSLESS";
      const match = String(text || "").match(/(\d{2,4})\s*kbps/i);
      if (match) return `${match[1]}k`;
      const compact = String(text || "").replace(/\s+/g, " ").trim().toUpperCase();
      return compact ? compact.slice(0, 8) : "HQ";
    }

    function syncDspTelemetryFormat() {
      if (!dspPill || !dspFormatLabel) return;
      const qText = (el.playerQualityBadge?.textContent || "").trim();
      const isLossless = el.playerQualityBadge?.dataset?.quality === "lossless";
      const playing = state.playbackPhase === "playing";
      dspFormatLabel.textContent = formatDspBadge(qText, isLossless);
      dspPill.dataset.quality = isLossless ? "lossless" : (el.playerQualityBadge?.dataset?.quality || "hq");
      dspPill.classList.toggle("is-playing", playing);
      if (!playing || document.hidden || document.body.classList.contains("window-hidden")) {
        dspTarget = [0, 0, 0];
      } else if (dspFrame === null) {
        dspLastTick = 0;
        dspFrame = requestAnimationFrame(drawDspBars);
      }
    }

    function drawDspBars(now) {
      dspFrame = null;
      if (!mounted || !dspPill || !dspBars.length) return;
      if (document.hidden || document.body.classList.contains("window-hidden")) {
        dspLastTick = 0;
        for (let i = 0; i < dspBars.length; i += 1) {
          dspLevels[i] = 0.25;
          dspBars[i].style.transform = "scaleY(0.25)";
        }
        return;
      }

      const playing = state.playbackPhase === "playing";
      dspPill.classList.toggle("is-playing", playing);
      // Throttle telemetry bar updates to ~20 FPS (>= 48ms) to reduce WebView2 frame cost.
      if (playing && dspLastTick && now - dspLastTick < 48) {
        dspFrame = requestAnimationFrame(drawDspBars);
        return;
      }
      const dt = dspLastTick ? Math.min(0.08, (now - dspLastTick) / 1000) : 0.048;
      dspLastTick = now;

      let bands = dspTarget;
      const clock = performance.now();
      if (!playing || !dspLastAt || clock - dspLastAt > 500) {
        bands = [0, 0, 0];
      }
      const bass = 1 - Math.exp(-bands[0] * 12.5);
      const mid = 1 - Math.exp(-bands[1] * 13.5);
      const treble = 1 - Math.exp(-bands[2] * 16.0);
      const attack = 1 - Math.exp(-dt / 0.032);
      const decay = 1 - Math.exp(-dt / 0.14);

      let moving = playing;
      for (let i = 0; i < dspBars.length; i += 1) {
        const [wb, wm, wt] = DSP_WEIGHTS[i];
        const target = playing
          ? Math.min(1, 0.25 + 0.75 * (bass * wb + mid * wm + treble * wt))
          : 0.25;
        const cur = dspLevels[i];
        const rate = target > cur ? attack : decay;
        const next = cur + (target - cur) * rate;
        dspLevels[i] = next;
        dspBars[i].style.transform = `scaleY(${next.toFixed(3)})`;
        if (Math.abs(next - 0.25) > 0.015) moving = true;
      }

      if (moving) {
        dspFrame = requestAnimationFrame(drawDspBars);
      } else {
        dspLastTick = 0;
      }
    }

    // 2.5 Rust DSP Telemetry Pill inside .topbar-actions
    const topbarActions = document.querySelector(".topbar .topbar-actions");
    if (topbarActions && !topbarActions.querySelector("#dsp-telemetry-pill")) {
      dspPill = document.createElement("button");
      dspPill.id = "dsp-telemetry-pill";
      dspPill.type = "button";
      dspPill.className = "dsp-telemetry-pill";
      dspPill.title = "Rust DSP — открыть настройки звука";
      dspPill.setAttribute("aria-label", "Rust DSP телеметрия и настройки звука");

      const barsWrap = document.createElement("span");
      barsWrap.className = "dsp-bars";
      barsWrap.setAttribute("aria-hidden", "true");
      dspBars = [];
      for (let i = 0; i < 5; i += 1) {
        const bar = document.createElement("i");
        bar.style.transform = "scaleY(0.25)";
        barsWrap.appendChild(bar);
        dspBars.push(bar);
      }

      dspFormatLabel = document.createElement("span");
      dspFormatLabel.className = "dsp-format-label";
      dspFormatLabel.textContent = "LOSSLESS";

      dspPill.append(barsWrap, dspFormatLabel);
      dspPill.onclick = () => {
        if (typeof window.__ymStudioOpenEqualizer === "function" && window.__ymStudioOpenEqualizer()) {
          return;
        }
        restoreEqToModalFn?.();
        if (bridge.openSoundSettings) bridge.openSoundSettings(dspPill);
        else el.btnEq?.click();
      };
      topbarActions.appendChild(dspPill);

      dspSpectrumHandler = (event) => {
        if (!mounted || !dspPill || document.hidden || document.body.classList.contains("window-hidden")) return;
        const spec = event.detail;
        if (!spec) return;
        dspTarget = [spec.bass, spec.mid, spec.treble].map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0));
        dspLastAt = performance.now();
        if (dspFrame === null && state.playbackPhase === "playing") {
          dspLastTick = 0;
          dspFrame = requestAnimationFrame(drawDspBars);
        }
      };
      window.addEventListener("ym:spectrum", dspSpectrumHandler);

      dspVisibilityHandler = () => {
        if (document.hidden && dspFrame !== null) {
          cancelAnimationFrame(dspFrame);
          dspFrame = null;
          dspLastTick = 0;
        } else if (!document.hidden) {
          syncDspTelemetryFormat();
        }
      };
      document.addEventListener("visibilitychange", dspVisibilityHandler);
    }

    function syncInspectorState() {
      if (!mounted || !inspector) return;
      const lyricsOpen = !el.lyricsPanel.classList.contains("hidden");
      const queueOpen = !el.playQueuePanel.classList.contains("hidden");
      const isWaveView = el.appShell.dataset.view === "wave";
      const visible = lyricsOpen || queueOpen || (!isWaveView && inspectorOpen);

      inspector.classList.toggle("is-closed", !visible);
      const activeTab = lyricsOpen ? "lyrics" : queueOpen ? "queue" : "now";
      npView.classList.toggle("hidden", activeTab !== "now");

      tabNow.setAttribute("aria-selected", String(activeTab === "now"));
      tabLyrics.setAttribute("aria-selected", String(activeTab === "lyrics"));
      tabQueue.setAttribute("aria-selected", String(activeTab === "queue"));

      if (inspectorToggleBtn) {
        inspectorToggleBtn.setAttribute("aria-pressed", String(visible));
      }
      if (visible && activeTab === "now") {
        syncNowPlayingCard();
      }
    }

    let syncQueued = false;
    function scheduleSync() {
      if (!mounted || syncQueued) return;
      syncQueued = true;
      queueMicrotask(() => {
        syncQueued = false;
        if (!mounted) return;
        syncInspectorState();
        syncDspTelemetryFormat();
        applyLibraryFilter();
      });
    }

    attrObserver = new MutationObserver(scheduleSync);
    attrObserver.observe(el.appShell, { attributes: true, attributeFilter: ["data-view", "data-playback-phase"] });
    attrObserver.observe(el.lyricsPanel, { attributes: true, attributeFilter: ["class"] });
    attrObserver.observe(el.playQueuePanel, { attributes: true, attributeFilter: ["class"] });
    if (el.btnNpLike) attrObserver.observe(el.btnNpLike, { attributes: true, attributeFilter: ["aria-pressed", "disabled"] });
    if (el.npCover) attrObserver.observe(el.npCover, { attributes: true, attributeFilter: ["src", "class"] });
    if (el.playerQualityBadge) attrObserver.observe(el.playerQualityBadge, { attributes: true, childList: true, characterData: true, subtree: true });

    childObserver = new MutationObserver(scheduleSync);
    if (el.npTitle) childObserver.observe(el.npTitle, { childList: true, characterData: true, subtree: true });
    if (el.npArtists) childObserver.observe(el.npArtists, { childList: true, attributes: true, attributeFilter: ["class"] });
    if (el.playlistsList) childObserver.observe(el.playlistsList, { childList: true });

    if (window.__TAURI__?.event?.listen) {
      window.__TAURI__.event.listen("ym://state", () => scheduleSync())
        .then((fn) => {
          if (mounted) unlistenState = fn;
          else fn?.();
        })
        .catch(() => {});
    }

    syncInspectorState();
    syncDspTelemetryFormat();
    applyLibraryFilter();
    enhanceSettingsStudio();
  }

  function applyLibraryFilter() {
    if (!mounted || !el.playlistsList) return;
    const items = Array.from(el.playlistsList.querySelectorAll(":scope > .playlist-item"));
    const pins = Array.isArray(state.pinnedSidebarItems) ? state.pinnedSidebarItems : [];
    let hasPlaylists = false;
    let hasArtists = false;
    let hasWaves = false;

    items.forEach((btn, idx) => {
      const kind = pins[idx]?.kind || (
        btn.querySelector(".playlist-item-wave-cover") ? "wave"
          : btn.querySelector(".is-artist-pin") ? "artist"
          : "playlist"
      );
      if (kind === "wave") hasWaves = true;
      else if (kind === "artist") hasArtists = true;
      else hasPlaylists = true;

      const visible = activeLibFilter === "all"
        || (activeLibFilter === "playlists" && kind !== "wave" && kind !== "artist")
        || (activeLibFilter === "artists" && kind === "artist")
        || (activeLibFilter === "waves" && kind === "wave");
      btn.classList.toggle("is-studio-filtered-out", !visible);
    });

    if (libFiltersEl) {
      const kindCount = Number(hasPlaylists) + Number(hasArtists) + Number(hasWaves);
      libFiltersEl.classList.toggle("hidden", items.length < 4 || kindCount < 2);
      libFiltersEl.querySelectorAll("[data-lib-filter]").forEach((chip) => {
        chip.setAttribute("aria-pressed", String(chip.dataset.libFilter === activeLibFilter));
      });
    }
  }

  function unmountStudio() {
    if (!mounted) return;
    mounted = false;

    attrObserver?.disconnect();
    childObserver?.disconnect();
    attrObserver = null;
    childObserver = null;

    if (unlistenState) {
      try { unlistenState(); } catch { /* ignore */ }
      unlistenState = null;
    }

    // Restore original sidebarToggle placement
    if (el.sidebarToggle && brandRow?.parentElement === el.sidebar) {
      el.sidebar.insertBefore(el.sidebarToggle, brandRow);
    }
    brandRow?.remove();
    brandRow = null;

    // Remove library filters and unhide any filtered items
    libFiltersEl?.remove();
    libFiltersEl = null;
    el.playlistsList?.querySelectorAll(".is-studio-filtered-out").forEach((node) => {
      node.classList.remove("is-studio-filtered-out");
    });

    trackHead?.remove();
    trackHead = null;

    // Restore lyricsPanel & playQueuePanel back to mainArea (exact original DOM order)
    if (el.lyricsPanel && el.playQueuePanel) {
      el.mainContent.after(el.lyricsPanel, el.playQueuePanel);
    }

    inspector?.remove();
    inspector = null;

    inspectorToggleBtn?.remove();
    inspectorToggleBtn = null;

    if (dspFrame !== null) {
      cancelAnimationFrame(dspFrame);
      dspFrame = null;
    }
    if (dspSpectrumHandler) {
      window.removeEventListener("ym:spectrum", dspSpectrumHandler);
      dspSpectrumHandler = null;
    }
    if (dspVisibilityHandler) {
      document.removeEventListener("visibilitychange", dspVisibilityHandler);
      dspVisibilityHandler = null;
    }
    dspPill?.remove();
    dspPill = null;
    dspBars = [];
    dspFormatLabel = null;
    dspLastTick = 0;
    dspLastAt = 0;
    dspTarget = [0, 0, 0];
    dspLevels.fill(0.25);

    teardownSettingsStudio();
    delete window.__ymStudioOpenEqualizer;
  }

  function setLayout(nextLayout) {
    const mode = nextLayout === "classic" ? "classic" : "studio";
    currentLayout = mode;
    document.documentElement.dataset.uiLayout = mode;
    saveLayoutPref(mode);
    syncLayoutPicker();
    if (mode === "studio") mountStudio();
    else unmountStudio();
    bridge.syncWaveAnimation?.();
    window.dispatchEvent(new Event("resize"));
  }

  mountSettingsToggle();
  setLayout(currentLayout);
})();
