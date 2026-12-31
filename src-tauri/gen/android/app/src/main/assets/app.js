// Интерфейс Sonata Beta. Автор проекта — awiex.
const { getVersion } = window.__TAURI__.app;
const { convertFileSrc, invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const androidApp = /Android/i.test(navigator.userAgent);
const iosApp = !androidApp && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const mobileApp = androidApp || iosApp;
const compactViewport = mobileApp
  ? window.matchMedia("(max-width: 768px), (orientation: landscape) and (max-height: 640px)")
  : { matches: false, addEventListener() {}, removeEventListener() {} };
document.documentElement.toggleAttribute("data-desktop", !mobileApp);
const mobileStylesheet = document.getElementById("mobile-stylesheet");
if (mobileStylesheet) mobileStylesheet.disabled = !mobileApp;
const mobileRedesignStylesheet = document.getElementById("mobile-redesign-stylesheet");
if (mobileRedesignStylesheet) mobileRedesignStylesheet.disabled = !mobileApp;
const mobileHooks = window.__ymMobileHooks = window.__ymMobileHooks || {};
const featuresHooks = window.__ymFeaturesHooks = window.__ymFeaturesHooks || {};

// Блокируем стандартное браузерное контекстное меню во всём окне.
document.addEventListener("contextmenu", (e) => e.preventDefault());

const EQ_FREQS = ["60Hz", "170Hz", "310Hz", "600Hz", "1kHz", "3kHz", "6kHz", "12kHz", "14kHz", "16kHz"];
const EQ_PRESETS = {
  "По умолчанию": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Большой зал": [4.5, 3.5, 2.0, 0.0, -1.5, -1.5, 0.0, 2.5, 4.0, 4.5],
  "Клуб": [5, 4, 2, 0, 2, 3, 2, 1, 1, 2],
  "Рок": [5, 4, 2, -1, -2, 0, 2, 4, 5, 5],
  "Поп": [-1, 2, 4, 4, 2, 0, -1, 1, 2, 2],
  "Техно": [6, 5, 1, -2, -1, 1, 3, 4, 4, 5],
  "Классика": [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  "Вокал": [-2, -2, -1, 2, 4, 5, 4, 2, 0, -1],
  "Бас": [8, 7, 5, 2, 0, 0, 0, 0, 0, 0],
};

const DEFAULT_WAVE_PALETTE = [
  [255, 214, 0],
  [255, 46, 147],
  [123, 44, 191],
];

const WAVE_PRESET_PALETTES = {
  warm: ["#FFD600", "#FF5E00", "#FF2E93"],
  calm: ["#00B4D8", "#0077B6", "#5E60CE"],
  discover: ["#9D4EDD", "#3A0CA3", "#06D6A0"],
  work: ["#F4A261", "#2A9D8F", "#264653"],
};

const DEFAULT_WAVE_FILTERS = { moodEnergy: "all", diversity: "default", language: "any", activity: null };

const BASE_WAVE_STATION = { kind: "wave", title: "Моя волна", seeds: ["user:onyourwave"], colors: [] };

const WAVE_GENRES = [
  { tag: "pop", label: "Поп", keywords: ["поп", "pop", "поп-музыка", "попса", "pop music"], colors: ["#FF4D94", "#9B51E0", "#FFD600"] },
  { tag: "rap", label: "Рэп", keywords: ["рэп", "хип-хоп", "хип хоп", "rap", "hip-hop", "hip hop", "hiphop", "trap", "трэп", "рэпчик"], colors: ["#FF5E00", "#9B51E0", "#FFD600"] },
  { tag: "rusrap", label: "Русский рэп", keywords: ["русский рэп", "рурэп", "rusrap", "russian rap", "русский хип-хоп"], colors: ["#FF5E00", "#E63946", "#457B9D"] },
  { tag: "rock", label: "Рок", keywords: ["рок", "rock", "панк", "punk", "гранж", "grunge"], colors: ["#F24E4E", "#FF7B00", "#6A040F"] },
  { tag: "rusrock", label: "Русский рок", keywords: ["русский рок", "рурок", "rusrock", "russian rock"], colors: ["#E63946", "#F4A261", "#457B9D"] },
  { tag: "electronic", label: "Электроника", keywords: ["электроника", "электронная", "electronic", "electronics", "edm", "синт", "синтвейв", "synthwave"], colors: ["#00B4D8", "#7B2CBF", "#48CAE4"] },
  { tag: "phonk", label: "Фонк", keywords: ["фонк", "phonk", "дрифт-фонк", "дрифт фонк", "drift phonk", "driftphonk", "бразильский фонк", "brazilian phonk"], colors: ["#9B51E0", "#F24E4E", "#FF5E00"] },
  { tag: "indie", label: "Инди", keywords: ["инди", "indie", "инди-рок", "инди-поп", "indie rock", "indie pop"], colors: ["#06D6A0", "#4DA6FF", "#9D4EDD"] },
  { tag: "metal", label: "Метал", keywords: ["метал", "металл", "metal", "хеви-метал", "heavy metal", "ню-метал", "nu metal", "death metal"], colors: ["#B5179E", "#7209B7", "#F24E4E"] },
  { tag: "dance", label: "Танцы", keywords: ["танцы", "танцевальная", "дэнс", "dance", "клубная", "диско", "disco"], colors: ["#F25CA2", "#4DA6FF", "#FFCC00"] },
  { tag: "jazz", label: "Джаз", keywords: ["джаз", "jazz", "блюз", "blues", "свинг", "swing"], colors: ["#F4A261", "#2A9D8F", "#E76F51"] },
  { tag: "classical", label: "Классика", keywords: ["классика", "классическая", "classical", "оркестр", "симфоническая", "неоклассика", "neoclassical"], colors: ["#4EA8DE", "#5E60CE", "#C77DFF"] },
  { tag: "shanson", label: "Шансон", keywords: ["шансон", "shanson", "chanson", "русский шансон"], colors: ["#E9C46A", "#E76F51", "#264653"] },
  { tag: "lofi", label: "Лоу-фай", keywords: ["лоу-фай", "лоу фай", "лофай", "lo-fi", "lofi", "chillhop", "чиллхоп"], colors: ["#7209B7", "#4CC9F0", "#F72585"] },
  { tag: "techno", label: "Техно", keywords: ["техно", "techno", "рейв", "rave"], colors: ["#3A0CA3", "#4CC9F0", "#F72585"] },
  { tag: "house", label: "Хаус", keywords: ["хаус", "house", "дип хаус", "дип-хаус", "deep house"], colors: ["#4361EE", "#4CC9F0", "#FF2E93"] },
  { tag: "alternative", label: "Альтернатива", keywords: ["альтернатива", "alternative", "альт-рок", "alt rock", "пост-панк", "пост панк", "post-punk"], colors: ["#9B51E0", "#F24E4E", "#48CAE4"] },
  { tag: "rnb", label: "R&B", keywords: ["rnb", "r&b", "рнб", "соул", "soul"], colors: ["#FF5E00", "#F25CA2", "#7B2CBF"] },
  { tag: "kpop", label: "K-pop", keywords: ["k-pop", "kpop", "к-поп", "кпоп", "кей-поп"], colors: ["#FF2E93", "#4CC9F0", "#FFD600"] },
  { tag: "ambient", label: "Эмбиент", keywords: ["эмбиент", "ambient", "чилл", "chillout"], colors: ["#00B4D8", "#0077B6", "#9D4EDD"] },
  { tag: "soundtrack", label: "Саундтреки", keywords: ["саундтреки", "саундтрек", "soundtrack", "ost"], colors: ["#F4A261", "#5E60CE", "#E63946"] },
];

function findWaveGenreByTag(tag) {
  return WAVE_GENRES.find((item) => item.tag === tag) || null;
}

function findWaveGenreBySeed(seed) {
  if (typeof seed !== "string" || !seed.startsWith("genre:")) return null;
  return findWaveGenreByTag(seed.slice(6));
}

function activeWaveGenreTag() {
  const active = displayedWavePin();
  const seed = active?.seeds?.length === 1 ? active.seeds[0] : "";
  return seed?.startsWith("genre:") ? seed.slice(6) : "";
}

function buildGenreWaveStation(tag, label = "") {
  const known = findWaveGenreByTag(tag);
  const title = known?.label || label || tag;
  return {
    kind: "wave",
    title: `Моя волна: ${title}`,
    subtitle: "Моя волна по жанру",
    seeds: [`genre:${tag}`],
    colors: known?.colors || seedGradient(`genre:${tag}`).map((rgb) => `rgb(${rgb.join(", ")})`),
    filters: { ...DEFAULT_WAVE_FILTERS },
  };
}

function matchSearchGenre(query) {
  const normalized = String(query || "").trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
  if (!normalized || normalized.length < 2) return null;
  const cleaned = normalized
    .replace(/^(моя волна|волна|музыка|песни|треки)\s+/i, "")
    .replace(/\s+(музыка|песни|треки|music)$/i, "")
    .trim();
  for (const genre of WAVE_GENRES) {
    if (genre.keywords.some((kw) => kw === normalized || (cleaned && kw === cleaned))) {
      return genre;
    }
  }
  return null;
}

function startGenreWave(tag, label = "", { openWave = false } = {}) {
  const station = buildGenreWaveStation(tag, label);
  state.waveStarting = true;
  if (openWave && state.currentScreen?.kind !== "wave") openScreen({ kind: "wave" });
  renderWaveView();
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, station);
}

const state = {
  uid: null,
  queueTracks: [],
  queueRevision: 0,
  browseTracks: [],
  browsePage: 0,
  browseHasMore: false,
  playlistView: null,
  playlistTrackEdit: null,
  activeBrowseSource: "liked",
  viewAmbient: "radial-gradient(ellipse 68% 48% at 44% 0%, rgba(255, 64, 96, 0.15), transparent 72%)",
  nextRequestId: Date.now() * 1000,
  browseRequestId: null,
  appliedBrowseRequestId: null,
  likedRequestId: null,
  appliedLikedRequestId: null,
  playlistRequestId: null,
  searchRequestId: null,
  landingRequestId: null,
  landingFeed: null,
  autoplayRequestId: null,
  playlists: [],
  createdPlaylists: [],
  likedPlaylists: [],
  pinnedSidebarItems: [],
  playlistsReady: false,
  likedTracks: [],
  likedLoaded: false,
  recentTracks: [],
  lastRecordedRecentKey: null,
  streamFormat: null,
  likedFilterQuery: "",
  likedFilterMode: "all",
  likedSortMode: "recent",
  likedArtists: [],
  likedAlbums: [],
  upcomingAlbums: [],
  collectionMediaLoaded: false,
  collectionRequestId: null,
  collectionSection: null,
  collectionPlaylistTab: "created",
  collectionAlbumTab: "released",
  offlinePlaylists: [],
  offlinePlaylistJob: null,
  activePlaylistKey: null,
  currentIndex: null,
  currentTrack: null,
  nextTrack: null,
  positionMs: 0,
  isPaused: true,
  playbackPhase: "idle",
  isSeeking: false,
  repeatMode: "none",
  shuffle: false,
  likedIds: new Set(),
  pendingLikedChanges: new Map(),
  pendingLikeEdits: new Map(),
  likedCount: 0,
  offlineTracks: new Map(),
  offlineDownloads: new Set(),
  offlineUsedBytes: 0,
  offlineLibraryLoaded: false,
  contextTrack: null,
  currentView: "queue", // "wave" | "queue" | "collection" | "search"
  waveActive: false,
  waveStarting: false,
  waveStation: null,
  wavePin: null,
  waveFilters: { ...DEFAULT_WAVE_FILTERS },
  pendingWaveSettings: null,
  lastNonSearchScreen: { kind: "collection" },
  searchOpenedFromWave: false,
  currentScreen: null,
  lastSearchQuery: "",
  lastSearchResults: null,
  rightDrawer: "none",
  coverColorKey: null,
  discordStatus: null,
  lastNonZeroVolumePct: 66,
  lyricsTrackId: null,
  lyricsPreviewTrack: null,
  lyrics: { synced: false, lines: [] },
  activeLyricIndex: -1,
  quality: "lossless",
  crossfadeSecs: 4,
  playbackSpeed: 1.0,
  webFreeMode: false,
  eq: {
    enabled: true,
    normalizeVolume: false,
    preampDb: 0,
    presetName: "По умолчанию",
    bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    balance: 0,
    stereoWidth: 1,
    crossfeedEnabled: false,
  },
  pitchSemitones: 0,
  skipSilence: false,
  deviceEqPresets: {},
  settings: null,
  profile: null,
  autostartEnabled: false,
  offlineTab: "yandex",
  localFiles: [],
  localFolderMode: false,
  localFileEntries: [],
  localFolderGroups: [],
  customEqPresets: [],
  bookmarks: [],
  liquidGlass: true,
  liquidGlassStrength: 65,
  liquidGlassOpacity: 52,
  abLoop: { startMs: null, endMs: null },
};

const el = {
  startupSplash: document.getElementById("startup-splash"),
  authScreen: document.getElementById("auth-screen"),
  appShell: document.getElementById("app-shell"),
  authError: document.getElementById("auth-error"),
  tokenForm: document.getElementById("token-form"),
  tokenInput: document.getElementById("token-input"),
  btnOauthWindow: document.getElementById("btn-oauth-window"),
  profileTrigger: document.getElementById("profile-trigger"),
  userName: document.getElementById("user-name"),
  userBadge: document.getElementById("user-badge"),
  profileAvatar: document.getElementById("profile-avatar"),
  profileInitial: document.getElementById("profile-initial"),
  profileImage: document.getElementById("profile-image"),
  profilePopover: document.getElementById("profile-popover"),
  profilePopoverClose: document.getElementById("profile-popover-close"),
  profilePopoverAvatar: document.getElementById("profile-popover-avatar"),
  profilePopoverInitial: document.getElementById("profile-popover-initial"),
  profilePopoverImage: document.getElementById("profile-popover-image"),
  profilePopoverName: document.getElementById("profile-popover-name"),
  profilePopoverMeta: document.getElementById("profile-popover-meta"),
  profilePopoverPlus: document.getElementById("profile-popover-plus"),
  profilePopoverPlusLabel: document.getElementById("profile-popover-plus-label"),
  profileActionSettings: document.getElementById("profile-action-settings"),
  profileActionAppearance: document.getElementById("profile-action-appearance"),
  profileActionSignout: document.getElementById("profile-action-signout"),
  profileSignoutConfirm: document.getElementById("profile-signout-confirm"),
  profileSignoutCancel: document.getElementById("profile-signout-cancel"),
  profileSignoutSubmit: document.getElementById("profile-signout-submit"),
  sidebar: document.querySelector(".sidebar"),
  sidebarToggle: document.getElementById("sidebar-toggle"),
  navWave: document.getElementById("nav-wave"),
  navLanding: document.getElementById("nav-landing"),
  landingView: document.getElementById("landing-view"),
  landingContent: document.getElementById("landing-content"),
  landingStatus: document.getElementById("landing-status"),
  landingPersonal: document.getElementById("landing-personal"),
  landingReleases: document.getElementById("landing-releases"),
  landingChart: document.getElementById("landing-chart"),
  btnExpandChart: document.getElementById("btn-expand-chart"),
  landingPersonalEmpty: document.getElementById("landing-personal-empty"),
  landingReleasesEmpty: document.getElementById("landing-releases-empty"),
  landingChartEmpty: document.getElementById("landing-chart-empty"),
  btnRefreshLanding: document.getElementById("btn-refresh-landing"),
  btnPlayChart: document.getElementById("btn-play-chart"),
  navOffline: document.getElementById("nav-offline"),
  btnOfflinePlaylistsBack: document.getElementById("btn-offline-playlists-back"),
  btnDownloadPlaylist: document.getElementById("btn-download-playlist"),
  btnClearOffline: document.getElementById("btn-clear-offline"),
  btnAddLocalFiles: document.getElementById("btn-add-local-files"),
  btnClearLocal: document.getElementById("btn-clear-local"),
  btnClearRecent: document.getElementById("btn-clear-recent"),
  btnLocalFolderMode: document.getElementById("btn-local-folder-mode"),
  offlineSourceTabs: document.getElementById("offline-source-tabs"),
  clearOfflineDialog: document.getElementById("clear-offline-dialog"),
  offlinePlaylists: document.getElementById("offline-playlists"),
  offlineEmpty: document.getElementById("offline-empty"),
  offlinePlaylistProgress: document.getElementById("offline-playlist-progress"),
  offlinePlaylistProgressText: document.getElementById("offline-playlist-progress-text"),
  btnCancelOfflineBatch: document.getElementById("btn-cancel-offline-batch"),
  ctxOffline: document.getElementById("ctx-offline"),
  ctxPin: document.getElementById("ctx-pin"),
  navCollection: document.getElementById("nav-collection"),
  navHistory: document.getElementById("nav-history"),
  playlistsList: document.getElementById("playlists-list"),
  rpcDot: document.getElementById("rpc-dot"),
  rpcLabel: document.getElementById("rpc-label"),
  btnSearchBack: document.getElementById("btn-search-back"),
  searchInput: document.getElementById("search-input"),
  btnCommandPalette: document.getElementById("btn-command-palette"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  btnMobileWaveSearch: document.getElementById("btn-mobile-wave-search"),
  searchPanel: document.getElementById("search-panel"),
  waveView: document.getElementById("wave-view"),
  waveCloud: document.getElementById("wave-cloud"),
  waveSettingsReset: document.getElementById("wave-settings-reset"),
  waveDislikeBtn: document.getElementById("wave-dislike-btn"),
  wavePlayBtn: document.getElementById("wave-play-btn"),
  waveActionCaption: document.getElementById("wave-action-caption"),
  wavePinButton: document.getElementById("wave-pin-button"),
  waveTitle: document.getElementById("wave-title"),
  wavePills: document.getElementById("wave-pills"),
  waveSettingsHeader: document.querySelector(".wave-settings-header"),
  mainContent: document.getElementById("main-content"),
  waveSettingsControl: document.getElementById("wave-settings-control"),
  waveSettingsButton: document.getElementById("wave-settings-button"),
  waveSettingsSummary: document.getElementById("wave-settings-summary"),
  waveSettingsClear: document.getElementById("wave-settings-clear"),
  collectionView: document.getElementById("collection-view"),
  btnCollectionSectionBack: document.getElementById("btn-collection-section-back"),
  collectionTitle: document.getElementById("collection-title"),
  btnRefreshCollection: document.getElementById("btn-refresh-collection"),
  topbar: document.querySelector(".topbar"),
  collectionLikedSection: document.getElementById("collection-liked-section"),
  btnCollectionOpenLiked: document.getElementById("btn-collection-open-liked"),
  collectionLikedCount: document.getElementById("collection-liked-count"),
  btnCollectionPlayLiked: document.getElementById("btn-collection-play-liked"),
  collectionLikedGrid: document.getElementById("collection-liked-grid"),
  collectionLikedEmpty: document.getElementById("collection-liked-empty"),
  collectionRecentSection: document.getElementById("collection-recent-section"),
  btnCollectionPinRecent: document.getElementById("btn-collection-pin-recent"),
  btnCollectionOpenRecent: document.getElementById("btn-collection-open-recent"),
  collectionRecentCount: document.getElementById("collection-recent-count"),
  btnCollectionClearRecent: document.getElementById("btn-collection-clear-recent"),
  btnCollectionPlayRecent: document.getElementById("btn-collection-play-recent"),
  collectionRecentGrid: document.getElementById("collection-recent-grid"),
  collectionRecentEmpty: document.getElementById("collection-recent-empty"),
  collectionArtistsSection: document.getElementById("collection-artists-section"),
  btnCollectionArtistsMore: document.getElementById("btn-collection-artists-more"),
  collectionArtistsCount: document.getElementById("collection-artists-count"),
  collectionArtistsList: document.getElementById("collection-artists-list"),
  collectionArtistsEmpty: document.getElementById("collection-artists-empty"),
  collectionPlaylistsSection: document.getElementById("collection-playlists-section"),
  btnCollectionPlaylistsMore: document.getElementById("btn-collection-playlists-more"),
  collectionPlaylistsCount: document.getElementById("collection-playlists-count"),
  tabPlaylistsCreated: document.getElementById("tab-playlists-created"),
  tabPlaylistsLiked: document.getElementById("tab-playlists-liked"),
  collectionPlaylistsGrid: document.getElementById("collection-playlists-grid"),
  collectionPlaylistsEmpty: document.getElementById("collection-playlists-empty"),
  collectionAlbumsSection: document.getElementById("collection-albums-section"),
  btnCollectionAlbumsMore: document.getElementById("btn-collection-albums-more"),
  collectionAlbumsCount: document.getElementById("collection-albums-count"),
  tabAlbumsReleased: document.getElementById("tab-albums-released"),
  tabAlbumsUpcoming: document.getElementById("tab-albums-upcoming"),
  collectionAlbumsGrid: document.getElementById("collection-albums-grid"),
  collectionAlbumsEmpty: document.getElementById("collection-albums-empty"),
  queuePanel: document.getElementById("queue-panel"),
  heroBanner: document.getElementById("hero-banner"),
  heroBackdropArt: document.getElementById("hero-backdrop-art"),
  heroCoverImg: document.getElementById("hero-cover-img"),
  heroCoverFallback: document.getElementById("hero-cover-fallback"),
  heroKicker: document.getElementById("hero-kicker"),
  queueTitle: document.getElementById("queue-title"),
  heroByline: document.getElementById("hero-byline"),
  queueCount: document.getElementById("queue-count"),
  heroDuration: document.getElementById("hero-duration"),
  btnLikedBack: document.getElementById("btn-liked-back"),
  likedToolbar: document.getElementById("liked-toolbar"),
  likedFilterInput: document.getElementById("liked-filter-input"),
  likedSortSelect: document.getElementById("liked-sort-select"),
  likedFilterEmpty: document.getElementById("liked-filter-empty"),
  btnHeroPlay: document.getElementById("btn-hero-play"),
  btnHeroPlayLabel: document.getElementById("btn-hero-play-label"),
  btnHeroLike: document.getElementById("btn-hero-like"),
  btnHeroMore: document.getElementById("btn-hero-more"),
  btnMoreArtistTracks: document.getElementById("btn-more-artist-tracks"),
  btnImportPlaylist: document.getElementById("btn-import-playlist"),
  btnCreatePlaylist: document.getElementById("btn-create-playlist"),
  btnPinHero: document.getElementById("btn-pin-hero"),
  btnDeletePlaylist: document.getElementById("btn-delete-playlist"),
  playlistMenu: document.getElementById("playlist-menu"),
  playlistMenuPlay: document.getElementById("playlist-menu-play"),
  playlistMenuWave: document.getElementById("playlist-menu-wave"),
  playlistMenuPin: document.getElementById("playlist-menu-pin"),
  playlistMenuMoveUp: document.getElementById("playlist-menu-move-up"),
  playlistMenuMoveDown: document.getElementById("playlist-menu-move-down"),
  playlistMenuDownload: document.getElementById("playlist-menu-download"),
  playlistMenuExport: document.getElementById("playlist-menu-export"),
  playlistMenuRename: document.getElementById("playlist-menu-rename"),
  playlistMenuDedupe: document.getElementById("playlist-menu-dedupe"),
  playlistMenuShare: document.getElementById("playlist-menu-share"),
  playlistMenuDelete: document.getElementById("playlist-menu-delete"),
  playlistDialog: document.getElementById("playlist-dialog"),
  playlistDialogForm: document.getElementById("playlist-dialog-form"),
  playlistDialogTitle: document.getElementById("playlist-dialog-title"),
  playlistCreateFields: document.getElementById("playlist-create-fields"),
  playlistName: document.getElementById("playlist-name"),
  playlistVisibilityWrap: document.getElementById("playlist-visibility-wrap"),
  playlistVisibility: document.getElementById("playlist-visibility"),
  playlistDeleteMessage: document.getElementById("playlist-delete-message"),
  playlistDialogError: document.getElementById("playlist-dialog-error"),
  btnCancelPlaylistDialog: document.getElementById("btn-cancel-playlist-dialog"),
  btnSubmitPlaylistDialog: document.getElementById("btn-submit-playlist-dialog"),
  tracksList: document.getElementById("tracks-list"),
  statusToast: document.getElementById("status-toast"),
  ambientBg: document.getElementById("ambient-bg"),
  lyricsPanel: document.getElementById("lyrics-panel"),
  playQueuePanel: document.getElementById("play-queue-panel"),
  playQueueCount: document.getElementById("play-queue-count"),
  btnExportQueue: document.getElementById("btn-export-queue"),
  queueFilterInput: document.getElementById("queue-filter-input"),
  btnSaveQueuePlaylist: document.getElementById("btn-save-queue-playlist"),
  btnClearPlayQueue: document.getElementById("btn-clear-play-queue"),
  playQueueBody: document.getElementById("play-queue-body"),
  btnPlayQueue: document.getElementById("btn-play-queue"),
  btnClosePlayQueue: document.getElementById("btn-close-play-queue"),
  lyricsOverlay: document.getElementById("lyrics-overlay"),
  lyricsOverlayCopy: document.getElementById("lyrics-overlay-copy"),
  btnExpandLyrics: document.getElementById("btn-expand-lyrics"),
  btnMinimizeLyrics: document.getElementById("btn-minimize-lyrics"),
  npOpenLyrics: document.getElementById("np-open-lyrics"),
  miniPlayerPeek: document.getElementById("mini-player-peek"),
  miniPeekCover: document.getElementById("mini-peek-cover"),
  miniPeekTitle: document.getElementById("mini-peek-title"),
  miniPeekArtist: document.getElementById("mini-peek-artist"),
  lyricsHeaderTrack: document.getElementById("lyrics-header-track"),
  lyricsHeaderCover: document.getElementById("lyrics-header-cover"),
  lyricsHeaderTitle: document.getElementById("lyrics-header-title"),
  lyricsHeaderArtist: document.getElementById("lyrics-header-artist"),
  lyricsCover: document.getElementById("lyrics-cover"),
  lyricsTrackTitle: document.getElementById("lyrics-track-title"),
  lyricsTrackTimeline: document.getElementById("lyrics-track-timeline"),
  lyricsDislike: document.getElementById("lyrics-dislike"),
  lyricsMore: document.getElementById("lyrics-more"),
  lyricsSeekSlider: document.getElementById("lyrics-seek-slider"),
  lyricsTimeElapsed: document.getElementById("lyrics-time-elapsed"),
  lyricsTimeTotal: document.getElementById("lyrics-time-total"),
  lyricsPrev: document.getElementById("lyrics-prev"),
  lyricsPlay: document.getElementById("lyrics-play"),
  lyricsNext: document.getElementById("lyrics-next"),
  lyricsLike: document.getElementById("lyrics-like"),
  lyricsVolumeBox: document.getElementById("lyrics-volume-box"),
  lyricsVolumeToggle: document.getElementById("lyrics-volume-toggle"),
  lyricsVolumePopover: document.getElementById("lyrics-volume-popover"),
  lyricsVolumeSlider: document.getElementById("lyrics-volume-slider"),
  lyricsVolumePct: document.getElementById("lyrics-volume-pct"),
  lyricsBody: document.getElementById("lyrics-body"),
  lyricsHint: document.getElementById("lyrics-hint"),
  btnLyrics: document.getElementById("btn-lyrics"),
  btnCloseLyrics: document.getElementById("btn-close-lyrics"),
  waveCoverDock: document.getElementById("wave-cover-dock"),
  desktopPlayerTrack: document.querySelector(".desktop-player-track"),
  desktopPlayerCenter: document.querySelector(".desktop-player-center"),
  desktopPlayerSeekRow: document.querySelector(".desktop-player-seek-row"),
  desktopPlayerTools: document.querySelector(".desktop-player-tools"),
  desktopPlayerEq: document.getElementById("desktop-player-eq"),
  desktopPlayerLyrics: document.getElementById("desktop-player-lyrics"),
  desktopPlayerQueue: document.getElementById("desktop-player-queue"),
  desktopPlayerShuffle: document.getElementById("desktop-player-shuffle"),
  desktopPlayerRepeat: document.getElementById("desktop-player-repeat"),
  trackCapsuleTime: document.querySelector(".track-capsule-time"),
  trackCapsuleTimeSep: document.getElementById("track-capsule-time-sep"),
  trackCapsuleContent: document.querySelector(".track-capsule-content"),
  trackCapsuleLabel: document.querySelector(".track-capsule-label"),
  transportControls: document.querySelector(".player-bottom-controls"),
  npCover: document.getElementById("np-cover"),
  npCoverFallback: document.getElementById("np-cover-fallback"),
  npDash: document.getElementById("np-dash"),
  npTitle: document.getElementById("np-title"),
  npArtists: document.getElementById("np-artists"),
  btnNpLike: document.getElementById("btn-np-like"),
  btnShuffle: document.getElementById("btn-shuffle"),
  btnPrev: document.getElementById("btn-prev"),
  btnPlay: document.getElementById("btn-play"),
  btnNext: document.getElementById("btn-next"),
  btnRepeat: document.getElementById("btn-repeat"),
  playerMoreBox: document.getElementById("player-more-box"),
  btnPlayerMore: document.getElementById("btn-player-more"),
  playerMoreMenu: document.getElementById("player-more-menu"),
  playerMoreRepeatVal: document.getElementById("player-more-repeat-val"),
  btnPlayerSleep: document.getElementById("btn-player-sleep"),
  playerSleepVal: document.getElementById("player-sleep-val"),
  playerSleepMenu: document.getElementById("player-sleep-menu"),
  playerSleepOptions: [...document.querySelectorAll("#player-sleep-menu [data-sleep-option]")],
  btnPlayerSpeed: document.getElementById("btn-player-speed"),
  playerSpeedVal: document.getElementById("player-speed-val"),
  playerSpeedMenu: document.getElementById("player-speed-menu"),
  playerSpeedOptions: [...document.querySelectorAll("#player-speed-menu [data-speed-option]")],
  btnPlayerBookmarks: document.getElementById("btn-player-bookmarks"),
  playerBookmarksVal: document.getElementById("player-bookmarks-val"),
  playerBookmarksMenu: document.getElementById("player-bookmarks-menu"),
  bookmarkLabelInput: document.getElementById("bookmark-label-input"),
  btnAddBookmark: document.getElementById("btn-add-bookmark"),
  playerBookmarksList: document.getElementById("player-bookmarks-list"),
  btnPlayerAb: document.getElementById("btn-player-ab"),
  playerAbVal: document.getElementById("player-ab-val"),
  playerAbMenu: document.getElementById("player-ab-menu"),
  btnAbSetA: document.getElementById("btn-ab-set-a"),
  btnAbSetB: document.getElementById("btn-ab-set-b"),
  btnAbClear: document.getElementById("btn-ab-clear"),
  btnPlayerAlbum: document.getElementById("btn-player-album"),
  btnPlayerAddToPlaylist: document.getElementById("btn-player-add-to-playlist"),
  btnPlayerOffline: document.getElementById("btn-player-offline"),
  btnPlayerArtist: document.getElementById("btn-player-artist"),
  btnPlayerShare: document.getElementById("btn-player-share"),
  seekWrap: document.getElementById("seek-wrap"),
  seekAbRange: document.getElementById("seek-ab-range"),
  seekBookmarks: document.getElementById("seek-bookmarks"),
  seekTooltip: document.getElementById("seek-tooltip"),
  seekSlider: document.getElementById("seek-slider"),
  timeElapsed: document.getElementById("time-elapsed"),
  timeTotal: document.getElementById("time-total"),
  volumeBox: document.getElementById("volume-box"),
  btnMute: document.getElementById("btn-mute"),
  volumePopover: document.getElementById("volume-popover"),
  volumeSlider: document.getElementById("volume-slider"),
  volumePct: document.getElementById("volume-pct"),
  contextMenu: document.getElementById("context-menu"),
  ctxWave: document.getElementById("ctx-wave"),
  ctxEnqueue: document.getElementById("ctx-enqueue"),
  ctxArtist: document.getElementById("ctx-artist"),
  ctxAlbum: document.getElementById("ctx-album"),
  ctxLyrics: document.getElementById("ctx-lyrics"),
  ctxFileInfo: document.getElementById("ctx-file-info"),
  ctxCopy: document.getElementById("ctx-copy"),
  ctxShareLink: document.getElementById("ctx-share-link"),
  ctxRemovePlaylistTrack: document.getElementById("ctx-remove-playlist-track"),
  ctxPlaylistTrigger: document.getElementById("ctx-playlist-trigger"),
  ctxPlaylistsSubmenu: document.getElementById("ctx-playlists-submenu"),
  ctxBatchSection: document.getElementById("ctx-batch-section"),
  ctxBatchTitle: document.getElementById("ctx-batch-title"),
  ctxBatchEnqueue: document.getElementById("ctx-batch-enqueue"),
  ctxBatchPlaylist: document.getElementById("ctx-batch-playlist"),
  ctxBatchOffline: document.getElementById("ctx-batch-offline"),
  ctxBatchRemove: document.getElementById("ctx-batch-remove"),
  ctxBatchClear: document.getElementById("ctx-batch-clear"),
  playerSpeedBadge: document.getElementById("player-speed-badge"),
  playerQualityBadge: document.getElementById("player-quality-badge"),
  btnEq: document.getElementById("btn-eq"),
  eqModal: document.getElementById("eq-modal"),
  btnCloseEq: document.getElementById("btn-close-eq"),
  eqQualityGroup: document.getElementById("eq-quality-group"),
  eqCrossfadeGroup: document.getElementById("eq-crossfade-group"),
  eqAudioDevice: document.getElementById("eq-audio-device"),
  btnRefreshAudioDevices: document.getElementById("btn-refresh-audio-devices"),
  btnBindDeviceEq: document.getElementById("btn-bind-device-eq"),
  eqDeviceBindingStatus: document.getElementById("eq-device-binding-status"),
  soundPitch: document.getElementById("sound-pitch"),
  soundPitchVal: document.getElementById("sound-pitch-val"),
  btnPitchReset: document.getElementById("btn-pitch-reset"),
  soundBalance: document.getElementById("sound-balance"),
  soundBalanceVal: document.getElementById("sound-balance-val"),
  btnBalanceReset: document.getElementById("btn-balance-reset"),
  soundStereoWidth: document.getElementById("sound-stereo-width"),
  soundStereoWidthVal: document.getElementById("sound-stereo-width-val"),
  btnStereoWidthReset: document.getElementById("btn-stereo-width-reset"),
  soundCrossfeed: document.getElementById("sound-crossfeed"),
  soundSkipSilence: document.getElementById("sound-skip-silence"),
  btnLyricsQuoteCard: document.getElementById("btn-lyrics-quote-card"),
  lyricsOverlayTint: document.querySelector("#lyrics-overlay .lyrics-overlay-tint"),
  eqEnabled: document.getElementById("eq-enabled"),
  eqNormalize: document.getElementById("eq-normalize"),
  eqPresets: document.getElementById("eq-presets"),
  eqPresetsValue: document.getElementById("eq-presets-value"),
  eqPresetsMenu: document.getElementById("eq-presets-menu"),
  btnSaveEqPreset: document.getElementById("btn-save-eq-preset"),
  eqSaveRow: document.getElementById("eq-save-row"),
  eqSaveName: document.getElementById("eq-save-name"),
  btnEqSaveConfirm: document.getElementById("btn-eq-save-confirm"),
  btnEqSaveCancel: document.getElementById("btn-eq-save-cancel"),
  btnEqReset: document.getElementById("btn-eq-reset"),
  multiSelectBar: document.getElementById("multi-select-bar"),
  multiSelectCount: document.getElementById("multi-select-count"),
  btnMultiEnqueue: document.getElementById("btn-multi-enqueue"),
  btnMultiPlaylist: document.getElementById("btn-multi-playlist"),
  btnMultiOffline: document.getElementById("btn-multi-offline"),
  btnMultiRemove: document.getElementById("btn-multi-remove"),
  btnMultiClear: document.getElementById("btn-multi-clear"),
  multiPlaylistMenu: document.getElementById("multi-playlist-menu"),
  commandPalette: document.getElementById("command-palette"),
  commandPaletteInput: document.getElementById("command-palette-input"),
  commandPaletteList: document.getElementById("command-palette-list"),
  eqCurveSvg: document.getElementById("eq-curve-svg"),
  eqBands: document.getElementById("eq-bands"),
  eqSpectrum: document.getElementById("eq-spectrum"),
  eqLevel: document.getElementById("eq-level"),
  eqLevelValue: document.getElementById("eq-level-value"),
  settingsModal: document.getElementById("settings-modal"),
  btnSettingsBack: document.getElementById("btn-settings-back"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  btnMobileOpenLegal: document.getElementById("btn-mobile-open-legal"),
  btnOpenLogs: document.getElementById("btn-open-logs"),
  settingDiscordId: document.getElementById("setting-discord-id"),
  discordIdForm: document.getElementById("discord-id-form"),
  discordIdFeedback: document.getElementById("discord-id-feedback"),
  btnResetDiscordId: document.getElementById("btn-reset-discord-id"),
  rpcEnabled: document.getElementById("rpc-enabled"),
  rpcPaused: document.getElementById("rpc-paused"),
  rpcDetails: document.getElementById("rpc-details"),
  baseThemePicker: document.getElementById("base-theme-picker"),
  settingCustomTheme: document.getElementById("setting-custom-theme"),
  chooseInterfaceFont: document.getElementById("btn-choose-interface-font"),
  resetInterfaceFont: document.getElementById("btn-reset-interface-font"),
  systemInterfaceFont: document.getElementById("system-interface-font"),
  interfaceFontActive: document.getElementById("interface-font-active"),
  interfaceFontStatus: document.getElementById("interface-font-status"),
  wallpaperLayer: document.getElementById("custom-wallpaper-layer"),
  wallpaperImage: document.getElementById("wallpaper-image"),
  wallpaperVideo: document.getElementById("wallpaper-video"),
  wallpaperPreviewImage: document.getElementById("wallpaper-preview-image"),
  wallpaperPreviewVideo: document.getElementById("wallpaper-preview-video"),
  chooseWallpaper: document.getElementById("btn-choose-wallpaper"),
  resetWallpaper: document.getElementById("btn-reset-wallpaper"),
  wallpaperStatus: document.getElementById("wallpaper-status"),
  themePalette: document.getElementById("theme-palette"),
  settingCustomThemeColor: document.getElementById("setting-custom-theme-color"),
  settingReplacePlayerColors: document.getElementById("setting-replace-player-colors"),
  settingDisableWaveAnimation: document.getElementById("setting-disable-wave-animation"),
  settingSnowfall: document.getElementById("setting-snowfall"),
  snowfallControls: document.getElementById("snowfall-controls"),
  snowfallCanvas: document.getElementById("snowfall-canvas"),
  settingAdaptiveBackground: document.getElementById("setting-adaptive-background"),
  settingLiquidGlass: document.getElementById("setting-liquid-glass"),
  liquidGlassDispImg: document.getElementById("liquid-glass-disp-img"),
  liquidGlassDispMap: document.getElementById("liquid-glass-disp-map"),
  liquidGlassSubcontrols: document.getElementById("liquid-glass-subcontrols"),
  settingLgStrength: document.getElementById("setting-lg-strength"),
  settingLgStrengthVal: document.getElementById("setting-lg-strength-val"),
  settingLgOpacity: document.getElementById("setting-lg-opacity"),
  settingLgOpacityVal: document.getElementById("setting-lg-opacity-val"),
  settingAutostart: document.getElementById("setting-autostart"),
  settingMiniOnTray: document.getElementById("setting-mini-on-tray"),
  settingCloseAction: document.getElementById("setting-close-action"),
  settingLbEnabled: document.getElementById("setting-lb-enabled"),
  lbConfigFields: document.getElementById("lb-config-fields"),
  settingLbToken: document.getElementById("setting-lb-token"),
  settingLfmEnabled: document.getElementById("setting-lfm-enabled"),
  lfmConfigFields: document.getElementById("lfm-config-fields"),
  lfmAuthStatus: document.getElementById("lfm-auth-status"),
  settingLfmKey: document.getElementById("setting-lfm-key"),
  settingLfmSecret: document.getElementById("setting-lfm-secret"),
  btnLfmBeginAuth: document.getElementById("btn-lfm-begin-auth"),
  btnLfmFinishAuth: document.getElementById("btn-lfm-finish-auth"),
  btnSaveScrobbler: document.getElementById("btn-save-scrobbler"),
  legalDialog: document.getElementById("legal-dialog"),
  btnAcceptLegal: document.getElementById("btn-accept-legal"),
  btnOpenLegal: document.getElementById("btn-open-legal"),
  windowCloseDialog: document.getElementById("window-close-dialog"),
  rememberWindowClose: document.getElementById("remember-window-close"),
  windowCloseError: document.getElementById("window-close-error"),
  btnCloseToTray: document.getElementById("btn-close-to-tray"),
  btnCloseApp: document.getElementById("btn-close-app"),
  settingWebFreeMode: document.getElementById("setting-web-free-mode"),
  webModeRequired: document.getElementById("web-mode-required"),
  webPlayerRow: document.getElementById("web-player-row"),
  btnOpenWebPlayer: document.getElementById("btn-open-web-player"),
  webQualityHint: document.getElementById("web-quality-hint"),
  settingAudioCacheLimit: document.getElementById("setting-audio-cache-limit"),
  audioCacheUsage: document.getElementById("audio-cache-usage"),
  btnClearAudioCache: document.getElementById("btn-clear-audio-cache"),
  settingUiScale: document.getElementById("setting-ui-scale"),
  settingUiScaleValue: document.getElementById("setting-ui-scale-value"),
  desktopUiScale: document.getElementById("desktop-ui-scale"),
  desktopUiScaleNumber: document.getElementById("desktop-ui-scale-number"),
  desktopUiScaleReset: document.getElementById("desktop-ui-scale-reset"),
  settingsAccountName: document.getElementById("settings-account-name"),
  settingsAccountInfo: document.getElementById("settings-account-info"),
  playerBar: document.querySelector(".player-bar"),
  playerDock: document.getElementById("player-dock"),
  mobileWavePlayer: document.getElementById("mobile-wave-player"),
  mobileWaveDislike: document.getElementById("btn-wave-mobile-dislike"),
  logsModal: document.getElementById("logs-modal"),
  logsPath: document.getElementById("logs-path"),
  logsContent: document.getElementById("logs-content"),
  btnRefreshLogs: document.getElementById("btn-refresh-logs"),
  btnClearLogs: document.getElementById("btn-clear-logs"),
  btnCloseLogs: document.getElementById("btn-close-logs"),
  localInfoDialog: document.getElementById("local-info-dialog"),
  localInfoGrid: document.getElementById("local-info-grid"),
  btnCloseLocalInfo: document.getElementById("btn-close-local-info"),
  quoteCardDialog: document.getElementById("quote-card-dialog"),
  quoteLinesPicker: document.getElementById("quote-lines-picker"),
  quoteCardCanvas: document.getElementById("quote-card-canvas"),
  btnQuoteClose: document.getElementById("btn-quote-close"),
  btnQuoteCopy: document.getElementById("btn-quote-copy"),
  btnQuoteSave: document.getElementById("btn-quote-save"),
};

const mp = {
  overlay: document.getElementById("mobile-player-overlay"),
  scroll: document.getElementById("mobile-player-scroll"),
  closeBtn: document.getElementById("mobile-player-close"),
  heading: document.getElementById("mobile-player-heading"),
  queueBtn: document.getElementById("mobile-player-queue-btn"),
  cover: document.getElementById("mobile-player-cover"),
  shot: document.getElementById("mobile-player-shot"),
  coverFallback: document.getElementById("mobile-player-cover-fallback"),
  title: document.getElementById("mobile-player-title"),
  artists: document.getElementById("mobile-player-artists"),
  moreBtn: document.getElementById("mobile-player-more"),
  seekWrap: document.getElementById("mobile-player-seek-wrap"),
  seek: document.getElementById("mobile-player-seek"),
  elapsed: document.getElementById("mobile-player-elapsed"),
  total: document.getElementById("mobile-player-total"),
  shuffle: document.getElementById("mobile-player-shuffle"),
  prev: document.getElementById("mobile-player-prev"),
  play: document.getElementById("mobile-player-play"),
  next: document.getElementById("mobile-player-next"),
  like: document.getElementById("mobile-player-like"),
  repeat: document.getElementById("mobile-player-repeat"),
  lyricsBtn: document.getElementById("mobile-player-lyrics"),
  offlineBtn: document.getElementById("mobile-player-offline"),
  offlineLabel: document.getElementById("mobile-player-offline-label"),
  trackWave: document.getElementById("mobile-player-track-wave"),
  trackWaveLabel: document.getElementById("mobile-player-track-wave-label"),
  artistCard: document.getElementById("mobile-player-artist-card"),
  artistOpen: document.getElementById("mobile-player-artist-open"),
  artistAvatar: document.getElementById("mobile-player-artist-avatar"),
  artistFallback: document.getElementById("mobile-player-artist-fallback"),
  artistName: document.getElementById("mobile-player-artist-name"),
  artistListeners: document.getElementById("mobile-player-artist-listeners"),
  artistLike: document.getElementById("mobile-player-artist-like"),
  similarStatus: document.getElementById("mobile-player-similar-status"),
  similarList: document.getElementById("mobile-player-similar-list"),
  similarMore: document.getElementById("mobile-player-similar-more"),
  playlistBtn: document.getElementById("mobile-player-playlist-btn"),
  playlistSheet: document.getElementById("mobile-player-playlist-sheet"),
  playlistClose: document.getElementById("mobile-player-playlist-close"),
  playlistsStatus: document.getElementById("mobile-player-playlists-status"),
  playlistsList: document.getElementById("mobile-player-playlists-list"),
  sleepBtn: document.getElementById("mobile-player-sleep-btn"),
  sleepLabel: document.getElementById("mobile-player-sleep-label"),
  eqBtn: document.getElementById("mobile-player-eq-btn"),
  queueSheet: document.getElementById("mobile-player-queue-sheet"),
  queueCount: document.getElementById("mobile-player-queue-count"),
  queueClear: document.getElementById("mobile-player-queue-clear"),
  queueClose: document.getElementById("mobile-player-queue-close"),
  queueList: document.getElementById("mobile-player-queue-list"),
  sleepSheet: document.getElementById("mobile-player-sleep-sheet"),
  sleepClose: document.getElementById("mobile-player-sleep-close"),
  sleepOptions: [...document.querySelectorAll("#mobile-player-sleep-sheet [data-sleep-option]")],
};

const mobileArtistBriefCache = new Map();
const mobileArtistBriefInflight = new Map();
const mobileWaveAvgColorCache = new Map();
const mobileSimilarCache = new Map();
const mobileTrackAddedPlaylists = new Map();
const mobileListenerFormat = new Intl.NumberFormat("ru-RU");
let mobileCurrentArtist = null;
let mobileWavePrimaryArtist = null;
let mobileDetailsRequestId = 0;
let mobileWaveWasPlaying = false;
let mobileWaveStageRequestId = 0;
let mobileWaveStageKey = "";
let mobileWaveTrackId = "";
let mobileClosingTimer = null;
let mobileOpenRaf = null;
let mobileDetailRaf = null;
let mobileSleepMode = null;
let mobileSleepDeadline = null;
let mobileSleepTimerId = null;
const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_ICONS = {
  play: { fill: "currentColor", stroke: "none", body: '<path d="M7.5 5.2a.9.9 0 0 1 1.38-.76l10.2 6.8a.9.9 0 0 1 0 1.52l-10.2 6.8A.9.9 0 0 1 7.5 18.8z"/>' },
  heart: { body: '<path d="M12 20.1 4.7 13a4.6 4.6 0 0 1 6.5-6.5l.8.8.8-.8a4.6 4.6 0 0 1 6.5 6.5z"/>' },
  heartFilled: { fill: "currentColor", body: '<path d="M12 20.1 4.7 13a4.6 4.6 0 0 1 6.5-6.5l.8.8.8-.8a4.6 4.6 0 0 1 6.5 6.5z"/>' },
  close: { body: '<path d="M6 6 18 18M18 6 6 18"/>' },
  more: { fill: "currentColor", stroke: "none", body: '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>' },
  check: { body: '<path d="m5 12.5 4.2 4.2L19 7"/>' },
  plus: { body: '<path d="M12 5v14M5 12h14"/>' },
  arrowUp: { body: '<path d="M12 19V5m-5 5 5-5 5 5"/>' },
  arrowDown: { body: '<path d="M12 5v14m-5-5 5 5 5-5"/>' },
  musicNote: { body: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>' },
  disc: { body: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>' },
  artist: { body: '<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>' },
  download: { body: '<path d="M12 3v12m-5-5 5 5 5-5M5 17v3h14v-3"/>' },
  pin: { body: '<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>' },
  wave: { body: '<path d="M3 12c2.4 0 2.4-5 4.8-5s2.4 10 4.8 10 2.4-10 4.8-10 2.4 5 3.6 5"/>' },
  history: { body: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
};

function createSvgIcon(name, className = "") {
  const spec = SVG_ICONS[name] || SVG_ICONS.musicNote;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", spec.fill || "none");
  svg.setAttribute("stroke", spec.stroke || "currentColor");
  if ((spec.stroke || "currentColor") !== "none") {
    svg.setAttribute("stroke-width", "1.75");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
  }
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  svg.innerHTML = spec.body;
  return svg;
}

function setLikeButtonIcon(button, liked) {
  button.classList.toggle("active", liked);
  button.replaceChildren(createSvgIcon(liked ? "heartFilled" : "heart", "icon-heart"));
}

let nativeWindowVisible = !document.hidden;
let windowFocused = document.hasFocus();
let lastWindowEffectsActive = null;

function isWindowVisible() {
  return nativeWindowVisible && !document.hidden;
}

function isWindowEffectsActive() {
  return isWindowVisible();
}

function revokeObjectUrl(url) {
  if (typeof url === "string" && url.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

function setElementMediaSrc(target, nextSrc, { reloadMedia = false } = {}) {
  if (!target) return;
  const prevSrc = target.getAttribute("src") || target.currentSrc || "";
  const normalizedNext = nextSrc || "";
  if (prevSrc === normalizedNext) return;
  if (typeof HTMLMediaElement !== "undefined" && target instanceof HTMLMediaElement) {
    target.pause();
  }
  if (normalizedNext) {
    target.setAttribute("src", normalizedNext);
  } else {
    target.removeAttribute("src");
    if (reloadMedia && typeof HTMLMediaElement !== "undefined" && target instanceof HTMLMediaElement) {
      target.load();
    }
  }
  if (prevSrc && prevSrc !== normalizedNext) {
    revokeObjectUrl(prevSrc);
  }
}

let nextCoverPreloadTimer = null;
let nextCoverPreloadKey = null;
let nextCoverPreloadImgs = [];

function clearPreloadedCoverImages() {
  for (const img of nextCoverPreloadImgs) {
    img.onload = null;
    img.onerror = null;
    revokeObjectUrl(img.getAttribute("src") || img.src);
    img.removeAttribute("src");
  }
  nextCoverPreloadImgs = [];
  nextCoverPreloadKey = null;
}

function preloadTrackCoverNow(track) {
  if (!track) {
    clearPreloadedCoverImages();
    return;
  }
  const uniqueUrls = [...new Set([trackCoverUrl(track), trackCoverUrl(track, 400)].filter(Boolean))];
  if (!uniqueUrls.length) {
    clearPreloadedCoverImages();
    return;
  }
  const key = `${track.id}:${uniqueUrls.join("|")}`;
  if (nextCoverPreloadKey === key) return;
  clearPreloadedCoverImages();
  nextCoverPreloadKey = key;
  nextCoverPreloadImgs = uniqueUrls.map((url) => {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    return img;
  });
}

function scheduleNextCoverPreload() {
  clearTimeout(nextCoverPreloadTimer);
  nextCoverPreloadTimer = null;
  const next = state.nextTrack;
  if (!next || !["playing", "paused", "loading"].includes(state.playbackPhase)) {
    clearPreloadedCoverImages();
    return;
  }
  const uniqueUrls = [...new Set([trackCoverUrl(next), trackCoverUrl(next, 400)].filter(Boolean))];
  const key = `${next.id}:${uniqueUrls.join("|")}`;
  if (!uniqueUrls.length) {
    clearPreloadedCoverImages();
    return;
  }
  if (nextCoverPreloadKey === key) return;
  const durationMs = state.currentTrack?.durationMs || 0;
  const remainingMs = durationMs ? Math.max(0, durationMs - (state.positionMs || 0)) : Infinity;
  if (remainingMs <= 20000 || (state.positionMs || 0) >= 3500) {
    preloadTrackCoverNow(next);
    return;
  }
  if (state.playbackPhase === "playing") {
    const waitMs = Math.max(250, 3500 - (state.positionMs || 0));
    nextCoverPreloadTimer = setTimeout(() => {
      nextCoverPreloadTimer = null;
      if (state.nextTrack?.id === next.id) preloadTrackCoverNow(next);
    }, waitMs);
  }
}

function setBoundedMapEntry(map, key, value, maxEntries = 120) {
  if (!map) return;
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

function isMobilePlayerOpen() {
  return Boolean(mp.overlay && !mp.overlay.classList.contains("hidden") && mp.overlay.classList.contains("is-open"));
}

async function fetchArtistBriefCached(artistId) {
  const id = artistId ? String(artistId) : "";
  if (!id) return null;
  if (mobileArtistBriefCache.has(id)) return mobileArtistBriefCache.get(id);
  if (mobileArtistBriefInflight.has(id)) return mobileArtistBriefInflight.get(id);
  const pending = invoke("get_artist_brief", { artistId: id })
    .then((brief) => {
      if (brief) setBoundedMapEntry(mobileArtistBriefCache, id, brief, 80);
      return brief || null;
    })
    .finally(() => {
      mobileArtistBriefInflight.delete(id);
    });
  mobileArtistBriefInflight.set(id, pending);
  return pending;
}

function isMobileWavePlaying() {
  if (!compactViewport.matches || state.currentView !== "wave" || !state.currentTrack) {
    return false;
  }
  if (state.playbackPhase === "playing") return true;
  return mobileWaveWasPlaying && state.playbackPhase === "loading";
}

function coverUrl(uri, size = 200) {
  if (!uri) return "";
  return "https://" + uri.replace(/^https?:\/\//, "").replace("%%", `${size}x${size}`);
}

function splitTrackCoverSource(track, size = 200) {
  const isLocalFileCover = String(track?.id || "").startsWith("local:")
    && Boolean(track?.coverUri)
    && !/^https?:\/\//i.test(track.coverUri);
  const localPath = state.offlineTracks.get(String(track?.id))?.coverPath
    || (isLocalFileCover ? track.coverUri : "");
  const remoteUrl = isLocalFileCover ? "" : coverUrl(track?.coverUri || track?.albums?.[0]?.coverUri, size);
  return { localPath, remoteUrl };
}

function trackCoverUrl(track, size = 200) {
  const { localPath, remoteUrl } = splitTrackCoverSource(track, size);
  return localPath ? convertFileSrc(localPath) : remoteUrl;
}

function fmtTime(ms) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const contextMenuHome = el.contextMenu.parentElement;
const statusToastHome = el.statusToast.parentElement;
let toastTimer;

function showToast(msg, isInfo = false) {
  if (!el.appShell.classList.contains("hidden")) {
    el.statusToast.textContent = msg;
    el.statusToast.classList.toggle("info", isInfo);
    el.statusToast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.statusToast.classList.add("hidden"), 4500);
  } else {
    el.authError.textContent = msg;
    el.authError.classList.remove("hidden");
  }
}

function showError(msg) {
  showToast(msg, false);
}

// --- Логарифмическая кривая громкости ---
function sliderToActualVolume(sliderPct) {
  const normalized = Math.max(0, Math.min(1, sliderPct / 100));
  return Math.pow(normalized, 2.5);
}

function actualVolumeToSlider(actual) {
  const clamped = Math.max(0, Math.min(1, actual ?? 0.35));
  return Math.round(Math.pow(clamped, 1 / 2.5) * 100);
}

function applySliderVolume(sliderPct, sendToEngine = true) {
  const pct = Math.max(0, Math.min(100, Math.round(sliderPct)));
  if (pct > 0) state.lastNonZeroVolumePct = pct;

  el.volumeSlider.value = String(pct);
  el.volumeSlider.style.setProperty("--vol-pct", `${pct}%`);
  el.volumeSlider.setAttribute("aria-valuetext", `${pct}%`);
  el.volumePct.textContent = `${pct}%`;
  const volumeLevel = pct === 0 ? "muted" : pct < 35 ? "low" : "high";
  el.btnMute.dataset.volume = volumeLevel;
  el.btnMute.title = pct === 0 ? "Громкость: 0% (без звука)" : `Громкость: ${pct}%`;
  el.btnMute.setAttribute("aria-label", el.btnMute.title);
  el.lyricsVolumeSlider.value = el.volumeSlider.value;
  el.lyricsVolumeSlider.style.setProperty("--vol-pct", el.volumePct.textContent);
  el.lyricsVolumeSlider.setAttribute("aria-valuetext", el.volumePct.textContent);
  el.lyricsVolumePct.textContent = el.volumePct.textContent;
  el.lyricsVolumeToggle.dataset.volume = volumeLevel;

  if (sendToEngine) {
    invoke("set_volume", { volume: sliderToActualVolume(pct) }).catch(showError);
  }
}

// --- Навигация между экранами (независимо от очереди плеера) ---
function clearSidebarActive() {
  el.navLanding.classList.remove("active");
  el.navWave.classList.remove("active");
  el.navOffline.classList.remove("active");
  el.navCollection.classList.remove("active");
  el.navHistory?.classList.remove("active");
  state.activePlaylistKey = null;
  el.playlistsList.querySelectorAll(".playlist-item").forEach((n) => n.classList.remove("active"));
}

let searchTimer = null;

const AMBIENT_GRADIENTS = {
  liked: "radial-gradient(ellipse 68% 48% at 44% 0%, rgba(255, 64, 96, 0.15), transparent 72%)",
  collection: "radial-gradient(ellipse 68% 48% at 44% 0%, rgba(99, 102, 241, 0.15), transparent 72%)",
  playlist: "radial-gradient(ellipse 68% 48% at 44% 0%, var(--accent-tint), transparent 72%)",
  album: "radial-gradient(ellipse 68% 48% at 44% 0%, var(--accent-tint), transparent 72%)",
  artist: "radial-gradient(ellipse 68% 48% at 44% 0%, rgba(168, 85, 247, 0.15), transparent 72%)",
  search: "radial-gradient(ellipse 68% 48% at 44% 0%, rgba(255, 255, 255, 0.06), transparent 72%)",
};

function setViewAmbient(key, remember = true) {
  const bg = AMBIENT_GRADIENTS[key] || state.viewAmbient;
  if (remember) state.viewAmbient = bg;
  el.ambientBg.style.background = bg;
}

function syncSearchClearButton() {
  if (!el.btnClearSearch || !el.searchInput) return;
  el.btnClearSearch.hidden = !el.searchInput.value;
}

function clearSearchBoxForNavigation() {
  clearTimeout(searchTimer);
  state.searchRequestId = null;
  el.searchInput.value = "";
  syncSearchClearButton();
}

function screenPreferenceKey() {
  return `ym.ui.lastScreen.${state.uid}`;
}

function rememberScreen(screen) {
  if (state.uid === null) return;
  const { kind } = screen;
  let saved = { kind };
  if (kind === "playlist") {
    const { uid, kind: playlistKind, title } = screen.pl;
    saved.pl = { uid, kind: playlistKind, title };
  } else if (kind === "album") {
    const { id, title } = screen.album;
    saved.album = { id, title };
  } else if (kind === "artist") {
    const { id, name } = screen.artist;
    saved.artist = { id, name };
  } else if (kind === "search" || kind === "searchTracks") {
    saved = screen.query ? { kind: "search", query: screen.query } : { kind: "collection" };
  }
  saveUiPreference(screenPreferenceKey(), JSON.stringify(saved));
}

function restoreScreen() {
  try {
    const screen = JSON.parse(localStorage.getItem(screenPreferenceKey()));
    switch (screen?.kind) {
      case "landing":
      case "wave":
      case "offline":
      case "collection":
      case "recent":
        return screen;
      case "liked":
        return { kind: "collection" };
      case "playlist":
        if (Number.isSafeInteger(screen.pl?.uid) && Number.isSafeInteger(screen.pl?.kind)
            && typeof screen.pl.title === "string") return screen;
        break;
      case "album":
        if (typeof screen.album?.id === "string" && typeof screen.album.title === "string") return screen;
        break;
      case "artist":
        if (typeof screen.artist?.id === "string" && typeof screen.artist.name === "string") return screen;
        break;
      case "search":
        if (typeof screen.query === "string" && screen.query.trim()) return screen;
        break;
    }
  } catch {
    // Недоступное или повреждённое хранилище не мешает открывать приложение.
  }
  return { kind: "collection" };
}

function syncSearchBackButton() {
  if (!el.btnSearchBack) return;
  el.btnSearchBack.hidden = !(state.searchOpenedFromWave && state.currentScreen?.kind === "search");
}

const navHistory = {
  stack: [],
  index: -1,
  ignorePopCount: 0,
  idSeq: 0,
};

function cloneScreenForHistory(screen) {
  if (!screen || !screen.kind) return { kind: "collection" };
  switch (screen.kind) {
    case "playlist":
      return { kind: "playlist", pl: { ...screen.pl } };
    case "album":
      return { kind: "album", album: { ...screen.album } };
    case "artist":
      return { kind: "artist", artist: { ...screen.artist } };
    case "offline":
      return screen.savedPlaylist
        ? { kind: "offline", savedPlaylist: { ...screen.savedPlaylist } }
        : { kind: "offline" };
    case "collection":
      return screen.section ? { kind: "collection", section: screen.section } : { kind: "collection" };
    case "search":
      return { kind: "search", query: String(screen.query || "") };
    case "searchTracks":
      return {
        kind: "searchTracks",
        query: String(screen.query || ""),
        tracks: Array.isArray(screen.tracks) ? screen.tracks.slice() : [],
      };
    default:
      return { kind: screen.kind };
  }
}

function navScreenKey(screen) {
  if (!screen) return "";
  switch (screen.kind) {
    case "playlist":
      return `playlist:${screen.pl?.uid ?? ""}:${screen.pl?.kind ?? ""}`;
    case "album":
      return `album:${screen.album?.id ?? ""}`;
    case "artist":
      return `artist:${screen.artist?.id ?? ""}`;
    case "offline":
      return screen.savedPlaylist ? `offline:${savedPlaylistKey(screen.savedPlaylist)}` : "offline";
    case "collection":
      return `collection:${screen.section || ""}`;
    case "search":
      return `search:${String(screen.query || "").trim()}`;
    case "searchTracks":
      return `searchTracks:${String(screen.query || "").trim()}:${screen.tracks?.length ?? 0}`;
    default:
      return String(screen.kind || "");
  }
}

function recordScreenHistory(screen, { fromHistory = false, replaceHistory = false } = {}) {
  if (mobileApp || fromHistory) return;
  const snapshot = cloneScreenForHistory(screen);
  if (replaceHistory || navHistory.index < 0) {
    const id = ++navHistory.idSeq;
    navHistory.stack = [{ id, screen: snapshot }];
    navHistory.index = 0;
    try {
      window.history.replaceState({ ymNavId: id }, "");
    } catch {}
    return;
  }
  const current = navHistory.stack[navHistory.index];
  if (current?.screen?.kind === "search" && snapshot.kind === "search") {
    navHistory.stack[navHistory.index] = { id: current.id, screen: snapshot };
    try {
      window.history.replaceState({ ymNavId: current.id }, "");
    } catch {}
    return;
  }
  if (navScreenKey(current?.screen) === navScreenKey(snapshot)) return;
  navHistory.stack = navHistory.stack.slice(0, navHistory.index + 1);
  if (navHistory.stack.length >= 100) {
    navHistory.stack.shift();
  }
  const id = ++navHistory.idSeq;
  navHistory.stack.push({ id, screen: snapshot });
  navHistory.index = navHistory.stack.length - 1;
  try {
    window.history.pushState({ ymNavId: id }, "");
  } catch {}
}

function resetNavHistory() {
  navHistory.stack = [];
  navHistory.index = -1;
  navHistory.ignorePopCount = 0;
}

function handleMouseSideNavigation(delta) {
  if (mobileApp || state.uid === null || el.appShell.classList.contains("hidden")) return;
  if (delta < 0) {
    if (!el.contextMenu.classList.contains("hidden")) {
      hideContextMenu();
      return;
    }
    if (!el.playlistMenu.classList.contains("hidden")) {
      closePlaylistMenu(false);
      return;
    }
    if (el.commandPalette?.open) {
      el.commandPalette.close();
      return;
    }
    if (el.quoteCardDialog?.open) {
      el.quoteCardDialog.close();
      return;
    }
    if (el.localInfoDialog?.open) {
      el.localInfoDialog.close();
      return;
    }
    if (!el.eqModal.classList.contains("hidden")) {
      closeSoundSettings();
      return;
    }
    if (el.settingsModal.open) {
      el.settingsModal.close();
      return;
    }
    if (el.logsModal.open) {
      el.logsModal.close();
      return;
    }
    if (el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing")) {
      closeLyricsOverlay();
      return;
    }
  } else if (
    el.settingsModal.open
    || el.logsModal.open
    || el.playlistDialog.open
    || el.localInfoDialog?.open
    || el.quoteCardDialog?.open
    || el.commandPalette?.open
    || !el.eqModal.classList.contains("hidden")
  ) {
    return;
  }

  const targetIdx = navHistory.index + delta;
  if (targetIdx < 0 || targetIdx >= navHistory.stack.length) return;
  navHistory.index = targetIdx;
  const entry = navHistory.stack[targetIdx];
  openScreen(entry.screen, { fromHistory: true });
  navHistory.ignorePopCount += 1;
  try {
    window.history.go(delta);
  } catch {
    navHistory.ignorePopCount = Math.max(0, navHistory.ignorePopCount - 1);
  }
}

function unloadHiddenScreenImages(root) {
  if (!root) return;
  root.querySelectorAll("img[src]").forEach((img) => {
    const src = img.getAttribute("src");
    if (src && !src.startsWith("data:")) {
      img.dataset.deferredSrc = src;
      img.removeAttribute("src");
    }
  });
}

function restoreScreenImages(root) {
  if (!root) return;
  root.querySelectorAll("img[data-deferred-src]").forEach((img) => {
    const src = img.dataset.deferredSrc;
    delete img.dataset.deferredSrc;
    if (src) img.setAttribute("src", src);
  });
}

function openScreen(screen, options = {}) {
  mobileHooks.beforeOpenScreen?.(screen);
  closeMobilePlayer(true);
  if (state.webFreeMode && screen.kind === "offline") screen = { kind: "landing" };
  recordScreenHistory(screen, options);
  closeProfilePopover(false);
  hideContextMenu();
  closePlaylistMenu();
  clearTrackSelection?.();
  if (screen.kind === "wave") {
    // Release decoded image bitmaps in hidden heavy views while sitting on My Wave.
    unloadHiddenScreenImages(document.getElementById("landing-view"));
    unloadHiddenScreenImages(document.getElementById("collection-view"));
  } else if (screen.kind === "landing") {
    restoreScreenImages(document.getElementById("landing-view"));
  } else if (screen.kind === "collection") {
    restoreScreenImages(document.getElementById("collection-view"));
  }
  if (screen.kind !== "search") state.searchOpenedFromWave = false;
  state.currentScreen = screen;
  syncSearchBackButton();
  state.browseRequestId = null;
  state.browsePage = 0;
  state.browseHasMore = false;
  state.playlistView = null;
  el.btnLikedBack.classList.toggle("hidden", screen.kind !== "liked" && screen.kind !== "recent");
  el.likedToolbar.classList.toggle("hidden", screen.kind !== "liked");
  if (screen.kind !== "liked") el.likedFilterEmpty.classList.add("hidden");
  el.btnDeletePlaylist.classList.toggle("hidden", screen.kind !== "playlist" || !isOwnPlaylist(screen.pl));
  const isOfflineRoot = screen.kind === "offline" && !screen.savedPlaylist;
  if (el.offlineSourceTabs) {
    el.offlineSourceTabs.classList.toggle("hidden", mobileApp || !isOfflineRoot);
    el.offlineSourceTabs.querySelectorAll("[data-offline-tab]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.offlineTab === state.offlineTab));
    });
  }
  el.btnClearOffline.classList.toggle("hidden", !isOfflineRoot || (!mobileApp && state.offlineTab === "local"));
  if (el.btnAddLocalFiles) el.btnAddLocalFiles.classList.toggle("hidden", mobileApp || !isOfflineRoot || state.offlineTab !== "local");
  if (el.btnClearLocal) el.btnClearLocal.classList.toggle("hidden", mobileApp || !isOfflineRoot || state.offlineTab !== "local");
  if (el.btnClearRecent) el.btnClearRecent.classList.toggle("hidden", screen.kind !== "recent" || !state.recentTracks.length);
  if (el.btnLocalFolderMode) el.btnLocalFolderMode.classList.toggle("hidden", mobileApp || !isOfflineRoot || state.offlineTab !== "local");
  el.offlinePlaylists.classList.add("hidden");
  el.offlineEmpty.classList.add("hidden");
  if (el.btnHeroPlayLabel) el.btnHeroPlayLabel.textContent = ["offline", "liked", "recent"].includes(screen.kind) ? "Слушать всё" : "Слушать";
  el.btnMoreArtistTracks.classList.add("hidden");
  syncOfflinePlaylistControls();
  syncHeroPinButton();
  rememberScreen(screen);
  if (screen.kind !== "search") state.lastNonSearchScreen = screen;

  switch (screen.kind) {
    case "landing":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navLanding.classList.add("active");
      setViewAmbient("collection");
      setActiveView("landing");
      requestLanding();
      break;
    case "wave":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navWave.classList.add("active");
      renderWaveView();
      setActiveView("wave");
      break;
    case "liked":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navCollection.classList.add("active");
      syncSidebarPinnedActive();
      state.activeBrowseSource = "liked";
      syncLikedFilterUi();
      setViewAmbient("liked");
      syncHeroHeader();
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      if (state.likedTracks.length) {
        state.browseTracks = state.likedTracks.filter((track) => state.likedIds.has(String(track.id)));
        renderTracks();
        requestBrowse("load_liked", { autoplay: false }, true);
      } else {
        state.browseTracks = [];
        renderTracks();
        requestBrowse("load_liked", { autoplay: false });
      }
      break;
    case "offline":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navOffline.classList.add("active");
      if (screen.savedPlaylist) {
        state.activeBrowseSource = savedPlaylistKey(screen.savedPlaylist);
      } else {
        state.activeBrowseSource = "offline";
      }
      setViewAmbient("collection");
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      renderOfflineTracks();
      refreshOfflineLibrary();
      if (!mobileApp) {
        invoke("list_local_files").then((tracks) => {
          state.localFiles = Array.isArray(tracks) ? tracks : [];
          if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
        }).catch(() => {});
      }
      break;
    case "collection":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navCollection.classList.add("active");
      state.collectionSection = screen.section || null;
      setViewAmbient("collection", false);
      renderCollectionView();
      setActiveView("collection");
      if (state.collectionSection === null) el.collectionView.scrollTop = 0;
      if (!state.collectionMediaLoaded && state.collectionRequestId === null) {
        requestCollectionMedia(false);
      }
      if (!state.likedLoaded && state.likedRequestId === null) {
        requestLikes();
      }
      break;
    case "recent":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      if (!mobileApp && el.navHistory) el.navHistory.classList.add("active");
      else el.navCollection.classList.add("active");
      syncSidebarPinnedActive();
      state.activeBrowseSource = "recent";
      state.browseTracks = state.recentTracks.slice();
      setViewAmbient("collection");
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      renderTracks();
      syncHeroPinButton();
      break;
    case "playlist":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.activePlaylistKey = `${screen.pl.uid}:${screen.pl.kind}`;
      state.activeBrowseSource = `playlist:${screen.pl.uid}:${screen.pl.kind}`;
      syncSidebarPinnedActive();
      state.browseTracks = [];
      setViewAmbient("playlist");
      syncHeroHeader();
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      requestBrowse("load_playlist", { uid: screen.pl.uid, kind: screen.pl.kind, autoplay: false });
      break;
    case "album":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.activeBrowseSource = `album:${screen.album.id}`;
      syncSidebarPinnedActive();
      state.browseTracks = [];
      setViewAmbient("album");
      syncHeroHeader();
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      requestBrowse("load_album", { albumId: screen.album.id });
      break;
    case "artist":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      syncSidebarPinnedActive();
      state.activeBrowseSource = `artist:${screen.artist.id}`;
      state.browseTracks = [];
      setViewAmbient("artist");
      syncHeroHeader();
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      requestBrowse("load_artist", { artistId: screen.artist.id, page: 0 });
      fetchArtistBriefCached(screen.artist.id).then((brief) => {
        if (brief?.artist) {
          const artistPin = pinFromArtist({ ...(screen.artist || {}), ...brief.artist });
          if (artistPin) syncPinnedMetadataAndApiPins([{ item: artistPin }]);
        }
        if (state.currentScreen?.kind === "artist" && String(state.currentScreen.artist?.id) === String(screen.artist.id)) {
          syncHeroPinButton();
          syncHeroHeader();
        }
      }).catch(() => {});
      break;
    case "search":
      clearTimeout(searchTimer);
      if (el.searchInput.value.trim() !== screen.query) {
        el.searchInput.value = screen.query;
      }
      syncSearchClearButton();
      state.lastSearchQuery = screen.query;
      setViewAmbient("search", false);
      setActiveView("search");
      if (screen.results) {
        state.lastSearchResults = screen.results;
        renderSearchResults(screen.results);
      } else if (screen.query && screen.query === state.lastSearchQuery && state.lastSearchResults) {
        renderSearchResults(state.lastSearchResults);
      } else if (!screen.query.trim()) {
        showSearchStatus("Введите запрос для поиска треков, альбомов, исполнителей и плейлистов");
      } else {
        showSearchStatus("Поиск…");
        requestCatalog("search", { query: screen.query, page: 0 }, "searchRequestId");
      }
      break;
    case "searchTracks":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.browseRequestId = null;
      state.activeBrowseSource = "search";
      state.browseTracks = screen.tracks;
      setViewAmbient("search");
      setActiveView("queue");
      el.queuePanel.scrollTop = 0;
      renderTracks();
      break;
  }
  mobileHooks.afterOpenScreen?.(screen);
  featuresHooks.afterOpenScreen?.(screen);
}

function placePlayerDock() {
  const inMobileWave = compactViewport.matches && state.currentView === "wave";
  const inMobileWavePaused = inMobileWave && !isMobileWavePlaying();
  const hideEmptyMobileMini = compactViewport.matches && state.currentView !== "wave" && !state.currentTrack;
  const desktopBar = !mobileApp && !compactViewport.matches;
  const desktopWaveDock = desktopBar && state.currentView === "wave";
  const desktopPanel = desktopBar && state.currentView !== "wave";
  const parent = desktopWaveDock ? el.mainContent : desktopBar ? el.appShell : inMobileWave ? el.mobileWavePlayer : el.mainContent;
  if (el.playerDock.parentElement !== parent) parent.appendChild(el.playerDock);
  el.playerDock.classList.toggle("hidden", hideEmptyMobileMini);

  el.playerDock.classList.toggle("desktop-player-panel", desktopPanel);
  if (desktopBar !== el.playerDock.classList.contains("desktop-player-bar")) {
    el.playerDock.classList.toggle("desktop-player-bar", desktopBar);
    if (desktopBar) {
      el.desktopPlayerTrack.append(el.waveCoverDock, el.trackCapsuleLabel, el.btnNpLike, el.waveDislikeBtn);
      el.desktopPlayerCenter.prepend(el.transportControls);
      el.desktopPlayerSeekRow.append(el.timeElapsed, el.seekWrap, el.timeTotal);
      const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
      if (dockTuneBtn) el.desktopPlayerTools.append(el.playerMoreBox, el.volumeBox, dockTuneBtn);
      else el.desktopPlayerTools.append(el.playerMoreBox, el.volumeBox);
    } else {
      const mobilePauseBtn = el.playerBar.querySelector("#btn-wave-mobile-pause");
      el.playerDock.prepend(el.waveCoverDock);
      el.trackCapsuleTime.append(el.timeElapsed, el.trackCapsuleTimeSep, el.timeTotal);
      el.trackCapsuleContent.append(el.trackCapsuleLabel, el.trackCapsuleTime);
      el.playerBar.prepend(el.volumeBox, el.waveDislikeBtn);
      if (mobilePauseBtn) {
        mobilePauseBtn.after(el.seekWrap, el.btnNpLike, el.playerMoreBox, el.transportControls);
      } else {
        el.desktopPlayerCenter.before(el.seekWrap, el.btnNpLike, el.playerMoreBox, el.transportControls);
      }
      const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
      if (dockTuneBtn) el.playerMoreBox.before(dockTuneBtn);
    }
    setMainVolumeOpen(false);
  }
  if (desktopBar) {
    syncInlineVolumeState();
    syncMiniPlayerClearance();
    return;
  }
  if (inMobileWavePaused) {
    if (el.btnNpLike.parentElement !== el.seekWrap) el.seekWrap.appendChild(el.btnNpLike);
  } else if (el.btnNpLike.parentElement !== el.playerBar) {
    el.seekWrap.after(el.btnNpLike);
  }
  syncInlineVolumeState();
  syncMiniPlayerClearance();
}

function syncTopbarScroll() {
  if (!el.topbar) return;
  const activeScroller = state.currentView === "landing" ? el.landingView
    : state.currentView === "collection" ? el.collectionView
    : state.currentView === "queue" ? el.queuePanel
    : state.currentView === "search" ? el.searchPanel
    : null;
  el.topbar.classList.toggle("is-scrolled", Boolean(activeScroller && activeScroller.scrollTop > 4));
}

for (const scroller of [el.landingView, el.collectionView, el.queuePanel, el.searchPanel]) {
  scroller?.addEventListener("scroll", syncTopbarScroll, { passive: true });
}

function setActiveView(view) {
  if (view !== "wave") closeWaveSettings(true);
  if (view !== "search") {
    clearTimeout(searchTimer);
    state.searchRequestId = null;
  }
  state.currentView = view;
  el.appShell.dataset.view = view;
  if (view === "wave") renderWaveView();
  else placePlayerDock();
  if (mobileApp) renderMediaIsland(state.currentTrack, state.playbackPhase);
  el.waveView.classList.toggle("hidden", view !== "wave");
  el.collectionView.classList.toggle("hidden", view !== "collection");
  el.queuePanel.classList.toggle("hidden", view !== "queue");
  el.searchPanel.classList.toggle("hidden", view !== "search");
  el.landingView.classList.toggle("hidden", view !== "landing");
  el.ambientBg.style.opacity = view === "wave" ? "0" : "1";
  syncTopbarScroll();
  syncGlassReflection();
  syncWaveAnimation();
}

const CATALOG_DB_NAME = "ym-catalog";
const CATALOG_STORE_NAME = "snapshots";
const catalogSnapshots = new Map();
let catalogDbPromise = null;

function openCatalogDatabase() {
  if (!window.indexedDB) return Promise.resolve(null);
  if (!catalogDbPromise) {
    catalogDbPromise = new Promise((resolve) => {
      try {
        const request = window.indexedDB.open(CATALOG_DB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(CATALOG_STORE_NAME)) {
            db.createObjectStore(CATALOG_STORE_NAME, { keyPath: "key" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return catalogDbPromise;
}

function catalogSnapshotKey(uid, key) {
  return uid == null || !key ? "" : `${uid}:${key}`;
}

async function loadCatalogSnapshot(uid, key) {
  const fullKey = catalogSnapshotKey(uid, key);
  if (!fullKey) return null;
  if (catalogSnapshots.has(fullKey)) return catalogSnapshots.get(fullKey);
  const db = await openCatalogDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CATALOG_STORE_NAME, "readonly");
      const req = tx.objectStore(CATALOG_STORE_NAME).get(fullKey);
      req.onsuccess = () => {
        const value = req.result?.value ?? null;
        if (value !== null) setBoundedMapEntry(catalogSnapshots, fullKey, value, 40);
        resolve(value);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function saveCatalogSnapshot(key, value, uid = state.uid) {
  const fullKey = catalogSnapshotKey(uid, key);
  if (!fullKey) return;
  setBoundedMapEntry(catalogSnapshots, fullKey, value, 40);
  openCatalogDatabase().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(CATALOG_STORE_NAME, "readwrite");
      tx.objectStore(CATALOG_STORE_NAME).put({ key: fullKey, value });
    } catch {
      // Локальный кэш каталога необязателен для работы приложения.
    }
  });
}

function deleteCatalogSnapshot(key, uid = state.uid) {
  const fullKey = catalogSnapshotKey(uid, key);
  if (!fullKey) return;
  catalogSnapshots.delete(fullKey);
  openCatalogDatabase().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(CATALOG_STORE_NAME, "readwrite");
      tx.objectStore(CATALOG_STORE_NAME).delete(fullKey);
    } catch {
      // Ошибка удаления кэша некритична.
    }
  });
}

function requestCatalog(command, args, requestKey) {
  const requestId = ++state.nextRequestId;
  state[requestKey] = requestId;
  invoke(command, { ...args, requestId }).catch((error) => {
    if (state[requestKey] === requestId) {
      state[requestKey] = null;
      syncPaginationControls();
      showError(error);
    }
  });
  return requestId;
}

function applyLikedCatalog(rawTracks, authoritative = true) {
  let tracks = Array.isArray(rawTracks) ? [...rawTracks] : [];
  state.likedIds = new Set(tracks.map((track) => String(track.id)));
  const changes = new Map([...state.pendingLikedChanges, ...state.pendingLikeEdits]);
  for (const [trackId, change] of changes) {
    tracks = updateLikedTracks(tracks, trackId, change);
    if (change.liked) state.likedIds.add(trackId);
    else state.likedIds.delete(trackId);
  }
  if (authoritative) state.pendingLikedChanges.clear();
  state.likedTracks = tracks;
  state.likedLoaded = true;
  state.likedCount = state.likedIds.size;
  renderCollectionLikedSection();
  if (state.activeBrowseSource === "liked") {
    state.browseTracks = tracks.filter((track) => state.likedIds.has(String(track.id)));
    if (state.currentView === "queue") renderTracks();
  }
  syncTrackLikeButtonsForAll();
  renderNowPlayingLike();
  renderWaveView();
  if (state.currentView === "collection" && !state.likedArtists.length) renderCollectionArtists();
  return tracks;
}

function requestLikes() {
  const uid = state.uid;
  if (uid === null) return;
  state.pendingLikedChanges.clear();
  const requestId = requestCatalog("load_liked", { autoplay: false }, "likedRequestId");
  loadCatalogSnapshot(uid, "liked").then((snapshot) => {
    if (state.uid !== uid || state.likedRequestId !== requestId || state.appliedLikedRequestId === requestId) return;
    if (Array.isArray(snapshot?.tracks)) applyLikedCatalog(snapshot.tracks, false);
  });
}

function requestCollectionMedia(force = false) {
  const uid = state.uid;
  if (uid === null) return;
  if (!force && state.collectionRequestId !== null) return;
  const requestId = requestCatalog("load_collection_media", {}, "collectionRequestId");
  renderCollectionRefreshState();
  if (!state.collectionMediaLoaded) {
    loadCatalogSnapshot(uid, "collection-media").then((snapshot) => {
      if (state.uid !== uid || state.collectionRequestId !== requestId || state.collectionMediaLoaded) return;
      if (snapshot && typeof snapshot === "object") {
        state.likedArtists = Array.isArray(snapshot.artists) ? snapshot.artists : [];
        state.likedAlbums = Array.isArray(snapshot.albums) ? snapshot.albums : [];
        state.upcomingAlbums = Array.isArray(snapshot.upcomingAlbums) ? snapshot.upcomingAlbums : [];
        if (state.currentView === "collection") {
          renderCollectionArtists();
          renderCollectionAlbums();
        }
      }
    });
  }
}

function requestBrowse(command, args = {}, keepTracks = false) {
  const uid = state.uid;
  if (!keepTracks) {
    state.browseTracks = [];
    renderTracks();
  }
  const requestId = requestCatalog(command, args, "browseRequestId");
  if (command === "load_liked") {
    state.pendingLikedChanges.clear();
    state.likedRequestId = requestId;
  }
  const snapshotSource = command === "load_liked"
    ? "liked"
    : command === "load_playlist"
      ? `playlist:${args.uid}:${args.kind}`
      : null;
  if (!keepTracks && snapshotSource && uid !== null) {
    loadCatalogSnapshot(uid, snapshotSource).then((snapshot) => {
      if (state.uid !== uid || state.currentView !== "queue") return;
      if (state.browseRequestId !== requestId || state.activeBrowseSource !== snapshotSource) return;
      if (state.appliedBrowseRequestId === requestId || !Array.isArray(snapshot?.tracks)) return;
      let tracks = snapshot.tracks;
      if (snapshotSource === "liked" && state.likedRequestId === requestId && state.appliedLikedRequestId !== requestId) {
        tracks = applyLikedCatalog(tracks, false).filter((track) => state.likedIds.has(String(track.id)));
      }
      state.playlistView = snapshot.playlist ?? null;
      state.browseTracks = tracks;
      renderTracks();
    });
  }
}

// Палитра обложки общая для Волны и полноэкранного текста.
let coverPalette = null;
let coverPaletteNeutral = false;
const coverPaletteCache = new Map();
let wavePaletteKey = "";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const waveVisual = new WaveVisualizer(el.waveCloud, el.waveView);
const waveMotion = {
  subscribed: false,
  revision: Date.now() * 1000,
};

function readUiPreference(key, options, fallback) {
  try {
    const value = localStorage.getItem(key);
    return options.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function saveUiPreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The in-memory choice still applies. */ }
}

function readThemeColor(key, fallback) {
  try {
    const color = localStorage.getItem(key);
    return /^#[\da-f]{6}$/i.test(color) ? color.toUpperCase() : fallback;
  } catch {
    return fallback;
  }
}

const defaultAccent = getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim().toUpperCase();
let baseTheme = readUiPreference("ym.ui.baseTheme", ["midnight", "oled", "graphite", "vinyl"], "midnight");
let customThemeEnabled = readUiPreference("customThemeEnabled", ["true", "false"], "false") === "true";
let customThemeColor = readThemeColor("customThemeColor", defaultAccent);
let customThemeSwatch = readThemeColor("customThemeSwatch", null);
let replacePlayerColors = readUiPreference("replacePlayerColors", ["true", "false"], "false") === "true";
let themePlayerPalette = null;

let waveMode = readUiPreference("ym.wave.mode", ["simple", "reactive"], "reactive");
let waveStyle = readUiPreference("ym.wave.style", ["webgl", "2d", "minimal", "jellyfish"], "webgl");
let waveSettingsPosition = readUiPreference("ym.wave.settingsPosition", ["left", "center", "right"], "right");
const waveManualPositionKey = "ym.wave.settingsManualPosition";
let waveManualPosition = readWaveManualPosition();
let waveDrag = null;
const chartLayoutKey = "ym.landing.chartLayout";
let chartLayout = readUiPreference(chartLayoutKey, ["list", "columns", "tiles"], "list");
let chartExpanded = false;
let chartAnimation = null;
let disableWaveAnimation = readUiPreference("disableWaveAnimation", ["true", "false"],
  String(readUiPreference("ym.wave.animation", ["on", "off"], "on") === "off")) === "true";
let adaptiveBackground = readUiPreference("ym.ui.adaptiveBackground", ["on", "off"], "on") === "on";
const uiScaleKey = "ym.ui.scale";
const uiScaleOptions = mobileApp ? ["90", "100", "110"] : Array.from({ length: 76 }, (_, index) => String(index + 75));
let uiScale = Number(readUiPreference(uiScaleKey, uiScaleOptions, "100"));

function layoutScale() {
  return mobileApp || compactViewport.matches ? 1 : uiScale / 100;
}

function layoutRect(element) {
  const { x, y, width, height } = element.getBoundingClientRect();
  const scale = layoutScale();
  return new DOMRect(x / scale, y / scale, width / scale, height / scale);
}
let waveSettingsCommand = Promise.resolve();

const sidebarPreferenceKey = "ym.ui.sidebarCollapsed";
const sidebarSideKey = "ym_sidebar_side";
let sidebarSide = readUiPreference(sidebarSideKey, ["left", "right"], "left");

function renderSidebarSide() {
  el.appShell.classList.toggle("sidebar-right", sidebarSide === "right");
  document.querySelectorAll("[data-sidebar-side]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.sidebarSide === sidebarSide));
  });
  el.profilePopover.dataset.side = sidebarSide;
  if (isProfilePopoverOpen()) positionProfilePopover();
  if (el.wavePills.matches(":popover-open")) positionWaveSettings();
}

function setSidebarSide(side) {
  sidebarSide = side === "right" ? "right" : "left";
  saveUiPreference(sidebarSideKey, sidebarSide);
  renderSidebarSide();
}

function setSidebarCollapsed(collapsed) {
  el.sidebar.classList.toggle("is-collapsed", collapsed);
  el.sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  el.sidebarToggle.title = collapsed ? "Развернуть боковую панель" : "Свернуть боковую панель";
  el.sidebarToggle.setAttribute("aria-label", el.sidebarToggle.title);
  if (isProfilePopoverOpen()) positionProfilePopover();
}

function isProfilePopoverOpen() {
  return el.profilePopover.classList.contains("is-open");
}

function setProfileSignoutConfirm(confirming) {
  el.profileActionSignout.classList.toggle("hidden", confirming);
  el.profileSignoutConfirm.classList.toggle("hidden", !confirming);
  if (isProfilePopoverOpen()) positionProfilePopover();
}

function positionProfilePopover() {
  if (!isProfilePopoverOpen() || el.appShell.classList.contains("hidden")) return;
  if (compactViewport.matches) {
    el.profilePopover.style.removeProperty("left");
    el.profilePopover.style.removeProperty("bottom");
    return;
  }
  const triggerRect = layoutRect(el.profileTrigger);
  if (!triggerRect.width && !triggerRect.height) return;

  const margin = 16;
  const gap = 10;
  const { offsetWidth: width, offsetHeight: height } = el.profilePopover;
  const isRight = sidebarSide === "right";

  let left = isRight ? triggerRect.right - width : triggerRect.left;
  left = Math.max(margin, Math.min(left, window.innerWidth / layoutScale() - width - margin));

  const viewportHeight = window.innerHeight / layoutScale();
  const preferredBottom = viewportHeight - triggerRect.top + gap;
  const bottom = Math.max(margin, Math.min(preferredBottom, viewportHeight - height - margin));

  el.profilePopover.style.left = `${Math.round(left)}px`;
  el.profilePopover.style.bottom = `${Math.round(bottom)}px`;
  el.profilePopover.dataset.side = isRight ? "right" : "left";
}

function openProfilePopover(focusInside = false) {
  closeWaveSettings();
  hideContextMenu();
  setPlayerMoreOpen(false);
  setMainVolumeOpen(false);
  setProfileSignoutConfirm(false);

  el.profilePopover.inert = false;
  el.profilePopover.setAttribute("aria-hidden", "false");
  el.profileTrigger.setAttribute("aria-expanded", "true");
  el.profilePopover.classList.add("is-open");
  el.profilePopover.scrollTop = 0;
  positionProfilePopover();
  mobileHooks.onProfileOpen?.();

  if (focusInside) {
    el.profilePopoverClose.focus({ preventScroll: true });
  } else {
    el.profilePopover.focus({ preventScroll: true });
  }
}

function closeProfilePopover(restoreFocus = false) {
  if (!isProfilePopoverOpen()) return;
  el.profileTrigger.setAttribute("aria-expanded", "false");
  if (restoreFocus) {
    el.profileTrigger.focus({ preventScroll: true });
  } else if (el.profilePopover.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  el.profilePopover.classList.remove("is-open");
  el.profilePopover.inert = true;
  el.profilePopover.setAttribute("aria-hidden", "true");
  setProfileSignoutConfirm(false);
  mobileHooks.onSheetClose?.(el.profilePopover);
}

function renderProfile(profile) {
  state.profile = profile || null;
  if (!profile) {
    el.userName.textContent = "Профиль";
    el.userBadge.textContent = "";
    el.profileAvatar.classList.remove("is-plus");
    el.profileTrigger.title = "Профиль";
    el.profileTrigger.setAttribute("aria-label", "Профиль");
    el.profileInitial.textContent = "YM";
    el.profileImage.classList.add("hidden");
    el.profileImage.removeAttribute("src");

    el.profilePopoverName.textContent = "Профиль";
    el.profilePopoverMeta.textContent = "";
    el.profilePopoverMeta.classList.add("hidden");
    el.profilePopoverInitial.textContent = "YM";
    el.profilePopoverAvatar.classList.remove("is-plus");
    el.profilePopoverPlus.classList.remove("is-active");
    el.profilePopoverPlusLabel.textContent = "Подключить Плюс";
    el.profilePopoverImage.classList.add("hidden");
    delete el.profilePopoverImage.dataset.fallbackSrc;
    el.profilePopoverImage.removeAttribute("src");

    el.settingsAccountName.textContent = "Профиль";
    el.settingsAccountInfo.textContent = "";
    return;
  }

  const displayName = profile.publicName || profile.login || `ID ${profile.uid}`;
  const initial = [...displayName.trim()][0]?.toLocaleUpperCase() || "YM";
  const hasPlus = Boolean(profile.hasPlus);
  const badgeText = hasPlus ? "Плюс активен" : "Без подписки";
  const emailPart = profile.email && profile.email !== displayName ? profile.email : null;
  const loginPart = profile.login && profile.login !== displayName && profile.login !== emailPart
    ? `@${profile.login}` : null;
  const metaText = [loginPart, `ID ${profile.uid}`, profile.maskedPhone].filter(Boolean).join(" · ");

  el.userName.textContent = displayName;
  el.userBadge.textContent = badgeText;
  el.profileAvatar.classList.toggle("is-plus", hasPlus);
  el.profileTrigger.title = displayName;
  el.profileTrigger.setAttribute("aria-label", `Профиль: ${displayName}`);
  el.profileInitial.textContent = initial;

  el.profilePopoverName.textContent = displayName;
  el.profilePopoverMeta.textContent = metaText;
  el.profilePopoverMeta.classList.toggle("hidden", !metaText);
  el.profilePopoverInitial.textContent = initial;
  el.profilePopoverAvatar.classList.toggle("is-plus", hasPlus);
  el.profilePopoverPlus.classList.toggle("is-active", hasPlus);
  el.profilePopoverPlusLabel.textContent = hasPlus ? "Плюс • Подписка активна" : "Подключить Плюс";
  positionProfilePopover();

  el.settingsAccountName.textContent = displayName;
  el.settingsAccountInfo.textContent = [emailPart, loginPart, `ID ${profile.uid}`, badgeText].filter(Boolean).join(" · ");

  if (profile.avatarId) {
    const avatarPath = profile.avatarId.split("/").map(encodeURIComponent).join("/");
    const urlSmall = `https://avatars.yandex.net/get-yapic/${avatarPath}/islands-68`;
    const urlLarge = `https://avatars.yandex.net/get-yapic/${avatarPath}/islands-200`;
    el.profileImage.classList.add("hidden");
    el.profileImage.src = urlSmall;
    el.profilePopoverImage.classList.add("hidden");
    el.profilePopoverImage.dataset.fallbackSrc = urlSmall;
    el.profilePopoverImage.src = urlLarge;
  } else {
    el.profileImage.classList.add("hidden");
    el.profileImage.removeAttribute("src");
    el.profilePopoverImage.classList.add("hidden");
    delete el.profilePopoverImage.dataset.fallbackSrc;
    el.profilePopoverImage.removeAttribute("src");
  }
}

renderSidebarSide();
setSidebarCollapsed(readUiPreference(sidebarPreferenceKey, ["true", "false"], "false") === "true");
el.sidebarToggle.onclick = () => {
  const collapsed = !el.sidebar.classList.contains("is-collapsed");
  setSidebarCollapsed(collapsed);
  saveUiPreference(sidebarPreferenceKey, String(collapsed));
};
el.sidebar.addEventListener("transitionend", (event) => {
  if (event.target === el.sidebar && event.propertyName === "width" && isProfilePopoverOpen()) {
    positionProfilePopover();
  }
});

el.profileTrigger.onclick = (event) => {
  event.stopPropagation();
  if (isProfilePopoverOpen()) closeProfilePopover(false);
  else openProfilePopover(event.detail === 0);
};
el.profilePopoverClose.onclick = () => closeProfilePopover(true);
el.profileActionSettings.onclick = () => openSettingsModal();
el.profileActionAppearance.onclick = () => openSettingsModal("interface");
el.profilePopover.addEventListener("click", (event) => {
  const side = event.target.closest("[data-sidebar-side]")?.dataset.sidebarSide;
  if (side) setSidebarSide(side);
  const destination = event.target.closest("[data-profile-destination]")?.dataset.profileDestination;
  if (destination) {
    closeProfilePopover(true);
    invoke("open_profile_link", { destination }).catch(showError);
  }
});
el.profileActionSignout.onclick = () => {
  setProfileSignoutConfirm(true);
  el.profileSignoutCancel.focus();
};
el.profileSignoutCancel.onclick = () => {
  setProfileSignoutConfirm(false);
  el.profileActionSignout.focus();
};
el.profileSignoutSubmit.onclick = () => {
  el.profileSignoutSubmit.disabled = true;
  invoke("sign_out").catch((err) => {
    el.profileSignoutSubmit.disabled = false;
    showError(err);
  });
};

el.profileImage.onload = () => el.profileImage.classList.remove("hidden");
el.profileImage.onerror = () => el.profileImage.classList.add("hidden");
el.profilePopoverImage.onload = () => el.profilePopoverImage.classList.remove("hidden");
el.profilePopoverImage.onerror = () => {
  const fallbackSrc = el.profilePopoverImage.dataset.fallbackSrc;
  if (fallbackSrc) {
    delete el.profilePopoverImage.dataset.fallbackSrc;
    el.profilePopoverImage.src = fallbackSrc;
  } else {
    el.profilePopoverImage.classList.add("hidden");
  }
};

function coverColor(value) {
  const match = typeof value === "string" && /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  return match ? "#" + match[1] : null;
}

function waveHexToRgb(color) {
  const hex = color.slice(1);
  return hex.length === 3
    ? Array.from(hex, (digit) => parseInt(digit.repeat(2), 16))
    : [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

function activeAccent() {
  return customThemeEnabled ? customThemeColor : defaultAccent;
}

function applyBaseTheme() {
  document.documentElement.dataset.baseTheme = baseTheme;
}

function applyTheme() {
  applyBaseTheme();
  const accent = activeAccent();
  const rgb = waveHexToRgb(accent);
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const lightIcon = luminance <= 0.183;
  const root = document.documentElement.style;
  root.setProperty("--accent-color", accent);
  root.setProperty("--accent-contrast", lightIcon ? "#fff" : "#000");
  root.setProperty("--accent-hover-tint", lightIcon ? "#000" : "#fff");
  root.setProperty("--accent-foreground", luminance < 0.22
    ? "color-mix(in srgb, var(--accent-color) 45%, white)"
    : "var(--accent-color)");

  themePlayerPalette = customThemeEnabled && replacePlayerColors
    ? [[255, 0.18], [0, 0.22], [0, 0.36], [255, 0.45]].map(([tone, weight]) =>
      rgb.map((channel) => Math.round(channel + (tone - channel) * weight)))
    : null;
  refreshWavePalette();
  syncPlayerProgressPalette();
  applyAdaptiveBackground();
  syncMobileWaveCoverTint(state.currentTrack);
  renderThemePreferences();
}

function isLowSaturation(rgb) {
  const light = (Math.max(...rgb) + Math.min(...rgb)) / 510;
  const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255;
  return chroma <= 0.075 || chroma / (1 - Math.abs(2 * light - 1)) < 0.23;
}

function tintNeutralWaveColor(rgb, index) {
  const hue = [42, 23, 278, 316][index];
  const light = (Math.max(...rgb) + Math.min(...rgb)) / 510;
  const tinted = hslToRgb(hue, 0.72, 0.34 + 0.23 * light);
  return "rgb(" + tinted.join(", ") + ")";
}

function wavePresetPalette(mood, diversity, activity) {
  if (activity === "work") return WAVE_PRESET_PALETTES.work;
  if (diversity === "discover") return WAVE_PRESET_PALETTES.discover;
  if (mood === "calm" || mood === "sad" || activity === "sleep") return WAVE_PRESET_PALETTES.calm;
  if (mood === "active" || mood === "fun" || diversity === "popular" || activity === "workout") return WAVE_PRESET_PALETTES.warm;
  return null;
}

const DEFAULT_WAVE_COLOR_STRINGS = DEFAULT_WAVE_PALETTE.map((color) => "rgb(" + color.join(", ") + ")");
const JELLYFISH_DEFAULT_COLOR_STRINGS = [
  "rgb(16, 185, 129)",
  "rgb(52, 211, 153)",
  "rgb(6, 182, 212)",
  "rgb(250, 204, 21)",
];
let capsulePaletteKey = "";

function setRootWaveColors(colors) {
  const next = [0, 1, 2].map((index) => colors?.[index] || DEFAULT_WAVE_COLOR_STRINGS[index]);
  const key = next.join("|");
  if (capsulePaletteKey === key) return;
  capsulePaletteKey = key;
  const root = document.documentElement.style;
  root.setProperty("--wave-color-1", next[0]);
  root.setProperty("--wave-color-2", next[1]);
  root.setProperty("--wave-color-3", next[2]);
}

function resolveTrackPalette(track, base, { cover = null, preset = null } = {}) {
  const fields = ["accent", "average", "miniPlayer", "waveText"];
  const fromApi = fields.map((field) => coverColor(track?.derivedColors?.[field])
    || coverColor(track?.albums?.[0]?.derivedColors?.[field]));

  if (cover && cover.length >= 3) {
    const c3 = cover[3] || cover[0];
    if (preset) {
      return [
        `rgb(${mixRgbColor(parseRgbColor(cover[0]), parseRgbColor(preset[0]), 0.22).join(", ")})`,
        `rgb(${mixRgbColor(parseRgbColor(cover[1]), parseRgbColor(preset[1]), 0.22).join(", ")})`,
        `rgb(${mixRgbColor(parseRgbColor(cover[2]), parseRgbColor(preset[2]), 0.22).join(", ")})`,
        `rgb(${mixRgbColor(parseRgbColor(c3), parseRgbColor(preset[0]), 0.22).join(", ")})`,
      ];
    }
    return [cover[0], cover[1], cover[2], c3];
  }

  const colors = [fromApi[0] || base[0], fromApi[1] || base[1], fromApi[2] || base[2], fromApi[0] || base[0]];
  const apiColors = fromApi.filter(Boolean).map(waveHexToRgb);
  if (apiColors.length && apiColors.every(isLowSaturation)) {
    for (let index = 0; index < colors.length; index += 1) {
      if (fromApi[index]) colors[index] = tintNeutralWaveColor(waveHexToRgb(fromApi[index]), index);
    }
  }
  return colors;
}

function syncPlayerProgressPalette() {
  if (state.waveActive) return;
  if (themePlayerPalette) {
    setRootWaveColors(themePlayerPalette.map((rgb) => `rgb(${rgb.join(", ")})`));
    return;
  }
  const activeTrack = state.currentTrack && ["playing", "paused", "loading"].includes(state.playbackPhase)
    ? state.currentTrack : null;
  if (!activeTrack) {
    setRootWaveColors(DEFAULT_WAVE_COLOR_STRINGS);
    return;
  }
  const cover = coverPalette?.map((color) => "rgb(" + color.join(", ") + ")");
  setRootWaveColors(resolveTrackPalette(activeTrack, cover || DEFAULT_WAVE_COLOR_STRINGS, { cover }));
}

function refreshWavePalette() {
  const { moodEnergy, diversity, activity } = state.pendingWaveSettings?.filters ?? state.waveFilters;
  const preset = wavePresetPalette(moodEnergy, diversity, activity);
  const track = !state.pendingWaveSettings && ["playing", "paused", "loading"].includes(state.playbackPhase)
    ? state.currentTrack : null;
  const cover = track && coverPalette?.map((color) => "rgb(" + color.join(", ") + ")");
  const wave = displayedWavePin();
  const fallbackColors = wave && wave.seeds.join(",") !== "user:onyourwave" && !preset
    ? seedGradient(wave.seeds.join(",")).map((rgb) => "rgb(" + rgb.join(",") + ")") : [];
  const palette = wave?.colors.length ? wave.colors : fallbackColors;
  const stationPalette = palette.length ? DEFAULT_WAVE_COLOR_STRINGS.map((_, i) => palette[i % palette.length]) : null;
  const idleFallback = waveStyle === "jellyfish" ? JELLYFISH_DEFAULT_COLOR_STRINGS : DEFAULT_WAVE_COLOR_STRINGS;
  const base = stationPalette || preset || cover || idleFallback;
  const resolved = themePlayerPalette
    ? themePlayerPalette.map((rgb) => `rgb(${rgb.join(", ")})`)
    : stationPalette || resolveTrackPalette(track, base, { cover, preset });

  const accentRgb = waveHexToRgb(activeAccent());
  const useCoverPure = Boolean(!themePlayerPalette && !stationPalette && track && cover);
  const followAccentIdle = Boolean(customThemeEnabled && !themePlayerPalette && !stationPalette && !preset && !track);
  const accentIdlePalette = followAccentIdle
    ? [[255, 0.18], [0, 0.22], [0, 0.36], [255, 0.45]].map(([tone, weight]) =>
      `rgb(${accentRgb.map((channel) => Math.round(channel + (tone - channel) * weight)).join(", ")})`)
    : null;
  const themeMixWeights = [0.24, 0.18, 0.20, 0.48];
  const colors = accentIdlePalette
    ? accentIdlePalette
    : (useCoverPure || themePlayerPalette || (waveStyle === "jellyfish" && !stationPalette && !preset && !track))
      ? resolved
      : resolved.map((color, index) => {
        const mixed = mixRgbColor(parseRgbColor(color), accentRgb, themeMixWeights[index] ?? 0.2);
        return `rgb(${mixed.join(", ")})`;
      });

  const key = colors.join("|");
  if (wavePaletteKey !== key) {
    wavePaletteKey = key;
    ["--wave-gold", "--wave-pink", "--wave-violet", "--wave-light"].forEach((variable, index) => {
      el.waveView.style.setProperty(variable, colors[index]);
    });
    document.body.style.setProperty("--glass-wave-a", colors[0]);
    document.body.style.setProperty("--glass-wave-b", colors[2]);
    waveVisual.setPalette(colors);
  }
  if (state.waveActive || !state.currentTrack || !["playing", "paused", "loading"].includes(state.playbackPhase)) {
    setRootWaveColors(colors);
  }
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function parseRgbColor(color) {
  if (Array.isArray(color) && color.length >= 3) return color.slice(0, 3);
  if (typeof color === "string") {
    const trimmed = color.trim();
    if (trimmed.startsWith("#")) return waveHexToRgb(trimmed);
    const nums = trimmed.match(/\d+/g);
    if (nums && nums.length >= 3) return nums.slice(0, 3).map(Number);
  }
  return [...DEFAULT_WAVE_PALETTE[0]];
}

function mixRgbColor(rgbA, rgbB, weight) {
  return rgbA.map((channel, index) => Math.round(channel + (rgbB[index] - channel) * weight));
}

function buildHarmoniousNeonPalette(hue, sat, light, { monochrome = false, warm = false } = {}) {
  if (monochrome) {
    // Strictly monochrome covers get silver-ice-blue or warm amber instead of default pink.
    if (warm) {
      return [
        hslToRgb(34, 0.78, 0.58),
        hslToRgb(62, 0.82, 0.60),
        hslToRgb(20, 0.88, 0.38),
        hslToRgb(42, 0.86, 0.70),
      ];
    }
    return [
      hslToRgb(208, 0.72, 0.60),
      hslToRgb(236, 0.76, 0.56),
      hslToRgb(218, 0.85, 0.38),
      hslToRgb(202, 0.82, 0.70),
    ];
  }

  // Pull muted/beige/dark tones into a vibrant luminous neon range.
  const normS = sat < 0.65
    ? Math.max(0.66, Math.min(0.85, 0.66 + (sat / 0.65) * 0.18))
    : Math.max(0.72, Math.min(0.90, sat));
  const normL = Math.max(0.52, Math.min(0.65, 0.53 + Math.max(0, Math.min(1, (light - 0.12) / 0.76)) * 0.11));

  const primary = hslToRgb(hue, normS, normL);
  const adjacent = hslToRgb((hue + 30) % 360, Math.min(0.92, normS * 1.04), Math.min(0.66, normL + 0.03));
  const deepCore = hslToRgb((hue + 340) % 360, Math.min(0.95, normS + 0.08), Math.max(0.34, Math.min(0.44, normL - 0.17)));
  const rimAccent = hslToRgb((hue + 15) % 360, Math.min(0.95, normS + 0.05), Math.min(0.73, normL + 0.11));
  return [primary, adjacent, deepCore, rimAccent];
}

function extractCoverPaletteFromImageData(data, pixelCount) {
  const BIN_COUNT = 36;
  const bins = Array.from({ length: BIN_COUNT }, () => ({
    weight: 0,
    cosSum: 0,
    sinSum: 0,
    satSum: 0,
    lightSum: 0,
  }));

  let validCount = 0;
  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let satSum = 0;
  let lightSum = 0;
  let maxSat = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const [h, s, l] = rgbToHsl(r, g, b);

    // Discard near-black (unless clearly chromatic) and near-white pixels.
    if ((l < 0.045 || (l < 0.08 && s < 0.16)) || l > 0.92) continue;

    validCount += 1;
    totalR += r;
    totalG += g;
    totalB += b;
    satSum += s;
    lightSum += l;
    if (s > maxSat) maxSat = s;

    const lWeight = 1 - Math.abs(2 * l - 1) * 0.45;
    const weight = (0.15 + s * 1.85) * Math.max(0.2, lWeight);
    const binIdx = Math.floor((h % 360) / (360 / BIN_COUNT));
    const rad = (h * Math.PI) / 180;
    const bin = bins[binIdx];
    bin.weight += weight;
    bin.cosSum += Math.cos(rad) * weight;
    bin.sinSum += Math.sin(rad) * weight;
    bin.satSum += s * weight;
    bin.lightSum += l * weight;
  }

  if (!validCount) {
    const colors = buildHarmoniousNeonPalette(0, 0, 0.5, { monochrome: true, warm: false });
    return { avg: colors[0], colors, neutral: true };
  }

  const avgR = totalR / validCount;
  const avgG = totalG / validCount;
  const avgB = totalB / validCount;
  const avgSat = satSum / validCount;
  const avgLight = lightSum / validCount;

  if (maxSat < 0.12 && avgSat < 0.065) {
    const warm = avgR > avgB + 2 || (Math.abs(avgR - avgB) <= 2 && avgLight >= 0.50);
    const colors = buildHarmoniousNeonPalette(0, 0, avgLight, { monochrome: true, warm });
    return { avg: colors[0], colors, neutral: true };
  }

  // Smooth circular hue histogram so border hues merge cleanly.
  let bestBin = 0;
  let bestScore = -1;
  for (let i = 0; i < BIN_COUNT; i += 1) {
    const prev = bins[(i + BIN_COUNT - 1) % BIN_COUNT].weight;
    const curr = bins[i].weight;
    const next = bins[(i + 1) % BIN_COUNT].weight;
    const score = prev * 0.25 + curr * 0.5 + next * 0.25;
    if (score > bestScore) {
      bestScore = score;
      bestBin = i;
    }
  }

  let cosAcc = 0;
  let sinAcc = 0;
  let sAcc = 0;
  let lAcc = 0;
  let wAcc = 0;
  for (let offset = -1; offset <= 1; offset += 1) {
    const bin = bins[(bestBin + offset + BIN_COUNT) % BIN_COUNT];
    cosAcc += bin.cosSum;
    sinAcc += bin.sinSum;
    sAcc += bin.satSum;
    lAcc += bin.lightSum;
    wAcc += bin.weight;
  }

  const domH = wAcc > 0 ? ((Math.atan2(sinAcc, cosAcc) * 180) / Math.PI + 360) % 360 : 210;
  const domS = wAcc > 0 ? sAcc / wAcc : avgSat;
  const domL = wAcc > 0 ? lAcc / wAcc : avgLight;
  const colors = buildHarmoniousNeonPalette(domH, domS, domL);
  return {
    avg: colors[0],
    colors,
    neutral: false,
  };
}

function fallbackCoverColors(track, colorKey) {
  const accentHex = coverColor(track?.derivedColors?.accent) || coverColor(track?.albums?.[0]?.derivedColors?.accent);
  if (accentHex) {
    const [r, g, b] = waveHexToRgb(accentHex);
    const [h, s, l] = rgbToHsl(r, g, b);
    const monochrome = s < 0.10;
    const colors = buildHarmoniousNeonPalette(h, s, l, { monochrome, warm: r > b + 2 });
    return { colors, neutral: monochrome };
  }
  const [r, g, b] = seedGradient(colorKey)[0];
  const [h, s, l] = rgbToHsl(r, g, b);
  return { colors: buildHarmoniousNeonPalette(h, s, l), neutral: false };
}

function seedGradient(seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const baseHue = Math.abs(hash) % 360;
  return [
    hslToRgb(baseHue, 0.85, 0.54),
    hslToRgb((baseHue + 46) % 360, 0.9, 0.56),
    hslToRgb((baseHue + 198) % 360, 0.78, 0.48),
  ];
}

function boostVibrance(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 45) return [Math.min(255, r + 65), Math.min(255, g + 45), Math.min(255, b + 85)];
  if (max - min < 25) return [Math.min(255, r + 40), Math.min(255, g + 30), Math.max(20, b - 10)];
  return [r, g, b];
}

function applyCoverPalette(palette, neutral = false) {
  coverPalette = palette;
  coverPaletteNeutral = neutral;
  applyAdaptiveBackground();
  refreshWavePalette();
  syncPlayerProgressPalette();
}

function syncGlassReflection() {
  document.body.classList.toggle("wave-glass", adaptiveBackground && state.currentView === "wave");
}

function applyAdaptiveBackground() {
  syncGlassReflection();
  const palette = adaptiveBackground && state.currentTrack && (themePlayerPalette || coverPalette);
  const tone = (color, strength) => color.map((component) => Math.round(14 + component * strength)).join(", ");
  document.body.classList.toggle("adaptive-bg-off", !adaptiveBackground);
  if (palette) {
    el.lyricsOverlay.style.setProperty("--lyrics-base", `rgb(${tone(palette[1], 0.14)})`);
    el.lyricsOverlay.style.setProperty("--lyrics-glow", `rgb(${tone(palette[0], 0.34)})`);
    if (mp.overlay) {
      mp.overlay.style.setProperty("--lyrics-base", `rgb(${tone(palette[1], 0.14)})`);
      mp.overlay.style.setProperty("--lyrics-glow", `rgb(${tone(palette[0], 0.34)})`);
    }
    el.playerBar.style.setProperty("--player-cover-glow", `rgba(${palette[0].join(", ")}, 0.17)`);
    document.body.style.setProperty("--glass-cover-a", `rgb(${palette[0].join(", ")})`);
    document.body.style.setProperty("--glass-cover-b", `rgb(${palette[2].join(", ")})`);
  } else {
    const surfaceBg = "var(--surface-overlay, rgba(20, 17, 28, 0.94))";
    const lyricsSurface = "var(--bg, #0b0810)";
    el.lyricsOverlay.style.setProperty("--lyrics-base", lyricsSurface);
    el.lyricsOverlay.style.setProperty("--lyrics-glow", surfaceBg);
    if (mp.overlay) {
      mp.overlay.style.setProperty("--lyrics-base", lyricsSurface);
      mp.overlay.style.setProperty("--lyrics-glow", surfaceBg);
    }
    el.playerBar.style.setProperty("--player-cover-glow", surfaceBg);
    document.body.style.setProperty("--glass-cover-a", surfaceBg);
    document.body.style.setProperty("--glass-cover-b", surfaceBg);
  }
}

function readWaveManualPosition() {
  try {
    const position = JSON.parse(localStorage.getItem(waveManualPositionKey));
    return Number.isFinite(position?.x) && Number.isFinite(position?.y) ? position : null;
  } catch {
    return null;
  }
}

function syncWavePositionButtons() {
  document.querySelectorAll("[data-wave-position]").forEach((button) => {
    button.setAttribute("aria-pressed", String(!waveManualPosition && button.dataset.wavePosition === waveSettingsPosition));
  });
}

function setWaveSettingsPosition(position) {
  waveSettingsPosition = position;
  saveUiPreference("ym.wave.settingsPosition", position);
  waveManualPosition = null;
  saveUiPreference(waveManualPositionKey, "null");
  syncWavePositionButtons();
  if (el.wavePills.classList.contains("is-expanded")) positionWaveSettings(true);
}

function positionWaveSettings(animate = false) {
  if (compactViewport.matches) {
    el.wavePills.dataset.placement = "center";
    return null;
  }
  const panel = el.wavePills;
  const dock = layoutRect(el.playerDock);
  const topbar = document.querySelector(".topbar");
  const topEdge = topbar ? Math.max(layoutRect(topbar).bottom, 50) : 50;
  const vh = window.innerHeight / layoutScale();
  const vw = window.innerWidth / layoutScale();
  const gapAboveDock = 11;
  const topMargin = 14;
  const dockWidth = dock.width > 0 ? Math.round(dock.width) : Math.min(1040, vw - 48);
  const width = Math.min(dockWidth, Math.max(300, vw - 32));
  const centerX = dock.width > 0 ? dock.left + dock.width / 2 : vw / 2;
  const bottomPx = dock.top > 0 ? Math.max(16, vh - dock.top + gapAboveDock) : 112;
  const maxHeight = dock.top > 0 ? Math.max(220, dock.top - topEdge - gapAboveDock - topMargin) : Math.max(220, vh - 180);

  panel.classList.toggle("is-sliding", animate);
  panel.dataset.placement = "dock";
  panel.style.setProperty("--wave-panel-width", width + "px");
  panel.style.setProperty("--wave-panel-height", maxHeight + "px");
  panel.style.setProperty("--wave-panel-left", centerX + "px");
  panel.style.setProperty("--wave-panel-bottom", bottomPx + "px");
  syncWaveHeroClearance(dock, topEdge, gapAboveDock);
  return null;
}

function syncWaveHeroClearance(dock = layoutRect(el.playerDock), topEdge = null, gapAboveDock = 11) {
  if (!el.waveView || compactViewport.matches || !el.wavePills.classList.contains("is-expanded")) {
    el.waveView?.classList.remove("wave-hero-hidden");
    el.waveView?.style.removeProperty("--wave-hero-shift");
    return;
  }
  const scale = layoutScale();
  const resolvedTop = topEdge ?? (() => {
    const topbar = document.querySelector(".topbar");
    return topbar ? Math.max(layoutRect(topbar).bottom, 50) : 50;
  })();
  const consoleHeight = Math.min(
    el.wavePills.scrollHeight || el.wavePills.offsetHeight || 290,
    parseFloat(el.wavePills.style.getPropertyValue("--wave-panel-height")) || 290
  );
  const consoleTop = dock.top > 0 ? dock.top - gapAboveDock - consoleHeight : (window.innerHeight / scale) - 112 - consoleHeight;
  const heroCopy = el.wavePlayBtn?.closest(".wave-hero-copy");
  if (!heroCopy) return;
  const currentShift = parseFloat(el.waveView.style.getPropertyValue("--wave-hero-shift")) || 0;
  const playRect = el.wavePlayBtn.getBoundingClientRect();
  const settingsRect = el.waveSettingsControl?.getBoundingClientRect();
  const hintEl = document.getElementById("wave-active-hint");
  const hintRect = hintEl && !hintEl.classList.contains("hidden") ? hintEl.getBoundingClientRect() : null;
  const settingsVisible = Boolean(settingsRect && settingsRect.height > 0);
  const hintVisible = Boolean(hintRect && hintRect.height > 0);
  const bottomRaw = Math.max(
    playRect.bottom,
    settingsVisible ? settingsRect.bottom : 0,
    hintVisible ? hintRect.bottom : 0
  ) / scale - currentShift;
  const topRaw = playRect.top / scale - currentShift;
  const needed = bottomRaw + 20 - consoleTop;
  if (needed <= 0) {
    el.waveView.classList.remove("wave-hero-hidden");
    el.waveView.style.setProperty("--wave-hero-shift", "0px");
    return;
  }
  const availableUp = topRaw - (resolvedTop + 18);
  if (needed <= availableUp) {
    el.waveView.classList.remove("wave-hero-hidden");
    el.waveView.style.setProperty("--wave-hero-shift", `-${Math.ceil(needed)}px`);
  } else {
    el.waveView.classList.add("wave-hero-hidden");
  }
}

function updateWaveSettingsOrigin() {
  // Anchored cleanly to bottom center above the floating player dock.
}

function rememberMobileWaveAvgColor(colorKey, rgb) {
  if (mobileWaveAvgColorCache.size >= 120 && !mobileWaveAvgColorCache.has(colorKey)) {
    const oldestKey = mobileWaveAvgColorCache.keys().next().value;
    if (oldestKey !== undefined) mobileWaveAvgColorCache.delete(oldestKey);
  }
  mobileWaveAvgColorCache.set(colorKey, rgb);
}

function syncMobileWaveCoverTint(track = state.currentTrack) {
  if (!el.waveView) return;
  if (!compactViewport.matches || !track || (!isMobileWavePlaying() && state.playbackPhase !== "playing")) {
    return;
  }
  if (themePlayerPalette) {
    el.waveView.style.setProperty("--mobile-wave-cover-rgb", themePlayerPalette[0].join(", "));
    return;
  }
  const { localPath, remoteUrl } = splitTrackCoverSource(track, 100);
  const colorKey = `${track.id}:${localPath || remoteUrl}`;
  const cached = mobileWaveAvgColorCache.get(colorKey);
  if (cached) {
    el.waveView.style.setProperty("--mobile-wave-cover-rgb", cached.join(", "));
    return;
  }
  const fallbackAccent = coverColor(track?.derivedColors?.accent) || coverColor(track?.albums?.[0]?.derivedColors?.accent);
  const fallbackRgb = fallbackAccent
    ? waveHexToRgb(fallbackAccent)
    : (state.coverColorKey === colorKey && coverPalette?.[0]) || seedGradient(colorKey)[0];
  el.waveView.style.setProperty("--mobile-wave-cover-rgb", fallbackRgb.join(", "));
}

function updateCoverPalette(track) {
  if (!track) {
    if (state.coverColorKey === null) return;
    state.coverColorKey = null;
    applyCoverPalette(DEFAULT_WAVE_PALETTE);
    return;
  }
  const { localPath, remoteUrl } = splitTrackCoverSource(track, 100);
  const colorKey = `${track.id}:${localPath || remoteUrl}`;
  if (state.coverColorKey === colorKey) {
    syncMobileWaveCoverTint(track);
    return;
  }
  state.coverColorKey = colorKey;

  const cachedPalette = coverPaletteCache.get(colorKey);
  if (cachedPalette) {
    rememberMobileWaveAvgColor(colorKey, cachedPalette.avg);
    applyCoverPalette(cachedPalette.colors, cachedPalette.neutral);
    syncMobileWaveCoverTint(track);
    return;
  }

  if (!remoteUrl && !localPath) {
    const fallback = fallbackCoverColors(track, colorKey);
    rememberMobileWaveAvgColor(colorKey, fallback.colors[0]);
    applyCoverPalette(fallback.colors, fallback.neutral);
    syncMobileWaveCoverTint(track);
    return;
  }

  const applyFallback = () => {
    if (state.coverColorKey !== colorKey) return;
    const fallback = fallbackCoverColors(track, colorKey);
    rememberMobileWaveAvgColor(colorKey, fallback.colors[0]);
    applyCoverPalette(fallback.colors, fallback.neutral);
    syncMobileWaveCoverTint(track);
  };

  invoke("fetch_cover_data_url", {
    url: remoteUrl || null,
    localPath: localPath || null,
  })
    .then((dataUrl) => {
      if (state.coverColorKey !== colorKey) return;
      if (!dataUrl) {
        applyFallback();
        return;
      }
      const img = new Image();
      const releaseImageDecoder = () => {
        img.onload = null;
        img.onerror = null;
        revokeObjectUrl(img.getAttribute("src") || img.src);
        img.removeAttribute("src");
      };
      img.onload = () => {
        const canvas = document.createElement("canvas");
        try {
          if (state.coverColorKey !== colorKey) return;
          const size = 24;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;
          const extracted = extractCoverPaletteFromImageData(data, size * size);
          setBoundedMapEntry(coverPaletteCache, colorKey, extracted, 120);
          rememberMobileWaveAvgColor(colorKey, extracted.avg);
          applyCoverPalette(extracted.colors, extracted.neutral);
          syncMobileWaveCoverTint(track);
        } catch {
          applyFallback();
        } finally {
          canvas.width = 0;
          canvas.height = 0;
          releaseImageDecoder();
        }
      };
      img.onerror = () => {
        releaseImageDecoder();
        applyFallback();
      };
      img.src = dataUrl;
    })
    .catch(applyFallback);
}

function isMobileViewport() {
  return mobileApp || compactViewport.matches;
}

function isMobileOverlayBlockingCanvas() {
  if (!isMobileViewport()) return false;
  // Keep canvases paused through the entire closing animation; resume only inside finishClose.
  const settingsOpen = Boolean(el.settingsModal?.open);
  const eqOpen = Boolean(el.eqModal && !el.eqModal.classList.contains("hidden"));
  const playerVisible = Boolean(mp.overlay && !mp.overlay.classList.contains("hidden"));
  return settingsOpen || eqOpen || playerVisible;
}

function waveIsVisible() {
  return isWindowVisible()
    && !el.lyricsOverlay.open
    && !isMobilePlayerOpen()
    && !(isMobileViewport() && isMobileOverlayBlockingCanvas())
    && state.currentView === "wave"
    && !el.appShell.classList.contains("hidden");
}

function syncWaveAnimation() {
  const mobilePlayerOpen = isMobilePlayerOpen();
  document.body?.classList.toggle("mobile-player-open", mobilePlayerOpen);
  const visible = waveIsVisible();
  const playing = state.playbackPhase === "playing";
  const reactive = waveMode === "reactive";
  const reduced = disableWaveAnimation || reducedMotion.matches;
  const eqOpen = !el.eqModal.classList.contains("hidden");
  const dspPillActive = Boolean(
    !mobileApp
    && !compactViewport.matches
    && document.documentElement.dataset.uiLayout === "studio"
    && isWindowVisible()
    && playing
    && !reduced,
  );
  el.waveView.classList.toggle("wave-still", disableWaveAnimation);
  el.waveView.dataset.waveStyle = waveStyle;
  waveVisual.setState({ visible, playing, reactive, reduced, desktop: !isMobileViewport(), style: waveStyle });
  if (isMobileViewport()) syncSnowfall();
  syncEqSpectrum();
  const waveSubscribed = Boolean(waveVisual.hasRenderer() && visible && playing && reactive && !reduced && waveStyle !== "minimal");
  const eqSubscribed = Boolean(eqOpen && isWindowVisible() && playing);
  const lyricsReactive = Boolean(!mobileApp && el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing") && isWindowVisible() && playing && !reduced);
  const subscribed = waveSubscribed || eqSubscribed || lyricsReactive || dspPillActive;
  if (subscribed === waveMotion.subscribed) return;
  waveMotion.subscribed = subscribed;
  invoke("set_wave_reactivity", { visible: subscribed, revision: ++waveMotion.revision }).catch(console.warn);
}

let waveSettingsCloseTimer;
let waveSettingsOpenRaf = null;

function focusWaveToggleButton() {
  const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
  const target = (!mobileApp && !compactViewport.matches && dockTuneBtn) || el.waveSettingsButton;
  target?.focus({ preventScroll: true });
}

function openWaveSettings() {
  const panel = el.wavePills;
  const reopening = panel.matches(":popover-open");
  const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
  clearTimeout(waveSettingsCloseTimer);
  if (waveSettingsOpenRaf !== null) {
    cancelAnimationFrame(waveSettingsOpenRaf);
    waveSettingsOpenRaf = null;
  }
  panel.inert = false;
  panel.classList.remove("is-closing");
  if (isMobileViewport()) {
    if (!reopening) panel.showPopover({ source: el.waveSettingsButton || undefined });
    el.waveSettingsButton?.setAttribute("aria-expanded", "true");
    waveSettingsOpenRaf = requestAnimationFrame(() => {
      waveSettingsOpenRaf = requestAnimationFrame(() => {
        waveSettingsOpenRaf = null;
        if (!panel.matches(":popover-open")) return;
        panel.classList.add("is-expanded");
        requestAnimationFrame(() => {
          if (panel.matches(":popover-open")) renderWaveSettings();
        });
      });
    });
    syncWaveAnimation();
    return;
  }
  if (!reopening) {
    positionWaveSettings();
    panel.classList.add("is-preparing");
    const source = (!mobileApp && dockTuneBtn) || el.waveSettingsButton || undefined;
    panel.showPopover(source ? { source } : undefined);
  }
  panel.getBoundingClientRect(); // Commit the collapsed bottom-anchored frame before sliding up.
  panel.classList.remove("is-preparing");
  panel.classList.add("is-expanded");
  el.waveView?.classList.add("wave-settings-open");
  el.waveSettingsButton?.setAttribute("aria-expanded", "true");
  dockTuneBtn?.setAttribute("aria-expanded", "true");
  syncWaveHeroClearance();
}

function closeWaveSettings(immediate = false) {
  const panel = el.wavePills;
  if (waveSettingsOpenRaf !== null) {
    cancelAnimationFrame(waveSettingsOpenRaf);
    waveSettingsOpenRaf = null;
  }
  clearTimeout(waveSettingsCloseTimer);
  el.waveView?.classList.remove("wave-settings-open", "wave-hero-hidden");
  el.waveView?.style.removeProperty("--wave-hero-shift");
  el.waveSettingsButton?.setAttribute("aria-expanded", "false");
  document.getElementById("btn-wave-dock-tune")?.setAttribute("aria-expanded", "false");
  if (!panel.matches(":popover-open")) return;
  if (immediate || reducedMotion.matches) {
    panel.classList.remove("is-expanded", "is-closing", "is-sliding");
    panel.hidePopover();
    if (isMobileViewport()) syncWaveAnimation();
    return;
  }
  if (!panel.classList.contains("is-expanded") && !panel.classList.contains("is-closing")) {
    panel.hidePopover();
    if (isMobileViewport()) syncWaveAnimation();
    return;
  }
  panel.classList.remove("is-sliding");
  panel.classList.remove("is-expanded");
  panel.classList.add("is-closing");
  panel.inert = true;
  const duration = isMobileViewport()
    ? 170
    : parseFloat(getComputedStyle(panel).getPropertyValue("--wave-close-duration"));
  waveSettingsCloseTimer = setTimeout(finishWaveSettingsClose, (Number.isFinite(duration) ? duration : 170) + 25);
}

function finishWaveSettingsClose() {
  const panel = el.wavePills;
  clearTimeout(waveSettingsCloseTimer);
  if (!panel.classList.contains("is-expanded") && panel.matches(":popover-open")) {
    panel.classList.remove("is-closing");
    panel.hidePopover();
    if (isMobileViewport()) syncWaveAnimation();
  }
}

function setWaveStyle(nextStyle) {
  waveStyle = ["webgl", "2d", "minimal", "jellyfish"].includes(nextStyle) ? nextStyle : "webgl";
  saveUiPreference("ym.wave.style", waveStyle);
  refreshWavePalette();
  syncWaveAnimation();
  renderWaveVisualizerUi();
}

function setWaveMode(nextMode) {
  waveMode = ["simple", "reactive"].includes(nextMode) ? nextMode : "reactive";
  saveUiPreference("ym.wave.mode", waveMode);
  syncWaveAnimation();
  renderWaveVisualizerUi();
}

function renderWaveVisualizerUi() {
  document.querySelectorAll("[data-wave-style]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.waveStyle === waveStyle));
  });
  document.querySelectorAll("[data-wave-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.waveMode === waveMode));
  });
}

function renderWaveSettings() {
  syncWavePinButton();
  const applied = state.pendingWaveSettings?.filters ?? state.waveFilters;
  const genreTag = activeWaveGenreTag();
  const genreInfo = genreTag ? findWaveGenreByTag(genreTag) : null;
  const labels = {};
  el.wavePills.querySelectorAll("[data-filter]").forEach((button) => {
    const { filter, value } = button.dataset;
    button.setAttribute("aria-pressed", String(applied[filter] === value));
    if (applied[filter] === value) labels[filter] = button.textContent.trim();
  });
  el.wavePills.querySelectorAll("[data-wave-genre]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.waveGenre === genreTag));
  });
  renderWaveVisualizerUi();
  const activeParts = [
    genreInfo ? genreInfo.label : (genreTag || ""),
    labels.diversity,
    labels.moodEnergy,
    labels.activity,
    labels.language,
  ].filter(Boolean);
  const summary = activeParts.join(" • ");
  el.waveSettingsSummary.textContent = summary || "Настроить";
  const waveStatusEl = document.getElementById("wave-status-subtitle");
  if (waveStatusEl) {
    waveStatusEl.textContent = activeParts.length ? `Активно: ${activeParts.length}` : "Без фильтров";
  }
  el.waveSettingsButton?.setAttribute("aria-label", summary ? `Настроить Мою волну. Активные фильтры — ${summary}` : "Настроить Мою волну");
  if (el.waveSettingsButton) el.waveSettingsButton.title = summary;
  el.waveSettingsControl?.toggleAttribute("data-active", Boolean(summary));
  if (el.waveSettingsControl) el.waveSettingsControl.dataset.mood = applied.moodEnergy;
  const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
  if (dockTuneBtn) {
    dockTuneBtn.toggleAttribute("data-has-filters", activeParts.length > 0);
    const labelEl = dockTuneBtn.querySelector(".wave-dock-tune-label");
    if (labelEl) {
      labelEl.textContent = activeParts.length ? `Волна · ${activeParts.length}` : "Волна";
    }
    dockTuneBtn.setAttribute("aria-label", summary ? `Настроить Мою волну. Активные фильтры — ${summary}` : "Настроить Мою волну");
    dockTuneBtn.title = summary ? `Настроить Мою волну — ${summary}` : "Настроить Мою волну";
  }
  const activeHintEl = document.getElementById("wave-active-hint");
  if (activeHintEl) {
    const hintText = activeParts.join(" · ");
    activeHintEl.textContent = hintText;
    activeHintEl.classList.toggle("hidden", !hintText);
  }
  el.waveSettingsClear.classList.toggle("hidden", !summary);
  el.waveSettingsReset.disabled = !summary;
  syncMobileWaveStreamPill();
}

const mobileWaveEl = {
  heroCopy: document.querySelector("#wave-view .wave-hero-copy"),
  stage: document.getElementById("mobile-wave-playing-stage"),
  streamPill: document.getElementById("mobile-wave-stream-pill"),
  artistHeading: document.getElementById("mobile-wave-artist-heading"),
  artistBtn: document.getElementById("mobile-wave-artist-btn"),
  visual: document.getElementById("mobile-wave-visual"),
  artistPhoto: document.getElementById("mobile-wave-artist-photo"),
  miniCover: document.getElementById("mobile-wave-mini-cover"),
  pauseBtn: document.getElementById("btn-wave-mobile-pause"),
};

function syncMobileWaveImg(img, src) {
  if (!img) return;
  if (!src) {
    img.hidden = true;
    setElementMediaSrc(img, null);
    img.onload = null;
    img.onerror = null;
    return;
  }
  img.hidden = false;
  img.onload = () => { img.hidden = false; };
  img.onerror = () => {
    img.hidden = true;
    setElementMediaSrc(img, null);
  };
  setElementMediaSrc(img, src);
}

function normalizeYandexImageBase(uriOrUrl) {
  if (!uriOrUrl || typeof uriOrUrl !== "string") return "";
  return uriOrUrl
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/(?:%%|\d+x\d+|orig|m\d+x\d+)$/i, "")
    .toLowerCase();
}

function isSameAsTrackCover(candidateUri, track) {
  const candidateBase = normalizeYandexImageBase(candidateUri);
  if (!candidateBase) return true;
  const trackCovers = [
    track?.coverUri,
    ...(track?.albums || []).map((album) => album?.coverUri),
  ];
  return trackCovers.some((coverUri) => {
    const coverBase = normalizeYandexImageBase(coverUri);
    return Boolean(coverBase && coverBase === candidateBase);
  });
}

function resolveDistinctArtistPhotoUri(primaryArtist, briefArtist, track) {
  const candidates = [
    briefArtist?.cover?.uri,
    briefArtist?.ogImage,
    briefArtist?.covers?.[0]?.uri,
    primaryArtist?.cover?.uri,
    primaryArtist?.ogImage,
    primaryArtist?.covers?.[0]?.uri,
  ];
  for (const uri of candidates) {
    if (uri && !isSameAsTrackCover(uri, track)) {
      return uri;
    }
  }
  return "";
}

function applyMobileWaveArtistPhoto(src, reqId) {
  if (!mobileWaveEl.visual || !mobileWaveEl.artistPhoto) return;
  const photo = mobileWaveEl.artistPhoto;
  if (!src) {
    mobileWaveEl.visual.classList.remove("has-artist-photo");
    photo.hidden = true;
    photo.onload = null;
    photo.onerror = null;
    setElementMediaSrc(photo, null);
    return;
  }
  const reveal = () => {
    if (reqId !== mobileWaveStageRequestId) return;
    if (!photo.naturalWidth) return;
    photo.hidden = false;
    mobileWaveEl.visual.classList.add("has-artist-photo");
  };
  if (photo.getAttribute("src") === src && photo.complete && photo.naturalWidth > 0) {
    reveal();
    return;
  }
  mobileWaveEl.visual.classList.remove("has-artist-photo");
  photo.hidden = true;
  photo.onload = reveal;
  photo.onerror = () => {
    if (reqId !== mobileWaveStageRequestId) return;
    mobileWaveEl.visual.classList.remove("has-artist-photo");
    photo.hidden = true;
    photo.onload = null;
    photo.onerror = null;
    setElementMediaSrc(photo, null);
  };
  setElementMediaSrc(photo, src);
  if (photo.complete && photo.naturalWidth > 0) {
    reveal();
  }
}

function renderMobileWaveStage(track, playingStage) {
  if (!mobileWaveEl.stage) return;
  const nextTrackId = track?.id ? String(track.id) : "";
  const trackChanged = nextTrackId !== mobileWaveTrackId;
  if (trackChanged) {
    mobileWaveTrackId = nextTrackId;
    mobileWaveStageKey = "";
    mobileWaveStageRequestId += 1;
    applyMobileWaveArtistPhoto("", mobileWaveStageRequestId);
  }

  mobileWaveEl.stage.hidden = !compactViewport.matches || !track;
  mobileWaveEl.stage.inert = !playingStage || !track;
  mobileWaveEl.stage.setAttribute("aria-hidden", String(!playingStage || !track));
  if (!track || !compactViewport.matches) {
    mobileWavePrimaryArtist = null;
    if (mobileWaveEl.artistHeading) mobileWaveEl.artistHeading.classList.remove("is-clickable");
    if (mobileWaveEl.artistBtn) mobileWaveEl.artistBtn.disabled = true;
    return;
  }

  const artists = (track.artists || []).filter((a) => a?.name);
  const primaryArtist = track.artists?.find((a) => a?.id) || artists[0] || null;
  const artistId = primaryArtist?.id ? String(primaryArtist.id) : "";
  mobileWavePrimaryArtist = primaryArtist?.id ? primaryArtist : null;
  const headingText = artists.map((a) => a.name).join(", ") || track.title || "Моя волна";
  if (mobileWaveEl.artistBtn) {
    if (mobileWaveEl.artistBtn.textContent !== headingText) {
      mobileWaveEl.artistBtn.textContent = headingText;
    }
    mobileWaveEl.artistBtn.disabled = !mobileWavePrimaryArtist;
    mobileWaveEl.artistBtn.setAttribute(
      "aria-label",
      mobileWavePrimaryArtist ? `Перейти к исполнителю: ${headingText}` : headingText,
    );
  }
  if (mobileWaveEl.artistHeading) {
    mobileWaveEl.artistHeading.classList.toggle("is-clickable", Boolean(mobileWavePrimaryArtist));
  }

  const miniCoverSrc = trackCoverUrl(track, 200);
  const cachedBrief = artistId ? mobileArtistBriefCache.get(artistId) : null;
  const distinctArtistSrc = coverUrl(
    resolveDistinctArtistPhotoUri(primaryArtist, cachedBrief?.artist, track),
    600,
  );
  const key = `${nextTrackId}|${artistId}|${miniCoverSrc}|${distinctArtistSrc}`;
  if (mobileWaveStageKey === key) return;
  mobileWaveStageKey = key;

  const reqId = ++mobileWaveStageRequestId;
  syncMobileWaveImg(mobileWaveEl.miniCover, miniCoverSrc);

  if (distinctArtistSrc) {
    applyMobileWaveArtistPhoto(distinctArtistSrc, reqId);
    return;
  }

  applyMobileWaveArtistPhoto("", reqId);
  if (!artistId || mobileArtistBriefCache.has(artistId)) return;
  fetchArtistBriefCached(artistId)
    .then((brief) => {
      if (reqId !== mobileWaveStageRequestId) return;
      if (String(state.currentTrack?.id || "") !== nextTrackId) return;
      const fetchedSrc = coverUrl(
        resolveDistinctArtistPhotoUri(primaryArtist, brief?.artist, track),
        600,
      );
      if (!fetchedSrc) return;
      mobileWaveStageKey = `${nextTrackId}|${artistId}|${miniCoverSrc}|${fetchedSrc}`;
      applyMobileWaveArtistPhoto(fetchedSrc, reqId);
    })
    .catch(() => {
      if (reqId === mobileWaveStageRequestId) {
        mobileWaveStageKey = "";
      }
    });
}

function getMobileWaveStreamPillText() {
  if (!state.waveActive && !state.waveStarting) return "";
  const pending = state.pendingWaveSettings;
  const station = pending?.item ?? state.waveStation;
  const seeds = station?.seeds || [];
  const filters = pending?.filters ?? state.waveFilters;
  const pin = displayedWavePin();

  if (seeds.some((seed) => seed.startsWith("track:"))) {
    const rawTitle = pin?.title || "";
    if (rawTitle && rawTitle !== "Моя волна") {
      return rawTitle.replace(/^Моя волна\s+/i, "").replace(/^по/i, "По");
    }
    return "По треку";
  }

  if (seeds.length && seeds.join(",") !== "user:onyourwave") {
    const genreMatch = seeds.length === 1 ? findWaveGenreBySeed(seeds[0]) : null;
    if (genreMatch) return `По жанру: ${genreMatch.label}`;
    if (pin?.title && pin.title !== "Моя волна") return pin.title;
    if (seeds.some((seed) => seed.startsWith("artist:"))) return "По исполнителю";
    if (seeds.some((seed) => seed.startsWith("album:"))) return "По альбому";
    if (seeds.some((seed) => seed.startsWith("genre:"))) return "По жанру";
    return "Тематический поток";
  }

  const labels = {};
  el.wavePills.querySelectorAll("[data-filter]").forEach((button) => {
    const { filter, value } = button.dataset;
    if (filters[filter] === value) labels[filter] = button.textContent.trim();
  });
  const parts = [labels.moodEnergy, labels.activity, labels.diversity, labels.language].filter(Boolean);
  if (!parts.length) return "";
  if (labels.moodEnergy && parts.length === 1) return `По настроению: ${labels.moodEnergy}`;
  return `Поток: ${parts.join(" • ")}`;
}

function syncMobileWaveStreamPill() {
  if (!mobileWaveEl.streamPill) return;
  const text = getMobileWaveStreamPillText();
  const bottomShowsFilters = Boolean(
    el.waveSettingsControl
    && !el.waveSettingsControl.hidden
    && el.waveSettingsControl.hasAttribute("data-active")
    && el.waveSettingsButton
    && !el.waveSettingsButton.classList.contains("hidden")
  );
  // Show active filters in a single place: suppress the top pill when the bottom button shows them.
  mobileWaveEl.streamPill.textContent = text;
  mobileWaveEl.streamPill.hidden = !text || bottomShowsFilters;
}

function renderWaveView() {
  const playingStage = isMobileWavePlaying();
  mobileWaveWasPlaying = playingStage;
  el.waveView.dataset.mobileStage = playingStage ? "playing" : "paused";
  el.waveView.classList.toggle("is-trackless", !state.currentTrack);
  placePlayerDock();
  renderMobileWaveStage(state.currentTrack, playingStage);
  if (mobileWaveEl.pauseBtn) {
    mobileWaveEl.pauseBtn.disabled = !state.currentTrack;
  }

  el.waveTitle.textContent = displayedWavePin()?.title || "Моя волна";
  syncSidebarPinnedActive();
  const phase = state.playbackPhase;
  const wavePlaying = state.waveActive && phase === "playing";
  const wavePaused = state.waveActive && phase === "paused";
  const wavePending = state.waveStarting || (state.waveActive && phase === "loading");
  const track = state.waveActive ? state.currentTrack : null;
  const hidePlayPause = !compactViewport.matches && (wavePlaying || wavePaused);
  const action = wavePending && !state.waveActive ? "Загрузка Моей волны…"
    : !state.waveActive ? "Запустить Мою волну"
    : phase === "waitingForWave" || phase === "error" ? "Повторить"
    : phase === "loading" ? "Загрузка трека…"
    : compactViewport.matches && wavePlaying ? "Приостановить Мою волну"
    : compactViewport.matches && wavePaused ? "Продолжить Мою волну"
    : "Моя волна";
  el.wavePlayBtn.dataset.icon = wavePending ? "pending" : hidePlayPause ? "none" : wavePlaying ? "pause" : "play";
  el.wavePlayBtn.disabled = (state.waveStarting && !state.waveActive) || hidePlayPause;
  el.wavePlayBtn.title = hidePlayPause ? "" : action;
  el.wavePlayBtn.setAttribute("aria-label", action);
  el.waveDislikeBtn.disabled = el.mobileWaveDislike.disabled = !canDislikeCurrentTrack();
  const captions = {
    loading: "Загрузка трека…",
    waitingForWave: "Ожидаем треки. Можно повторить загрузку.",
    error: "Не удалось воспроизвести. Можно повторить загрузку.",
  };
  const caption = state.waveStarting && !state.waveActive
    ? "Подбираем треки Моей волны…"
    : state.waveActive ? captions[phase] : "";
  el.waveActionCaption.textContent = caption || "";
  el.waveActionCaption.classList.toggle("hidden", !caption);

  if (track) updateCoverPalette(track);
  refreshWavePalette();
  renderWaveSettings();
  syncMobileWaveStreamPill();
  syncWaveAnimation();
}

// --- Сайдбар плейлистов, обложки и сетка «Коллекции» ---
function playlistCoverUri(pl) {
  return pl.cover?.uri || pl.cover?.itemsUri?.[0] || pl.ogImage || "";
}

function playlistFallbackGradient(title) {
  const [c1, c2] = seedGradient(title || "Playlist");
  return `linear-gradient(135deg, rgb(${c1.join(",")}), rgb(${c2.join(",")}))`;
}

function createCoverBox({ uri, title, size = 100, src = coverUrl(uri, size), wrapClass, imgClass, fallbackClass, fallbackIcon = "musicNote", fallbackText = "" }) {
  const wrap = document.createElement("div");
  wrap.className = wrapClass;
  const fallback = document.createElement("div");
  fallback.className = fallbackClass;
  fallback.style.background = playlistFallbackGradient(title || fallbackText || "YM");
  if (fallbackText) {
    fallback.textContent = fallbackText;
  } else if (fallbackIcon && fallbackIcon !== "none") {
    fallback.appendChild(createSvgIcon(fallbackIcon));
  }
  wrap.appendChild(fallback);
  if (src) {
    const img = document.createElement("img");
    img.className = imgClass;
    img.loading = "lazy";
    img.decoding = "async";
    img.alt = "";
    img.onerror = () => img.remove();
    img.src = src;
    wrap.appendChild(img);
  }
  return wrap;
}

function openPlaylist(pl, autoplay = false) {
  if (autoplay) {
    requestCatalog("load_playlist", { uid: pl.uid, kind: pl.kind, autoplay }, "autoplayRequestId");
    return;
  }
  openScreen({ kind: "playlist", pl });
}

function playlistKey(playlist) {
  return `${playlist.uid}:${playlist.kind}`;
}

function isOwnPlaylist(playlist) {
  return state.uid !== null && playlist?.uid === state.uid && playlist.kind > 0 && playlist.kind !== 3;
}

function syncPlaylistGroups(created = state.createdPlaylists, liked = state.likedPlaylists) {
  state.createdPlaylists = Array.isArray(created) ? created : [];
  state.likedPlaylists = Array.isArray(liked) ? liked : [];
  const merged = [];
  const seen = new Set();
  for (const pl of [...state.createdPlaylists, ...state.likedPlaylists]) {
    if (!pl) continue;
    const key = playlistKey(pl);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(pl);
  }
  state.playlists = merged;
}

function refreshPlaylistList() {
  const uid = state.uid;
  if (uid !== null) refreshServerPins();
  const requestId = requestCatalog("fetch_playlists", {}, "playlistRequestId");
  if (uid !== null && !state.playlistsReady) {
    loadCatalogSnapshot(uid, "playlists").then((saved) => {
      if (state.uid !== uid || state.playlistRequestId !== requestId || state.playlistsReady || !saved) return;
      if (Array.isArray(saved)) {
        syncPlaylistGroups(saved.filter(isOwnPlaylist), saved.filter((pl) => !isOwnPlaylist(pl)));
        updatePlaylistList();
      } else if (Array.isArray(saved.created) || Array.isArray(saved.liked)) {
        syncPlaylistGroups(saved.created, saved.liked);
        updatePlaylistList();
      }
    });
  }
}

let playlistMenuTarget = null;
let playlistMenuTrigger = null;

function playlistShareUrl(pl) {
  if (!pl) return "";
  if (pl.itemType === "recent" || pl.itemType === "liked") return "";
  if (pl.itemType === "track") {
    const track = pl.track || pl;
    return track?.id && !String(track.id).startsWith("local:") ? trackShareUrl(track) : "";
  }
  if (pl.itemType === "album") {
    return pl.id ? `https://music.yandex.ru/album/${encodeURIComponent(pl.id)}` : "";
  }
  if (pl.itemType === "artist") {
    return pl.id ? `https://music.yandex.ru/artist/${encodeURIComponent(pl.id)}` : "";
  }
  if (pl.playlistUuid) return `https://music.yandex.ru/playlists/${encodeURIComponent(pl.playlistUuid)}`;
  const owner = encodeURIComponent(pl.owner?.login || String(pl.uid));
  return `https://music.yandex.ru/users/${owner}/playlists/${pl.kind}`;
}

function menuTargetToPinItem(target) {
  if (!target) return null;
  if (target.itemType === "wave") return normalizePinnedItem(target);
  if (target.itemType === "recent") return pinForRecent();
  if (target.itemType === "liked") return pinForLiked();
  if (target.itemType === "artist") return pinFromArtist(target);
  if (target.itemType === "track") return pinFromTrack(target.track || target);
  if (target.itemType === "album") return pinFromAlbum(target);
  return pinFromPlaylist(target);
}

function closePlaylistMenu(restoreFocus = false, immediate = false) {
  if (!el.playlistMenu) return;
  const wasOpen = !el.playlistMenu.classList.contains("hidden") && !el.playlistMenu.classList.contains("is-closing");
  if (playlistMenuTrigger) {
    playlistMenuTrigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && wasOpen) playlistMenuTrigger.focus({ preventScroll: true });
    playlistMenuTrigger = null;
  }
  playlistMenuTarget = null;
  if (!immediate && mobileHooks.animateSheetClose?.(el.playlistMenu, () => {
    el.playlistMenu.classList.add("hidden");
  })) {
    return;
  }
  el.playlistMenu.classList.add("hidden");
  mobileHooks.onSheetClose?.(el.playlistMenu);
}

function syncPlaylistMenuState() {
  if (!playlistMenuTarget || el.playlistMenu.classList.contains("hidden")) return;
  const isAlbum = playlistMenuTarget.itemType === "album";
  const hideDownload = isAlbum || ["wave", "artist", "recent", "liked", "track"].includes(playlistMenuTarget.itemType) || Boolean(state.webFreeMode);
  el.playlistMenuDownload.classList.toggle("hidden", hideDownload);
  if (!hideDownload) {
    const busySame = state.offlinePlaylistJob
      && Number(state.offlinePlaylistJob.owner) === Number(playlistMenuTarget.uid)
      && Number(state.offlinePlaylistJob.kind) === Number(playlistMenuTarget.kind);
    el.playlistMenuDownload.textContent = playlistDownloadLabel(playlistMenuTarget);
    el.playlistMenuDownload.disabled = !hasPlusSubscription() || Boolean(state.offlinePlaylistJob) || busySame;
  }
  const pinItem = menuTargetToPinItem(playlistMenuTarget);
  el.playlistMenuPin.classList.toggle("hidden", !pinItem);
  if (pinItem) {
    el.playlistMenuPin.textContent = isSidebarPinned(pinItem) ? "Открепить из меню" : "Закрепить в меню";
  }
  const sidebarIndex = Number.isInteger(playlistMenuTarget._sidebarIndex) ? playlistMenuTarget._sidebarIndex : -1;
  el.playlistMenuMoveUp.classList.toggle("hidden", sidebarIndex <= 0);
  el.playlistMenuMoveDown.classList.toggle("hidden", sidebarIndex < 0 || sidebarIndex >= state.pinnedSidebarItems.length - 1);
}

function openPlaylistMenu(pl, preferredX, preferredY, trigger = null, focusFirst = false) {
  if (!pl || !el.playlistMenu) return;
  closeProfilePopover(false);
  hideContextMenu();
  if (playlistMenuTrigger && playlistMenuTrigger !== trigger) {
    playlistMenuTrigger.setAttribute("aria-expanded", "false");
  }
  playlistMenuTarget = pl;
  playlistMenuTrigger = trigger;
  if (trigger) trigger.setAttribute("aria-expanded", "true");
  const isAlbum = pl.itemType === "album";
  const isWave = pl.itemType === "wave";
  const isArtist = pl.itemType === "artist";
  const isHistory = pl.itemType === "recent";
  const isLikedPin = pl.itemType === "liked";
  const isTrackPin = pl.itemType === "track";
  const isLocalTrackPin = isTrackPin && String(pl.id || "").startsWith("local:");
  const isCustomLocal = isWave || isHistory || isLikedPin || isTrackPin;
  const ownPlaylist = !isCustomLocal && !isAlbum && !isArtist && isOwnPlaylist(pl);
  const canStartWave = !isCustomLocal && !isAlbum && !isArtist && Boolean(pl.uid && pl.kind);
  const shareUrl = isWave || isHistory || isLikedPin || isLocalTrackPin ? "" : playlistShareUrl(pl);
  el.playlistMenuPlay.disabled = isAlbum && pl.available === false;
  if (el.playlistMenuWave) el.playlistMenuWave.classList.toggle("hidden", !canStartWave);
  if (el.playlistMenuExport) {
    const canExport = !mobileApp && !isCustomLocal && !isArtist && (
      pl.liked
      || Boolean(pl.uid && pl.kind)
      || (isAlbum && state.currentScreen?.kind === "album" && String(state.currentScreen.album?.id) === String(pl.id))
    );
    el.playlistMenuExport.classList.toggle("hidden", !canExport);
  }
  if (el.playlistMenuRename) el.playlistMenuRename.classList.toggle("hidden", !ownPlaylist);
  if (el.playlistMenuDedupe) el.playlistMenuDedupe.classList.toggle("hidden", !ownPlaylist);
  el.playlistMenuShare.classList.toggle("hidden", isWave || isHistory || isLikedPin || isLocalTrackPin || Boolean(pl.liked));
  el.playlistMenuShare.disabled = !shareUrl;
  el.playlistMenuDelete.classList.toggle("hidden", !ownPlaylist);
  el.playlistMenu.classList.remove("hidden");
  syncPlaylistMenuState();

  if (mobileHooks.active) {
    el.playlistMenu.style.removeProperty("left");
    el.playlistMenu.style.removeProperty("top");
  } else {
    const scale = layoutScale();
    const x = Math.max(12, Math.min(preferredX / scale, window.innerWidth / scale - el.playlistMenu.offsetWidth - 12));
    const y = Math.max(12, Math.min(preferredY / scale, window.innerHeight / scale - el.playlistMenu.offsetHeight - 12));
    el.playlistMenu.style.left = `${x}px`;
    el.playlistMenu.style.top = `${y}px`;
  }
  if (focusFirst) el.playlistMenuPlay.focus({ preventScroll: true });
  mobileHooks.onPlaylistMenuOpen?.(pl);
}

el.playlistMenuPlay.onclick = () => {
  const target = playlistMenuTarget;
  closePlaylistMenu();
  if (!target) return;
  if (target.itemType === "wave") launchPinnedWave(target);
  else if (target.itemType === "album") autoplayAlbum(target);
  else if (target.itemType === "recent") {
    if (state.recentTracks.length) {
      invoke("play_tracks", { tracks: state.recentTracks, startIndex: 0 }).catch(showError);
    } else {
      openScreen({ kind: "recent" });
    }
  } else if (target.itemType === "liked") {
    if (state.likedTracks.length) {
      invoke("play_tracks", { tracks: state.likedTracks, startIndex: 0 }).catch(showError);
    } else {
      requestBrowse("load_liked", { autoplay: true }, true);
    }
  } else if (target.itemType === "track") {
    const track = target.track || target;
    if (track?.id) invoke("play_tracks", { tracks: [track], startIndex: 0 }).catch(showError);
  } else if (target.itemType === "artist") {
    if (state.currentScreen?.kind === "artist" && String(state.currentScreen.artist?.id) === String(target.id) && state.browseTracks.length) {
      invoke("play_tracks", { tracks: state.browseTracks, startIndex: 0 }).catch(showError);
    } else {
      openArtistPage({ id: target.id, name: target.name || target.title || "" });
    }
  } else openPlaylist(target, true);
};

el.playlistMenuPin.onclick = () => {
  const pinItem = menuTargetToPinItem(playlistMenuTarget);
  closePlaylistMenu();
  if (pinItem) toggleSidebarPin(pinItem);
};

el.playlistMenuMoveUp.onclick = () => {
  const index = Number.isInteger(playlistMenuTarget?._sidebarIndex) ? playlistMenuTarget._sidebarIndex : -1;
  closePlaylistMenu();
  if (index > 0) movePinnedSidebarItem(index, -1);
};

el.playlistMenuMoveDown.onclick = () => {
  const index = Number.isInteger(playlistMenuTarget?._sidebarIndex) ? playlistMenuTarget._sidebarIndex : -1;
  closePlaylistMenu();
  if (index >= 0) movePinnedSidebarItem(index, 1);
};

el.playlistMenuDownload.onclick = () => {
  const pl = playlistMenuTarget;
  closePlaylistMenu();
  if (pl && pl.itemType !== "album") downloadOfflinePlaylist(pl.uid, pl.kind, pl.title);
};

let pendingExportPlaylist = null;

async function runExportTracks(title, tracks) {
  if (!tracks?.length) {
    showToast("Список треков пуст", true);
    return;
  }
  try {
    const saved = await invoke("export_playlist_file", { title: title || "Плейлист", tracks });
    if (saved) showToast(`Плейлист экспортирован: ${saved}`, true);
  } catch (error) {
    showError(error);
  }
}

if (el.playlistMenuExport) {
  el.playlistMenuExport.onclick = () => {
    const target = playlistMenuTarget;
    closePlaylistMenu();
    if (!target) return;
    const targetTitle = target.liked ? "Мне нравится" : (target.title || "Плейлист");
    if (target.liked) {
      const tracks = state.activeBrowseSource === "liked" && state.browseTracks.length
        ? state.browseTracks : state.likedTracks;
      if (tracks.length) {
        runExportTracks(targetTitle, tracks);
      } else {
        pendingExportPlaylist = { source: "liked", title: targetTitle };
        openScreen({ kind: "liked" });
      }
      return;
    }
    if (target.itemType === "album") {
      if (state.activeBrowseSource === `album:${target.id}` && state.browseTracks.length) {
        runExportTracks(targetTitle, state.browseTracks);
      } else {
        pendingExportPlaylist = { source: `album:${target.id}`, title: targetTitle };
        openAlbumPage(target);
      }
      return;
    }
    if (target.uid && target.kind) {
      const key = `playlist:${target.uid}:${target.kind}`;
      if (state.activeBrowseSource === key && state.browseTracks.length) {
        runExportTracks(targetTitle, state.browseTracks);
      } else {
        pendingExportPlaylist = { source: key, title: targetTitle };
        openPlaylist(target, false);
      }
    }
  };
}

if (el.btnImportPlaylist) {
  el.btnImportPlaylist.onclick = async () => {
    try {
      const summary = await invoke("import_playlist_file");
      if (!summary) return;
      refreshPlaylistList();
      if (summary.playlist?.uid && summary.playlist?.kind) {
        openScreen({ kind: "playlist", pl: summary.playlist });
      }
      const unmatchedNote = summary.unmatched?.length
        ? `, не найдено: ${summary.unmatched.length}` : "";
      showToast(
        `Импортировано ${summary.matchedCount} из ${summary.totalItems} треков${unmatchedNote}`,
        true,
      );
    } catch (error) {
      showError(error);
    }
  };
}

if (el.playlistMenuWave) {
  el.playlistMenuWave.onclick = () => {
    const pl = playlistMenuTarget;
    closePlaylistMenu();
    if (!pl?.uid || !pl?.kind) return;
    launchPinnedWave({
      kind: "wave",
      title: `Волна: ${pl.title || "Плейлист"}`,
      seeds: [`playlist:${pl.uid}_${pl.kind}`],
      colors: [],
      filters: { ...DEFAULT_WAVE_FILTERS },
    });
  };
}

if (el.playlistMenuRename) {
  el.playlistMenuRename.onclick = () => {
    const pl = playlistMenuTarget;
    closePlaylistMenu();
    if (pl && pl.itemType !== "album" && isOwnPlaylist(pl)) openPlaylistDialog(pl, "rename");
  };
}

if (el.playlistMenuDedupe) {
  el.playlistMenuDedupe.onclick = async () => {
    const pl = playlistMenuTarget;
    closePlaylistMenu();
    if (!pl || !isOwnPlaylist(pl)) return;
    try {
      const result = await invoke("deduplicate_playlist", { uid: pl.uid, kind: pl.kind });
      const removed = Number(result?.removedCount || 0);
      if (removed > 0) {
        showToast(`Удалено дубликатов: ${removed}`, true);
        deleteCatalogSnapshot(`playlist:${pl.uid}:${pl.kind}`);
        refreshOpenPlaylist(pl);
        refreshPlaylistList();
      } else {
        showToast("Дубликаты не найдены", true);
      }
    } catch (error) {
      showError(error);
    }
  };
}

el.playlistMenuShare.onclick = async () => {
  const target = playlistMenuTarget;
  const url = playlistShareUrl(target);
  closePlaylistMenu();
  await copyShareLink(url);
};

el.playlistMenuDelete.onclick = () => {
  const pl = playlistMenuTarget;
  closePlaylistMenu();
  if (pl && pl.itemType !== "album" && isOwnPlaylist(pl)) openPlaylistDialog(pl);
};

document.addEventListener("click", (event) => {
  if (!el.playlistMenu.classList.contains("hidden")
      && !el.playlistMenu.contains(event.target)
      && (!playlistMenuTrigger || !playlistMenuTrigger.contains(event.target))) {
    closePlaylistMenu();
  }
});

function refreshOpenPlaylist(playlist) {
  if (state.activePlaylistKey === playlistKey(playlist) && state.currentScreen?.kind === "playlist") {
    requestBrowse("load_playlist", { uid: playlist.uid, kind: playlist.kind, autoplay: false }, true);
  }
}

function updatePlaylistList() {
  renderSidebarPlaylists();
  if (state.currentView === "collection") renderCollectionView();
}

let playlistDialogTarget = null;
let playlistDialogQueueTracks = null;
let playlistDialogMode = "create";

function openPlaylistDialog(playlist = null, modeOrQueueTracks = null) {
  playlistDialogTarget = playlist;
  const isRename = Boolean(playlist && modeOrQueueTracks === "rename");
  const deleting = Boolean(playlist && !isRename);
  playlistDialogQueueTracks = !deleting && !isRename && Array.isArray(modeOrQueueTracks) && modeOrQueueTracks.length
    ? modeOrQueueTracks : null;
  playlistDialogMode = deleting ? "delete" : isRename ? "rename" : playlistDialogQueueTracks ? "createQueue" : "create";
  el.playlistDialogForm.reset();
  el.playlistCreateFields.classList.toggle("hidden", deleting);
  if (el.playlistVisibilityWrap) el.playlistVisibilityWrap.classList.toggle("hidden", deleting || isRename);
  el.playlistName.required = !deleting;
  el.playlistName.disabled = deleting;
  if (playlistDialogMode === "createQueue") {
    el.playlistName.value = `Очередь ${new Date().toLocaleDateString("ru-RU")}`;
  } else if (isRename) {
    el.playlistName.value = playlist.title || "";
  }
  el.playlistDeleteMessage.classList.toggle("hidden", !deleting);
  el.playlistDeleteMessage.textContent = deleting ? `Удалить плейлист «${playlist.title}»?` : "";
  el.playlistDialogError.classList.add("hidden");
  el.playlistDialogTitle.textContent = deleting
    ? "Удалить плейлист"
    : isRename ? "Переименовать плейлист"
    : playlistDialogMode === "createQueue" ? "Сохранить очередь как плейлист" : "Создать плейлист";
  el.btnSubmitPlaylistDialog.textContent = deleting ? "Удалить" : isRename ? "Сохранить" : "Создать";
  el.btnSubmitPlaylistDialog.className = deleting ? "btn-secondary playlist-destructive" : "btn-primary";
  el.playlistDialog.showModal();
  syncWaveAnimation();
  const focusEl = deleting ? el.btnCancelPlaylistDialog : el.playlistName;
  focusEl.focus();
  if ((playlistDialogMode === "createQueue" || isRename) && typeof el.playlistName.select === "function") {
    el.playlistName.select();
  }
}

el.btnCreatePlaylist.onclick = () => openPlaylistDialog();
el.btnDeletePlaylist.onclick = () => {
  const playlist = state.currentScreen?.pl;
  if (isOwnPlaylist(playlist)) openPlaylistDialog(playlist);
};
el.btnCancelPlaylistDialog.onclick = () => el.playlistDialog.close();
el.playlistDialog.oncancel = (event) => {
  if (el.btnSubmitPlaylistDialog.disabled) event.preventDefault();
};
el.playlistDialogForm.onsubmit = async (event) => {
  event.preventDefault();
  if (el.btnSubmitPlaylistDialog.disabled || state.uid === null) return;
  const target = playlistDialogTarget;
  const uid = state.uid;
  const title = el.playlistName.value.trim();
  if (playlistDialogMode !== "delete" && !title) {
    el.playlistDialogError.textContent = "Введите название плейлиста";
    el.playlistDialogError.classList.remove("hidden");
    el.playlistName.focus();
    return;
  }
  el.playlistDialogError.classList.add("hidden");
  el.btnCancelPlaylistDialog.disabled = el.btnSubmitPlaylistDialog.disabled = true;
  try {
    if (playlistDialogMode === "delete") {
      if (!isOwnPlaylist(target)) return;
      await invoke("delete_playlist", { uid, kind: target.kind });
      if (state.uid !== uid) return;
      const key = playlistKey(target);
      syncPlaylistGroups(
        state.createdPlaylists.filter((playlist) => playlistKey(playlist) !== key),
        state.likedPlaylists.filter((playlist) => playlistKey(playlist) !== key),
      );
      removePinnedSidebarItemByKey(`playlist:${target.uid}:${target.kind}`, true);
      if (state.currentScreen?.kind === "playlist" && state.activePlaylistKey === key) openScreen({ kind: "collection" });
      if (state.lastNonSearchScreen?.kind === "playlist" && playlistKey(state.lastNonSearchScreen.pl) === key) {
        state.lastNonSearchScreen = { kind: "collection" };
      }
      showToast("Плейлист удалён", true);
    } else if (playlistDialogMode === "rename") {
      if (!isOwnPlaylist(target)) return;
      const { playlist } = await invoke("rename_playlist", { uid, kind: target.kind, title });
      if (state.uid !== uid) return;
      const key = playlistKey(target);
      const nextTitle = playlist?.title || title;
      syncPlaylistGroups(
        state.createdPlaylists.map((item) => playlistKey(item) === key ? { ...item, title: nextTitle } : item),
        state.likedPlaylists,
      );
      if (state.currentScreen?.kind === "playlist" && state.activePlaylistKey === key && state.currentScreen.pl) {
        state.currentScreen.pl = { ...state.currentScreen.pl, title: nextTitle };
        syncHeroHeader();
      }
      refreshServerPins();
      showToast("Плейлист переименован", true);
    } else if (playlistDialogMode === "createQueue" && playlistDialogQueueTracks) {
      const refs = playlistDialogQueueTracks
        .filter((t) => t?.id && !String(t.id).startsWith("local:"))
        .map((t) => ({ id: String(t.id), albumId: t.albums?.[0]?.id ? String(t.albums[0].id) : null }));
      const { playlist } = await invoke("create_playlist_with_tracks", {
        uid,
        title,
        public: el.playlistVisibility.value === "public",
        tracks: refs,
      });
      if (state.uid !== uid) return;
      if (playlist?.kind && !state.createdPlaylists.some((item) => playlistKey(item) === playlistKey(playlist))) {
        syncPlaylistGroups([playlist, ...state.createdPlaylists], state.likedPlaylists);
      }
      playlistDialogQueueTracks = null;
      showToast(`Плейлист «${title}» создан (${refs.length})`, true);
    } else {
      const { playlist } = await invoke("create_playlist", { uid, title, public: el.playlistVisibility.value === "public" });
      if (state.uid !== uid) return;
      if (playlist?.kind && !state.createdPlaylists.some((item) => playlistKey(item) === playlistKey(playlist))) {
        syncPlaylistGroups([playlist, ...state.createdPlaylists], state.likedPlaylists);
      }
      showToast("Плейлист создан", true);
    }
    el.playlistDialog.close();
    saveCatalogSnapshot("playlists", { created: state.createdPlaylists, liked: state.likedPlaylists });
    updatePlaylistList();
    refreshPlaylistList();
  } catch (error) {
    if (state.uid !== uid) return;
    el.playlistDialogError.textContent = String(error);
    el.playlistDialogError.classList.remove("hidden");
  } finally {
    el.btnCancelPlaylistDialog.disabled = el.btnSubmitPlaylistDialog.disabled = false;
  }
};

async function moveTrackInOpenPlaylist(playlist, view, fromIndex, toIndex, track) {
  if (!isOwnPlaylist(playlist) || state.playlistTrackEdit || state.playlistView !== view) return;
  const fromPos = view.positions[fromIndex];
  const toPos = view.positions[toIndex];
  if (!Number.isInteger(fromPos) || !Number.isInteger(toPos) || fromPos === toPos || view.revision == null || !track?.id) return;
  const edit = state.playlistTrackEdit = { playlist, view };
  try {
    const { revision } = await invoke("move_playlist_track", {
      uid: playlist.uid,
      kind: playlist.kind,
      revision: view.revision,
      from: fromPos,
      to: toPos,
      trackId: String(track.id),
    });
    if (state.uid !== playlist.uid) return;
    if (state.playlistView === view && state.activePlaylistKey === playlistKey(playlist)) {
      const [moved] = state.browseTracks.splice(fromIndex, 1);
      if (moved) state.browseTracks.splice(toIndex, 0, moved);
      const nextPositions = view.positions.map((pos) => {
        if (pos === fromPos) return toPos;
        if (fromPos < toPos && pos > fromPos && pos <= toPos) return pos - 1;
        if (fromPos > toPos && pos >= toPos && pos < fromPos) return pos + 1;
        return pos;
      });
      const [movedPos] = nextPositions.splice(fromIndex, 1);
      nextPositions.splice(toIndex, 0, movedPos);
      state.playlistView = {
        revision: revision ?? (view.revision + 1),
        total: view.total,
        positions: nextPositions,
      };
      renderTracks();
    } else {
      refreshOpenPlaylist(playlist);
    }
    refreshPlaylistList();
  } catch (error) {
    if (state.uid === playlist.uid) {
      showError(error);
      refreshOpenPlaylist(playlist);
    }
  } finally {
    if (state.playlistTrackEdit === edit) state.playlistTrackEdit = null;
  }
}

async function removeTrackFromOpenPlaylist(playlist, view, index, track) {
  if (!isOwnPlaylist(playlist) || state.playlistTrackEdit || state.playlistView !== view) return;
  const position = view.positions[index];
  if (!Number.isInteger(position) || view.revision == null || !track.id) return;
  const edit = state.playlistTrackEdit = { playlist, view };
  try {
    const { revision } = await invoke("remove_playlist_track", {
      uid: playlist.uid, kind: playlist.kind, revision: view.revision, index: position, trackId: String(track.id),
    });
    if (state.uid !== playlist.uid) return;
    if (state.playlistView === view && state.activePlaylistKey === playlistKey(playlist)) {
      const row = findRenderedTrackRow(el.tracksList, index);
      const restoreFocus = row?.contains(document.activeElement);
      const ghost = captureTrackRemoval(row);
      state.browseTracks.splice(index, 1);
      state.playlistView = {
        revision,
        total: Math.max(0, view.total - 1),
        positions: view.positions.filter((item) => item !== position).map((item) => item > position ? item - 1 : item),
      };
      renderTracks();
      animateTrackRemoval(ghost);
      if (state.browseRequestId !== state.appliedBrowseRequestId) refreshOpenPlaylist(playlist);
      if (restoreFocus) {
        const nextRow = findRenderedTrackRow(el.tracksList, Math.min(index, Math.max(0, state.browseTracks.length - 1)));
        (nextRow?.querySelector(".track-remove-btn") ?? el.btnDeletePlaylist).focus({ preventScroll: true });
      }
    } else {
      refreshOpenPlaylist(playlist);
    }
    refreshPlaylistList();
  } catch (error) {
    if (state.uid === playlist.uid) {
      showError(error);
      refreshOpenPlaylist(playlist);
    }
  } finally {
    if (state.playlistTrackEdit === edit) state.playlistTrackEdit = null;
  }
}

function openAlbumPage(album, focusTrackId = null) {
  if (!album?.id) return;
  openScreen({ kind: "album", album, focusTrackId: focusTrackId ? String(focusTrackId) : null });
}

const PINNED_SIDEBAR_STORAGE_KEY = "pinnedSidebarItems";
const PINNED_SIDEBAR_USER_PREFIX = "ym.ui.pinnedSidebarItems.";
const PINNED_SIDEBAR_UNPINNED_PREFIX = "ym.ui.pinnedSidebarUnpinned.";
let sidebarDrag = null;

function albumCoverUri(album) {
  if (album?.coverUri) return album.coverUri;
  const targetId = album?.id != null ? String(album.id) : "";
  for (const track of state.browseTracks || []) {
    const match = (track.albums || []).find((a) => (!targetId || String(a?.id) === targetId) && a?.coverUri);
    if (match?.coverUri) return match.coverUri;
    if (track.coverUri && (!targetId || (track.albums || []).some((a) => String(a?.id) === targetId))) {
      return track.coverUri;
    }
  }
  return "";
}

function normalizePinnedItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.kind === "wave") {
    const seeds = Array.isArray(raw.seeds) ? raw.seeds.filter((seed) => typeof seed === "string" && seed.trim()) : [];
    if (!seeds.length) return null;
    const filters = raw.filters ? { ...DEFAULT_WAVE_FILTERS, ...raw.filters } : null;
    const localOnly = Boolean(raw.localOnly && filters);
    return {
      kind: "wave", id: localOnly ? wavePresetId(seeds, filters) : seeds.join(","), ownerUid: null,
      title: raw.title || "Моя волна", subtitle: raw.subtitle || "Моя волна", coverUri: raw.coverUri || "",
      colors: Array.isArray(raw.colors) ? raw.colors.filter((color) => typeof color === "string" && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)).slice(0, 4) : [],
      seeds, filters, localOnly,
    };
  }
  if (raw.kind === "recent" || raw.itemType === "recent") {
    return {
      kind: "recent",
      id: "history",
      ownerUid: null,
      title: String(raw.title || "История"),
      coverUri: String(raw.coverUri || ""),
      localOnly: true,
    };
  }
  if (raw.kind === "liked" || raw.itemType === "liked") {
    return {
      kind: "liked",
      id: "tracks",
      ownerUid: null,
      title: String(raw.title || "Мне нравится"),
      coverUri: "",
      localOnly: true,
    };
  }
  if (raw.kind === "artist" || raw.itemType === "artist") {
    const id = String(raw.id ?? "");
    if (!id) return null;
    return {
      kind: "artist",
      id,
      ownerUid: null,
      title: String(raw.title || raw.name || "Исполнитель"),
      coverUri: String(raw.coverUri || artistAvatarUri(raw) || ""),
      localOnly: true,
    };
  }
  if (raw.kind === "track" || raw.itemType === "track") {
    const rawTrack = raw.track && typeof raw.track === "object" ? raw.track : raw;
    const id = String(raw.id ?? rawTrack?.id ?? "");
    if (!id) return null;
    const trackData = rawTrack ? compactRecentTrack(rawTrack) : null;
    const subtitle = String(
      raw.subtitle
      || (trackData?.artists || []).map((a) => a?.name).filter(Boolean).join(", ")
      || "",
    );
    return {
      kind: "track",
      id,
      ownerUid: null,
      title: String(raw.title || trackData?.title || "Трек"),
      subtitle,
      coverUri: String(raw.coverUri || trackData?.coverUri || trackData?.albums?.[0]?.coverUri || ""),
      track: trackData,
      localOnly: true,
    };
  }
  if (raw.kind === "playlist" || (raw.itemType !== "album" && raw.uid != null && raw.kind != null && !raw.liked)) {
    const ownerUid = Number(raw.ownerUid ?? raw.uid ?? 0);
    const id = String(raw.id ?? raw.playlistKind ?? raw.kind);
    if (!Number.isFinite(ownerUid) || !id || id === "playlist") return null;
    return {
      kind: "playlist",
      id,
      ownerUid,
      title: String(raw.title || "Плейлист"),
      coverUri: String(raw.coverUri || (raw.cover || raw.ogImage ? playlistCoverUri(raw) : "") || ""),
    };
  }
  if (raw.kind === "album" || raw.itemType === "album" || (raw.id != null && raw.kind === undefined)) {
    const id = String(raw.id ?? "");
    if (!id) return null;
    return {
      kind: "album",
      id,
      ownerUid: null,
      title: String(raw.title || "Альбом"),
      coverUri: String(raw.coverUri || ""),
    };
  }
  return null;
}

function pinFromPlaylist(pl) {
  if (!pl?.uid || pl.kind == null) return null;
  return normalizePinnedItem({
    kind: "playlist",
    id: String(pl.kind),
    ownerUid: Number(pl.uid),
    title: pl.title,
    coverUri: playlistCoverUri(pl),
  });
}

function pinFromAlbum(album) {
  if (!album?.id) return null;
  return normalizePinnedItem({
    kind: "album",
    id: String(album.id),
    ownerUid: null,
    title: album.title,
    coverUri: albumCoverUri(album),
  });
}

function pinForRecent() {
  const first = state.recentTracks[0];
  return normalizePinnedItem({
    kind: "recent",
    id: "history",
    title: "История",
    coverUri: first?.coverUri || first?.albums?.[0]?.coverUri || "",
    localOnly: true,
  });
}

function pinForLiked() {
  return normalizePinnedItem({
    kind: "liked",
    id: "tracks",
    title: "Мне нравится",
    localOnly: true,
  });
}

function pinFromArtist(artist) {
  if (!artist?.id) return null;
  return normalizePinnedItem({
    kind: "artist",
    id: String(artist.id),
    ownerUid: null,
    title: artist.name || artist.title || "Исполнитель",
    coverUri: artistAvatarUri(artist) || artist.coverUri || "",
    localOnly: true,
  });
}

function artistToMenuTarget(artist, extra = {}) {
  if (!artist?.id) return null;
  const name = artist.name || artist.title || "Исполнитель";
  return {
    itemType: "artist",
    id: String(artist.id),
    name,
    title: name,
    coverUri: artistAvatarUri(artist) || artist.coverUri || "",
    ...extra,
  };
}

function pinFromTrack(track) {
  if (!track?.id) return null;
  return normalizePinnedItem({
    kind: "track",
    id: String(track.id),
    title: track.title || "Трек",
    subtitle: (track.artists || []).map((a) => a?.name).filter(Boolean).join(", "),
    coverUri: track.coverUri || track.albums?.[0]?.coverUri || "",
    track: compactRecentTrack(track),
    localOnly: true,
  });
}

function albumToMenuTarget(album, extra = {}) {
  return {
    itemType: "album",
    id: String(album.id),
    title: album.title || "Альбом",
    coverUri: album.coverUri || "",
    available: album.available,
    ...extra,
  };
}

function wavePresetId(seeds, filters) {
  return "local:" + JSON.stringify([seeds, ...Object.keys(DEFAULT_WAVE_FILTERS).map((key) => filters?.[key] ?? DEFAULT_WAVE_FILTERS[key])]);
}

function displayedWavePin() {
  if (state.pendingWaveSettings?.item) return state.pendingWaveSettings.item;
  const station = state.waveStation;
  if (!station) return null;
  const preset = wavePresetId(station.seeds, station.filters);
  const matchingPreset = state.pinnedSidebarItems.find((item) => item.localOnly && item.id === preset);
  if (matchingPreset) return matchingPreset;
  const remote = state.pinnedSidebarItems.find((item) => item.kind === "wave" && item.id === station.seeds.join(","));
  const selected = state.wavePin?.seeds.join(",") === station.seeds.join(",") ? state.wavePin : null;
  if (remote || selected) return remote || selected;
  const genreMatch = !station.title && station.seeds?.length === 1 ? findWaveGenreBySeed(station.seeds[0]) : null;
  if (genreMatch) return normalizePinnedItem({ ...buildGenreWaveStation(genreMatch.tag, genreMatch.label), filters: station.filters });
  return normalizePinnedItem({ kind: "wave", ...station });
}

function currentWavePin() {
  const active = displayedWavePin();
  const seeds = active?.seeds || ["user:onyourwave"];
  const filters = state.pendingWaveSettings?.filters ?? state.waveFilters;
  const preset = wavePresetId(seeds, filters);
  if (active && preset === wavePresetId(seeds, active.filters)) return active;
  const localOnly = preset !== wavePresetId(seeds, null);
  const labels = [...el.wavePills.querySelectorAll("[data-filter]")].filter(({ dataset }) =>
    filters[dataset.filter] === dataset.value && DEFAULT_WAVE_FILTERS[dataset.filter] !== dataset.value
  ).map((button) => button.textContent.trim());
  return normalizePinnedItem({
    kind: "wave", seeds, filters: localOnly ? filters : null, localOnly,
    title: localOnly ? labels.join(" · ") || active?.title : active?.title,
    subtitle: active?.subtitle, coverUri: active?.coverUri, colors: active?.colors,
  });
}

function syncWavePinButton() {
  const pinned = isSidebarPinned(currentWavePin());
  syncPinButtonElement(el.wavePinButton, pinned, false);
  const label = pinned ? "Открепить эту волну из меню" : "Закрепить эту волну в меню";
  el.wavePinButton.title = label;
  el.wavePinButton.setAttribute("aria-label", label);
}

function launchPinnedWave(item) {
  closeWaveSettings(true);
  openScreen({ kind: "wave" });
  state.waveStarting = true;
  applyWaveFilters(item.filters, item);
  renderWaveView();
}

function pinnedItemToTarget(item, sidebarIndex = -1) {
  if (item.kind === "wave") return { ...item, itemType: "wave", _sidebarIndex: sidebarIndex };
  if (item.kind === "recent") return { ...item, itemType: "recent", _sidebarIndex: sidebarIndex };
  if (item.kind === "liked") return { ...item, itemType: "liked", _sidebarIndex: sidebarIndex };
  if (item.kind === "artist") {
    const known = state.likedArtists.find((a) => String(a?.id) === String(item.id));
    return artistToMenuTarget({
      id: item.id,
      name: known?.name || item.title,
      cover: known?.cover || (item.coverUri ? { uri: item.coverUri } : null),
      coverUri: artistAvatarUri(known) || item.coverUri,
    }, { _sidebarIndex: sidebarIndex });
  }
  if (item.kind === "track") {
    const track = item.track || {
      id: item.id,
      title: item.title,
      artists: item.subtitle ? [{ name: item.subtitle }] : [],
      coverUri: item.coverUri,
    };
    return { ...item, itemType: "track", track, _sidebarIndex: sidebarIndex };
  }
  if (item.kind === "album") {
    const known = [...state.likedAlbums, ...state.upcomingAlbums].find((a) => String(a?.id) === String(item.id));
    return albumToMenuTarget({
      id: item.id,
      title: known?.title || item.title,
      coverUri: known?.coverUri || item.coverUri,
      available: known?.available,
    }, { _sidebarIndex: sidebarIndex });
  }
  const known = state.playlists.find((pl) => Number(pl.uid) === Number(item.ownerUid) && String(pl.kind) === String(item.id));
  if (known) return { ...known, _sidebarIndex: sidebarIndex };
  return {
    uid: Number(item.ownerUid),
    kind: Number(item.id),
    title: item.title,
    cover: item.coverUri ? { uri: item.coverUri } : null,
    coverUri: item.coverUri,
    _sidebarIndex: sidebarIndex,
  };
}

function pinnedItemKey(item) {
  if (!item) return "";
  if (item.kind === "wave") return "wave:" + item.id;
  if (item.kind === "recent") return "recent:history";
  if (item.kind === "liked") return "liked:tracks";
  if (item.kind === "artist") return "artist:" + item.id;
  if (item.kind === "track") return "track:" + item.id;
  return item.kind === "album" ? `album:${item.id}` : `playlist:${item.ownerUid}:${item.id}`;
}

function readPinnedUnpinnedSet() {
  if (state.uid === null) return new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(`${PINNED_SIDEBAR_UNPINNED_PREFIX}${state.uid}`) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function writePinnedUnpinnedSet(set) {
  if (state.uid === null) return;
  saveUiPreference(`${PINNED_SIDEBAR_UNPINNED_PREFIX}${state.uid}`, JSON.stringify([...set]));
}

function savePinnedSidebarItems() {
  const serialized = JSON.stringify(state.pinnedSidebarItems);
  saveUiPreference(PINNED_SIDEBAR_STORAGE_KEY, serialized);
  if (state.uid !== null) {
    saveUiPreference(`${PINNED_SIDEBAR_USER_PREFIX}${state.uid}`, serialized);
  }
}

function loadPinnedSidebarItemsForUser(uid) {
  if (uid === null) {
    state.pinnedSidebarItems = [];
    return;
  }
  let parsed = null;
  try {
    const userRaw = localStorage.getItem(`${PINNED_SIDEBAR_USER_PREFIX}${uid}`);
    if (userRaw !== null) {
      parsed = JSON.parse(userRaw);
    } else {
      const sharedRaw = localStorage.getItem(PINNED_SIDEBAR_STORAGE_KEY);
      if (sharedRaw !== null) parsed = JSON.parse(sharedRaw);
    }
  } catch {
    parsed = [];
  }
  const seen = new Set();
  const clean = [];
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      const normalized = normalizePinnedItem(entry);
      if (!normalized) continue;
      const key = pinnedItemKey(normalized);
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(normalized);
    }
  }
  state.pinnedSidebarItems = clean;
  savePinnedSidebarItems();
}

function isSidebarPinned(item) {
  const key = typeof item === "string" ? item : pinnedItemKey(normalizePinnedItem(item));
  if (!key) return false;
  return state.pinnedSidebarItems.some((entry) => pinnedItemKey(entry) === key);
}

function createPinIconSvg() {
  return createSvgIcon("pin");
}

function syncPinButtonElement(button, pinned, showText = false) {
  if (!button) return;
  const label = pinned ? "Открепить из меню" : "Закрепить в меню";
  button.classList.toggle("is-pinned", pinned);
  button.setAttribute("aria-pressed", String(pinned));
  button.title = label;
  button.setAttribute("aria-label", label);
  if (showText) {
    let textNode = button.querySelector(".hero-pin-label");
    if (!button.querySelector("svg") || !textNode) {
      button.replaceChildren(createPinIconSvg());
      textNode = document.createElement("span");
      textNode.className = "hero-pin-label";
      button.appendChild(textNode);
    }
    textNode.textContent = label;
  } else if (!button.querySelector("svg")) {
    button.replaceChildren(createPinIconSvg());
  }
}

function currentHeroPinItem() {
  const screen = state.currentScreen;
  if (screen?.kind === "playlist" && screen.pl) {
    const resolved = state.playlists.find((item) => playlistKey(item) === playlistKey(screen.pl)) || screen.pl;
    return pinFromPlaylist(resolved);
  }
  if (screen?.kind === "album" && screen.album?.id) {
    return pinFromAlbum(screen.album);
  }
  if (screen?.kind === "artist" && screen.artist?.id) {
    const artistId = String(screen.artist.id);
    const brief = mobileArtistBriefCache.get(artistId);
    const cached = state.likedArtists.find((item) => String(item?.id) === artistId);
    const fallbackCover = state.browseTracks[0]?.coverUri || state.browseTracks[0]?.albums?.[0]?.coverUri || "";
    const resolved = { ...(cached || {}), ...(screen.artist || {}), ...(brief?.artist || {}), id: artistId };
    if (!artistAvatarUri(resolved) && fallbackCover) resolved.coverUri = fallbackCover;
    return pinFromArtist(resolved);
  }
  if (screen?.kind === "recent") {
    return pinForRecent();
  }
  if (screen?.kind === "liked") {
    return pinForLiked();
  }
  return null;
}

function syncHeroPinButton() {
  if (!el.btnPinHero) return;
  const item = currentHeroPinItem();
  el.btnPinHero.classList.toggle("hidden", !item);
  if (!item) return;
  syncPinButtonElement(el.btnPinHero, isSidebarPinned(item), true);
}

if (el.btnPinHero) {
  el.btnPinHero.onclick = () => {
    const item = currentHeroPinItem();
    if (item) toggleSidebarPin(item);
  };
}

function syncAllPinIndicators() {
  syncHeroPinButton();
  syncWavePinButton();
  syncPlaylistMenuState();
  if (el.btnCollectionPinRecent) syncPinButtonElement(el.btnCollectionPinRecent, isSidebarPinned(pinForRecent()), false);
}

let pinRequest = 0;
let loadingPins = null;
let hasServerPins = false;
const pendingPins = new Map();

function updateSidebarPins() {
  savePinnedSidebarItems();
  renderSidebarPlaylists();
  syncAllPinIndicators();
}

function resetServerPins() {
  ++pinRequest;
  pendingPins.clear();
  hasServerPins = false;
}

function landingPinItem(entry) {
  const target = entry.target;
  if (target?.kind === "album") {
    return pinFromAlbum({ id: target.id, title: entry.title, coverUri: entry.coverUri });
  }
  if (target?.kind === "playlist") {
    return pinFromPlaylist({ uid: target.uid, kind: target.playlistKind, title: entry.title, ogImage: entry.coverUri });
  }
  return null;
}

async function refreshServerPins() {
  const uid = state.uid;
  if (uid === null || pendingPins.size || loadingPins === pinRequest) return;
  const request = ++pinRequest;
  loadingPins = request;
  try {
    const result = await invoke("get_pins", { uid });
    if (uid !== state.uid || request !== pinRequest || pendingPins.size) return;
    const existing = new Map(state.pinnedSidebarItems.map((item) => [pinnedItemKey(item), item]));
    const ordered = new Map();
    const unpinned = readPinnedUnpinnedSet();
    const add = (raw, authoritative) => {
      const item = normalizePinnedItem(raw);
      if (!item) return;
      const key = pinnedItemKey(item);
      const previous = existing.get(key);
      if (ordered.has(key) || (!authoritative && unpinned.has(key))) return;
      ordered.set(key, normalizePinnedItem({
        ...item, title: raw.title || previous?.title || item.title,
        coverUri: raw.coverUri || previous?.coverUri, subtitle: raw.subtitle || previous?.subtitle,
        colors: raw.colors?.length ? raw.colors : previous?.colors, filters: raw.filters || previous?.filters,
      }));
    };
    const complete = Array.isArray(result.pins);
    hasServerPins ||= complete;
    for (const raw of result.pins ?? []) add(raw, true);
    for (const raw of result.supplemental ?? []) add(raw, false);
    for (const [key, item] of existing) {
      if ((!complete || item.localOnly) && !ordered.has(key)) ordered.set(key, item);
    }
    state.pinnedSidebarItems = [...ordered.values()];
    updateSidebarPins();
    if (state.waveStation) renderWaveView();
  } catch (error) {
    console.warn("Не удалось обновить закрепления", error);
  } finally {
    if (loadingPins === request) loadingPins = null;
  }
}

function toggleSidebarPin(rawItem) {
  const item = normalizePinnedItem(rawItem);
  if (!item || state.uid === null) return;
  const key = pinnedItemKey(item);
  if (pendingPins.has(key)) return;
  const uid = state.uid;
  const index = state.pinnedSidebarItems.findIndex((entry) => pinnedItemKey(entry) === key);
  const pinned = index < 0;
  const before = pinned ? item : state.pinnedSidebarItems[index];
  const operation = { pinned };
  if (!item.localOnly) {
    pendingPins.set(key, operation);
    ++pinRequest;
  }
  if (pinned) state.pinnedSidebarItems.push(item);
  else state.pinnedSidebarItems.splice(index, 1);
  updateSidebarPins();

  if (item.localOnly) {
    const message = item.kind === "wave"
      ? (pinned ? "Пресет закреплён на этом устройстве" : "Пресет откреплён")
      : (pinned ? "Закреплено в боковом меню" : "Откреплено из бокового меню");
    showToast(message, true);
    return pinned;
  }

  invoke("set_pin", {
    uid, id: item.kind === "wave" ? null : Number(item.id),
    playlistOwner: item.ownerUid, seeds: item.seeds ?? null, pinned,
  }).then(() => {
    if (pendingPins.get(key) === operation) {
      const unpinned = readPinnedUnpinnedSet();
      if (pinned) unpinned.delete(key);
      else unpinned.add(key);
      writePinnedUnpinnedSet(unpinned);
      showToast(pinned ? "Закреплено в боковом меню" : "Откреплено из бокового меню", true);
    }
  }).catch((error) => {
    if (pendingPins.get(key) !== operation) return;
    if (pinned) state.pinnedSidebarItems = state.pinnedSidebarItems.filter((entry) => pinnedItemKey(entry) !== key);
    else state.pinnedSidebarItems.splice(index, 0, before);
    updateSidebarPins();
    showError("Не удалось синхронизировать закрепление: " + error);
  }).finally(() => {
    if (pendingPins.get(key) === operation) {
      pendingPins.delete(key);
      if (!pendingPins.size) refreshServerPins();
    }
  });
  return pinned;
}

function removePinnedSidebarItemByKey(key, forgetUnpin = false) {
  const before = state.pinnedSidebarItems.length;
  state.pinnedSidebarItems = state.pinnedSidebarItems.filter((entry) => pinnedItemKey(entry) !== key);
  if (forgetUnpin) {
    const unpinned = readPinnedUnpinnedSet();
    unpinned.delete(key);
    writePinnedUnpinnedSet(unpinned);
  }
  if (state.pinnedSidebarItems.length !== before) {
    savePinnedSidebarItems();
    renderSidebarPlaylists();
    syncAllPinIndicators();
  }
}

function movePinnedSidebarItem(index, delta) {
  const next = index + delta;
  if (index < 0 || next < 0 || index >= state.pinnedSidebarItems.length || next >= state.pinnedSidebarItems.length) return;
  const [moved] = state.pinnedSidebarItems.splice(index, 1);
  state.pinnedSidebarItems.splice(next, 0, moved);
  savePinnedSidebarItems();
  renderSidebarPlaylists();
}

function reorderPinnedSidebarItems(from, to) {
  if (from === to || from < 0 || to < 0 || from >= state.pinnedSidebarItems.length || to >= state.pinnedSidebarItems.length) return;
  const [moved] = state.pinnedSidebarItems.splice(from, 1);
  state.pinnedSidebarItems.splice(to, 0, moved);
  savePinnedSidebarItems();
  renderSidebarPlaylists();
}

function syncPinnedMetadataAndApiPins(candidates = []) {
  const byKey = new Map(state.pinnedSidebarItems.map((item) => [pinnedItemKey(item), item]));
  const unpinned = readPinnedUnpinnedSet();
  let changed = false;
  for (const candidate of candidates) {
    const item = normalizePinnedItem(candidate.item ?? candidate);
    if (!item) continue;
    const key = pinnedItemKey(item);
    if (pendingPins.has(key)) continue;
    const previous = byKey.get(key);
    if (!hasServerPins && candidate.isPinned === false) {
      changed = byKey.delete(key) || changed;
    } else if (previous || (!hasServerPins && candidate.isPinned === true && !unpinned.has(key))) {
      const next = { ...item, coverUri: item.coverUri || previous?.coverUri || "" };
      if (!previous || next.title !== previous.title || next.coverUri !== previous.coverUri) {
        byKey.set(key, next);
        changed = true;
      }
    }
  }
  if (changed) {
    state.pinnedSidebarItems = [...byKey.values()];
    updateSidebarPins();
  }
}

function isPinnedItemActive(item) {
  if (!item) return false;
  if (item.kind === "wave") return state.currentScreen?.kind === "wave" && Boolean(state.waveStation || state.pendingWaveSettings?.item) && pinnedItemKey(currentWavePin()) === pinnedItemKey(item);
  if (item.kind === "recent") return state.currentScreen?.kind === "recent";
  if (item.kind === "liked") return state.currentScreen?.kind === "liked";
  if (item.kind === "artist") return state.currentScreen?.kind === "artist" && String(state.currentScreen.artist?.id) === String(item.id);
  if (item.kind === "track") return String(state.currentTrack?.id || "") === String(item.id);
  if (item.kind === "playlist") return state.activePlaylistKey === `${item.ownerUid}:${item.id}`;
  return state.currentScreen?.kind === "album" && String(state.currentScreen.album?.id) === String(item.id);
}

function syncSidebarPinnedActive() {
  for (const node of el.playlistsList.children) {
    const key = node.dataset.pinKey;
    if (!key) continue;
    const item = state.pinnedSidebarItems.find((entry) => pinnedItemKey(entry) === key);
    node.classList.toggle("active", isPinnedItemActive(item));
  }
}

function openPinnedSidebarItem(item) {
  if (!item) return;
  if (item.kind === "wave") {
    launchPinnedWave(item);
    return;
  }
  if (item.kind === "recent") {
    openScreen({ kind: "recent" });
    return;
  }
  if (item.kind === "liked") {
    openScreen({ kind: "liked" });
    return;
  }
  if (item.kind === "artist") {
    const known = state.likedArtists.find((a) => String(a?.id) === String(item.id));
    openArtistPage({
      id: item.id,
      name: known?.name || item.title,
      cover: known?.cover || (item.coverUri ? { uri: item.coverUri } : null),
    });
    return;
  }
  if (item.kind === "track") {
    const track = item.track || {
      id: item.id,
      title: item.title,
      artists: item.subtitle ? [{ name: item.subtitle }] : [],
      coverUri: item.coverUri,
    };
    invoke("play_tracks", { tracks: [track], startIndex: 0 }).catch(showError);
    return;
  }
  if (item.kind === "album") {
    const known = [...state.likedAlbums, ...state.upcomingAlbums].find((a) => String(a?.id) === String(item.id));
    openAlbumPage({
      id: item.id,
      title: known?.title || item.title,
      coverUri: known?.coverUri || item.coverUri,
      available: known?.available,
    });
    return;
  }
  const known = state.playlists.find((pl) => Number(pl.uid) === Number(item.ownerUid) && String(pl.kind) === String(item.id));
  openPlaylist(known || {
    uid: Number(item.ownerUid),
    kind: Number(item.id),
    title: item.title,
    cover: item.coverUri ? { uri: item.coverUri } : null,
    coverUri: item.coverUri,
  }, false);
}

function renderSidebarPlaylists() {
  if (playlistMenuTrigger && el.playlistsList.contains(playlistMenuTrigger)) closePlaylistMenu();
  el.playlistsList.innerHTML = "";
  const items = state.pinnedSidebarItems;
  el.playlistsList.classList.toggle("is-empty", items.length === 0);

  if (!items.length) {
    if (state.uid !== null) {
      const hint = document.createElement("button");
      hint.type = "button";
      hint.className = "pinned-empty-hint";
      hint.title = "Перейти в Коллекцию, чтобы закрепить плейлисты и альбомы";
      hint.onclick = () => openScreen({ kind: "collection" });
      const text = document.createElement("span");
      text.textContent = "Закрепите любимое в Коллекции";
      hint.append(text);
      el.playlistsList.appendChild(hint);
    }
    return;
  }

  const frag = document.createDocumentFragment();
  items.forEach((item, index) => {
    const key = pinnedItemKey(item);
    const btn = document.createElement("div");
    btn.className = "playlist-item" + (isPinnedItemActive(item) ? " active" : "");
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    btn.dataset.pinKey = key;
    if (item.kind === "playlist") btn.dataset.playlistKey = `${item.ownerUid}:${item.id}`;
    btn.title = item.kind === "album" ? item.title + " · Альбом"
      : item.kind === "artist" ? item.title + " · Исполнитель"
      : item.kind === "recent" ? "История прослушиваний"
      : item.kind === "track" && item.subtitle ? `${item.title} — ${item.subtitle}`
      : item.kind === "wave" && item.subtitle !== item.title ? item.title + " · " + item.subtitle : item.title;
    btn.setAttribute("aria-label", btn.title);
    btn.onclick = () => openPinnedSidebarItem(item);
    btn.onkeydown = (event) => {
      if (event.target !== btn) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openPinnedSidebarItem(item);
      } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        const rect = btn.getBoundingClientRect();
        openPlaylistMenu(pinnedItemToTarget(item, index), rect.right - 8, rect.bottom + 4, btn, true);
      }
    };
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPlaylistMenu(pinnedItemToTarget(item, index), e.clientX, e.clientY, btn, false);
    };

    btn.draggable = items.length > 1;
    btn.ondragstart = (event) => {
      if (event.target !== btn) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(index));
      sidebarDrag = { from: index, target: null };
      btn.classList.add("is-dragging");
    };
    btn.ondragend = () => {
      btn.classList.remove("is-dragging");
      sidebarDrag?.target?.classList.remove("drop-before", "drop-after");
      sidebarDrag = null;
    };
    const isAfter = (event) => {
      const { top, height } = btn.getBoundingClientRect();
      return event.clientY > top + height / 2;
    };
    btn.ondragover = (event) => {
      if (!sidebarDrag) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      sidebarDrag.target?.classList.remove("drop-before", "drop-after");
      sidebarDrag.target = btn;
      btn.classList.add(isAfter(event) ? "drop-after" : "drop-before");
    };
    btn.ondragleave = (event) => {
      if (!btn.contains(event.relatedTarget)) btn.classList.remove("drop-before", "drop-after");
    };
    btn.ondrop = (event) => {
      if (!sidebarDrag) return;
      event.preventDefault();
      const from = sidebarDrag.from;
      const boundary = index + Number(isAfter(event));
      const to = boundary - Number(from < boundary);
      sidebarDrag.target?.classList.remove("drop-before", "drop-after");
      sidebarDrag = null;
      reorderPinnedSidebarItems(from, to);
    };

    const wave = item.kind === "wave";
    const isArtistPin = item.kind === "artist";
    const isRecentPin = item.kind === "recent";
    const isLikedPin = item.kind === "liked";
    const isTrackPin = item.kind === "track";
    const coverProps = {
      uri: isTrackPin || isRecentPin || isLikedPin ? "" : item.coverUri,
      title: item.title,
      size: 100,
      wrapClass: "playlist-item-cover-wrap"
        + (wave ? " playlist-item-wave-cover" : "")
        + (isArtistPin ? " is-artist-pin" : ""),
      imgClass: "playlist-item-thumb",
      fallbackClass: "playlist-item-fallback",
      fallbackIcon: wave ? "none"
        : isRecentPin ? "history"
        : isLikedPin ? "heartFilled"
        : isArtistPin ? "artist"
        : "musicNote",
    };
    if (isTrackPin) {
      coverProps.src = trackCoverUrl(item.track || { id: item.id, coverUri: item.coverUri }, 100);
    }
    const cover = createCoverBox(coverProps);
    if (wave) {
      const colors = item.colors.length ? item.colors : seedGradient(item.seeds.join(",")).map((rgb) => "rgb(" + rgb.join(",") + ")");
      cover.firstElementChild.style.background = "radial-gradient(circle at 34% 30%, " + colors[0] + ", " + (colors[1] || colors[0]) + " 50%, " + (colors[2] || "#241535") + " 78%)";
    }
    btn.appendChild(cover);
    const caption = document.createElement("span");
    caption.className = "playlist-item-caption";
    const title = document.createElement("span");
    title.className = "playlist-item-title";
    title.textContent = item.title;
    caption.append(title);
    if ((wave && item.subtitle !== item.title) || (isTrackPin && item.subtitle)) {
      const subtitle = document.createElement("small");
      subtitle.className = "playlist-item-subtitle";
      subtitle.textContent = item.subtitle;
      caption.append(subtitle);
    }
    btn.appendChild(caption);

    frag.appendChild(btn);
  });

  el.playlistsList.appendChild(frag);
}

function artistAvatarUri(artist) {
  return artist?.cover?.uri || artist?.covers?.[0]?.uri || artist?.ogImage || "";
}

function isExplicitItem(item) {
  return String(item?.contentWarning || "").toLowerCase() === "explicit";
}

function createExplicitBadge() {
  const badge = document.createElement("span");
  badge.className = "explicit-badge";
  badge.textContent = "E";
  badge.title = "Контент 18+ (Explicit)";
  badge.setAttribute("aria-label", "Explicit");
  return badge;
}

function formatPluralNoun(count, one, few, many) {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} ${many}`;
  if (mod10 === 1) return `${count} ${one}`;
  if ([2, 3, 4].includes(mod10)) return `${count} ${few}`;
  return `${count} ${many}`;
}

function autoplayAlbum(album) {
  if (!album?.id) return;
  requestCatalog("load_album", { albumId: String(album.id), autoplay: true }, "autoplayRequestId");
}

function renderCollectionRefreshState() {
  if (!el.btnRefreshCollection) return;
  el.btnRefreshCollection.disabled = state.collectionRequestId !== null;
}

const RECENT_TRACKS_LIMIT = 100;

function recentTracksStorageKey(uid = state.uid) {
  return uid == null ? null : `ym.recentTracks.${uid}`;
}

function compactRecentTrack(track) {
  if (!track?.id) return null;
  return {
    id: String(track.id),
    title: track.title || "",
    durationMs: track.durationMs ?? null,
    coverUri: track.coverUri || "",
    ogImage: track.ogImage || "",
    contentWarning: track.contentWarning || null,
    available: track.available ?? true,
    artists: (track.artists || []).map((a) => ({ id: a.id ?? null, name: a.name || "" })),
    albums: (track.albums || []).slice(0, 1).map((a) => ({
      id: a.id ?? null,
      title: a.title || "",
      coverUri: a.coverUri || "",
    })),
  };
}

function loadRecentTracksForUser(uid = state.uid) {
  const key = recentTracksStorageKey(uid);
  if (!key) {
    state.recentTracks = [];
    return;
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    state.recentTracks = Array.isArray(parsed)
      ? parsed.map(compactRecentTrack).filter(Boolean).slice(0, RECENT_TRACKS_LIMIT)
      : [];
  } catch {
    state.recentTracks = [];
  }
}

function saveRecentTracks(uid = state.uid) {
  const key = recentTracksStorageKey(uid);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(state.recentTracks.slice(0, RECENT_TRACKS_LIMIT)));
  } catch {}
}

function recordRecentTrack(track) {
  if (!state.uid || !track?.id) return;
  const compact = compactRecentTrack(track);
  if (!compact) return;
  const recordKey = `${state.uid}:${compact.id}`;
  if (state.lastRecordedRecentKey === recordKey) return;
  state.lastRecordedRecentKey = recordKey;
  state.recentTracks = [
    compact,
    ...state.recentTracks.filter((item) => String(item.id) !== compact.id),
  ].slice(0, RECENT_TRACKS_LIMIT);
  saveRecentTracks(state.uid);
  if (state.currentView === "collection") renderCollectionRecentSection();
  if (state.currentScreen?.kind === "recent") {
    state.browseTracks = state.recentTracks.slice();
    if (el.btnClearRecent) el.btnClearRecent.classList.toggle("hidden", !state.recentTracks.length);
    renderTracks();
  }
}

function clearRecentTracks() {
  if (!state.recentTracks.length) return;
  state.recentTracks = [];
  state.lastRecordedRecentKey = null;
  saveRecentTracks(state.uid);
  renderCollectionRecentSection();
  if (state.currentScreen?.kind === "recent") {
    state.browseTracks = [];
    if (el.btnClearRecent) el.btnClearRecent.classList.add("hidden");
    renderTracks();
  }
  showToast("История прослушиваний очищена", true);
}

function renderCollectionTrackTile(track, onPlay) {
  const tile = document.createElement("div");
  tile.className = "collection-track-tile" + (String(state.currentTrack?.id) === String(track.id) ? " active" : "");
  if (track.id != null) tile.dataset.trackId = String(track.id);
  tile.onclick = onPlay;
  tile.oncontextmenu = (e) => openTrackContextMenu(e, track);

  const cover = createCoverBox({
    src: trackCoverUrl(track, 100),
    title: track.title,
    wrapClass: "track-cover-wrap",
    imgClass: "track-cover",
    fallbackClass: "track-cover-fallback",
  });
  const playHint = document.createElement("span");
  playHint.className = "collection-track-play-hint";
  playHint.setAttribute("aria-hidden", "true");
  playHint.appendChild(createSvgIcon("play"));
  cover.appendChild(playHint);

  const info = document.createElement("div");
  info.className = "collection-track-info";
  const titleRow = document.createElement("div");
  titleRow.className = "collection-track-title-row";
  const titleText = document.createElement("span");
  titleText.className = "collection-track-title";
  titleText.textContent = track.title;
  titleRow.appendChild(titleText);
  if (isExplicitItem(track)) titleRow.appendChild(createExplicitBadge());

  const artistsEl = document.createElement("div");
  artistsEl.className = "collection-track-artists";
  artistsEl.textContent = (track.artists || []).map((a) => a.name).filter(Boolean).join(", ") || "Неизвестный исполнитель";
  info.append(titleRow, artistsEl);

  const liked = state.likedIds.has(String(track.id));
  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.dataset.likeTrackId = String(track.id || "");
  likeBtn.className = "icon-btn";
  setLikeButtonIcon(likeBtn, liked);
  likeBtn.title = liked ? "Убрать из «Мне нравится»" : "Добавить в «Мне нравится»";
  likeBtn.setAttribute("aria-label", likeBtn.title);
  likeBtn.onclick = (e) => {
    e.stopPropagation();
    toggleTrackLike(track);
  };

  const dur = document.createElement("span");
  dur.className = "track-dur";
  dur.textContent = fmtTime(track.durationMs);

  tile.append(cover, info, likeBtn, dur);
  return tile;
}

function renderCollectionLikedSection() {
  const count = state.likedTracks.length || state.likedCount;
  el.collectionLikedCount.textContent = formatPluralNoun(count, "трек", "трека", "треков");
  el.btnCollectionPlayLiked.disabled = state.likedTracks.length === 0 && state.likedCount === 0;
  const preview = state.likedTracks.slice(0, 8);
  el.collectionLikedGrid.replaceChildren();
  el.collectionLikedEmpty.classList.toggle("hidden", preview.length > 0);
  if (!preview.length) return;

  const frag = document.createDocumentFragment();
  preview.forEach((track, idx) => {
    frag.appendChild(renderCollectionTrackTile(track, () => {
      invoke("play_tracks", { tracks: state.likedTracks, startIndex: idx }).catch(showError);
    }));
  });
  el.collectionLikedGrid.appendChild(frag);
}

function renderCollectionRecentSection() {
  if (!el.collectionRecentSection) return;
  const count = state.recentTracks.length;
  el.collectionRecentCount.textContent = formatPluralNoun(count, "трек", "трека", "треков");
  el.btnCollectionPlayRecent.disabled = count === 0;
  el.btnCollectionClearRecent.classList.toggle("hidden", count === 0);
  const preview = state.recentTracks.slice(0, 8);
  el.collectionRecentGrid.replaceChildren();
  el.collectionRecentEmpty.classList.toggle("hidden", preview.length > 0);
  if (!preview.length) return;

  const frag = document.createDocumentFragment();
  preview.forEach((track, idx) => {
    frag.appendChild(renderCollectionTrackTile(track, () => {
      invoke("play_tracks", { tracks: state.recentTracks, startIndex: idx }).catch(showError);
    }));
  });
  el.collectionRecentGrid.appendChild(frag);
}

function getDisplayCollectionArtists() {
  if (state.likedArtists.length) return state.likedArtists;
  const scores = new Map();
  const pool = [...state.recentTracks, ...state.likedTracks];
  for (const track of pool) {
    const weight = Math.max(30000, Math.min(600000, Number(track?.durationMs) || 180000));
    const fallbackCover = track?.coverUri || track?.albums?.[0]?.coverUri || "";
    for (const artist of track?.artists || []) {
      const id = artist?.id != null ? String(artist.id) : "";
      const name = (artist?.name || "").trim();
      if (!id || id === "local" || !name) continue;
      const existing = scores.get(id);
      if (existing) {
        existing.weight += weight;
        if (!existing.artist.coverUri && (artistAvatarUri(artist) || fallbackCover)) {
          existing.artist.coverUri = artistAvatarUri(artist) || fallbackCover;
        }
      } else {
        scores.set(id, {
          weight,
          artist: {
            ...artist,
            id,
            name,
            coverUri: artistAvatarUri(artist) || fallbackCover,
            isLiked: false,
          },
        });
      }
    }
  }
  return [...scores.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 20)
    .map((entry) => entry.artist);
}

function renderCollectionArtists() {
  const expanded = state.collectionSection === "artists";
  const artists = getDisplayCollectionArtists();
  el.collectionArtistsList.classList.toggle("is-expanded", expanded);
  el.collectionArtistsList.replaceChildren();
  el.collectionArtistsCount.textContent = artists.length
    ? formatPluralNoun(artists.length, "исполнитель", "исполнителя", "исполнителей")
    : "";
  el.collectionArtistsEmpty.classList.toggle("hidden", artists.length > 0);
  if (!artists.length) return;

  const frag = document.createDocumentFragment();
  artists.forEach((artist) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "collection-artist-card";
    card.onclick = () => openArtistPage(artist);
    card.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = artistToMenuTarget(artist);
      if (target) openPlaylistMenu(target, e.clientX, e.clientY, card, false);
    };

    const avatar = createCoverBox({
      uri: artistAvatarUri(artist) || artist.coverUri || "",
      title: artist.name,
      size: 200,
      wrapClass: "collection-artist-avatar-wrap",
      imgClass: "collection-artist-avatar",
      fallbackClass: "collection-artist-fallback",
      fallbackIcon: "artist",
      fallbackText: (artist.name || "").trim().charAt(0).toUpperCase(),
    });

    const name = document.createElement("span");
    name.className = "collection-artist-name";
    name.textContent = artist.name;
    card.append(avatar, name);
    frag.appendChild(card);
  });
  el.collectionArtistsList.appendChild(frag);
  syncMobilePlayerArtistLike();
}

function buildPlaylistCard(pl) {
  const card = document.createElement("div");
  card.className = "collection-card";
  card.onclick = () => openPlaylist(pl, false);
  card.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPlaylistMenu(pl, e.clientX, e.clientY);
  };

  const coverWrap = createCoverBox({
    uri: playlistCoverUri(pl),
    title: pl.title,
    size: 300,
    wrapClass: "collection-cover-wrap",
    imgClass: "collection-cover-img",
    fallbackClass: "collection-cover-fallback",
  });

  const playBtn = document.createElement("button");
  playBtn.className = "collection-play-btn";
  playBtn.type = "button";
  playBtn.appendChild(createSvgIcon("play"));
  playBtn.title = `Слушать «${pl.title}»`;
  playBtn.setAttribute("aria-label", playBtn.title);
  playBtn.onclick = (e) => {
    e.stopPropagation();
    openPlaylist(pl, true);
  };
  coverWrap.appendChild(playBtn);

  const caption = document.createElement("div");
  caption.className = "collection-card-caption";
  const textWrap = document.createElement("div");
  const title = document.createElement("div");
  title.className = "collection-card-title";
  title.textContent = pl.title;
  const sub = document.createElement("div");
  sub.className = "collection-card-sub";
  const countLabel = pl.trackCount ? formatPluralNoun(pl.trackCount, "трек", "трека", "треков") : "";
  const ownerLogin = !isOwnPlaylist(pl) && pl.owner?.login ? pl.owner.login.trim() : "";
  if (ownerLogin && countLabel) {
    sub.classList.add("has-split");
    const ownerSpan = document.createElement("span");
    ownerSpan.className = "collection-card-owner";
    ownerSpan.textContent = ownerLogin;
    const sepSpan = document.createElement("span");
    sepSpan.className = "collection-card-sep";
    sepSpan.setAttribute("aria-hidden", "true");
    sepSpan.textContent = "·";
    const countSpan = document.createElement("span");
    countSpan.className = "collection-card-count";
    countSpan.textContent = countLabel;
    sub.append(ownerSpan, sepSpan, countSpan);
  } else {
    sub.textContent = ownerLogin || countLabel || "Плейлист";
  }
  textWrap.append(title, sub);

  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.className = "collection-card-menu";
  menuBtn.appendChild(createSvgIcon("more"));
  menuBtn.title = `Действия с плейлистом «${pl.title}»`;
  menuBtn.setAttribute("aria-label", menuBtn.title);
  menuBtn.setAttribute("aria-haspopup", "menu");
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn.onclick = (e) => {
    e.stopPropagation();
    if (playlistMenuTrigger === menuBtn && !el.playlistMenu.classList.contains("hidden")) {
      closePlaylistMenu(false);
      return;
    }
    const rect = menuBtn.getBoundingClientRect();
    openPlaylistMenu(pl, rect.right, rect.bottom + 6, menuBtn, true);
  };

  caption.append(textWrap, menuBtn);
  card.append(coverWrap, caption);
  return card;
}

function renderCollectionPlaylists() {
  const tab = state.collectionPlaylistTab;
  el.tabPlaylistsCreated.setAttribute("aria-selected", String(tab === "created"));
  el.tabPlaylistsLiked.setAttribute("aria-selected", String(tab === "liked"));
  const items = tab === "liked" ? state.likedPlaylists : state.createdPlaylists;
  el.collectionPlaylistsCount.textContent = items.length
    ? formatPluralNoun(items.length, "плейлист", "плейлиста", "плейлистов")
    : "";

  el.collectionPlaylistsGrid.replaceChildren();
  const frag = document.createDocumentFragment();
  if (tab === "created") {
    const createCard = document.createElement("button");
    createCard.type = "button";
    createCard.className = "collection-card collection-create-card";
    createCard.onclick = () => openPlaylistDialog();
    const tile = document.createElement("div");
    tile.className = "collection-create-tile";
    tile.setAttribute("aria-hidden", "true");
    tile.appendChild(createSvgIcon("plus"));
    const title = document.createElement("div");
    title.className = "collection-card-title";
    title.textContent = "Создать плейлист";
    const sub = document.createElement("div");
    sub.className = "collection-card-sub";
    sub.textContent = "Новая подборка";
    createCard.append(tile, title, sub);
    frag.appendChild(createCard);
  }
  items.forEach((pl) => frag.appendChild(buildPlaylistCard(pl)));
  el.collectionPlaylistsGrid.appendChild(frag);
  el.collectionPlaylistsEmpty.textContent = tab === "liked"
    ? "Здесь появятся понравившиеся чужие плейлисты."
    : "Плейлистов пока нет.";
  el.collectionPlaylistsEmpty.classList.toggle("hidden", tab === "created" || items.length > 0);
}

function formatReleaseDateLabel(rawDate) {
  if (!rawDate) return "Пресейв";
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return "Скоро";
  return parsed.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}

function renderCollectionAlbums() {
  const tab = state.collectionAlbumTab;
  el.tabAlbumsReleased.setAttribute("aria-selected", String(tab === "released"));
  el.tabAlbumsUpcoming.setAttribute("aria-selected", String(tab === "upcoming"));
  const items = tab === "upcoming" ? state.upcomingAlbums : state.likedAlbums;
  el.collectionAlbumsCount.textContent = items.length
    ? formatPluralNoun(items.length, "релиз", "релиза", "релизов")
    : "";

  el.collectionAlbumsGrid.replaceChildren();
  el.collectionAlbumsEmpty.textContent = tab === "upcoming"
    ? "Предстоящие релизы и пресейвы появятся здесь."
    : "Здесь появятся любимые альбомы.";
  el.collectionAlbumsEmpty.classList.toggle("hidden", items.length > 0);
  if (!items.length) return;

  const frag = document.createDocumentFragment();
  items.forEach((album) => {
    const albumTarget = albumToMenuTarget(album);
    const card = document.createElement("div");
    card.className = "collection-card";
    card.onclick = () => openAlbumPage(album);
    card.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPlaylistMenu(albumTarget, e.clientX, e.clientY, card);
    };

    const coverWrap = createCoverBox({
      uri: album.coverUri,
      title: album.title,
      size: 300,
      wrapClass: "collection-cover-wrap",
      imgClass: "collection-cover-img",
      fallbackClass: "collection-cover-fallback",
      fallbackIcon: "disc",
    });

    if (album.available !== false) {
      const playBtn = document.createElement("button");
      playBtn.className = "collection-play-btn";
      playBtn.type = "button";
      playBtn.appendChild(createSvgIcon("play"));
      playBtn.title = `Слушать «${album.title}»`;
      playBtn.setAttribute("aria-label", playBtn.title);
      playBtn.onclick = (e) => {
        e.stopPropagation();
        autoplayAlbum(album);
      };
      coverWrap.appendChild(playBtn);
    }

    const caption = document.createElement("div");
    caption.className = "collection-card-caption";
    const textWrap = document.createElement("div");
    const titleRow = document.createElement("div");
    titleRow.className = "collection-card-title-row";
    const title = document.createElement("div");
    title.className = "collection-card-title";
    title.textContent = album.title;
    titleRow.appendChild(title);
    if (isExplicitItem(album)) titleRow.appendChild(createExplicitBadge());

    const artists = (album.artists || []).map((a) => a.name).filter(Boolean).join(", ");
    const sub = document.createElement("div");
    sub.className = "collection-card-sub";
    if (tab === "upcoming") {
      sub.textContent = [artists, formatReleaseDateLabel(album.releaseDate)].filter(Boolean).join(" · ");
    } else {
      sub.textContent = [artists, album.year ? String(album.year) : ""].filter(Boolean).join(" · ") || "Альбом";
    }
    textWrap.append(titleRow, sub);

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "collection-card-menu";
    menuBtn.appendChild(createSvgIcon("more"));
    menuBtn.title = `Действия с альбомом «${album.title}»`;
    menuBtn.setAttribute("aria-label", menuBtn.title);
    menuBtn.setAttribute("aria-haspopup", "menu");
    menuBtn.setAttribute("aria-expanded", "false");
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      if (playlistMenuTrigger === menuBtn && !el.playlistMenu.classList.contains("hidden")) {
        closePlaylistMenu(false);
        return;
      }
      const rect = menuBtn.getBoundingClientRect();
      openPlaylistMenu(albumTarget, rect.right, rect.bottom + 6, menuBtn, true);
    };

    caption.append(textWrap, menuBtn);
    card.append(coverWrap, caption);
    frag.appendChild(card);
  });
  el.collectionAlbumsGrid.appendChild(frag);
}

function renderCollectionView() {
  const focused = state.collectionSection;
  if (mobileApp) document.getElementById("android-pins").classList.toggle("hidden", Boolean(focused));
  const titles = {
    artists: "Любимые исполнители",
    playlists: "Мои плейлисты",
    albums: "Любимые альбомы",
  };
  el.btnCollectionSectionBack.classList.toggle("hidden", !focused);
  el.collectionTitle.textContent = focused ? (titles[focused] || "Коллекция") : "Коллекция";

  el.collectionLikedSection.classList.toggle("hidden", Boolean(focused));
  el.collectionRecentSection?.classList.toggle("hidden", Boolean(focused));
  el.collectionArtistsSection.classList.toggle("hidden", Boolean(focused && focused !== "artists"));
  el.collectionPlaylistsSection.classList.toggle("hidden", Boolean(focused && focused !== "playlists"));
  el.collectionAlbumsSection.classList.toggle("hidden", Boolean(focused && focused !== "albums"));

  renderCollectionRefreshState();
  renderCollectionLikedSection();
  renderCollectionRecentSection();
  renderCollectionArtists();
  renderCollectionPlaylists();
  renderCollectionAlbums();
}

// --- Парсинг (Rust) и караоке-отрисовка LRC ---
let lyricsPulseEnergy = 0;

function resetLyricsReactiveTint() {
  lyricsPulseEnergy = 0;
  if (!el.lyricsOverlayTint) return;
  el.lyricsOverlayTint.style.removeProperty("opacity");
  el.lyricsOverlayTint.style.removeProperty("filter");
}

function applyLyricsReactiveTint(spectrum) {
  if (!el.lyricsOverlayTint || !el.lyricsOverlay.open || el.lyricsOverlay.classList.contains("is-closing") || !isWindowVisible()) return;
  const bass = Math.max(0, Number(spectrum?.bass || 0));
  const mid = Math.max(0, Number(spectrum?.mid || 0));
  const target = Math.min(1, bass * 0.65 + mid * 0.35);
  lyricsPulseEnergy = lyricsPulseEnergy * 0.58 + target * 0.42;
  const opacity = 0.72 + lyricsPulseEnergy * 0.28;
  const brightness = 0.96 + lyricsPulseEnergy * 0.46;
  const saturate = 1.0 + lyricsPulseEnergy * 0.34;
  el.lyricsOverlayTint.style.opacity = opacity.toFixed(3);
  el.lyricsOverlayTint.style.filter = `brightness(${brightness.toFixed(3)}) saturate(${saturate.toFixed(3)})`;
}

function syncQuoteCardTrigger() {
  if (!el.btnLyricsQuoteCard) return;
  const hasLines = Array.isArray(state.lyrics?.lines) && state.lyrics.lines.some((line) => line?.text && line.text !== "• • •");
  el.btnLyricsQuoteCard.disabled = !hasLines || !lyricsTargetTrack()?.id;
}

function setLyricsMessage(message) {
  state.lyrics = { synced: false, lines: [] };
  state.activeLyricIndex = -1;
  el.lyricsBody.textContent = message;
  el.lyricsBody.classList.add("muted");
  el.lyricsHint.classList.add("hidden");
  syncQuoteCardTrigger();
  mobileHooks.onLyricsUpdated?.({ synced: false, lines: [], message });
}

function lyricsIsVisible() {
  if (mobileHooks.isMobileLyricsVisible?.()) return true;
  return el.lyricsOverlay.open
    ? !el.lyricsOverlay.classList.contains("is-closing")
    : !el.lyricsPanel.classList.contains("hidden");
}

function lyricsTargetTrack() {
  return state.lyricsPreviewTrack || state.currentTrack;
}

function loadCurrentLyrics() {
  const track = lyricsTargetTrack();
  const trackId = track?.id ?? null;
  if (trackId !== null && state.lyricsTrackId === trackId) {
    syncActiveLyric(state.positionMs, true);
    syncQuoteCardTrigger();
    return;
  }
  state.lyricsTrackId = trackId;
  if (!trackId) {
    setLyricsMessage("Выберите трек");
    return;
  }
  setLyricsMessage("Загрузка текста...");
  invoke("fetch_lyrics", { trackId }).catch(() => {
    if (lyricsTargetTrack()?.id === trackId) renderLyricsContent(null, null);
  });
}

function isPlusRequiredLyricsText(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "").trim();
  if (!text) return false;
  const plainLines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, "").replace(/<[^>]*>/g, "").trim())
    .filter(Boolean);
  if (!plainLines.length || plainLines.length > 4) return false;
  const normalized = plainLines.join(" ").toLowerCase().replace(/ё/g, "е");
  if (normalized.length > 240) return false;
  const hasPlus = normalized.includes("плюс") || normalized.includes("plus");
  const hasSub = normalized.includes("подписк")
    || normalized.includes("подключ")
    || normalized.includes("оформ")
    || normalized.includes("доступ")
    || normalized.includes("subscribe")
    || normalized.includes("subscription");
  const hasLyricsWord = normalized.includes("текст") || normalized.includes("lyric");
  return normalized.includes("подключите подписку на плюс")
    || normalized.includes("подключите яндекс плюс")
    || normalized.includes("оформите подписку на плюс")
    || normalized.includes("subscribe to yandex plus")
    || (hasPlus && hasSub && hasLyricsWord);
}

function applyParsedLyrics(parsed) {
  if (!parsed || !Array.isArray(parsed.lines) || !parsed.lines.length) {
    setLyricsMessage("Текст песни отсутствует");
    return;
  }
  if (parsed.lines.length <= 4 && isPlusRequiredLyricsText(parsed.lines.map((line) => line?.text || "").join("\n"))) {
    setLyricsMessage("Для просмотра текста песни нужна подписка Яндекс Плюс");
    return;
  }
  state.lyrics = {
    synced: Boolean(parsed.synced),
    lines: parsed.lines.map((line) => ({
      timeMs: typeof line.timeMs === "number" ? line.timeMs : null,
      text: String(line.text || ""),
    })),
  };
  state.activeLyricIndex = -1;
  el.lyricsBody.innerHTML = "";
  el.lyricsBody.classList.remove("muted");
  el.lyricsHint.classList.toggle("hidden", !state.lyrics.synced);
  syncQuoteCardTrigger();

  const frag = document.createDocumentFragment();
  state.lyrics.lines.forEach((line) => {
    if (state.lyrics.synced && line.timeMs !== null) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lyric-line seekable";
      btn.textContent = line.text;
      btn.onclick = () => {
        invoke("seek_ms", { positionMs: line.timeMs }).catch(showError);
      };
      frag.appendChild(btn);
    } else {
      const div = document.createElement("div");
      div.className = "lyric-line plain";
      div.textContent = line.text;
      frag.appendChild(div);
    }
  });

  el.lyricsBody.appendChild(frag);
  mobileHooks.onLyricsUpdated?.({ synced: state.lyrics.synced, lines: state.lyrics.lines, message: "" });
  syncActiveLyric(state.positionMs, true);
}

function renderLyricsContent(raw, preParsed = null, plusRequired = false) {
  if (plusRequired || isPlusRequiredLyricsText(raw)) {
    setLyricsMessage("Для просмотра текста песни нужна подписка Яндекс Плюс");
    return;
  }
  if (preParsed && Array.isArray(preParsed.lines)) {
    applyParsedLyrics(preParsed);
    return;
  }
  if (!raw || !String(raw).trim()) {
    setLyricsMessage("Текст песни отсутствует");
    return;
  }
  const targetTrackId = lyricsTargetTrack()?.id ?? null;
  invoke("parse_lrc_lyrics", { raw: String(raw) })
    .then((parsed) => {
      if ((lyricsTargetTrack()?.id ?? null) !== targetTrackId) return;
      applyParsedLyrics(parsed);
    })
    .catch(() => {
      if ((lyricsTargetTrack()?.id ?? null) === targetTrackId) setLyricsMessage("Текст песни отсутствует");
    });
}

function setLyricFocusClasses(children, centerIdx, enabled) {
  if (centerIdx < 0) return;
  children[centerIdx]?.classList.toggle("active", enabled);
  for (const offset of [-1, 1]) {
    children[centerIdx + offset]?.classList.toggle("is-near", enabled);
  }
}

function syncActiveLyric(positionMs, forceScroll = false) {
  if (!state.lyrics.synced || !state.lyrics.lines.length) return;
  if (state.lyricsPreviewTrack && state.lyricsPreviewTrack.id !== state.currentTrack?.id) return;
  if (!lyricsIsVisible() || !isWindowEffectsActive()) return;

  const lines = state.lyrics.lines;
  const effectivePos = (positionMs || 0) + 120;
  let nextIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeMs <= effectivePos) {
      nextIdx = i;
    } else {
      break;
    }
  }

  if (nextIdx === state.activeLyricIndex && !forceScroll) return;

  const children = el.lyricsBody.children;
  setLyricFocusClasses(children, state.activeLyricIndex, false);
  state.activeLyricIndex = nextIdx;
  mobileHooks.syncActiveLyric?.(nextIdx, lines, true);
  if (nextIdx >= 0 && children[nextIdx]) {
    setLyricFocusClasses(children, nextIdx, true);
    const lineEl = children[nextIdx];
    const targetTop = lineEl.offsetTop - Math.max(0, (el.lyricsBody.clientHeight - lineEl.offsetHeight) / 2);
    el.lyricsBody.scrollTo({
      top: Math.max(0, targetTop),
      behavior: forceScroll || reducedMotion.matches ? "instant" : "smooth",
    });
  }
}

let lyricsOverlayCloseTimer = null;

function openLyricsOverlay(previewTrack = null) {
  const nextPreview = previewTrack?.id && previewTrack.id !== state.currentTrack?.id ? previewTrack : null;
  if (mobileApp && !nextPreview && mobileHooks.openMobileLyrics?.()) return;
  state.lyricsPreviewTrack = nextPreview;
  if (el.lyricsOverlay.open) {
    el.lyricsOverlay.scrollTop = 0;
    el.lyricsOverlay.scrollLeft = 0;
    renderLyricsOverlayPlayback();
    loadCurrentLyrics();
    requestAnimationFrame(() => syncActiveLyric(state.positionMs, true));
    return;
  }
  closeWaveSettings(true);
  closeProfilePopover(false);
  hideContextMenu();
  setPlayerMoreOpen(false);
  setMainVolumeOpen(false);
  el.lyricsOverlayCopy.appendChild(el.lyricsBody);
  el.lyricsOverlay.appendChild(el.statusToast);
  renderLyricsOverlayPlayback();
  el.lyricsOverlay.showModal();
  el.lyricsOverlay.scrollTop = 0;
  el.lyricsOverlay.scrollLeft = 0;
  syncWaveAnimation();
  renderPosition(state.positionMs);
  loadCurrentLyrics();
  requestAnimationFrame(() => syncActiveLyric(state.positionMs, true));
}

function finishLyricsOverlay() {
  clearTimeout(lyricsOverlayCloseTimer);
  lyricsOverlayCloseTimer = null;
  if (!el.lyricsOverlay.open) return;
  const hadPreview = Boolean(state.lyricsPreviewTrack);
  state.lyricsPreviewTrack = null;
  setLyricsVolumeOpen(false);
  hideContextMenu();
  el.lyricsOverlay.close();
  el.lyricsOverlay.classList.remove("is-closing");
  statusToastHome.appendChild(el.statusToast);
  el.lyricsPanel.appendChild(el.lyricsBody);
  state.isSeeking = false;
  renderPosition(state.positionMs);
  if (hadPreview && lyricsIsVisible()) loadCurrentLyrics();
  else syncActiveLyric(state.positionMs, true);
  resetLyricsReactiveTint();
  syncWaveAnimation();
}

let quoteCardSelection = [];
let quoteCardCoverImg = null;
let quoteCardCoverKey = "";

function formatTrackArtists(track) {
  return (track?.artists || []).map((artist) => artist?.name).filter(Boolean).join(", ");
}

function wrapCanvasLines(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const out = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function renderQuoteCardCanvas(track, lines) {
  const canvas = el.quoteCardCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const palette = coverPalette || [[122, 86, 224], [38, 28, 68], [218, 86, 152]];
  const c0 = palette[0] || [122, 86, 224];
  const c1 = palette[1] || [30, 24, 48];
  const c2 = palette[2] || [205, 88, 150];

  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, `rgb(${Math.round(12 + c1[0] * 0.24)}, ${Math.round(12 + c1[1] * 0.24)}, ${Math.round(18 + c1[2] * 0.28)})`);
  bgGrad.addColorStop(0.55, `rgb(${Math.round(14 + c0[0] * 0.16)}, ${Math.round(12 + c0[1] * 0.16)}, ${Math.round(20 + c0[2] * 0.2)})`);
  bgGrad.addColorStop(1, "rgb(11, 10, 18)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.2, h * 0.16, 40, w * 0.24, h * 0.22, w * 0.72);
  glow.addColorStop(0, `rgba(${c0[0]}, ${c0[1]}, ${c0[2]}, 0.34)`);
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const glow2 = ctx.createRadialGradient(w * 0.84, h * 0.84, 30, w * 0.82, h * 0.82, w * 0.6);
  glow2.addColorStop(0, `rgba(${c2[0]}, ${c2[1]}, ${c2[2]}, 0.26)`);
  glow2.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, w, h);

  const pad = 64;
  drawRoundedRectPath(ctx, 26, 26, w - 52, h - 52, 34);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const coverSize = 152;
  const coverX = pad;
  const coverY = pad + 8;
  ctx.save();
  drawRoundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 24);
  ctx.clip();
  if (quoteCardCoverImg && quoteCardCoverImg.naturalWidth > 0) {
    ctx.drawImage(quoteCardCoverImg, coverX, coverY, coverSize, coverSize);
  } else {
    const fbGrad = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
    fbGrad.addColorStop(0, `rgba(${c0[0]}, ${c0[1]}, ${c0[2]}, 0.85)`);
    fbGrad.addColorStop(1, `rgba(${c2[0]}, ${c2[1]}, ${c2[2]}, 0.75)`);
    ctx.fillStyle = fbGrad;
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
  }
  ctx.restore();
  drawRoundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 24);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const metaX = coverX + coverSize + 30;
  const metaMaxW = w - metaX - pad;
  const titleText = track?.title || "Без названия";
  const artistText = formatTrackArtists(track) || "Неизвестный исполнитель";

  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.font = "700 34px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const titleLines = wrapCanvasLines(ctx, titleText, metaMaxW).slice(0, 2);
  titleLines.forEach((l, i) => ctx.fillText(l, metaX, coverY + 26 + i * 42));

  ctx.fillStyle = "rgba(255, 255, 255, 0.68)";
  ctx.font = "500 26px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const artistLines = wrapCanvasLines(ctx, artistText, metaMaxW).slice(0, 2);
  const artistTop = coverY + 26 + titleLines.length * 42 + 8;
  artistLines.forEach((l, i) => ctx.fillText(l, metaX, artistTop + i * 32));

  ctx.fillStyle = `rgba(${c0[0]}, ${c0[1]}, ${c0[2]}, 0.8)`;
  ctx.font = "700 84px Georgia, serif";
  ctx.fillText("“", pad - 4, 286);

  const selectedTexts = (lines && lines.length ? lines : ["Выберите 1–4 строки текста слева"]).slice(0, 4);
  const quoteMaxW = w - pad * 2;
  let fontSize = selectedTexts.length <= 2 ? 46 : selectedTexts.length === 3 ? 40 : 35;
  let renderedBlocks = [];
  for (; fontSize >= 26; fontSize -= 2) {
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
    renderedBlocks = selectedTexts.map((t) => wrapCanvasLines(ctx, t, quoteMaxW));
    const totalLines = renderedBlocks.reduce((sum, blk) => sum + blk.length, 0);
    const totalH = totalLines * (fontSize * 1.28) + (renderedBlocks.length - 1) * (fontSize * 0.42);
    if (totalH <= 540) break;
  }

  let yCursor = 376;
  ctx.fillStyle = "#ffffff";
  renderedBlocks.forEach((blk) => {
    blk.forEach((row) => {
      ctx.fillText(row, pad, yCursor);
      yCursor += fontSize * 1.28;
    });
    yCursor += fontSize * 0.42;
  });

  ctx.fillStyle = "rgba(255, 255, 255, 0.46)";
  ctx.font = "600 22px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.fillText("YM Desktop Beta", pad, h - pad - 24);
}

async function openQuoteCardDialog() {
  const track = lyricsTargetTrack();
  const validLines = (state.lyrics?.lines || [])
    .map((line, index) => ({ ...line, index }))
    .filter((line) => line.text && line.text !== "• • •");
  if (!track?.id || !validLines.length || !el.quoteCardDialog) return;

  const anchorIdx = state.activeLyricIndex >= 0
    ? validLines.findIndex((item) => item.index >= state.activeLyricIndex)
    : 0;
  const start = anchorIdx >= 0 ? anchorIdx : 0;
  quoteCardSelection = validLines.slice(start, start + 2).map((item) => item.index);
  if (!quoteCardSelection.length && validLines.length) {
    quoteCardSelection = [validLines[0].index];
  }

  const getSelectedTexts = () => quoteCardSelection
    .slice()
    .sort((a, b) => a - b)
    .map((idx) => state.lyrics.lines[idx]?.text)
    .filter(Boolean);

  const frag = document.createDocumentFragment();
  validLines.forEach((item) => {
    const label = document.createElement("label");
    label.className = "quote-line-opt";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = quoteCardSelection.includes(item.index);
    checkbox.onchange = () => {
      if (checkbox.checked) {
        if (quoteCardSelection.length >= 4) {
          checkbox.checked = false;
          showToast("Можно выбрать не более 4 строк", true);
          return;
        }
        quoteCardSelection.push(item.index);
      } else {
        quoteCardSelection = quoteCardSelection.filter((idx) => idx !== item.index);
      }
      renderQuoteCardCanvas(track, getSelectedTexts());
    };
    const span = document.createElement("span");
    span.textContent = item.text;
    label.append(checkbox, span);
    frag.appendChild(label);
  });
  el.quoteLinesPicker.replaceChildren(frag);

  const { localPath: localCover, remoteUrl } = splitTrackCoverSource(track, 400);
  const nextCoverKey = `${track.id}:${localCover || remoteUrl || ""}`;
  if (quoteCardCoverKey !== nextCoverKey) {
    quoteCardCoverKey = nextCoverKey;
    quoteCardCoverImg = null;
    if (remoteUrl || localCover) {
      invoke("fetch_cover_data_url", { url: remoteUrl || null, localPath: localCover || null })
        .then((dataUrl) => {
          if (!dataUrl || quoteCardCoverKey !== nextCoverKey) return;
          const img = new Image();
          img.onload = () => {
            if (quoteCardCoverKey !== nextCoverKey) return;
            quoteCardCoverImg = img;
            renderQuoteCardCanvas(track, getSelectedTexts());
          };
          img.src = dataUrl;
        })
        .catch(() => {});
    }
  }

  renderQuoteCardCanvas(track, getSelectedTexts());
  el.quoteCardDialog.showModal();
  syncWaveAnimation();
}

if (el.btnLyricsQuoteCard) {
  el.btnLyricsQuoteCard.onclick = () => openQuoteCardDialog();
}
if (el.btnQuoteClose) {
  el.btnQuoteClose.onclick = () => el.quoteCardDialog?.close();
}
if (el.btnQuoteCopy) {
  el.btnQuoteCopy.onclick = async () => {
    if (!el.quoteCardCanvas) return;
    try {
      const blob = await new Promise((resolve) => el.quoteCardCanvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Не удалось сформировать PNG");
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        throw new Error("Копирование изображений не поддерживается в этом WebView — нажмите «Сохранить PNG»");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      showToast("Открытка скопирована в буфер обмена", true);
    } catch (error) {
      showError(error);
    }
  };
}
if (el.btnQuoteSave) {
  el.btnQuoteSave.onclick = async () => {
    if (!el.quoteCardCanvas) return;
    try {
      const blob = await new Promise((resolve) => el.quoteCardCanvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Не удалось сформировать PNG");
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const track = lyricsTargetTrack();
      const title = `${formatTrackArtists(track) || "track"} - ${track?.title || "quote"}`;
      const saved = await invoke("save_png_file", { title, bytes });
      if (saved) showToast("PNG-открытка сохранена", true);
    } catch (error) {
      showError(error);
    }
  };
}

function closeLyricsOverlay() {
  if (!el.lyricsOverlay.open || el.lyricsOverlay.classList.contains("is-closing")) return;
  if (reducedMotion.matches) {
    finishLyricsOverlay();
    return;
  }
  el.lyricsOverlay.classList.add("is-closing");
  lyricsOverlayCloseTimer = setTimeout(finishLyricsOverlay, 220);
  // Stop a previous smooth scroll while the dialog is leaving.
  el.lyricsBody.scrollTo({ top: el.lyricsBody.scrollTop, behavior: "instant" });
}

function renderLyricsOverlayPlayback() {
  const track = lyricsTargetTrack();
  const isCurrentTarget = !track || track.id === state.currentTrack?.id;
  const url = trackCoverUrl(track, 400) || null;
  if (url !== (el.lyricsCover.getAttribute("src") || null)) {
    setElementMediaSrc(el.lyricsCover, url);
    el.lyricsCover.classList.toggle("hidden", !url);
  }
  const smallUrl = trackCoverUrl(track, 100) || url;
  if (el.lyricsHeaderCover && smallUrl !== (el.lyricsHeaderCover.getAttribute("src") || null)) {
    setElementMediaSrc(el.lyricsHeaderCover, smallUrl);
    el.lyricsHeaderCover.classList.toggle("hidden", !smallUrl);
  }
  const artist = track?.artists?.map((item) => item.name).filter(Boolean).join(", ");
  const titleText = track?.title || el.npTitle.textContent || "Текст песни";
  if (el.lyricsHeaderTitle) el.lyricsHeaderTitle.textContent = titleText;
  if (el.lyricsHeaderArtist) {
    el.lyricsHeaderArtist.textContent = artist || "";
    el.lyricsHeaderArtist.classList.toggle("hidden", !artist);
  }
  const caption = track ? [artist, track.title].filter(Boolean).join(" — ") : el.npTitle.textContent;
  el.lyricsTrackTitle.textContent = caption;
  el.lyricsTrackTimeline.title = caption;
  el.lyricsDislike.disabled = !isCurrentTarget || !canDislikeCurrentTrack();
  el.lyricsMore.disabled = !track;
  if (state.contextTrack?.id !== track?.id) hideContextMenu();
  el.lyricsPlay.dataset.icon = state.playbackPhase === "loading" ? "pending" : state.isPaused ? "play" : "pause";
  el.lyricsPlay.setAttribute("aria-label", el.btnPlay.title);
  el.lyricsTimeTotal.textContent = isCurrentTarget ? el.timeTotal.textContent : fmtTime(track?.durationMs);
  el.lyricsSeekSlider.disabled = !isCurrentTarget || !state.currentTrack?.durationMs || !["playing", "paused"].includes(state.playbackPhase);
  updateCoverPalette(track);
}

// --- Контекстное меню трека ---
function openTrackContextMenu(e, track, remove = null) {
  e.preventDefault();
  e.stopPropagation();
  showTrackMenu(track, e.clientX, e.clientY, false, remove);
}

function renderTrackPlaylistOptions(track) {
  const own = state.playlists.filter(isOwnPlaylist);
  if (!own.length) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "Нет своих плейлистов";
    el.ctxPlaylistsSubmenu.replaceChildren(empty);
    return;
  }
  const trackId = String(track.id);
  const album = track.albums?.find((item) => item?.id);
  const albumId = album ? String(album.id) : null;
  el.ctxPlaylistsSubmenu.replaceChildren(...own.map((playlist) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ctx-item";
    button.textContent = playlist.title;
    button.onclick = () => {
      hideContextMenu();
      invoke("add_to_playlist", {
        uid: playlist.uid,
        kind: playlist.kind,
        trackId,
        albumId,
      }).catch(showError);
    };
    return button;
  }));
}

function enqueueSelectedTracks() {
  const tracks = getSelectedTrackEntries().map((e) => e.track).filter((t) => t?.id);
  if (!tracks.length) return;
  invoke("enqueue_tracks_next", { tracks })
    .then(() => {
      showToast(`Добавлено в очередь: ${tracks.length}`, true);
      clearTrackSelection();
    })
    .catch(showError);
}

function downloadSelectedOfflineTracks() {
  if (state.webFreeMode) return;
  const tracks = getSelectedTrackEntries()
    .map((e) => e.track)
    .filter((t) => t?.id && !String(t.id).startsWith("local:") && !state.offlineTracks.has(String(t.id)));
  if (!tracks.length) {
    showToast("Все выбранные треки уже скачаны", true);
    return;
  }
  tracks.forEach((track) => downloadOfflineTrack(track));
  showToast(`Загрузка начата: ${tracks.length}`, true);
  clearTrackSelection();
}

async function removeSelectedTracksBatch() {
  const selected = getSelectedTrackEntries();
  if (!selected.length) return;
  if (multiSelectMeta?.isLocalScreen) {
    const ids = selected.map((e) => e.track?.id).filter(Boolean);
    clearTrackSelection();
    try {
      for (const trackId of ids) {
        const updated = await invoke("remove_local_file", { trackId });
        state.localFiles = Array.isArray(updated) ? updated : state.localFiles;
      }
      await refreshLocalFolderData();
      renderOfflineTracks();
      showToast(`Удалено локальных треков: ${ids.length}`, true);
    } catch (error) {
      showError(error);
    }
    return;
  }
  const { editable, playlist, view } = multiSelectMeta || {};
  if (!editable || !playlist || view?.revision == null) return;
  const items = selected
    .map((e) => ({
      index: Number.isInteger(view.positions?.[e.origIdx]) ? view.positions[e.origIdx] : e.origIdx,
      trackId: String(e.track?.id || ""),
    }))
    .filter((x) => Number.isInteger(x.index) && x.trackId);
  if (!items.length) return;
  try {
    await invoke("remove_playlist_tracks_batch", {
      uid: playlist.uid, kind: playlist.kind, revision: view.revision, items,
    });
    clearTrackSelection();
    deleteCatalogSnapshot(`playlist:${playlist.uid}:${playlist.kind}`);
    refreshOpenPlaylist(playlist);
    refreshPlaylistList();
    showToast(`Удалено треков: ${items.length}`, true);
  } catch (error) {
    showError(error);
    refreshOpenPlaylist(playlist);
  }
}

function buildBatchPlaylistButtons(onClose) {
  const yandexTracks = getSelectedTrackEntries()
    .map((e) => e.track)
    .filter((t) => t?.id && !String(t.id).startsWith("local:"));
  if (!yandexTracks.length) return null;
  const refs = yandexTracks.map((t) => {
    const album = t.albums?.find((a) => a?.id);
    return { id: String(t.id), albumId: album ? String(album.id) : null };
  });
  const buttons = [];
  for (const pl of state.playlists.filter(isOwnPlaylist)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ctx-item";
    btn.textContent = pl.title;
    btn.onclick = async () => {
      onClose();
      try {
        await invoke("add_tracks_to_playlist_batch", { uid: pl.uid, kind: pl.kind, tracks: refs });
        deleteCatalogSnapshot(`playlist:${pl.uid}:${pl.kind}`);
        refreshOpenPlaylist(pl);
        refreshPlaylistList();
        clearTrackSelection();
        showToast(`Добавлено в «${pl.title}»: ${refs.length}`, true);
      } catch (error) {
        showError(error);
      }
    };
    buttons.push(btn);
  }
  const createBtn = document.createElement("button");
  createBtn.type = "button";
  createBtn.className = "ctx-item";
  createBtn.textContent = "+ Новый плейлист из выбранных";
  createBtn.onclick = () => {
    onClose();
    clearTrackSelection();
    openPlaylistDialog(null, yandexTracks);
  };
  buttons.push(createBtn);
  return buttons;
}

async function openLocalFileInfoDialog(track) {
  if (!track?.id || !el.localInfoDialog || !el.localInfoGrid) return;
  try {
    const entries = await invoke("list_local_file_entries");
    if (Array.isArray(entries)) state.localFileEntries = entries;
  } catch {}
  const entry = state.localFileEntries.find((item) => String(item.id) === String(track.id));
  const artist = entry?.artist || formatTrackArtists(track) || "—";
  const channels = entry?.channels === 1 ? "1 (Mono)" : entry?.channels === 2 ? "2 (Stereo)" : entry?.channels ? String(entry.channels) : "—";
  const rows = [
    ["Название", entry?.title || track.title || "—"],
    ["Исполнитель", artist],
    ["Альбом", entry?.album || track.albums?.[0]?.title || "—"],
    ["Длительность", fmtTime(entry?.durationMs ?? track.durationMs)],
    ["Формат", entry?.ext ? String(entry.ext).toUpperCase() : "—"],
    ["Битрейт", entry?.bitrateKbps ? `${entry.bitrateKbps} kbps` : "—"],
    ["Дискретизация", entry?.sampleRateHz ? `${entry.sampleRateHz} Hz` : "—"],
    ["Каналы", channels],
    ["Путь к файлу", entry?.path || "—"],
  ];
  const frag = document.createDocumentFragment();
  rows.forEach(([label, value]) => {
    const dt = document.createElement("dt");
    dt.className = "local-info-label";
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.className = "local-info-val";
    dd.textContent = value;
    frag.append(dt, dd);
  });
  el.localInfoGrid.replaceChildren(frag);
  el.localInfoDialog.showModal();
  syncWaveAnimation();
}

if (el.btnCloseLocalInfo) {
  el.btnCloseLocalInfo.onclick = () => el.localInfoDialog?.close();
}

function showTrackMenu(track, preferredX, preferredY, inLyrics = false, remove = null, playlistsOnly = false) {
  closeProfilePopover(false);
  state.contextTrack = track;
  (inLyrics ? el.lyricsOverlay : contextMenuHome).appendChild(el.contextMenu);
  el.lyricsMore.setAttribute("aria-expanded", String(inLyrics));
  el.contextMenu.classList.toggle("playlists-only", playlistsOnly);
  el.ctxPlaylistTrigger.disabled = !track.id;

  const menu = el.contextMenu;
  function positionMenu() {
    if (mobileHooks.active) {
      menu.style.removeProperty("left");
      menu.style.removeProperty("top");
      return;
    }
    const scale = layoutScale();
    const x = Math.max(12, Math.min(preferredX / scale, window.innerWidth / scale - menu.offsetWidth - 12));
    const y = Math.max(12, Math.min(preferredY / scale, window.innerHeight / scale - menu.offsetHeight - 12));
    menu.style.left = x + "px";
    menu.style.top = y + "px";
  }

  let submenuMode = "single";
  function showPlaylists(open, mode = "single") {
    submenuMode = mode;
    el.ctxPlaylistTrigger.setAttribute("aria-expanded", String(open && mode === "single"));
    el.ctxPlaylistsSubmenu.classList.toggle("hidden", !open);
    if (open) {
      if (mode === "batch") {
        const buttons = buildBatchPlaylistButtons(hideContextMenu);
        if (!buttons) {
          const empty = document.createElement("div");
          empty.className = "muted";
          empty.textContent = "Нет облачных треков среди выбранных";
          el.ctxPlaylistsSubmenu.replaceChildren(empty);
        } else {
          el.ctxPlaylistsSubmenu.replaceChildren(...buttons);
        }
      } else {
        renderTrackPlaylistOptions(track);
      }
    }
    positionMenu();
    if (open) el.ctxPlaylistsSubmenu.querySelector("button")?.focus({ preventScroll: true });
  }
  el.ctxPlaylistTrigger.onclick = () => {
    const open = el.ctxPlaylistsSubmenu.classList.contains("hidden") || submenuMode !== "single";
    showPlaylists(open, "single");
  };

  const selectedEntries = getSelectedTrackEntries();
  const batchActive = !playlistsOnly && selectedEntries.length >= 2
    && selectedEntries.some((entry) => String(entry.track?.id || "") === String(track.id || ""));
  if (el.ctxBatchSection) {
    el.ctxBatchSection.classList.toggle("hidden", !batchActive);
    if (batchActive) {
      if (el.ctxBatchTitle) el.ctxBatchTitle.textContent = `Выбрано: ${selectedEntries.length}`;
      const selectedYandex = selectedEntries.map((e) => e.track).filter((t) => t?.id && !String(t.id).startsWith("local:"));
      if (el.ctxBatchEnqueue) el.ctxBatchEnqueue.onclick = () => { hideContextMenu(); enqueueSelectedTracks(); };
      if (el.ctxBatchPlaylist) {
        el.ctxBatchPlaylist.disabled = selectedYandex.length === 0;
        el.ctxBatchPlaylist.onclick = () => {
          const open = el.ctxPlaylistsSubmenu.classList.contains("hidden") || submenuMode !== "batch";
          showPlaylists(open, "batch");
        };
      }
      if (el.ctxBatchOffline) {
        const hideOffline = state.webFreeMode || Boolean(multiSelectMeta?.isLocalScreen);
        el.ctxBatchOffline.classList.toggle("hidden", hideOffline);
        const canDownload = !hideOffline && selectedYandex.some((t) => !state.offlineTracks.has(String(t.id)));
        el.ctxBatchOffline.disabled = !canDownload;
        el.ctxBatchOffline.onclick = () => { hideContextMenu(); downloadSelectedOfflineTracks(); };
      }
      if (el.ctxBatchRemove) {
        const canRemove = Boolean(multiSelectMeta?.editable || multiSelectMeta?.isLocalScreen);
        el.ctxBatchRemove.classList.toggle("hidden", !canRemove);
        el.ctxBatchRemove.onclick = () => { hideContextMenu(); removeSelectedTracksBatch(); };
      }
      if (el.ctxBatchClear) el.ctxBatchClear.onclick = () => { hideContextMenu(); clearTrackSelection(); };
    }
  }

  const isLocalTrack = String(track.id || "").startsWith("local:");
  const artist = !isLocalTrack ? track.artists?.find((a) => a?.id && a.id !== "local") : null;
  const album = !isLocalTrack ? track.albums?.find((a) => a?.id) : null;
  el.ctxPlaylistTrigger.disabled = !track.id || isLocalTrack;
  el.ctxWave.disabled = !track.id || isLocalTrack;
  el.ctxLyrics.disabled = !track.id;
  if (el.ctxFileInfo) {
    el.ctxFileInfo.classList.toggle("hidden", playlistsOnly || !isLocalTrack);
    el.ctxFileInfo.onclick = isLocalTrack ? () => {
      hideContextMenu();
      openLocalFileInfoDialog(track);
    } : null;
  }
  if (el.ctxShareLink) el.ctxShareLink.disabled = !track.id || isLocalTrack;
  el.ctxArtist.classList.toggle("hidden", !artist);
  el.ctxAlbum.classList.toggle("hidden", !album);
  syncOfflineMenu();
  if (el.ctxPin) {
    const trackPin = pinFromTrack(track);
    el.ctxPin.classList.toggle("hidden", !trackPin);
    if (trackPin) {
      el.ctxPin.textContent = isSidebarPinned(trackPin) ? "Открепить из меню" : "Закрепить в меню";
    }
  }
  el.ctxRemovePlaylistTrack.classList.toggle("hidden", !remove);
  el.ctxRemovePlaylistTrack.onclick = remove ? () => {
    hideContextMenu();
    remove();
  } : null;

  menu.classList.remove("hidden");
  showPlaylists(playlistsOnly);
  if (!playlistsOnly) {
    const focusTarget = inLyrics
      ? el.ctxEnqueue
      : [el.ctxWave, el.ctxEnqueue, el.ctxFileInfo, el.ctxLyrics, el.ctxCopy].find(
        (btn) => btn && !btn.disabled && !btn.classList.contains("hidden"),
      );
    focusTarget?.focus({ preventScroll: true });
  }
  mobileHooks.onTrackMenuOpen?.(track, playlistsOnly);
}

function hideContextMenu(immediate = false) {
  el.lyricsMore.setAttribute("aria-expanded", "false");
  const finish = () => {
    el.contextMenu.classList.add("hidden");
    if (el.contextMenu.parentElement !== contextMenuHome) contextMenuHome.appendChild(el.contextMenu);
  };
  if (!immediate && mobileHooks.animateSheetClose?.(el.contextMenu, finish)) {
    return;
  }
  finish();
  mobileHooks.onSheetClose?.(el.contextMenu);
}

document.addEventListener("click", (event) => {
  if (!el.contextMenu.contains(event.target) && !el.lyricsMore.contains(event.target)) hideContextMenu();
});

el.ctxWave.onclick = () => {
  const track = state.contextTrack;
  hideContextMenu();
  if (track?.id) startTrackWave(track);
};

el.ctxEnqueue.onclick = () => {
  if (state.contextTrack) {
    invoke("enqueue_next", { track: state.contextTrack }).catch(showError);
  }
  hideContextMenu();
};

el.ctxLyrics.onclick = () => {
  const track = state.contextTrack;
  hideContextMenu();
  if (track?.id) openLyricsOverlay(track);
};

el.ctxOffline.onclick = () => {
  const track = state.contextTrack;
  hideContextMenu();
  if (!track?.id) return;
  if (state.offlineTracks.has(String(track.id))) removeOfflineTrack(track.id);
  else downloadOfflineTrack(track);
};

if (el.ctxPin) {
  el.ctxPin.onclick = () => {
    const track = state.contextTrack;
    hideContextMenu();
    const pinItem = pinFromTrack(track);
    if (pinItem) toggleSidebarPin(pinItem);
  };
}

el.ctxArtist.onclick = () => {
  const artist = state.contextTrack?.artists?.find((a) => a?.id);
  hideContextMenu();
  if (el.lyricsOverlay.open) closeLyricsOverlay();
  if (artist) openArtistPage(artist);
};

el.ctxAlbum.onclick = () => {
  const track = state.contextTrack;
  const album = track?.albums?.find((a) => a?.id);
  hideContextMenu();
  if (el.lyricsOverlay.open) closeLyricsOverlay();
  if (album) openAlbumPage(album, track?.id || null);
};

el.ctxCopy.onclick = async () => {
  if (state.contextTrack) {
    const artist = (state.contextTrack.artists || []).map((a) => a.name).join(", ");
    const text = artist ? `${artist} — ${state.contextTrack.title}` : state.contextTrack.title;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Скопировано: ${text}`, true);
    } catch {
      showError("Не удалось скопировать в буфер");
    }
  }
  hideContextMenu();
};

if (el.ctxShareLink) {
  el.ctxShareLink.onclick = async () => {
    const track = state.contextTrack;
    hideContextMenu();
    await copyShareLink(trackShareUrl(track));
  };
}

function renderTrackRow(track, idx, onPlay, { queueMode = false, active = false, remove = null, chart = null, chartTile = false } = {}) {
  const row = document.createElement("div");
  row.className = "track-row" + (queueMode ? " play-queue-row" : "") + (active ? " active" : "");
  if (queueMode) row.dataset.queueIdx = String(idx);
  else if (track.id) row.dataset.trackId = track.id;
  row.onclick = onPlay;
  row.oncontextmenu = (e) => openTrackContextMenu(e, track, queueMode ? null : remove);

  const idxSpan = document.createElement("span");
  idxSpan.className = "track-idx";
  if (chart) {
    idxSpan.textContent = `#${chart.position}`;
    idxSpan.classList.add("chart-rank");
    const change = chartMovement(chart);
    if (change) {
      const progress = document.createElement("span");
      progress.className = "chart-movement";
      progress.dataset.direction = change.direction;
      if (change.icon) progress.appendChild(createSvgIcon(change.icon));
      if (change.text) {
        const label = document.createElement("span");
        label.textContent = change.text;
        progress.appendChild(label);
      }
      progress.title = change.description;
      progress.setAttribute("aria-label", change.description);
      idxSpan.appendChild(progress);
    }
  } else if (queueMode && active) {
    idxSpan.appendChild(createSvgIcon("play", "queue-active-icon"));
  } else {
    idxSpan.textContent = String(idx + 1);
  }

  const cover = createCoverBox({
    src: trackCoverUrl(track, chartTile ? 300 : 100),
    title: chart ? cleanLandingText(track.title) : track.title,
    wrapClass: "track-cover-wrap",
    imgClass: "track-cover",
    fallbackClass: "track-cover-fallback",
  });
  const eqBars = document.createElement("span");
  eqBars.className = "track-eq-bars";
  eqBars.setAttribute("aria-hidden", "true");
  eqBars.innerHTML = "<i></i><i></i><i></i><i></i>";
  cover.appendChild(eqBars);

  const info = document.createElement("div");
  info.className = "track-info";
  const title = document.createElement("div");
  title.className = "track-title";
  const titleText = document.createElement("span");
  titleText.className = "track-title-text";
  titleText.textContent = chart ? cleanLandingText(track.title) : track.title;
  title.appendChild(titleText);
  if (isExplicitItem(track)) title.appendChild(createExplicitBadge());
  const sub = document.createElement("div");
  sub.className = "track-sub";
  sub.textContent = (track.artists || []).map((a) => chart ? cleanLandingText(a.name) : a.name).join(", ") || "Неизвестный исполнитель";
  info.append(title, sub);

  const dur = document.createElement("span");
  dur.className = "track-dur";
  dur.textContent = fmtTime(track.durationMs);
  const actions = document.createElement("div");
  actions.className = "track-actions";
  const offlineButton = createOfflineTrackButton(track, state.currentScreen?.kind === "offline" && !queueMode);
  const more = document.createElement("button");
  more.type = "button";
  more.className = "icon-btn track-more-btn";
  more.appendChild(createSvgIcon("more"));
  more.title = "Действия с треком";
  more.setAttribute("aria-label", `Действия с треком — ${track.title}`);
  more.onclick = (event) => {
    event.stopPropagation();
    const anchor = more.getBoundingClientRect();
    showTrackMenu(track, anchor.right, anchor.bottom, false, queueMode ? null : remove);
  };

  const coverImage = cover.querySelector("img");
  if (coverImage) coverImage.draggable = false;
  if (queueMode) {
    actions.append(offlineButton, more, createTrackRemoveButton(track, "Удалить из очереди", remove));
    row.append(idxSpan, cover, info, dur, actions);
    return row;
  }

  const isLocalTrack = String(track.id || "").startsWith("local:");
  const liked = !isLocalTrack && state.likedIds.has(String(track.id));
  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.dataset.likeTrackId = track.id || "";
  likeBtn.className = "icon-btn";
  setLikeButtonIcon(likeBtn, liked);
  likeBtn.hidden = isLocalTrack;
  likeBtn.disabled = isLocalTrack;
  likeBtn.title = liked ? "Убрать из «Мне нравится»" : "Добавить в «Мне нравится»";
  likeBtn.setAttribute("aria-label", likeBtn.title);
  likeBtn.onclick = (e) => {
    e.stopPropagation();
    toggleTrackLike(track);
  };

  if (chart) {
    const play = document.createElement("button");
    play.type = "button";
    play.className = "icon-btn chart-play-btn";
    play.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4L19 12z"/></svg>';
    play.title = "Воспроизвести";
    play.setAttribute("aria-label", `Воспроизвести — ${track.title}`);
    play.onclick = (event) => {
      event.stopPropagation();
      onPlay();
    };
    (chartTile ? cover : actions).appendChild(play);
  }
  const trackAlbum = !isLocalTrack ? track.albums?.find((a) => a?.id) : null;
  const showAlbumButton = Boolean(
    trackAlbum
    && !(state.currentScreen?.kind === "album" && String(state.currentScreen.album?.id) === String(trackAlbum.id)),
  );
  if (showAlbumButton) {
    const albumBtn = document.createElement("button");
    albumBtn.type = "button";
    albumBtn.className = "icon-btn track-album-btn";
    albumBtn.appendChild(createSvgIcon("disc"));
    albumBtn.title = trackAlbum.title ? `Открыть альбом «${trackAlbum.title}»` : "Перейти к альбому";
    albumBtn.setAttribute("aria-label", albumBtn.title);
    albumBtn.onclick = (event) => {
      event.stopPropagation();
      openAlbumPage(trackAlbum, track.id);
    };
    actions.appendChild(albumBtn);
  }
  actions.append(likeBtn, offlineButton, more);
  row.append(idxSpan, cover, info, actions, dur);
  if (remove) {
    row.classList.add("has-playlist-action");
    row.append(createTrackRemoveButton(track, "Удалить из плейлиста", remove));
  }
  mobileHooks.registerTrackRow?.(row, track, { queueMode, remove });
  return row;
}

function createTrackRemoveButton(track, action, remove) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-btn track-remove-btn";
  button.appendChild(createSvgIcon("close"));
  button.title = action;
  button.setAttribute("aria-label", `${action} — ${track.title}`);
  button.onclick = (event) => {
    event.stopPropagation();
    remove();
  };
  return button;
}

function syncActiveTrackRows() {
  const currentId = String(state.currentTrack?.id || "");
  for (const container of [el.tracksList, el.collectionLikedGrid, el.searchPanel, el.landingChart]) {
    if (!container) continue;
    container.querySelectorAll(".track-row, .collection-track-tile").forEach((row) => {
      row.classList.toggle("active", Boolean(currentId && row.dataset.trackId === currentId));
    });
  }
}

function syncTrackLikeButtons(trackId, liked) {
  for (const container of [el.tracksList, el.collectionLikedGrid, el.searchPanel, el.landingChart]) {
    if (!container) continue;
    container.querySelectorAll("[data-like-track-id]").forEach((btn) => {
      if (btn.dataset.likeTrackId === trackId) {
        setLikeButtonIcon(btn, liked);
        btn.title = liked ? "Убрать из «Мне нравится»" : "Добавить в «Мне нравится»";
        btn.setAttribute("aria-label", btn.title);
      }
    });
  }
}

function syncTrackLikeButtonsForAll() {
  for (const container of [el.tracksList, el.collectionLikedGrid, el.searchPanel, el.landingChart]) {
    if (!container) continue;
    container.querySelectorAll("[data-like-track-id]").forEach((btn) => {
      const id = btn.dataset.likeTrackId;
      if (!id) return;
      const liked = state.likedIds.has(id);
      setLikeButtonIcon(btn, liked);
      btn.title = liked ? "Убрать из «Мне нравится»" : "Добавить в «Мне нравится»";
      btn.setAttribute("aria-label", btn.title);
    });
  }
}

function updateLikedTracks(tracks, trackId, { liked, track, index = 0 }) {
  if (!liked) return tracks.filter((item) => String(item.id) !== trackId);
  if (!track || tracks.some((item) => String(item.id) === trackId)) return tracks;
  return tracks.toSpliced(index, 0, track);
}

function captureTrackRemoval(row) {
  if (!row || reducedMotion.matches) return;
  const { top, left, width, height } = layoutRect(row);
  if (!width || !height) return;
  const ghost = row.cloneNode(true);
  delete ghost.dataset.trackId;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    zIndex: "2", pointerEvents: "none",
  });
  return ghost;
}

function animateTrackRemoval(ghost) {
  if (!ghost) return;
  el.queuePanel.appendChild(ghost);
  ghost.animate([{ opacity: 1 }, { opacity: 0, transform: "translateX(-8px)" }], {
    duration: 150, easing: "ease-out",
  }).finished.then(() => ghost.remove(), () => ghost.remove());
}

function applyTrackLike(trackId, change) {
  const { liked } = change;
  if (liked) state.likedIds.add(trackId);
  else state.likedIds.delete(trackId);
  state.likedTracks = updateLikedTracks(state.likedTracks, trackId, change);
  state.likedCount = state.likedIds.size;
  renderCollectionLikedSection();
  saveCatalogSnapshot("liked", { tracks: state.likedTracks });

  if (state.activeBrowseSource === "liked") {
    const visible = state.currentView === "queue";
    const displayedBefore = getDisplayedLikedTracks();
    const displayedIndex = displayedBefore.findIndex((track) => String(track.id) === trackId);
    const next = updateLikedTracks(state.browseTracks, trackId, change);
    if (visible && next.length !== state.browseTracks.length) {
      const row = !liked && displayedIndex >= 0 ? findRenderedTrackRow(el.tracksList, displayedIndex) : null;
      const restoreFocus = row?.contains(document.activeElement);
      const ghost = captureTrackRemoval(row);
      state.browseTracks = next;
      renderTracks();
      animateTrackRemoval(ghost);
      if (restoreFocus) {
        const nextRow = findRenderedTrackRow(
          el.tracksList,
          Math.min(Math.max(0, displayedIndex), Math.max(0, next.length - 1)),
        );
        (nextRow?.querySelector("button") ?? el.navCollection).focus({ preventScroll: true });
      }
    } else {
      state.browseTracks = next;
    }
  }
  syncTrackLikeButtons(trackId, liked);
  renderNowPlayingLike();
}

function rememberTrackLike(trackId, change) {
  if (state.likedRequestId !== null && state.likedRequestId !== state.appliedLikedRequestId) {
    state.pendingLikedChanges.set(trackId, change);
  }
}

async function toggleTrackLike(track) {
  if (track?.id == null) return;
  const trackId = String(track.id);
  if (!trackId || trackId.startsWith("local:") || state.pendingLikeEdits.has(trackId)) return;
  const liked = !state.likedIds.has(trackId);
  const index = state.activeBrowseSource === "liked"
    ? state.browseTracks.findIndex((item) => String(item.id) === trackId) : -1;
  const change = { liked, track, index: Math.max(0, index) };
  state.pendingLikeEdits.set(trackId, change);
  applyTrackLike(trackId, change);
  try {
    await invoke(liked ? "like_track" : "unlike_track", { trackId });
    if (state.pendingLikeEdits.get(trackId) === change) rememberTrackLike(trackId, change);
  } catch (error) {
    if (state.pendingLikeEdits.get(trackId) !== change) return;
    const rollback = { ...change, liked: !liked };
    rememberTrackLike(trackId, rollback);
    applyTrackLike(trackId, rollback);
    showError(error);
  } finally {
    if (state.pendingLikeEdits.get(trackId) === change) state.pendingLikeEdits.delete(trackId);
  }
}

function syncLikedFilterUi() {
  if (state.webFreeMode && state.likedFilterMode === "offline") {
    state.likedFilterMode = "all";
  }
  if (el.likedFilterInput && el.likedFilterInput.value !== state.likedFilterQuery) {
    el.likedFilterInput.value = state.likedFilterQuery;
  }
  if (el.likedSortSelect) {
    el.likedSortSelect.value = state.likedSortMode;
  }
  document.querySelectorAll("[data-liked-filter]").forEach((btn) => {
    const mode = btn.dataset.likedFilter;
    if (mode === "offline") btn.classList.toggle("hidden", state.webFreeMode);
    btn.setAttribute("aria-pressed", String(mode === state.likedFilterMode));
  });
}

let likedQueryCache = { key: "", tracksRef: null, indices: null };
let likedQueryInFlight = null;
let likedQueryTimer = null;
let likedQuerySeq = 0;

let browseFilterCache = { query: "", tracksRef: null, indices: null };
let browseFilterInFlight = null;
let browseFilterSeq = 0;

let multiSelectIndices = new Set();
let multiSelectAnchor = null;
let multiSelectEntries = [];
let multiSelectMeta = null;
let multiSelectContextKey = "";

function clearTrackSelection() {
  multiSelectIndices.clear();
  multiSelectAnchor = null;
  closeMultiPlaylistMenu();
  if (el.multiSelectBar) el.multiSelectBar.classList.add("hidden");
  el.tracksList?.querySelectorAll(".track-row.is-selected").forEach((row) => row.classList.remove("is-selected"));
}

function closeMultiPlaylistMenu() {
  if (!el.multiPlaylistMenu || !el.btnMultiPlaylist) return;
  el.multiPlaylistMenu.classList.add("hidden");
  el.btnMultiPlaylist.setAttribute("aria-expanded", "false");
}

function getSelectedTrackEntries() {
  return [...multiSelectIndices]
    .sort((a, b) => a - b)
    .map((idx) => multiSelectEntries[idx])
    .filter(Boolean);
}

function syncMultiSelectUi() {
  el.tracksList?.querySelectorAll("[data-render-idx]").forEach((row) => {
    const idx = Number(row.dataset.renderIdx);
    row.classList.toggle("is-selected", Number.isInteger(idx) && multiSelectIndices.has(idx));
  });
  if (!el.multiSelectBar) return;
  const selected = getSelectedTrackEntries();
  if (!selected.length) {
    el.multiSelectBar.classList.add("hidden");
    closeMultiPlaylistMenu();
    return;
  }
  el.multiSelectBar.classList.remove("hidden");
  if (el.multiSelectCount) el.multiSelectCount.textContent = `Выбрано: ${selected.length}`;
  const yandexTracks = selected.map((e) => e.track).filter((t) => t?.id && !String(t.id).startsWith("local:"));
  if (el.btnMultiEnqueue) el.btnMultiEnqueue.disabled = selected.length === 0;
  if (el.btnMultiPlaylist) el.btnMultiPlaylist.disabled = yandexTracks.length === 0;
  if (el.btnMultiOffline) {
    el.btnMultiOffline.classList.toggle("hidden", state.webFreeMode || Boolean(multiSelectMeta?.isLocalScreen));
    const canDownload = !state.webFreeMode && yandexTracks.some((t) => !state.offlineTracks.has(String(t.id)));
    el.btnMultiOffline.disabled = !canDownload;
  }
  if (el.btnMultiRemove) {
    const canRemove = Boolean(multiSelectMeta?.editable || multiSelectMeta?.isLocalScreen);
    el.btnMultiRemove.classList.toggle("hidden", !canRemove);
    el.btnMultiRemove.disabled = !canRemove;
  }
}

function handleTrackRowClick(event, displayEntries, displayTracks, idx) {
  if (event?.target?.closest("button, a, input")) return;
  const isToggle = Boolean(event && (event.ctrlKey || event.metaKey) && !event.altKey);
  const isRange = Boolean(event && event.shiftKey && !event.altKey);
  if (!isToggle && !isRange) {
    if (multiSelectIndices.size > 0) clearTrackSelection();
    invoke("play_tracks", { tracks: displayTracks, startIndex: idx }).catch(showError);
    return;
  }
  event.preventDefault();
  window.getSelection?.()?.removeAllRanges?.();
  if (isRange) {
    const anchor = multiSelectAnchor !== null && multiSelectAnchor < displayEntries.length ? multiSelectAnchor : idx;
    if (!isToggle) multiSelectIndices.clear();
    const start = Math.min(anchor, idx);
    const end = Math.max(anchor, idx);
    for (let i = start; i <= end; i++) multiSelectIndices.add(i);
    if (multiSelectAnchor === null) multiSelectAnchor = idx;
  } else {
    if (multiSelectIndices.has(idx)) multiSelectIndices.delete(idx);
    else multiSelectIndices.add(idx);
    multiSelectAnchor = idx;
  }
  syncMultiSelectUi();
}

function scheduleLikedQueryFromRust(immediate = false) {
  clearTimeout(likedQueryTimer);
  const tracks = state.browseTracks;
  const mode = state.webFreeMode && state.likedFilterMode === "offline" ? "all" : state.likedFilterMode;
  const sort = state.likedSortMode;
  const query = state.likedFilterQuery;
  const key = `${mode}|${sort}|${query.trim()}`;
  const run = async () => {
    if (likedQueryInFlight && likedQueryInFlight.tracksRef === tracks && likedQueryInFlight.key === key) return;
    likedQueryInFlight = { tracksRef: tracks, key };
    const seq = ++likedQuerySeq;
    try {
      const indices = await invoke("query_liked_tracks", { tracks, mode, sort, query });
      if (seq !== likedQuerySeq || state.browseTracks !== tracks) return;
      likedQueryCache = { key, tracksRef: tracks, indices: Array.isArray(indices) ? indices : [] };
      if (state.currentScreen?.kind === "liked") renderTracks();
    } catch {
      // Ошибка запроса не ломает текущий экран.
    } finally {
      if (likedQueryInFlight?.tracksRef === tracks && likedQueryInFlight?.key === key) {
        likedQueryInFlight = null;
      }
    }
  };
  if (immediate) run();
  else likedQueryTimer = setTimeout(run, 35);
}

function scheduleBrowseFilterFromRust(tracks, query) {
  if (browseFilterInFlight && browseFilterInFlight.tracksRef === tracks && browseFilterInFlight.query === query) return;
  browseFilterInFlight = { tracksRef: tracks, query };
  const seq = ++browseFilterSeq;
  invoke("filter_track_list", { tracks, query })
    .then((indices) => {
      if (seq !== browseFilterSeq || state.browseTracks !== tracks) return;
      browseFilterCache = { query, tracksRef: tracks, indices: Array.isArray(indices) ? indices : [] };
      if (state.currentScreen?.kind !== "liked" && state.currentView === "queue") renderTracks();
    })
    .catch(() => {})
    .finally(() => {
      if (browseFilterInFlight?.tracksRef === tracks && browseFilterInFlight?.query === query) {
        browseFilterInFlight = null;
      }
    });
}

function getDisplayedLikedTracks() {
  const tracks = state.browseTracks;
  const mode = state.webFreeMode && state.likedFilterMode === "offline" ? "all" : state.likedFilterMode;
  const key = `${mode}|${state.likedSortMode}|${state.likedFilterQuery.trim()}`;
  if (mode === "all" && state.likedSortMode === "recent" && !state.likedFilterQuery.trim()) {
    return tracks.slice();
  }
  if (likedQueryCache.tracksRef === tracks && likedQueryCache.key === key && Array.isArray(likedQueryCache.indices)) {
    return likedQueryCache.indices
      .filter((i) => Number.isInteger(i) && i >= 0 && i < tracks.length)
      .map((i) => tracks[i]);
  }
  if (tracks.length) scheduleLikedQueryFromRust(true);
  return tracks.slice();
}

const VIRTUAL_TRACK_THRESHOLD = 60;
const VIRTUAL_TRACK_CHUNK = 16;
const VIRTUAL_TRACK_OVERSCAN = 20;
const virtualTrackControllers = new WeakMap();

function findRenderedTrackRow(container, index) {
  if (!container || index < 0) return null;
  return container.querySelector(`[data-render-idx="${index}"]`) || container.children[index] || null;
}

function destroyVirtualTrackList(listEl) {
  const existing = virtualTrackControllers.get(listEl);
  if (existing) {
    existing.destroy();
    virtualTrackControllers.delete(listEl);
  }
}

function destroyVirtualTrackListsIn(container) {
  if (!container) return;
  container.querySelectorAll(".tracks-list").forEach((node) => destroyVirtualTrackList(node));
  destroyVirtualTrackList(container);
}

function syncVirtualTrackListsIn(container) {
  if (!container) return;
  container.querySelectorAll(".tracks-list").forEach((node) => {
    virtualTrackControllers.get(node)?.renderRange(false);
  });
  virtualTrackControllers.get(container)?.renderRange(false);
}

function mountVirtualTrackList({
  listEl,
  scrollEl,
  items,
  renderItem,
  defaultStride = 66,
  threshold = VIRTUAL_TRACK_THRESHOLD,
  chunkStep = VIRTUAL_TRACK_CHUNK,
  overscan = VIRTUAL_TRACK_OVERSCAN,
  scrollToIndex = null,
  isLocked = null,
}) {
  if (!listEl || !scrollEl) return;
  const total = Array.isArray(items) ? items.length : 0;

  if (total <= threshold) {
    destroyVirtualTrackList(listEl);
    listEl.style.paddingTop = "";
    listEl.style.paddingBottom = "";
    const frag = document.createDocumentFragment();
    for (let idx = 0; idx < total; idx += 1) {
      const row = renderItem(items[idx], idx);
      if (row) {
        row.dataset.renderIdx = String(idx);
        frag.appendChild(row);
      }
    }
    listEl.replaceChildren(frag);
    if (scrollToIndex !== null && scrollToIndex >= 0 && scrollToIndex < total) {
      findRenderedTrackRow(listEl, scrollToIndex)?.scrollIntoView({ block: "center", behavior: "instant" });
    }
    return;
  }

  let ctrl = virtualTrackControllers.get(listEl);
  if (ctrl && ctrl.scrollEl !== scrollEl) {
    ctrl.destroy();
    ctrl = null;
  }

  if (!ctrl) {
    listEl.style.paddingTop = "";
    listEl.style.paddingBottom = "";
    const cs = getComputedStyle(listEl);
    const basePadTop = parseFloat(cs.paddingTop) || 0;
    const basePadBottom = parseFloat(cs.paddingBottom) || 0;
    const rowGap = parseFloat(cs.rowGap || cs.gap) || 4;

    ctrl = {
      listEl,
      scrollEl,
      items: [],
      renderItem,
      defaultStride,
      measuredStride: 0,
      basePadTop,
      basePadBottom,
      rowGap,
      renderedStart: -1,
      renderedEnd: -1,
      rafId: 0,
      lastWidth: scrollEl.clientWidth,
      lastHeight: scrollEl.clientHeight,
      isLocked,
      destroyed: false,
      getStride() {
        return this.measuredStride > 0 ? this.measuredStride : this.defaultStride;
      },
      getRange(forceScrollIdx = null) {
        const count = this.items.length;
        if (!count) return [0, 0];
        const stride = this.getStride();
        const viewH = this.scrollEl.clientHeight;
        if (viewH <= 0) {
          if (forceScrollIdx !== null && forceScrollIdx >= 0) {
            return [
              Math.max(0, forceScrollIdx - overscan),
              Math.min(count, forceScrollIdx + overscan + 1),
            ];
          }
          return [0, Math.min(count, chunkStep * 3)];
        }
        let listTopInScroll = 0;
        if (this.listEl !== this.scrollEl) {
          const scale = layoutScale() || 1;
          listTopInScroll = (this.listEl.getBoundingClientRect().top - this.scrollEl.getBoundingClientRect().top) / scale
            + this.scrollEl.scrollTop;
        }
        const relTop = Math.max(0, this.scrollEl.scrollTop - listTopInScroll - this.basePadTop);
        const relBottom = Math.max(0, relTop + viewH);
        const rawStart = Math.floor(relTop / stride);
        const rawEnd = Math.ceil(relBottom / stride);
        const start = Math.max(0, Math.floor((rawStart - overscan) / chunkStep) * chunkStep);
        const end = Math.min(count, Math.ceil((rawEnd + overscan) / chunkStep) * chunkStep);
        return [start, end];
      },
      applyPadding(start, end, stride) {
        const topExtra = start * stride;
        const bottomExtra = Math.max(0, this.items.length - end) * stride;
        this.listEl.style.paddingTop = topExtra > 0 ? `${this.basePadTop + topExtra}px` : "";
        this.listEl.style.paddingBottom = bottomExtra > 0 ? `${this.basePadBottom + bottomExtra}px` : "";
      },
      renderRange(force = false, forceScrollIdx = null) {
        if (this.destroyed) return;
        if (!this.listEl.isConnected) {
          this.destroy();
          return;
        }
        if (!force && typeof this.isLocked === "function" && this.isLocked()) return;
        const [start, end] = this.getRange(forceScrollIdx);
        if (!force && start === this.renderedStart && end === this.renderedEnd) return;

        this.renderedStart = start;
        this.renderedEnd = end;
        const usedStride = this.getStride();
        this.applyPadding(start, end, usedStride);

        const frag = document.createDocumentFragment();
        for (let idx = start; idx < end; idx += 1) {
          const row = this.renderItem(this.items[idx], idx);
          if (row) {
            row.dataset.renderIdx = String(idx);
            frag.appendChild(row);
          }
        }
        this.listEl.replaceChildren(frag);

        if (!this.measuredStride) {
          const sample = this.listEl.firstElementChild;
          if (sample && sample.offsetHeight > 0) {
            const actual = sample.offsetHeight + this.rowGap;
            this.measuredStride = actual;
            if (Math.abs(actual - usedStride) > 0.5) {
              if (forceScrollIdx !== null && forceScrollIdx >= 0 && this.scrollEl.clientHeight > 0) {
                this.scrollEl.scrollTop = Math.max(
                  0,
                  this.basePadTop + forceScrollIdx * actual - Math.max(0, (this.scrollEl.clientHeight - actual) / 2),
                );
                this.renderRange(true, null);
                return;
              }
              this.applyPadding(start, end, actual);
            }
          }
        }
      },
      scheduleRender() {
        if (this.destroyed || this.rafId) return;
        this.rafId = requestAnimationFrame(() => {
          this.rafId = 0;
          this.renderRange(false);
        });
      },
      destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        if (this.rafId) {
          cancelAnimationFrame(this.rafId);
          this.rafId = 0;
        }
        this.scrollEl.removeEventListener("scroll", this.onScroll);
        this.resizeObserver.disconnect();
        this.listEl.style.paddingTop = "";
        this.listEl.style.paddingBottom = "";
        if (virtualTrackControllers.get(this.listEl) === this) {
          virtualTrackControllers.delete(this.listEl);
        }
      },
    };

    ctrl.onScroll = () => {
      if (!ctrl.listEl.isConnected) {
        ctrl.destroy();
        return;
      }
      ctrl.scheduleRender();
    };
    ctrl.resizeObserver = new ResizeObserver(() => {
      if (!ctrl.listEl.isConnected) {
        ctrl.destroy();
        return;
      }
      const nextWidth = ctrl.scrollEl.clientWidth;
      const nextHeight = ctrl.scrollEl.clientHeight;
      if (Math.abs(nextWidth - ctrl.lastWidth) > 1) {
        ctrl.lastWidth = nextWidth;
        ctrl.measuredStride = 0;
      }
      const becameVisible = ctrl.lastHeight <= 0 && nextHeight > 0;
      ctrl.lastHeight = nextHeight;
      if (becameVisible) ctrl.renderRange(true);
      else if (nextHeight > 0) ctrl.scheduleRender();
    });

    scrollEl.addEventListener("scroll", ctrl.onScroll, { passive: true });
    ctrl.resizeObserver.observe(scrollEl);
    virtualTrackControllers.set(listEl, ctrl);
  }

  ctrl.items = items;
  ctrl.renderItem = renderItem;
  ctrl.defaultStride = defaultStride;
  ctrl.isLocked = isLocked;
  ctrl.renderedStart = -1;
  ctrl.renderedEnd = -1;

  const hasTarget = scrollToIndex !== null && scrollToIndex >= 0 && scrollToIndex < total;
  if (hasTarget && scrollEl.clientHeight > 0) {
    const s = ctrl.getStride();
    scrollEl.scrollTop = Math.max(
      0,
      ctrl.basePadTop + scrollToIndex * s - Math.max(0, (scrollEl.clientHeight - s) / 2),
    );
  }
  ctrl.renderRange(true, hasTarget ? scrollToIndex : null);
  if (hasTarget) {
    findRenderedTrackRow(listEl, scrollToIndex)?.scrollIntoView({ block: "center", behavior: "instant" });
  }
}

function formatTotalDuration(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) return "";
  const totalMs = tracks.reduce((sum, track) => sum + Math.max(0, Number(track?.durationMs) || 0), 0);
  if (totalMs < 1000) return "";
  const totalMinutes = Math.floor(totalMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  if (totalMinutes > 0) return `${totalMinutes} мин`;
  return `${Math.floor(totalMs / 1000)} сек`;
}

function formatArtistMonthlyListeners(count) {
  if (!(Number(count) > 0)) return "";
  const n = Number(count);
  const compact = n >= 10000
    ? new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 }).format(n)
    : new Intl.NumberFormat("ru-RU").format(n);
  const word = formatPluralNoun(n, "слушатель", "слушателя", "слушателей").split(" ").slice(1).join(" ");
  return `${compact} ${word} в месяц`;
}

function albumTypeLabel(album) {
  const type = String(album?.albumType || album?.metaType || "").toLowerCase();
  if (type === "single") return "Сингл";
  if (type === "compilation") return "Сборник";
  return "Альбом";
}

function extractReleaseYear(album) {
  if (Number(album?.year) > 0) return String(album.year);
  const match = /^(\d{4})/.exec(String(album?.releaseDate || ""));
  return match ? match[1] : "";
}

function mergeArtistsList(...groups) {
  for (const list of groups) {
    if (Array.isArray(list) && list.some((item) => item?.name)) {
      return list.filter((item) => item?.name);
    }
  }
  return [];
}

function resolveScreenHeroModel(screen) {
  if (!screen) return null;
  const tracks = screen.kind === "liked" ? getDisplayedLikedTracks() : state.browseTracks;
  switch (screen.kind) {
    case "liked":
      return {
        kind: "liked",
        kicker: "Коллекция",
        title: "Мне нравится",
        coverUri: "",
        fallbackIcon: "heartFilled",
        accent: "#ff5c6c",
        tracks,
      };
    case "recent":
      return {
        kind: "collection",
        kicker: "Коллекция",
        title: "Недавно играло",
        coverUri: tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "",
        fallbackIcon: "musicNote",
        accent: coverColor(tracks[0]?.derivedColors?.accent) || coverColor(tracks[0]?.albums?.[0]?.derivedColors?.accent),
        tracks,
      };
    case "offline": {
      if (screen.savedPlaylist) {
        const latest = findSavedOfflinePlaylist(screen.savedPlaylist.owner, screen.savedPlaylist.kind) || screen.savedPlaylist;
        return {
          kind: "playlist",
          kicker: "Скачанный плейлист",
          title: latest.title || "Скачанный плейлист",
          coverUri: playlistCoverUri(latest) || tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "",
          fallbackIcon: "musicNote",
          accent: coverColor(tracks[0]?.derivedColors?.accent),
          tracks,
        };
      }
      return {
        kind: "offline",
        kicker: "На устройстве",
        title: "Скачанное",
        coverUri: "",
        fallbackIcon: "download",
        tracks,
        skipDuration: true,
      };
    }
    case "playlist": {
      const pl = state.playlists.find((item) => Number(item.uid) === Number(screen.pl?.uid) && Number(item.kind) === Number(screen.pl?.kind)) || screen.pl;
      const ownerLabel = pl?.owner?.login ? (isOwnPlaylist(pl) ? "Ваш плейлист" : pl.owner.login) : "";
      return {
        kind: "playlist",
        kicker: "Плейлист",
        title: pl?.title || "Плейлист",
        coverUri: playlistCoverUri(pl) || tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "",
        fallbackIcon: "musicNote",
        accent: coverColor(tracks[0]?.derivedColors?.accent),
        ownerLabel,
        tracks,
        menuTarget: pl || null,
      };
    }
    case "album": {
      const albumId = String(screen.album?.id || "");
      const cached = state.likedAlbums.find((item) => String(item?.id) === albumId);
      const fromTrack = tracks[0]?.albums?.find((item) => String(item?.id) === albumId) || tracks[0]?.albums?.[0];
      const merged = { ...fromTrack, ...cached, ...screen.album };
      const artists = mergeArtistsList(screen.album?.artists, cached?.artists, fromTrack?.artists, tracks[0]?.artists);
      return {
        kind: "album",
        kicker: albumTypeLabel(merged),
        title: merged.title || "Альбом",
        coverUri: merged.coverUri || cached?.coverUri || fromTrack?.coverUri || tracks[0]?.coverUri || "",
        fallbackIcon: "disc",
        accent: coverColor(merged.derivedColors?.accent) || coverColor(fromTrack?.derivedColors?.accent) || coverColor(tracks[0]?.derivedColors?.accent),
        artists,
        year: extractReleaseYear(merged),
        tracks,
        menuTarget: merged.id ? albumToMenuTarget(merged) : null,
      };
    }
    case "artist": {
      const artistId = String(screen.artist?.id || "");
      const brief = mobileArtistBriefCache.get(artistId);
      const cached = state.likedArtists.find((item) => String(item?.id) === artistId);
      const title = brief?.artist?.name || screen.artist?.name || cached?.name || "Исполнитель";
      return {
        kind: "artist",
        kicker: "Исполнитель",
        title,
        coverUri: artistAvatarUri(brief?.artist) || artistAvatarUri(screen.artist) || artistAvatarUri(cached) || tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "",
        fallbackIcon: "artist",
        accent: coverColor(tracks[0]?.derivedColors?.accent) || coverColor(tracks[0]?.albums?.[0]?.derivedColors?.accent),
        listeners: formatArtistMonthlyListeners(brief?.lastMonthListeners),
        artist: { ...(cached || {}), ...(screen.artist || {}), ...(brief?.artist || {}), id: artistId, name: title },
        tracks,
        menuTarget: artistId ? { itemType: "artist", id: artistId, name: title } : null,
      };
    }
    case "searchTracks":
      return {
        kind: "search",
        kicker: "Поиск",
        title: screen.query ? `Поиск: ${screen.query}` : "Результаты поиска",
        coverUri: tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "",
        fallbackIcon: "musicNote",
        tracks,
      };
    default:
      return null;
  }
}

function syncHeroLikeButton(artist = null) {
  if (!el.btnHeroLike) return;
  const target = artist || (state.currentScreen?.kind === "artist" ? state.currentScreen.artist : null);
  const showLike = Boolean(state.currentScreen?.kind === "artist" && target?.id);
  el.btnHeroLike.classList.toggle("hidden", !showLike);
  if (!showLike) return;
  const liked = isArtistLiked(target.id);
  el.btnHeroLike.setAttribute("aria-pressed", String(liked));
  el.btnHeroLike.setAttribute("aria-label", liked ? "Удалить исполнителя из любимых" : "Добавить исполнителя в любимые");
  el.btnHeroLike.title = liked ? "Убрать из любимых" : "Добавить в любимые";
  setLikeButtonIcon(el.btnHeroLike, liked);
}

let activeHeroMenuTarget = null;

function syncHeroCoverMedia(src, fallbackIcon) {
  if (!el.heroBanner || !el.heroCoverImg || !el.heroCoverFallback) return;
  el.heroCoverFallback.replaceChildren(createSvgIcon(fallbackIcon || "musicNote"));
  const showFallback = () => {
    el.heroCoverImg.classList.add("hidden");
    el.heroCoverFallback.classList.remove("hidden");
    el.heroBanner.classList.remove("has-hero-art");
    if (el.heroBackdropArt) el.heroBackdropArt.style.backgroundImage = "";
  };
  const showImage = () => {
    el.heroCoverImg.classList.remove("hidden");
    el.heroCoverFallback.classList.add("hidden");
    el.heroBanner.classList.add("has-hero-art");
    if (el.heroBackdropArt) el.heroBackdropArt.style.backgroundImage = `url("${src}")`;
  };
  if (!src) {
    el.heroCoverImg.onload = null;
    el.heroCoverImg.onerror = null;
    el.heroCoverImg.removeAttribute("src");
    showFallback();
    return;
  }
  el.heroCoverImg.onload = showImage;
  el.heroCoverImg.onerror = showFallback;
  const prevSrc = el.heroCoverImg.getAttribute("src") || "";
  if (prevSrc !== src) {
    el.heroCoverImg.classList.add("hidden");
    el.heroCoverFallback.classList.remove("hidden");
    el.heroCoverImg.src = src;
  } else if (el.heroCoverImg.complete && el.heroCoverImg.naturalWidth > 0) {
    showImage();
  }
}

function syncHeroHeader() {
  const hero = resolveScreenHeroModel(state.currentScreen);
  if (!hero || !el.heroBanner) return;
  el.heroBanner.dataset.heroKind = hero.kind;
  el.heroKicker.textContent = hero.kicker;
  el.queueTitle.textContent = hero.title;
  if (hero.accent) {
    el.heroBanner.style.setProperty("--hero-accent", `color-mix(in srgb, ${hero.accent} 34%, transparent)`);
  } else {
    el.heroBanner.style.removeProperty("--hero-accent");
  }

  const src = hero.coverUri ? coverUrl(hero.coverUri, 400) : "";
  syncHeroCoverMedia(src, hero.fallbackIcon);

  const bylineNodes = [];
  if (hero.artists?.length) {
    hero.artists.forEach((artist, index) => {
      if (index > 0) {
        const comma = document.createElement("span");
        comma.className = "hero-byline-sep";
        comma.textContent = ",";
        bylineNodes.push(comma);
      }
      if (artist?.id) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "hero-artist-link";
        link.textContent = artist.name;
        link.onclick = () => openArtistPage(artist);
        bylineNodes.push(link);
      } else {
        const span = document.createElement("span");
        span.textContent = artist?.name || "";
        bylineNodes.push(span);
      }
    });
  }
  if (hero.year) {
    if (bylineNodes.length) {
      const sep = document.createElement("span");
      sep.className = "hero-byline-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      bylineNodes.push(sep);
    }
    const yearEl = document.createElement("span");
    yearEl.className = "hero-year";
    yearEl.textContent = hero.year;
    bylineNodes.push(yearEl);
  }
  if (!bylineNodes.length && (hero.listeners || hero.ownerLabel)) {
    const note = document.createElement("span");
    note.className = "hero-year";
    note.textContent = hero.listeners || hero.ownerLabel;
    bylineNodes.push(note);
  }
  el.heroByline.replaceChildren(...bylineNodes);
  el.heroByline.classList.toggle("hidden", bylineNodes.length === 0);

  const durationLabel = hero.skipDuration ? "" : formatTotalDuration(hero.tracks);
  el.heroDuration.textContent = durationLabel;
  el.heroDuration.classList.toggle("hidden", !durationLabel);

  activeHeroMenuTarget = hero.menuTarget || null;
  if (el.btnHeroMore) {
    el.btnHeroMore.classList.toggle("hidden", !activeHeroMenuTarget);
    if (!activeHeroMenuTarget && playlistMenuTrigger === el.btnHeroMore) {
      closePlaylistMenu(false);
    }
  }
  mobileHooks.syncMobileTopbar?.();
  syncHeroLikeButton(hero.artist || null);
}

async function refreshLocalFolderData() {
  if (mobileApp) return;
  try {
    const [entries, groups] = await Promise.all([
      invoke("list_local_file_entries"),
      invoke("group_local_folders"),
    ]);
    if (Array.isArray(entries)) state.localFileEntries = entries;
    if (Array.isArray(groups)) state.localFolderGroups = groups;
  } catch (error) {
    console.warn("Не удалось сгруппировать локальные папки", error);
  }
}

function renderGroupedLocalTracks({ displayEntries, displayTracks }) {
  destroyVirtualTrackList(el.tracksList);
  el.tracksList.style.paddingTop = "";
  el.tracksList.style.paddingBottom = "";
  const entryById = new Map();
  displayEntries.forEach((entry, idx) => {
    const id = String(entry.track?.id || "");
    if (id && !entryById.has(id)) entryById.set(id, { entry, idx });
  });

  const usedIds = new Set();
  const frag = document.createDocumentFragment();

  const appendGroup = (folderLabel, fullPath, items) => {
    if (!items.length) return;
    const head = document.createElement("div");
    head.className = "local-folder-group-head";
    const title = document.createElement("span");
    title.textContent = `${folderLabel} · ${items.length}`;
    if (fullPath) title.title = fullPath;
    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn-secondary";
    playBtn.textContent = "Слушать папку";
    playBtn.onclick = () => {
      const folderTracks = items.map((item) => item.entry.track);
      invoke("play_tracks", { tracks: folderTracks, startIndex: 0 }).catch(showError);
    };
    head.append(title, playBtn);
    frag.appendChild(head);

    for (const { entry, idx } of items) {
      const row = renderTrackRow(entry.track, idx, (event) => {
        handleTrackRowClick(event, displayEntries, displayTracks, idx);
      }, { active: state.currentTrack?.id === entry.track.id, remove: () => removeLocalFile(entry.track.id) });
      row.dataset.renderIdx = String(idx);
      if (multiSelectIndices.has(idx)) row.classList.add("is-selected");
      frag.appendChild(row);
    }
  };

  for (const group of state.localFolderGroups) {
    const items = [];
    for (const tid of group.trackIds || []) {
      const key = String(tid);
      const found = entryById.get(key);
      if (found && !usedIds.has(key)) {
        usedIds.add(key);
        items.push(found);
      }
    }
    const rawFolder = String(group.folder || "Локальная папка");
    const parts = rawFolder.split(/[\\/]+/).filter(Boolean);
    const shortFolder = parts.length >= 2 ? parts.slice(-2).join(" / ") : rawFolder;
    appendGroup(shortFolder || "Корневая папка", rawFolder, items);
  }

  const ungrouped = displayEntries
    .map((entry, idx) => ({ entry, idx }))
    .filter(({ entry }) => !usedIds.has(String(entry.track?.id || "")));
  appendGroup("Прочее", "", ungrouped);

  el.tracksList.replaceChildren(frag);
}

function renderTracks() {
  const isLiked = state.currentScreen?.kind === "liked";
  const baseTracks = isLiked ? getDisplayedLikedTracks() : state.browseTracks;
  const rawFilterQuery = !isLiked ? (featuresHooks.getBrowseTrackFilterQuery?.() || "").trim() : "";
  let displayEntries;
  if (rawFilterQuery && !isLiked) {
    if (browseFilterCache.tracksRef === baseTracks && browseFilterCache.query === rawFilterQuery
        && Array.isArray(browseFilterCache.indices)) {
      displayEntries = browseFilterCache.indices
        .filter((i) => Number.isInteger(i) && i >= 0 && i < baseTracks.length)
        .map((origIdx) => ({ track: baseTracks[origIdx], origIdx }));
    } else {
      displayEntries = baseTracks.map((track, origIdx) => ({ track, origIdx }));
      if (baseTracks.length) scheduleBrowseFilterFromRust(baseTracks, rawFilterQuery);
    }
  } else {
    displayEntries = baseTracks.map((track, origIdx) => ({ track, origIdx }));
  }
  const displayTracks = rawFilterQuery ? displayEntries.map((item) => item.track) : baseTracks;
  featuresHooks.updateTrackFilterStatus?.(displayEntries.length, baseTracks.length, Boolean(rawFilterQuery));
  el.btnHeroPlay.disabled = displayTracks.length === 0;
  if (isLiked) {
    const total = state.browseTracks.length;
    el.queueCount.textContent = displayTracks.length !== total
      ? `Показано ${displayTracks.length} из ${formatPluralNoun(total, "трек", "трека", "треков")}`
      : formatPluralNoun(total, "трек", "трека", "треков");
    el.likedFilterEmpty.classList.toggle("hidden", total === 0 || displayTracks.length > 0);
  } else {
    el.queueCount.textContent = rawFilterQuery
      ? `Показано ${displayEntries.length} из ${formatPluralNoun(baseTracks.length, "трек", "трека", "треков")}`
      : formatPluralNoun(state.playlistView?.total ?? state.browseTracks.length, "трек", "трека", "треков");
    el.likedFilterEmpty.classList.add("hidden");
  }
  syncHeroHeader();

  const playlist = state.currentScreen?.pl;
  const view = state.playlistView;
  const album = state.currentScreen?.kind === "album" ? state.currentScreen.album : null;
  const editable = isOwnPlaylist(playlist) && view?.revision != null;
  const canReorderPlaylist = editable && !rawFilterQuery && displayEntries.length > 1;
  let playlistDrag = null;
  const isLocalScreen = state.currentScreen?.kind === "offline"
    && !state.currentScreen.savedPlaylist
    && !mobileApp
    && state.offlineTab === "local";
  const nextContextKey = `${state.currentScreen?.kind || ""}|${state.activeBrowseSource || ""}|${state.offlineTab}|${isLiked ? `${state.likedFilterMode}|${state.likedSortMode}|${state.likedFilterQuery}` : rawFilterQuery}|${displayEntries.length}`;
  if (multiSelectContextKey !== nextContextKey) {
    multiSelectContextKey = nextContextKey;
    clearTrackSelection();
  }
  multiSelectEntries = displayEntries;
  multiSelectMeta = { editable, playlist, view, isLocalScreen };
  syncMultiSelectUi();
  if (isLocalScreen && !mobileApp && state.localFolderMode && !rawFilterQuery && state.localFolderGroups.length > 0) {
    renderGroupedLocalTracks({ displayEntries, displayTracks });
    syncPaginationControls();
    syncOfflinePlaylistControls();
    return;
  }
  const focusTrackId = state.currentScreen?.kind === "album" && state.currentScreen.focusTrackId
    ? String(state.currentScreen.focusTrackId)
    : null;
  const focusIdx = focusTrackId
    ? displayEntries.findIndex(({ track }) => String(track?.id) === focusTrackId)
    : -1;
  mountVirtualTrackList({
    listEl: el.tracksList,
    scrollEl: el.queuePanel,
    items: displayEntries,
    defaultStride: compactViewport.matches || window.innerWidth <= 900 ? 58 : 66,
    scrollToIndex: focusIdx >= 0 ? focusIdx : null,
    renderItem: ({ track, origIdx }, idx) => {
      const remove = editable
        ? () => removeTrackFromOpenPlaylist(playlist, view, origIdx, track)
        : isLocalScreen ? () => removeLocalFile(track.id) : null;
      const rowTrack = album?.id && !track.albums?.some((item) => item?.id)
        ? { ...track, albums: [album] } : track;
      const row = renderTrackRow(rowTrack, idx, (event) => {
        handleTrackRowClick(event, displayEntries, displayTracks, idx);
      }, { active: state.currentTrack?.id === track.id, remove });
      row.dataset.renderIdx = String(idx);
      if (multiSelectIndices.has(idx)) row.classList.add("is-selected");
      if (focusTrackId && String(track.id) === focusTrackId) {
        row.classList.add("is-focus-highlight");
      }
      if (canReorderPlaylist) {
        row.draggable = true;
        row.ondragstart = (event) => {
          if (event.target !== row || state.playlistView !== view) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(origIdx));
          playlistDrag = { from: origIdx, track, view, target: null };
          row.classList.add("is-dragging");
        };
        row.ondragend = () => {
          row.classList.remove("is-dragging");
          playlistDrag?.target?.classList.remove("drop-before", "drop-after");
          playlistDrag = null;
        };
        const isAfter = (event) => {
          const { top, height } = row.getBoundingClientRect();
          return event.clientY > top + height / 2;
        };
        row.ondragover = (event) => {
          if (playlistDrag?.view !== view) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          playlistDrag.target?.classList.remove("drop-before", "drop-after");
          playlistDrag.target = row;
          row.classList.add(isAfter(event) ? "drop-after" : "drop-before");
        };
        row.ondragleave = (event) => {
          if (!row.contains(event.relatedTarget)) row.classList.remove("drop-before", "drop-after");
        };
        row.ondrop = (event) => {
          if (playlistDrag?.view !== view) return;
          event.preventDefault();
          const { from, track: movedTrack } = playlistDrag;
          const boundary = origIdx + Number(isAfter(event));
          const to = boundary - Number(from < boundary);
          if (to !== from) moveTrackInOpenPlaylist(playlist, view, from, to, movedTrack);
        };
      }
      return row;
    },
  });
  if (focusIdx >= 0 && state.currentScreen?.kind === "album") {
    state.currentScreen.focusTrackId = null;
    setTimeout(() => {
      el.tracksList?.querySelectorAll(".track-row.is-focus-highlight").forEach((node) => {
        node.classList.remove("is-focus-highlight");
      });
    }, 2600);
  }
  syncPaginationControls();
  syncOfflinePlaylistControls();
}

const offlineIcons = {
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4"/>',
  saved: '<path d="m5 12 4 4 10-10"/>',
  pending: '<path d="M12 3a9 9 0 1 1-9 9"/>',
};
let offlineLibraryRequest = 0;
let offlineClearBusy = false;

function createOfflineTrackButton(track, inLibrary) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-btn track-offline-btn";
  button.dataset.offlineTrack = String(track.id || "");
  if (inLibrary) button.dataset.offlineLibrary = "true";
  syncOfflineButton(button);
  button.onclick = (event) => {
    event.stopPropagation();
    if (inLibrary) removeOfflineTrack(track.id);
    else if (state.offlineTracks.has(String(track.id))) showToast("Трек уже скачан", true);
    else downloadOfflineTrack(track);
  };
  return button;
}

function syncOfflineButton(button) {
  const id = button.dataset.offlineTrack;
  const isLocal = String(id || "").startsWith("local:");
  const saved = state.offlineTracks.has(id);
  const pending = state.offlineDownloads.has(id);
  const action = pending ? "pending" : saved ? "saved" : "download";
  button.hidden = !id || isLocal || state.webFreeMode;
  button.disabled = isLocal || pending || state.webFreeMode;
  button.dataset.status = action;
  button.title = pending ? "Скачивается…" : saved
    ? (button.dataset.offlineLibrary ? "Удалить из скачанного" : "Скачано")
    : "Скачать";
  button.setAttribute("aria-label", button.title);
  button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${offlineIcons[action]}</svg>`;
}

function syncOfflineMenu() {
  const id = String(state.contextTrack?.id || "");
  const isLocal = id.startsWith("local:");
  const pending = state.offlineDownloads.has(id);
  el.ctxOffline.classList.toggle("hidden", !id || isLocal || state.webFreeMode);
  el.ctxOffline.disabled = isLocal || pending || state.webFreeMode;
  el.ctxOffline.textContent = pending ? "Скачивается…" : state.offlineTracks.has(id)
    ? "Удалить из скачанного"
    : "Скачать трек";
}

function syncPlayerOfflineAction() {
  const id = String(state.currentTrack?.id || "");
  const isLocal = id.startsWith("local:");
  const saved = state.offlineTracks.has(id);
  const pending = state.offlineDownloads.has(id);
  const button = el.btnPlayerOffline;
  button.classList.toggle("hidden", isLocal || state.webFreeMode);
  button.disabled = !id || isLocal || pending || state.webFreeMode;
  const labelEl = button.querySelector(".pm-label > span") || button.firstElementChild;
  if (labelEl) {
    labelEl.textContent = pending
      ? "Скачивается…"
      : saved
        ? "Удалить из скачанного"
        : "Скачать трек";
  }
  button.lastElementChild.classList.toggle("hidden", !saved);
  syncMobilePlayerOffline();
}

function savedPlaylistKey(pl) {
  return `offline-playlist:${Number(pl?.owner)}:${Number(pl?.kind)}`;
}

function findSavedOfflinePlaylist(owner, kind) {
  return state.offlinePlaylists.find(
    (pl) => Number(pl.owner) === Number(owner) && Number(pl.kind) === Number(kind),
  ) || null;
}

function hasPlusSubscription() {
  return !state.webFreeMode && state.profile?.hasPlus !== false;
}

function currentOfflineBatchTarget() {
  if (state.currentScreen?.kind === "playlist" && state.currentScreen.pl) {
    const pl = state.currentScreen.pl;
    const owner = Number(pl.uid ?? pl.owner?.uid ?? state.uid);
    const kind = Number(pl.kind);
    return {
      kind: "playlist",
      uid: owner,
      playlistKind: kind,
      key: `playlist:${owner}:${kind}`,
      title: pl.title || "Плейлист",
    };
  }
  if (state.currentScreen?.kind === "liked" && state.uid !== null) {
    return {
      kind: "liked",
      uid: state.uid,
      playlistKind: 3,
      key: `playlist:${state.uid}:3`,
      title: "Мне нравится",
    };
  }
  if (state.currentScreen?.kind === "album" && state.currentScreen.album?.id != null) {
    const album = state.currentScreen.album;
    return {
      kind: "album",
      albumId: String(album.id),
      key: `album:${album.id}`,
      title: album.title || "Альбом",
    };
  }
  return null;
}

function playlistDownloadLabel(pl) {
  if (!pl) return "Скачать всё";
  const owner = Number(pl.uid ?? pl.owner?.uid ?? state.uid);
  const kind = Number(pl.kind);
  const job = state.offlinePlaylistJob;
  if (job && Number(job.owner) === owner && Number(job.kind) === kind) {
    return "Скачивается…";
  }
  return findSavedOfflinePlaylist(owner, kind) ? "Обновить скачанное" : "Скачать всё";
}

function batchDownloadButtonLabel(target) {
  if (!target) return "Скачать всё";
  if (state.offlinePlaylistJob?.key === target.key) return "Скачивается…";
  if (target.kind === "album") {
    const ids = state.browseTracks.map((t) => String(t?.id || "")).filter(Boolean);
    const allSaved = ids.length > 0 && ids.every((id) => state.offlineTracks.has(id));
    return allSaved ? "Обновить скачанное" : "Скачать всё";
  }
  return findSavedOfflinePlaylist(target.uid, target.playlistKind) ? "Обновить скачанное" : "Скачать всё";
}

function syncOfflinePlaylistControls() {
  const target = currentOfflineBatchTarget();
  const showDownloadBtn = Boolean(target) && state.uid !== null;
  el.btnDownloadPlaylist.classList.toggle("hidden", !showDownloadBtn);
  if (showDownloadBtn) {
    el.btnDownloadPlaylist.textContent = batchDownloadButtonLabel(target);
    el.btnDownloadPlaylist.disabled = Boolean(state.offlinePlaylistJob)
      || (state.browseTracks.length === 0 && (state.browseRequestId !== null || target.kind === "album"));
    el.btnDownloadPlaylist.title = hasPlusSubscription()
      ? "Сохранить все треки в офлайн-кэш"
      : "Для офлайн-кэша требуется активная подписка (и выключенный веб-режим)";
  } else {
    el.btnDownloadPlaylist.disabled = true;
  }

  const inSavedPlaylist = !state.webFreeMode
    && state.currentScreen?.kind === "offline"
    && Boolean(state.currentScreen.savedPlaylist);
  el.btnOfflinePlaylistsBack.classList.toggle("hidden", !inSavedPlaylist);

  const job = !state.webFreeMode ? state.offlinePlaylistJob : null;
  if (job) {
    const text = job.total > 0
      ? `Скачано ${job.done} из ${job.total} • ${job.title}`
      : `Подготовка «${job.title}»…`;
    if (el.offlinePlaylistProgressText) el.offlinePlaylistProgressText.textContent = text;
    else el.offlinePlaylistProgress.textContent = text;
    el.offlinePlaylistProgress.classList.remove("hidden");
  } else {
    el.offlinePlaylistProgress.classList.add("hidden");
  }
  syncPlaylistMenuState();
}

function syncOfflineControls() {
  document.querySelectorAll("[data-offline-track]").forEach(syncOfflineButton);
  syncOfflineMenu();
  syncPlayerOfflineAction();
  syncOfflinePlaylistControls();
  el.btnClearOffline.disabled = offlineClearBusy || !(state.offlineTracks.size || state.offlineDownloads.size || state.offlinePlaylists.length);
}

function formatPluralTracks(count) {
  const plural = count % 100 >= 11 && count % 100 <= 14 ? "треков"
    : count % 10 === 1 ? "трек" : [2, 3, 4].includes(count % 10) ? "трека" : "треков";
  return `${count} ${plural}`;
}

function renderOfflinePlaylists() {
  el.offlinePlaylists.replaceChildren();
  const visible = !state.webFreeMode
    && state.currentScreen?.kind === "offline"
    && !state.currentScreen.savedPlaylist
    && state.offlinePlaylists.length > 0;
  el.offlinePlaylists.classList.toggle("hidden", !visible);
  if (!visible) return;

  const frag = document.createDocumentFragment();
  state.offlinePlaylists.forEach((pl) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "offline-playlist-card";
    card.onclick = () => openScreen({ kind: "offline", savedPlaylist: pl });

    const coverSrc = pl.coverPath ? convertFileSrc(pl.coverPath) : "";
    const coverWrap = createCoverBox({
      uri: "",
      src: coverSrc,
      title: pl.title,
      wrapClass: "offline-playlist-cover",
      imgClass: "offline-playlist-art",
      fallbackClass: "offline-playlist-fallback",
    });

    const title = document.createElement("strong");
    title.textContent = pl.title || "Плейлист";
    const sub = document.createElement("small");
    const savedCount = (pl.trackIds || []).filter((id) => state.offlineTracks.has(String(id))).length;
    const totalCount = (pl.trackIds || []).length;
    sub.textContent = savedCount === totalCount
      ? formatPluralTracks(totalCount)
      : `${savedCount} из ${formatPluralTracks(totalCount)}`;

    card.append(coverWrap, title, sub);
    frag.appendChild(card);
  });
  el.offlinePlaylists.appendChild(frag);
}

function applyOfflineLibrary(library) {
  state.offlineTracks = new Map((library?.tracks || []).map((entry) => [String(entry.track.id), entry]));
  state.offlinePlaylists = Array.isArray(library?.playlists) ? library.playlists : [];
  state.offlineUsedBytes = library?.usedBytes || 0;
  state.offlineLibraryLoaded = true;
}

function renderOfflineTracks() {
  const savedTarget = state.currentScreen?.kind === "offline" ? state.currentScreen.savedPlaylist : null;
  if (savedTarget) {
    const latest = findSavedOfflinePlaylist(savedTarget.owner, savedTarget.kind) || savedTarget;
    state.currentScreen.savedPlaylist = latest;
    el.queueTitle.textContent = latest.title || "Скачанный плейлист";
    el.offlinePlaylists.classList.add("hidden");
    state.browseTracks = (latest.trackIds || [])
      .map((id) => state.offlineTracks.get(String(id))?.track)
      .filter(Boolean);
    renderTracks();
    const count = state.browseTracks.length;
    el.queueCount.textContent = state.offlineLibraryLoaded ? formatPluralTracks(count) : "Загрузка…";
    el.offlineEmpty.textContent = "Здесь появятся скачанные треки. Чтобы скачать трек, нажмите на стрелку в его строке.";
    el.offlineEmpty.classList.toggle("hidden", !state.offlineLibraryLoaded || count > 0);
    return;
  }

  if (!mobileApp && state.offlineTab === "local") {
    el.offlinePlaylists.classList.add("hidden");
    state.browseTracks = state.localFiles.slice();
    const count = state.browseTracks.length;
    if (el.btnLocalFolderMode) {
      el.btnLocalFolderMode.disabled = count === 0;
      el.btnLocalFolderMode.setAttribute("aria-pressed", String(Boolean(state.localFolderMode)));
    }
    if (state.localFolderMode && count > 0 && !state.localFolderGroups.length) {
      refreshLocalFolderData().then(() => {
        if (state.currentScreen?.kind === "offline" && state.offlineTab === "local" && state.localFolderMode) {
          renderTracks();
        }
      });
    }
    renderTracks();
    el.queueCount.textContent = formatPluralTracks(count);
    el.offlineEmpty.textContent = "Перетащите сюда MP3, FLAC, M4A или AAC файлы либо нажмите «+ Добавить с ПК».";
    el.offlineEmpty.classList.toggle("hidden", count > 0);
    if (el.btnClearLocal) el.btnClearLocal.disabled = count === 0;
    return;
  }

  el.offlineEmpty.textContent = "Здесь появятся скачанные треки. Чтобы скачать трек, нажмите на стрелку в его строке.";
  state.browseTracks = [...state.offlineTracks.values()].map(({ track }) => track);
  renderOfflinePlaylists();
  renderTracks();
  const count = state.browseTracks.length;
  const size = state.offlineUsedBytes;
  const unit = size >= 1024 ** 3 ? [1024 ** 3, "ГБ"] : [1024 ** 2, "МБ"];
  const bytes = size > 0 && size < unit[0] / 10 ? "< 0,1" : cacheSizeFormat.format(size / unit[0]);
  el.queueCount.textContent = state.offlineLibraryLoaded ? `${formatPluralTracks(count)} · ${bytes} ${unit[1]}` : "Загрузка…";
  el.offlineEmpty.classList.toggle("hidden", !state.offlineLibraryLoaded || count > 0 || state.offlinePlaylists.length > 0);
  el.btnClearOffline.disabled = offlineClearBusy || !(count || state.offlineDownloads.size || state.offlinePlaylists.length);
}

async function removeLocalFile(trackId) {
  try {
    const tracks = await invoke("remove_local_file", { trackId });
    state.localFiles = Array.isArray(tracks) ? tracks : [];
    if (state.localFolderMode) await refreshLocalFolderData();
    else state.localFolderGroups = [];
    if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
    showToast("Файл убран из списка", true);
  } catch (error) {
    showError(error);
  }
}

if (el.offlineSourceTabs) {
  el.offlineSourceTabs.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-offline-tab]");
    if (!btn) return;
    const nextTab = btn.dataset.offlineTab === "local" ? "local" : "yandex";
    if (nextTab === state.offlineTab) return;
    state.offlineTab = nextTab;
    el.offlineSourceTabs.querySelectorAll("[data-offline-tab]").forEach((pill) => {
      pill.setAttribute("aria-pressed", String(pill.dataset.offlineTab === nextTab));
    });
    const isOfflineRoot = state.currentScreen?.kind === "offline" && !state.currentScreen.savedPlaylist;
    el.btnClearOffline.classList.toggle("hidden", !isOfflineRoot || nextTab === "local");
    if (el.btnAddLocalFiles) el.btnAddLocalFiles.classList.toggle("hidden", !isOfflineRoot || nextTab !== "local");
    if (el.btnClearLocal) el.btnClearLocal.classList.toggle("hidden", !isOfflineRoot || nextTab !== "local");
    if (el.btnLocalFolderMode) el.btnLocalFolderMode.classList.toggle("hidden", !isOfflineRoot || nextTab !== "local");
    if (isOfflineRoot) renderOfflineTracks();
  });
}

if (el.btnLocalFolderMode) {
  el.btnLocalFolderMode.onclick = async () => {
    state.localFolderMode = !state.localFolderMode;
    el.btnLocalFolderMode.setAttribute("aria-pressed", String(state.localFolderMode));
    if (state.localFolderMode && state.localFiles.length) {
      await refreshLocalFolderData();
    }
    if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") {
      renderOfflineTracks();
    }
  };
}

if (el.btnAddLocalFiles) {
  el.btnAddLocalFiles.onclick = async () => {
    el.btnAddLocalFiles.disabled = true;
    try {
      const tracks = await invoke("pick_and_add_local_files");
      if (Array.isArray(tracks)) {
        state.localFiles = tracks;
        if (state.localFolderMode) await refreshLocalFolderData();
        else state.localFolderGroups = [];
        if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
        showToast(`Локальных треков: ${tracks.length}`, true);
      }
    } catch (error) {
      showError(error);
    } finally {
      el.btnAddLocalFiles.disabled = false;
    }
  };
}

if (el.btnClearLocal) {
  el.btnClearLocal.onclick = async () => {
    try {
      const tracks = await invoke("clear_local_files");
      state.localFiles = Array.isArray(tracks) ? tracks : [];
      state.localFileEntries = [];
      state.localFolderGroups = [];
      if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
      showToast("Список локальных файлов очищен", true);
    } catch (error) {
      showError(error);
    }
  };
}

listen("ym://local-files-dropped", ({ payload }) => {
  const count = Number(payload || 0);
  if (count > 0) {
    state.offlineTab = "local";
    openScreen({ kind: "offline" });
    showToast(`Добавлено локальных файлов: ${count}`, true);
  }
}).catch(console.warn);

listen("ym://local-files-drop-empty", ({ payload }) => {
  if (payload) showError(payload);
}).catch(console.warn);

const offlineDirectoryUi = {
  path: document.getElementById("offline-directory-path"),
  choose: document.getElementById("offline-directory-choose"),
  open: document.getElementById("offline-directory-open"),
  reset: document.getElementById("offline-directory-reset"),
};
let offlineLocation = null;

function renderOfflineDirectory(busy = false) {
  offlineDirectoryUi.path.textContent = offlineLocation?.path || "Папка недоступна";
  offlineDirectoryUi.path.title = offlineLocation?.path || "";
  offlineDirectoryUi.choose.disabled = busy || !offlineLocation;
  offlineDirectoryUi.open.disabled = busy || !offlineLocation;
  offlineDirectoryUi.reset.disabled = busy || !offlineLocation || offlineLocation.isDefault;
}

async function changeOfflineDirectory(command) {
  const uid = state.uid;
  renderOfflineDirectory(true);
  try {
    const next = await invoke(command);
    if (!next) return;
    offlineLocation = next;
    if (uid !== null && uid === state.uid) await refreshOfflineLibrary();
    showToast("Папка скачанного обновлена", true);
  } catch (error) {
    showError(error);
  } finally {
    renderOfflineDirectory();
  }
}

offlineDirectoryUi.choose.onclick = () => changeOfflineDirectory("choose_offline_directory");
offlineDirectoryUi.reset.onclick = () => changeOfflineDirectory("reset_offline_directory");
offlineDirectoryUi.open.onclick = () => invoke("open_offline_directory").catch(showError);
invoke("get_offline_directory").then((location) => {
  offlineLocation = location;
  renderOfflineDirectory();
}).catch(() => renderOfflineDirectory());

async function refreshOfflineLibrary() {
  if (state.webFreeMode) return;
  const uid = state.uid;
  const request = ++offlineLibraryRequest;
  try {
    const library = await invoke("get_offline_tracks");
    if (uid !== state.uid || request !== offlineLibraryRequest) return;
    applyOfflineLibrary(library);
    if (state.currentScreen?.kind === "offline") renderOfflineTracks();
    else if (state.currentScreen?.kind === "liked" && state.likedFilterMode === "offline") renderTracks();
    syncOfflineControls();
    renderNowPlayingCover(state.currentTrack);
    updateCoverPalette(state.currentTrack);
    if (el.lyricsOverlay.open) renderLyricsOverlayPlayback();
  } catch (error) {
    if (uid !== state.uid || request !== offlineLibraryRequest) return;
    if (state.currentScreen?.kind === "offline") {
      el.queueCount.textContent = "Не удалось открыть список";
      showError(error);
    }
  }
}

async function downloadOfflineTrack(track) {
  if (state.webFreeMode) return;
  const id = String(track.id);
  const uid = state.uid;
  if (!uid || state.offlineDownloads.has(id)) return;
  state.offlineDownloads.add(id);
  syncOfflineControls();
  try {
    await invoke("download_track_offline", { trackId: id, expectedUid: uid });
    if (uid === state.uid) showToast("Трек скачан", true);
  } catch (error) {
    if (uid === state.uid && error !== "Загрузка отменена") showError(error);
  } finally {
    if (uid === state.uid) {
      state.offlineDownloads.delete(id);
      syncOfflineControls();
    }
  }
}

function cancelOfflineBatchJob() {
  const job = state.offlinePlaylistJob;
  if (!job) return;
  job.cancelled = true;
  state.offlinePlaylistJob = null;
  syncOfflineControls();
  showToast("Массовое скачивание отменено", true);
}

async function runOfflineBatchQueue(job, rawTrackIds) {
  const uid = job.uid;
  const trackIds = [...new Set(rawTrackIds.map((id) => String(id)).filter(Boolean))];
  const missing = trackIds.filter((id) => !state.offlineTracks.has(id));
  job.total = trackIds.length;
  job.done = trackIds.length - missing.length;
  syncOfflinePlaylistControls();

  let downloaded = 0;
  let failed = 0;
  for (const id of missing) {
    if (job.cancelled || uid !== state.uid || state.webFreeMode || state.offlinePlaylistJob !== job) break;
    if (state.offlineDownloads.has(id)) {
      job.done += 1;
      syncOfflinePlaylistControls();
      continue;
    }
    state.offlineDownloads.add(id);
    syncOfflineControls();
    try {
      await invoke("download_track_offline", { trackId: id, expectedUid: uid });
      downloaded += 1;
    } catch (error) {
      if (error === "Загрузка отменена") break;
      failed += 1;
    } finally {
      if (uid === state.uid) state.offlineDownloads.delete(id);
    }
    if (job.cancelled || state.offlinePlaylistJob !== job) break;
    job.done += 1;
    syncOfflinePlaylistControls();
  }
  if (!job.cancelled && uid === state.uid && state.offlinePlaylistJob === job) {
    await refreshOfflineLibrary();
    if (failed > 0 && downloaded === 0 && job.total > 0) {
      showError(`Не удалось скачать треки «${job.title}»`);
    } else if (failed > 0) {
      showToast(`«${job.title}»: скачано с пропусками (${failed})`, false);
    } else {
      showToast(`«${job.title}» сохранён для офлайна (${job.done} из ${job.total})`, true);
    }
  }
}

async function downloadOfflinePlaylist(ownerArg, kindArg, titleArg) {
  if (!hasPlusSubscription()) {
    showError("Для сохранения в офлайн-кэш нужна активная подписка (и выключенный веб-режим)");
    return;
  }
  const uid = state.uid;
  const owner = Number(ownerArg);
  const kind = Number(kindArg);
  if (!uid || !Number.isFinite(owner) || !Number.isFinite(kind) || state.offlinePlaylistJob) return;
  const title = titleArg || (kind === 3 ? "Мне нравится" : "Плейлист");
  const job = { key: `playlist:${owner}:${kind}`, uid, owner, kind, title, done: 0, total: 0, cancelled: false };
  state.offlinePlaylistJob = job;
  syncOfflineControls();
  try {
    const library = await invoke("prepare_offline_playlist", { owner, kind, expectedUid: uid });
    if (job.cancelled || uid !== state.uid || state.webFreeMode || state.offlinePlaylistJob !== job) return;
    applyOfflineLibrary(library);
    if (state.currentScreen?.kind === "offline") renderOfflineTracks();
    else if (state.currentScreen?.kind === "liked" && state.likedFilterMode === "offline") renderTracks();
    const saved = findSavedOfflinePlaylist(owner, kind);
    await runOfflineBatchQueue(job, saved?.trackIds || []);
  } catch (error) {
    if (!job.cancelled && uid === state.uid && error !== "Загрузка отменена") showError(error);
  } finally {
    if (state.offlinePlaylistJob === job) state.offlinePlaylistJob = null;
    syncOfflineControls();
  }
}

async function downloadOfflineAlbum(albumId, titleArg, tracksArg) {
  if (!hasPlusSubscription()) {
    showError("Для сохранения альбома в офлайн-кэш нужна активная подписка (и выключенный веб-режим)");
    return;
  }
  const uid = state.uid;
  const ids = (tracksArg || []).map((t) => String(t?.id || "")).filter(Boolean);
  if (!uid || !albumId || !ids.length || state.offlinePlaylistJob) return;
  const title = titleArg || "Альбом";
  const job = { key: `album:${albumId}`, uid, owner: null, kind: null, title, done: 0, total: ids.length, cancelled: false };
  state.offlinePlaylistJob = job;
  syncOfflineControls();
  try {
    await runOfflineBatchQueue(job, ids);
  } catch (error) {
    if (!job.cancelled && uid === state.uid && error !== "Загрузка отменена") showError(error);
  } finally {
    if (state.offlinePlaylistJob === job) state.offlinePlaylistJob = null;
    syncOfflineControls();
  }
}

if (el.btnCancelOfflineBatch) {
  el.btnCancelOfflineBatch.onclick = cancelOfflineBatchJob;
}
el.btnOfflinePlaylistsBack.onclick = () => openScreen({ kind: "offline" });
el.btnDownloadPlaylist.onclick = () => {
  const target = currentOfflineBatchTarget();
  if (!target) return;
  if (!hasPlusSubscription()) {
    showError("Для сохранения в офлайн-кэш нужна активная подписка (и выключенный веб-режим)");
    return;
  }
  if (target.kind === "album") {
    downloadOfflineAlbum(target.albumId, target.title, state.browseTracks);
  } else {
    downloadOfflinePlaylist(target.uid, target.playlistKind, target.title);
  }
};

async function removeOfflineTrack(trackId) {
  const uid = state.uid;
  if (trackId === null) {
    offlineClearBusy = true;
    state.offlinePlaylistJob = null;
  }
  syncOfflineControls();
  try {
    const library = await invoke("remove_track_offline", { trackId });
    if (uid === state.uid) {
      applyOfflineLibrary(library);
      if (state.currentScreen?.kind === "offline") renderOfflineTracks();
    else if (state.currentScreen?.kind === "liked" && state.likedFilterMode === "offline") renderTracks();
    }
  } catch (error) {
    if (uid === state.uid) showError(error);
  } finally {
    if (trackId === null) offlineClearBusy = false;
    syncOfflineControls();
  }
}

el.btnClearOffline.onclick = () => {
  el.clearOfflineDialog.returnValue = "";
  el.clearOfflineDialog.showModal();
  syncWaveAnimation();
};
el.clearOfflineDialog.onclose = () => {
  if (el.clearOfflineDialog.returnValue === "clear") removeOfflineTrack(null);
  syncWaveAnimation();
};

function renderNowPlayingCover(track) {
  const src = trackCoverUrl(track);
  setElementMediaSrc(el.npCover, src);
  el.waveCoverDock.classList.toggle("hidden", !track);
  el.npCover.classList.toggle("hidden", !src);
  el.npCoverFallback.classList.toggle("hidden", Boolean(src));
}

const island = document.getElementById("media-island");
const islandTrigger = document.getElementById("media-island-trigger");
const islandPanel = document.getElementById("media-island-panel");
const islandCover = document.getElementById("media-island-cover");
const islandTitle = document.getElementById("media-island-title");
const islandArtist = document.getElementById("media-island-artist");
const islandPlay = document.getElementById("media-island-play");

function setMediaIslandOpen(open) {
  if (!open && islandPanel.hidden) return;
  islandPanel.hidden = !open;
  islandTrigger.setAttribute("aria-expanded", String(open));
  islandTrigger.setAttribute("aria-label", open ? "Свернуть мини-плеер" : "Открыть мини-плеер");
  if (open) island.style.setProperty("--island-progress", String(seekFraction()));
}

function isBottomMiniPlayerHidden() {
  if (el.playerDock.hidden || el.playerDock.classList.contains("hidden")) return true;
  if (el.playerDock.parentElement !== el.mainContent) return true;
  const style = getComputedStyle(el.playerDock);
  return style.display === "none" || style.visibility === "hidden";
}

function renderMediaIsland(track, phase) {
  if (!mobileApp) return;
  if (mobileHooks.disableMediaIsland) {
    island.hidden = true;
    setMediaIslandOpen(false);
    return;
  }
  const canShowIsland = state.currentView !== "wave" && isBottomMiniPlayerHidden();
  island.hidden = !compactViewport.matches || !canShowIsland || !track || !["playing", "paused", "loading"].includes(phase);
  if (island.hidden) {
    setMediaIslandOpen(false);
    return;
  }
  island.dataset.phase = phase;
  islandTitle.textContent = track.title;
  islandArtist.textContent = (track.artists || []).map((artist) => artist.name).filter(Boolean).join(", ");
  islandArtist.hidden = !islandArtist.textContent;
  islandPlay.dataset.icon = el.btnPlay.dataset.icon;
  islandPlay.setAttribute("aria-label", el.btnPlay.title);
  const cover = trackCoverUrl(track, 80);
  if ((islandCover.getAttribute("src") || "") !== (cover || "")) {
    islandCover.hidden = true;
    setElementMediaSrc(islandCover, cover);
  }
}

function seekFraction() {
  const duration = state.currentTrack?.durationMs || 0;
  return duration ? Math.min(1, state.positionMs / duration) : 0;
}

islandTrigger.onclick = () => setMediaIslandOpen(islandPanel.hidden);
islandCover.onload = () => { islandCover.hidden = false; };
islandCover.onerror = () => { islandCover.hidden = true; };
for (const button of islandPanel.querySelectorAll("[data-target]")) {
  button.onclick = () => document.getElementById(button.dataset.target).click();
}
if (!mobileApp) {
  window.addEventListener("mousedown", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
    }
  }, { capture: true });

  window.addEventListener("auxclick", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
    }
  }, { capture: true });

  window.addEventListener("mouseup", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
      event.stopPropagation();
      handleMouseSideNavigation(event.button === 3 ? -1 : 1);
    }
  }, { capture: true });

  window.addEventListener("popstate", (event) => {
    if (navHistory.ignorePopCount > 0) {
      navHistory.ignorePopCount -= 1;
      return;
    }
    if (state.uid === null || el.appShell.classList.contains("hidden")) return;
    const navId = event.state?.ymNavId;
    const idx = navHistory.stack.findIndex((item) => item.id === navId);
    if (idx < 0 || idx === navHistory.index) return;
    navHistory.index = idx;
    if (el.commandPalette?.open) el.commandPalette.close();
    if (el.quoteCardDialog?.open) el.quoteCardDialog.close();
    if (el.localInfoDialog?.open) el.localInfoDialog.close();
    if (!el.eqModal.classList.contains("hidden")) closeSoundSettings();
    if (el.settingsModal.open) el.settingsModal.close();
    if (el.logsModal.open) el.logsModal.close();
    if (el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing")) {
      closeLyricsOverlay();
    }
    openScreen(navHistory.stack[idx].screen, { fromHistory: true });
  });
}

document.addEventListener("pointerdown", (event) => {
  if (!islandPanel.hidden && !island.contains(event.target)) setMediaIslandOpen(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || islandPanel.hidden) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  setMediaIslandOpen(false);
  islandTrigger.focus();
}, true);
if (androidApp) {
  document.getElementById("android-live-updates-row").hidden = false;
  document.getElementById("btn-live-updates").onclick = () => invoke("android_live_updates_settings").catch(showError);
}

function updateMainSeekFill(fraction) {
  const progress = Math.max(0, Math.min(1, fraction || 0));
  const fracValue = progress.toFixed(6);
  const pctValue = `${(progress * 100).toFixed(4)}%`;
  if (el.seekWrap.style.getPropertyValue("--seek-fraction") !== fracValue) {
    el.seekWrap.style.setProperty("--seek-fraction", fracValue);
  }
  if (el.seekWrap.style.getPropertyValue("--seek-pct") !== pctValue) {
    el.seekWrap.style.setProperty("--seek-pct", pctValue);
  }
  if (compactViewport.matches && el.playerDock.style.getPropertyValue("--seek-fraction") !== fracValue) {
    el.playerDock.style.setProperty("--seek-fraction", fracValue);
  }
  if (!islandPanel.hidden) island.style.setProperty("--island-progress", fracValue);
}

const seekSmooth = {
  anchorMs: 0,
  anchorAt: 0,
  rafId: null,
};

function stopSeekSmoothLoop() {
  if (seekSmooth.rafId !== null) {
    cancelAnimationFrame(seekSmooth.rafId);
    seekSmooth.rafId = null;
  }
}

function applySmoothPositionVisuals(posMs) {
  const duration = state.currentTrack?.durationMs || 0;
  const clampedMs = duration ? Math.max(0, Math.min(duration, posMs)) : Math.max(0, posMs);
  state.positionMs = clampedMs;
  if (!isWindowEffectsActive()) return;
  const elapsed = fmtTime(clampedMs);
  if ((!state.isSeeking || compactViewport.matches || mobileApp) && el.timeElapsed.textContent !== elapsed) {
    el.timeElapsed.textContent = elapsed;
  }
  const lyricsVisible = el.lyricsOverlay.open && lyricsIsVisible();
  if (!state.isSeeking || !duration) {
    const fraction = duration ? Math.min(1, clampedMs / duration) : 0;
    const value = String(Math.round(fraction * 1000));
    if (el.seekSlider.value !== value) el.seekSlider.value = value;
    updateMainSeekFill(fraction);
    if (lyricsVisible && el.lyricsSeekSlider.value !== value) {
      el.lyricsSeekSlider.value = value;
      renderLyricsSeekFill();
    }
  }
  if (!state.isSeeking && lyricsVisible && el.lyricsTimeElapsed.textContent !== elapsed) {
    el.lyricsTimeElapsed.textContent = elapsed;
  }
  renderMobilePlayerPosition(clampedMs);
  mobileHooks.syncMobilePosition?.(clampedMs);
  syncActiveLyric(clampedMs);
}

function tickSeekSmooth() {
  seekSmooth.rafId = null;
  const duration = state.currentTrack?.durationMs || 0;
  if (state.playbackPhase !== "playing" || state.isSeeking || !isWindowEffectsActive() || duration <= 0) {
    return;
  }
  const speed = Number(state.playbackSpeed) || 1;
  const now = performance.now();
  const interpolatedMs = Math.min(duration, seekSmooth.anchorMs + Math.max(0, now - seekSmooth.anchorAt) * speed);
  applySmoothPositionVisuals(interpolatedMs);
  seekSmooth.rafId = requestAnimationFrame(tickSeekSmooth);
}

function syncSeekAnimationLoop() {
  const duration = state.currentTrack?.durationMs || 0;
  if (state.playbackPhase === "playing" && !state.isSeeking && isWindowEffectsActive() && duration > 0) {
    if (seekSmooth.rafId === null) {
      seekSmooth.anchorAt = performance.now();
      seekSmooth.anchorMs = state.positionMs || 0;
      seekSmooth.rafId = requestAnimationFrame(tickSeekSmooth);
    }
  } else {
    stopSeekSmoothLoop();
  }
}

function renderPosition(positionMs) {
  const realMs = positionMs || 0;
  const now = performance.now();
  const speed = Number(state.playbackSpeed) || 1;
  const prevSmooth = seekSmooth.rafId !== null
    ? seekSmooth.anchorMs + Math.max(0, now - seekSmooth.anchorAt) * speed
    : state.positionMs || 0;
  const delta = Math.abs(realMs - prevSmooth);
  if (seekSmooth.rafId !== null && state.playbackPhase === "playing" && !state.isSeeking && delta < 300) {
    seekSmooth.anchorMs = prevSmooth + (realMs - prevSmooth) * 0.35;
    seekSmooth.anchorAt = now;
  } else {
    seekSmooth.anchorMs = realMs;
    seekSmooth.anchorAt = now;
    applySmoothPositionVisuals(realMs);
  }
  syncSeekAnimationLoop();
  const duration = state.currentTrack?.durationMs || 0;
  if (state.nextTrack && nextCoverPreloadTimer === null) {
    const remainingMs = duration ? Math.max(0, duration - state.positionMs) : Infinity;
    if (remainingMs <= 20000 || state.positionMs >= 3500) {
      scheduleNextCoverPreload();
    }
  }
}

function renderPlayback(track, positionMs, phase) {
  const prevTrackId = state.currentTrack?.id ?? null;
  const trackChanged = prevTrackId !== (track?.id ?? null);
  const phaseChanged = state.playbackPhase !== phase;
  state.currentTrack = track;
  state.playbackPhase = phase;
  state.isPaused = phase !== "playing";
  if (isMobilePlayerOpen() || trackChanged) syncMobilePlayerShot();
  if (["playing", "paused", "error"].includes(phase)) {
    state.waveStarting = false;
  }
  if (trackChanged && mobileSleepMode === "track-end" && prevTrackId) {
    triggerMobileSleepPause();
  }

  if (!trackChanged && !phaseChanged) {
    renderPosition(positionMs);
    return;
  }

  el.btnPlay.dataset.icon = phase === "loading" ? "pending" : state.isPaused ? "play" : "pause";
  el.btnPlay.title = phase === "loading" ? "Загрузка — пауза / воспроизведение"
    : (phase === "error" || phase === "waitingForWave") ? "Повторить"
    : state.isPaused ? "Воспроизвести" : "Пауза";
  el.btnPlay.setAttribute("aria-label", el.btnPlay.title);

  const artists = track ? (track.artists || []).filter((a) => a?.name) : [];
  const primaryArtist = artists.find((a) => a?.id);
  const primaryAlbum = track?.albums?.find((a) => a?.id);
  el.npArtists.replaceChildren();
  if (track && artists.length > 0) {
    artists.forEach((artist, index) => {
      if (index > 0) {
        const sep = document.createElement("span");
        sep.className = "np-artist-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = ", ";
        el.npArtists.appendChild(sep);
      }
      if (artist?.id) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "np-artist-link";
        btn.textContent = artist.name;
        btn.title = `Перейти к исполнителю: ${artist.name}`;
        btn.setAttribute("aria-label", btn.title);
        btn.onclick = (event) => {
          event.stopPropagation();
          openArtistPage(artist);
        };
        el.npArtists.appendChild(btn);
      } else {
        const span = document.createElement("span");
        span.className = "np-artist-text";
        span.textContent = artist.name;
        el.npArtists.appendChild(span);
      }
    });
    el.npArtists.classList.remove("hidden");
    el.npDash.classList.remove("hidden");
  } else {
    el.npArtists.classList.add("hidden");
    el.npDash.classList.add("hidden");
  }
  el.npTitle.textContent = track?.title
    || (phase === "waitingForWave" ? "Ожидаем треки «Моей волны»"
      : phase === "loading" ? "Загрузка…"
      : phase === "error" ? "Ошибка воспроизведения"
      : "Выберите трек");
  el.btnPlayerAddToPlaylist.disabled = !track?.id;
  el.btnPlayerAlbum.disabled = !primaryAlbum;
  el.btnPlayerArtist.disabled = !primaryArtist;
  if (el.btnPlayerShare) el.btnPlayerShare.disabled = !track?.id;
  el.appShell.dataset.playbackPhase = phase || "idle";
  if (!track?.id || (state.streamFormat && String(state.streamFormat.trackId) !== String(track.id))) {
    state.streamFormat = null;
  }
  if (phase === "playing" && track?.id) {
    recordRecentTrack(track);
  }
  syncQualityBadge();
  syncPlayerOfflineAction();
  renderTrackBookmarks();
  renderAbLoopUi();
  if (trackChanged) {
    stopSeekSmoothLoop();
    state.positionMs = positionMs || 0;
  }
  renderNowPlayingCover(track);
  renderMediaIsland(track, phase);
  el.timeTotal.textContent = fmtTime(track?.durationMs);
  el.seekSlider.disabled = !track?.durationMs || !["playing", "paused"].includes(phase);
  if (trackChanged || el.seekSlider.disabled) state.isSeeking = false;

  if (trackChanged) {
    resetPendingSwipeAnimations();
    if (state.lyricsPreviewTrack && state.lyricsPreviewTrack.id === track?.id) {
      state.lyricsPreviewTrack = null;
    }
    if (lyricsIsVisible()) {
      loadCurrentLyrics();
    } else if (state.lyricsTrackId !== null || state.lyrics.lines.length) {
      state.lyricsTrackId = null;
      setLyricsMessage("Выберите трек");
    }
    syncActiveTrackRows();
  }
  updateCoverPalette(track);
  syncMobileWaveCoverTint(track);
  renderNowPlayingLike();
  if (el.lyricsOverlay.open) renderLyricsOverlayPlayback();
  renderMobilePlayer(trackChanged);
  renderWaveView();
  syncPlayerProgressPalette();
  renderPosition(positionMs);
}

function renderNowPlayingLike() {
  const isLocal = Boolean(state.currentTrack?.id?.startsWith("local:"));
  const liked = !isLocal && Boolean(state.currentTrack && state.likedIds.has(String(state.currentTrack.id)));
  el.btnNpLike.disabled = !state.currentTrack || isLocal;
  el.btnNpLike.setAttribute("aria-pressed", String(liked));
  el.lyricsLike.setAttribute("aria-pressed", String(liked));
  el.lyricsLike.disabled = !state.currentTrack || isLocal;
  if (mp.like) {
    mp.like.disabled = !state.currentTrack || isLocal;
    mp.like.setAttribute("aria-pressed", String(liked));
  }
  mobileHooks.syncLike?.(liked);
}

function isArtistLiked(artistId) {
  if (!artistId) return false;
  const targetId = String(artistId);
  return state.likedArtists.some((artist) => String(artist?.id) === targetId && artist?.isLiked !== false);
}

async function toggleArtistLiked(artist) {
  if (!artist?.id) return;
  const artistId = String(artist.id);
  const prevLiked = isArtistLiked(artistId);
  const nextLiked = !prevLiked;
  const prevEntry = state.likedArtists.find((a) => String(a?.id) === artistId) || null;
  if (mp.artistLike) mp.artistLike.disabled = true;
  if (el.btnHeroLike) el.btnHeroLike.disabled = true;
  if (nextLiked) {
    const likedEntry = { ...artist, isLiked: true };
    state.likedArtists = [likedEntry, ...state.likedArtists.filter((a) => String(a?.id) !== artistId)];
  } else {
    state.likedArtists = state.likedArtists.filter((a) => String(a?.id) !== artistId);
  }
  syncMobilePlayerArtistLike();
  syncHeroLikeButton(artist);
  try {
    await invoke("set_artist_liked", { artistId, liked: nextLiked });
    renderCollectionArtists();
    saveCatalogSnapshot("collection-media", {
      artists: state.likedArtists,
      albums: state.likedAlbums,
      upcomingAlbums: state.upcomingAlbums,
    });
    showToast(nextLiked ? "Исполнитель добавлен в любимые" : "Исполнитель удалён из любимых", true);
  } catch (error) {
    const filtered = state.likedArtists.filter((a) => String(a?.id) !== artistId);
    state.likedArtists = prevEntry ? [prevEntry, ...filtered] : filtered;
    syncMobilePlayerArtistLike();
    syncHeroLikeButton(artist);
    showError(error);
  } finally {
    if (mp.artistLike) mp.artistLike.disabled = false;
    if (el.btnHeroLike) el.btnHeroLike.disabled = false;
  }
}

function syncMobilePlayerArtistLike() {
  if (!mp.artistLike) return;
  const liked = Boolean(mobileCurrentArtist?.id && isArtistLiked(mobileCurrentArtist.id));
  mp.artistLike.setAttribute("aria-pressed", String(liked));
  mp.artistLike.disabled = !mobileCurrentArtist?.id;
}

function syncMobilePlayerOffline() {
  if (!mp.offlineBtn) return;
  const id = String(state.currentTrack?.id || "");
  const saved = state.offlineTracks.has(id);
  const pending = state.offlineDownloads.has(id);
  const label = pending ? "Загрузка…" : saved ? "Скачано" : "Скачать";
  mp.offlineBtn.classList.toggle("hidden", state.webFreeMode);
  mp.offlineBtn.disabled = !id || pending || state.webFreeMode;
  mp.offlineBtn.classList.toggle("is-added", saved);
  mp.offlineBtn.setAttribute("aria-pressed", String(saved));
  mp.offlineBtn.setAttribute("aria-label", label);
  mp.offlineBtn.title = label;
  if (mp.offlineLabel) mp.offlineLabel.textContent = label;
}

function renderMobilePlayerOptions() {
  if (!mp.overlay) return;
  const repeatLabels = { none: "Повтор выключен", all: "Повторять очередь", one: "Повторять этот трек" };
  const repeatText = repeatLabels[state.repeatMode] || "Повтор";
  mp.repeat.dataset.repeat = state.repeatMode;
  mp.repeat.setAttribute("aria-pressed", String(state.repeatMode !== "none"));
  mp.repeat.title = repeatText;
  mp.repeat.setAttribute("aria-label", repeatText);
  const shuffleOn = Boolean(state.shuffle && !state.waveActive);
  mp.shuffle.disabled = state.waveActive;
  mp.shuffle.setAttribute("aria-pressed", String(shuffleOn));
  mp.shuffle.title = state.waveActive ? "Перемешивание недоступно в Моей волне" : "Перемешать";
}

function renderMobilePlayerPosition(positionMs) {
  if (!mp.overlay || !isMobilePlayerOpen() || state.isSeeking) return;
  const duration = state.currentTrack?.durationMs || 0;
  const fraction = duration ? Math.min(1, Math.max(0, (positionMs || 0) / duration)) : 0;
  const sliderVal = String(Math.round(fraction * 1000));
  if (mp.seek.value !== sliderVal) mp.seek.value = sliderVal;
  mp.seekWrap.style.setProperty("--mobile-seek-pct", `${(fraction * 100).toFixed(2)}%`);
  const elapsed = fmtTime(positionMs || 0);
  if (mp.elapsed.textContent !== elapsed) mp.elapsed.textContent = elapsed;
}

function renderMobilePlayerHeading() {
  if (!mp.heading) return;
  if (state.waveActive) {
    mp.heading.textContent = displayedWavePin()?.title || "Моя волна";
    return;
  }
  mp.heading.textContent = state.playlistView?.title
    || state.currentTrack?.albums?.find((album) => album?.title)?.title
    || "Сейчас играет";
}

function formatMobileListeners(brief) {
  if (brief?.lastMonthListeners != null) {
    const n = Number(brief.lastMonthListeners);
    const word = formatPluralNoun(n, "слушатель", "слушателя", "слушателей").split(" ").slice(1).join(" ");
    return `${mobileListenerFormat.format(n)} ${word} в месяц`;
  }
  if (brief?.likesCount != null) {
    const n = Number(brief.likesCount);
    return `${mobileListenerFormat.format(n)} в избранном`;
  }
  return "Страница исполнителя";
}

function createMobileRowCover(uri, altText, fallbackIcon = "musicNote") {
  const wrap = document.createElement("div");
  wrap.className = "mobile-player-row-cover";
  const fallback = document.createElement("span");
  fallback.setAttribute("aria-hidden", "true");
  fallback.appendChild(createSvgIcon(fallbackIcon));
  wrap.appendChild(fallback);
  const src = coverUrl(uri, 100);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = altText || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.onerror = () => img.remove();
    wrap.appendChild(img);
  }
  return wrap;
}

function renderMobilePlayerArtist(artist, brief = null) {
  if (!mp.artistCard) return;
  if (!artist?.id) {
    mobileCurrentArtist = null;
    mp.artistCard.classList.add("hidden");
    return;
  }
  const merged = brief?.artist?.id ? { ...artist, ...brief.artist } : artist;
  mobileCurrentArtist = merged;
  mp.artistCard.classList.remove("hidden");
  mp.artistName.textContent = merged.name || "Исполнитель";
  mp.artistListeners.textContent = formatMobileListeners(brief);
  const uri = artistAvatarUri(merged);
  const src = coverUrl(uri, 200);
  const initial = (merged.name || "").trim().charAt(0).toUpperCase();
  if (initial) mp.artistFallback.textContent = initial;
  else mp.artistFallback.replaceChildren(createSvgIcon("artist"));
  if (src) {
    setElementMediaSrc(mp.artistAvatar, src);
    mp.artistAvatar.classList.remove("hidden");
    mp.artistFallback.classList.add("hidden");
  } else {
    setElementMediaSrc(mp.artistAvatar, null);
    mp.artistAvatar.classList.add("hidden");
    mp.artistFallback.classList.remove("hidden");
  }
  syncMobilePlayerArtistLike();
}

function renderMobilePlayerSimilar(tracks, statusMessage = "", expanded = false) {
  if (!mp.similarList) return;
  const list = Array.isArray(tracks) ? tracks : [];
  mp.similarList.replaceChildren();
  if (!list.length) {
    mp.similarStatus.textContent = statusMessage || "Похожие треки не найдены";
    mp.similarStatus.classList.remove("hidden");
    mp.similarMore?.classList.add("hidden");
    return;
  }
  mp.similarStatus.classList.add("hidden");
  const limit = 5;
  const visible = expanded ? list : list.slice(0, limit);
  const frag = document.createDocumentFragment();
  visible.forEach((item, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "mobile-player-list-row is-clickable";
    if (String(item.id) === String(state.currentTrack?.id)) row.classList.add("is-active");
    const cover = createMobileRowCover(item.coverUri || item.albums?.[0]?.coverUri, "");
    const text = document.createElement("div");
    text.className = "mobile-player-row-text";
    const title = document.createElement("div");
    title.className = "mobile-player-row-title";
    title.textContent = item.title || "Без названия";
    const sub = document.createElement("div");
    sub.className = "mobile-player-row-sub";
    sub.textContent = (item.artists || []).map((a) => a?.name).filter(Boolean).join(", ") || "Неизвестный исполнитель";
    text.append(title, sub);
    const dur = document.createElement("span");
    dur.className = "mobile-player-row-sub";
    dur.textContent = fmtTime(item.durationMs);
    row.append(cover, text, dur);
    row.onclick = () => {
      invoke("play_tracks", { tracks: list, startIndex: index }).catch(showError);
    };
    frag.appendChild(row);
  });
  mp.similarList.appendChild(frag);
  if (mp.similarMore) {
    const canExpand = list.length > limit && !expanded;
    mp.similarMore.classList.toggle("hidden", !canExpand);
    if (canExpand) {
      mp.similarMore.textContent = `Показать все (${list.length})`;
      mp.similarMore.onclick = () => renderMobilePlayerSimilar(list, statusMessage, true);
    }
  }
}

function renderMobilePlayerPlaylists() {
  if (!mp.playlistsList) return;
  const own = state.playlists.filter(isOwnPlaylist);
  mp.playlistsList.replaceChildren();
  const track = state.currentTrack;
  if (!own.length) {
    mp.playlistsStatus.textContent = state.playlistsReady
      ? "У вас пока нет своих плейлистов"
      : "Загрузка плейлистов…";
    mp.playlistsStatus.classList.remove("hidden");
    return;
  }
  mp.playlistsStatus.classList.add("hidden");
  const trackId = track?.id ? String(track.id) : "";
  const albumId = track?.albums?.find((a) => a?.id)?.id;
  const addedSet = mobileTrackAddedPlaylists.get(trackId);
  const frag = document.createDocumentFragment();
  own.forEach((playlist) => {
    const key = `${playlist.uid}:${playlist.kind}`;
    const isAdded = Boolean(addedSet?.has(key));
    const row = document.createElement("div");
    row.className = "mobile-player-list-row";
    const cover = createMobileRowCover(playlistCoverUri(playlist), "", "musicNote");
    const text = document.createElement("div");
    text.className = "mobile-player-row-text";
    const title = document.createElement("div");
    title.className = "mobile-player-row-title";
    title.textContent = playlist.title || "Плейлист";
    const count = Number(playlist.trackCount || 0);
    const sub = document.createElement("div");
    sub.className = "mobile-player-row-sub";
    sub.textContent = formatPluralNoun(count, "трек", "трека", "треков");
    text.append(title, sub);
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "mobile-player-row-action" + (isAdded ? " is-added" : "");
    addBtn.appendChild(createSvgIcon(isAdded ? "check" : "plus"));
    addBtn.disabled = !trackId;
    addBtn.setAttribute("aria-label", isAdded ? `Добавлено в ${playlist.title}` : `Добавить в ${playlist.title}`);
    addBtn.onclick = async () => {
      if (!trackId) return;
      addBtn.disabled = true;
      try {
        await invoke("add_to_playlist", {
          uid: playlist.uid,
          kind: playlist.kind,
          trackId,
          albumId: albumId ? String(albumId) : null,
        });
        let set = mobileTrackAddedPlaylists.get(trackId);
        if (!set) {
          set = new Set();
        }
        setBoundedMapEntry(mobileTrackAddedPlaylists, trackId, set, 80);
        set.add(key);
        addBtn.classList.add("is-added");
        addBtn.replaceChildren(createSvgIcon("check"));
        showToast(`Добавлено в «${playlist.title}»`, true);
      } catch (error) {
        showError(error);
      } finally {
        addBtn.disabled = false;
      }
    };
    row.append(cover, text, addBtn);
    frag.appendChild(row);
  });
  mp.playlistsList.appendChild(frag);
}

async function loadMobilePlayerDetails(track) {
  if (!track?.id) {
    renderMobilePlayerArtist(null);
    renderMobilePlayerSimilar([], "Включите трек для рекомендаций");
    return;
  }
  const trackId = String(track.id);
  const primaryArtist = track.artists?.find((a) => a?.id) || null;
  const artistId = primaryArtist ? String(primaryArtist.id) : null;
  const cachedBrief = artistId ? mobileArtistBriefCache.get(artistId) : null;
  const cachedSimilar = mobileSimilarCache.get(trackId);

  renderMobilePlayerArtist(primaryArtist, cachedBrief || null);
  if (cachedSimilar) {
    renderMobilePlayerSimilar(cachedSimilar);
  } else {
    renderMobilePlayerSimilar([], "Загрузка похожих треков…");
  }
  if ((cachedSimilar != null) && (!artistId || cachedBrief != null)) return;

  const reqId = ++mobileDetailsRequestId;
  const [similarRes, briefRes] = await Promise.allSettled([
    cachedSimilar ? Promise.resolve(cachedSimilar) : invoke("get_track_similar", { trackId }),
    !artistId
      ? Promise.resolve(null)
      : fetchArtistBriefCached(artistId),
  ]);
  if (reqId !== mobileDetailsRequestId || String(state.currentTrack?.id || "") !== trackId) return;

  let brief = cachedBrief || null;
  if (briefRes.status === "fulfilled" && briefRes.value) {
    brief = briefRes.value;
    if (artistId) setBoundedMapEntry(mobileArtistBriefCache, artistId, brief, 80);
    renderMobilePlayerArtist(primaryArtist, brief);
  }

  if (similarRes.status === "fulfilled" && Array.isArray(similarRes.value) && similarRes.value.length) {
    const filtered = similarRes.value.filter((item) => String(item?.id) !== trackId);
    setBoundedMapEntry(mobileSimilarCache, trackId, filtered, 80);
    renderMobilePlayerSimilar(filtered);
  } else if (brief?.popularTracks?.length) {
    const fallback = brief.popularTracks.filter((item) => String(item?.id) !== trackId).slice(0, 12);
    setBoundedMapEntry(mobileSimilarCache, trackId, fallback, 80);
    renderMobilePlayerSimilar(fallback);
  } else {
    const errMsg = similarRes.status === "rejected"
      ? "Не удалось загрузить похожие треки"
      : "Похожие треки не найдены";
    renderMobilePlayerSimilar([], errMsg);
  }
}

function mobileShotUrl(track) {
  const value = track?.backgroundVideoUri ?? track?.background_video_uri;
  const uri = typeof value === "string" ? value.trim() : "";
  if (!uri || (uri.startsWith("/") && !uri.startsWith("//"))) return null;
  try {
    const absolute = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(uri) ? uri : "https://" + uri;
    const url = new URL(absolute, "https://music.yandex.ru");
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function revealMobilePlayerShot() {
  const shot = mp.shot;
  if (!shot) return;
  if (
    isWindowEffectsActive()
    && isMobilePlayerOpen()
    && Boolean(shot.getAttribute("src"))
    && !shot.paused
    && !shot.error
    && shot.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
  ) {
    shot.classList.add("is-visible");
  }
}

function syncMobilePlayerShot() {
  const shot = mp.shot;
  if (!shot) return;
  const src = isMobilePlayerOpen() && isWindowEffectsActive() ? mobileShotUrl(state.currentTrack) : null;
  if ((shot.getAttribute("src") || "") !== (src || "")) {
    shot.classList.remove("is-visible");
    if (src) {
      shot.muted = true;
      shot.defaultMuted = true;
      shot.playsInline = true;
    }
    setElementMediaSrc(shot, src, { reloadMedia: true });
  }
  if (!src) return;
  if (shot.error) {
    shot.classList.remove("is-visible");
    return;
  }
  if (!shot.paused) {
    revealMobilePlayerShot();
    return;
  }

  shot.muted = true;
  shot.play()
    .then(() => revealMobilePlayerShot())
    .catch((error) => {
      if (error?.name !== "AbortError" && shot.getAttribute("src") === src) {
        shot.classList.remove("is-visible");
      }
    });
}

function renderMobilePlayer(trackChanged = false) {
  if (!mp.overlay) return;
  const track = state.currentTrack;
  const phase = state.playbackPhase;
  renderMobilePlayerHeading();
  mp.play.dataset.icon = el.btnPlay.dataset.icon;
  mp.play.title = el.btnPlay.title;
  mp.play.setAttribute("aria-label", el.btnPlay.title);

  const src = trackCoverUrl(track, 600) || trackCoverUrl(track, 400);
  if (src) {
    setElementMediaSrc(mp.cover, src);
    mp.cover.classList.remove("hidden");
    mp.coverFallback.classList.add("hidden");
  } else {
    setElementMediaSrc(mp.cover, null);
    mp.cover.classList.add("hidden");
    mp.coverFallback.classList.remove("hidden");
  }

  mp.title.textContent = track?.title || el.npTitle.textContent || "Выберите трек";
  mp.artists.replaceChildren();
  const artists = track ? (track.artists || []).filter((a) => a?.name) : [];
  artists.forEach((artist, index) => {
    if (index > 0) mp.artists.appendChild(document.createTextNode(", "));
    if (artist?.id) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "np-artist-link";
      btn.textContent = artist.name;
      btn.onclick = () => openArtistPage(artist);
      mp.artists.appendChild(btn);
    } else {
      const span = document.createElement("span");
      span.textContent = artist.name;
      mp.artists.appendChild(span);
    }
  });

  mp.moreBtn.disabled = !track;
  mp.lyricsBtn.disabled = !track;
  mp.trackWave.disabled = !track?.id;
  mp.trackWaveLabel.textContent = track?.title
    ? `Моя волна по треку «${track.title}»`
    : "Моя волна по треку";

  mp.total.textContent = fmtTime(track?.durationMs);
  mp.seek.disabled = !track?.durationMs || !["playing", "paused"].includes(phase);
  syncMobilePlayerOffline();
  renderMobilePlayerOptions();

  if (isMobilePlayerOpen() && trackChanged) {
    renderMobilePlayerPlaylists();
    loadMobilePlayerDetails(track);
    if (!mp.queueSheet.classList.contains("hidden")) renderMobileQueueSheet(true);
  }
  mobileHooks.syncMobilePlayer?.(trackChanged);
}

function updateMobileSleepLabel() {
  let activeOption = "0";
  let mobileLabel = "Таймер";
  let desktopBadge = "Выкл";
  if (mobileSleepMode === "track-end") {
    activeOption = "track-end";
    mobileLabel = "После трека";
    desktopBadge = "После трека";
  } else if (mobileSleepDeadline) {
    const remainingSec = Math.max(0, Math.ceil((mobileSleepDeadline - Date.now()) / 1000));
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, "0");
    activeOption = String(mobileSleepMode || "");
    mobileLabel = `${mins}:${secs}`;
    desktopBadge = mobileLabel;
  }
  if (mp.sleepBtn && mp.sleepLabel) {
    mp.sleepLabel.textContent = mobileLabel;
    mp.sleepBtn.classList.toggle("is-active", activeOption !== "0");
  }
  mobileHooks.syncSleepTimer?.(mobileLabel, activeOption);
  for (const btn of mp.sleepOptions) {
    btn.setAttribute("aria-pressed", String(btn.dataset.sleepOption === activeOption));
  }
  if (el.btnPlayerSleep && el.playerSleepVal) {
    el.playerSleepVal.textContent = desktopBadge;
    el.btnPlayerSleep.setAttribute("aria-pressed", String(activeOption !== "0"));
  }
  for (const btn of el.playerSleepOptions || []) {
    btn.setAttribute("aria-pressed", String(btn.dataset.sleepOption === activeOption));
  }
}

function clearMobileSleepTimer() {
  clearInterval(mobileSleepTimerId);
  mobileSleepTimerId = null;
  mobileSleepMode = null;
  mobileSleepDeadline = null;
  updateMobileSleepLabel();
}

function triggerMobileSleepPause() {
  clearMobileSleepTimer();
  if (!state.isPaused) {
    invoke("toggle_pause").catch(showError);
  }
  showToast("Таймер сна: воспроизведение остановлено", true);
}

function setMobileSleepTimer(option) {
  clearMobileSleepTimer();
  if (option === "0") {
    showToast("Таймер сна выключен", true);
    return;
  }
  if (option === "track-end") {
    mobileSleepMode = "track-end";
    updateMobileSleepLabel();
    showToast("Пауза после окончания текущего трека", true);
    return;
  }
  const minutes = Number(option);
  if (!Number.isFinite(minutes) || minutes <= 0) return;
  mobileSleepMode = option;
  mobileSleepDeadline = Date.now() + minutes * 60_000;
  updateMobileSleepLabel();
  mobileSleepTimerId = setInterval(() => {
    if (!mobileSleepDeadline) {
      clearMobileSleepTimer();
      return;
    }
    if (Date.now() >= mobileSleepDeadline) {
      triggerMobileSleepPause();
    } else {
      updateMobileSleepLabel();
    }
  }, 1000);
  showToast(`Таймер сна установлен на ${minutes} мин`, true);
}

function renderMobileQueueSheet(scrollToCurrent = false) {
  if (!mp.queueList) return;
  const tracks = state.queueTracks || [];
  mp.queueCount.textContent = formatPluralNoun(tracks.length, "трек", "трека", "треков");
  mp.queueClear.disabled = tracks.length <= 1;
  mp.queueList.replaceChildren();
  if (!tracks.length) {
    const empty = document.createElement("p");
    empty.className = "mobile-player-section-status";
    empty.textContent = "Очередь пуста";
    mp.queueList.appendChild(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  tracks.forEach((track, idx) => {
    const isCurrent = idx === state.currentIndex;
    const row = document.createElement("div");
    row.className = "mobile-player-list-row is-clickable" + (isCurrent ? " is-active" : "");
    row.dataset.mobileQueueIdx = String(idx);
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    const cover = createMobileRowCover(track.coverUri || track.albums?.[0]?.coverUri, "");
    const text = document.createElement("div");
    text.className = "mobile-player-row-text";
    const title = document.createElement("div");
    title.className = "mobile-player-row-title";
    title.textContent = track.title || "Без названия";
    const sub = document.createElement("div");
    sub.className = "mobile-player-row-sub";
    sub.textContent = (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ");
    text.append(title, sub);
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "mobile-player-row-action";
    removeBtn.appendChild(createSvgIcon("close"));
    removeBtn.disabled = isCurrent;
    removeBtn.setAttribute("aria-label", `Убрать ${track.title || "трек"} из очереди`);
    removeBtn.onclick = (event) => {
      event.stopPropagation();
      editQueue({ type: "remove", index: idx }, state.queueRevision);
    };
    row.onclick = (event) => {
      if (event.target.closest(".mobile-player-row-action")) return;
      invoke("play_at", { index: idx }).catch(showError);
    };
    row.onkeydown = (event) => {
      if (event.target !== row) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        invoke("play_at", { index: idx }).catch(showError);
      }
    };
    row.append(cover, text, removeBtn);
    frag.appendChild(row);
  });
  mp.queueList.appendChild(frag);
  mobileHooks.enhanceMobileQueueList?.(mp.queueList);
  if (scrollToCurrent && state.currentIndex !== null) {
    mp.queueList.querySelector(`[data-mobile-queue-idx="${state.currentIndex}"]`)
      ?.scrollIntoView({ block: "center", behavior: "instant" });
  }
}

function openMobileQueueSheet() {
  if (!mp.queueSheet) return;
  closeMobileSleepSheet();
  closeMobilePlaylistSheet();
  renderMobileQueueSheet(true);
  mp.queueSheet.classList.remove("hidden");
  mp.queueBtn.setAttribute("aria-expanded", "true");
  mp.queueClose.focus({ preventScroll: true });
}

function closeMobileQueueSheet() {
  if (!mp.queueSheet || mp.queueSheet.classList.contains("hidden")) return;
  mp.queueSheet.classList.add("hidden");
  mp.queueBtn.setAttribute("aria-expanded", "false");
}

function openMobilePlaylistSheet() {
  if (!mp.playlistSheet) return;
  closeMobileQueueSheet();
  closeMobileSleepSheet();
  renderMobilePlayerPlaylists();
  mp.playlistSheet.classList.remove("hidden");
  mp.playlistBtn?.setAttribute("aria-expanded", "true");
  mp.playlistClose?.focus({ preventScroll: true });
}

function closeMobilePlaylistSheet() {
  if (!mp.playlistSheet || mp.playlistSheet.classList.contains("hidden")) return;
  mp.playlistSheet.classList.add("hidden");
  mp.playlistBtn?.setAttribute("aria-expanded", "false");
}

function openMobileSleepSheet() {
  if (!mp.sleepSheet) return;
  closeMobileQueueSheet();
  closeMobilePlaylistSheet();
  updateMobileSleepLabel();
  mp.sleepSheet.classList.remove("hidden");
  mp.sleepBtn?.setAttribute("aria-expanded", "true");
  mp.sleepClose.focus({ preventScroll: true });
}

function closeMobileSleepSheet() {
  if (!mp.sleepSheet || mp.sleepSheet.classList.contains("hidden")) return;
  mp.sleepSheet.classList.add("hidden");
  mp.sleepBtn?.setAttribute("aria-expanded", "false");
}

function trackShareUrl(track) {
  if (!track?.id) return "";
  const albumId = track.albums?.find((a) => a?.id)?.id;
  return albumId
    ? `https://music.yandex.ru/album/${albumId}/track/${track.id}`
    : `https://music.yandex.ru/track/${track.id}`;
}

async function copyShareLink(url, toastMessage = "Ссылка скопирована") {
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast(toastMessage, true);
  } catch {
    showError("Не удалось скопировать ссылку");
  }
}

async function shareTrack(track) {
  if (!track?.id) return;
  const artistNames = (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ");
  const label = artistNames ? `${artistNames} — ${track.title || "Трек"}` : (track.title || "Трек");
  const url = trackShareUrl(track);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: label, text: label, url });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  await copyShareLink(url);
}

function startTrackWave(track) {
  if (!track?.id) return;
  const station = normalizePinnedItem({
    kind: "wave",
    seeds: [`track:${track.id}`],
    title: track.title ? `Моя волна по треку «${track.title}»` : "Моя волна",
    filters: { ...DEFAULT_WAVE_FILTERS },
    coverUri: track.coverUri || track.albums?.[0]?.coverUri || null,
  });
  state.waveStarting = true;
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, station);
  renderWaveView();
  if (isMobilePlayerOpen() && mp.scroll) {
    mp.scroll.scrollTo({ top: 0, behavior: "smooth" });
  }
  showToast(track.title ? `Моя волна по треку «${track.title}»` : "Запущена Моя волна", true);
}

function openMobilePlayer() {
  if (!compactViewport.matches || !state.currentTrack || !mp.overlay) return;
  clearTimeout(mobileClosingTimer);
  mobileClosingTimer = null;
  if (mobileOpenRaf !== null) {
    cancelAnimationFrame(mobileOpenRaf);
    mobileOpenRaf = null;
  }
  if (mobileDetailRaf !== null) {
    cancelAnimationFrame(mobileDetailRaf);
    mobileDetailRaf = null;
  }
  closeProfilePopover(false);
  setPlayerMoreOpen(false);
  hideContextMenu(true);
  closePlaylistMenu(false, true);
  closeMobileQueueSheet();
  closeMobilePlaylistSheet();
  closeMobileSleepSheet();

  renderMobilePlayer(false);
  renderNowPlayingLike();
  renderMobilePlayerPosition(state.positionMs);

  const wasHidden = mp.overlay.classList.contains("hidden");
  mp.overlay.classList.remove("hidden", "is-closing");
  mp.scroll.scrollTop = 0;
  const startOpen = () => {
    mobileOpenRaf = null;
    if (mp.overlay.classList.contains("hidden") || mobileClosingTimer !== null) return;
    mp.overlay.classList.add("is-open");
    syncWaveAnimation();
    syncMobilePlayerShot();
    mobileDetailRaf = requestAnimationFrame(() => {
      mobileDetailRaf = null;
      if (mp.overlay.classList.contains("hidden") || !mp.overlay.classList.contains("is-open")) return;
      renderMobilePlayerPlaylists();
      loadMobilePlayerDetails(state.currentTrack);
      renderMobilePlayerPosition(state.positionMs);
      if (!state.playlistsReady && state.uid) refreshPlaylistList();
      if (!state.collectionMediaLoaded && state.uid) requestCollectionMedia(false);
    });
  };
  if (wasHidden) {
    // Double rAF lets WebKit/Chromium commit translate3d(0, 100%, 0) without a synchronous reflow.
    mobileOpenRaf = requestAnimationFrame(() => {
      mobileOpenRaf = requestAnimationFrame(startOpen);
    });
  } else {
    mobileOpenRaf = requestAnimationFrame(startOpen);
  }
  mp.closeBtn.focus({ preventScroll: true });
}

function closeMobilePlayer(immediate = false) {
  if (!mp.overlay || mp.overlay.classList.contains("hidden")) return;
  mobileHooks.beforeCloseMobilePlayer?.();
  if (mobileOpenRaf !== null) {
    cancelAnimationFrame(mobileOpenRaf);
    mobileOpenRaf = null;
  }
  if (mobileDetailRaf !== null) {
    cancelAnimationFrame(mobileDetailRaf);
    mobileDetailRaf = null;
  }
  clearTimeout(mobileClosingTimer);
  mobileClosingTimer = null;
  closeMobileQueueSheet();
  closeMobilePlaylistSheet();
  closeMobileSleepSheet();
  mp.overlay.classList.remove("is-open");
  mp.overlay.classList.add("is-closing");
  syncMobilePlayerShot();
  const reduced = reducedMotion.matches;
  if (immediate || reduced) {
    mp.overlay.classList.remove("is-closing");
    mp.overlay.classList.add("hidden");
    syncWaveAnimation();
    return;
  }
  const finish = () => {
    clearTimeout(mobileClosingTimer);
    mobileClosingTimer = null;
    if (!mp.overlay.classList.contains("is-open")) {
      mp.overlay.classList.remove("is-closing");
      mp.overlay.classList.add("hidden");
      syncWaveAnimation();
    }
  };
  mp.overlay.addEventListener("transitionend", function onEnd(event) {
    if (event.target === mp.overlay && event.propertyName === "transform") {
      mp.overlay.removeEventListener("transitionend", onEnd);
      finish();
    }
  });
  mobileClosingTimer = setTimeout(finish, 195);
}

function showSearchStatus(message) {
  destroyVirtualTrackListsIn(el.searchPanel);
  el.searchPanel.innerHTML = "";
  const box = document.createElement("div");
  box.className = "search-empty muted";
  box.textContent = message;
  el.searchPanel.appendChild(box);
  mobileHooks.renderSearchEmptyState?.(message);
  featuresHooks.renderSearchEmptyState?.(message);
}

function createMediaCard({ uri, title, subtitle, isLanding = false, fallbackIcon = "musicNote", fallbackText = "", pinItem = null, menuTarget = null, onPlay = null, onClick }) {
  const normalizedPin = pinItem ? normalizePinnedItem(pinItem) : null;
  const resolvedMenu = menuTarget || (normalizedPin ? pinnedItemToTarget(normalizedPin) : null);
  const interactiveContainer = Boolean(isLanding || normalizedPin);
  const card = document.createElement("div");
  card.className = "card";
  if (isLanding) card.classList.add("landing-card");
  if (interactiveContainer) {
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.onkeydown = (event) => {
      if (event.target === card && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onClick?.(event);
      }
    };
  }
  card.onclick = onClick;
  if (resolvedMenu) {
    card.oncontextmenu = (event) => {
      event.preventDefault();
      event.stopPropagation();
      openPlaylistMenu(resolvedMenu, event.clientX, event.clientY, card);
    };
  }
  const cover = createCoverBox({
    uri,
    title,
    size: 300,
    wrapClass: "card-cover-wrap",
    imgClass: "card-cover",
    fallbackClass: "card-cover-fallback",
    fallbackIcon,
    fallbackText,
  });
  if (typeof onPlay === "function") {
    const playBtn = document.createElement("button");
    playBtn.className = "collection-play-btn";
    playBtn.type = "button";
    playBtn.appendChild(createSvgIcon("play"));
    playBtn.title = `Слушать «${title}»`;
    playBtn.setAttribute("aria-label", playBtn.title);
    playBtn.onclick = (event) => {
      event.stopPropagation();
      onPlay(event);
    };
    cover.appendChild(playBtn);
  }
  card.appendChild(cover);

  const titleEl = document.createElement("div");
  titleEl.className = "card-title";
  titleEl.textContent = title;
  const subEl = subtitle ? document.createElement("div") : null;
  if (subEl) {
    subEl.className = "card-sub";
    subEl.textContent = subtitle;
  }

  if (resolvedMenu) {
    const caption = document.createElement("div");
    caption.className = "collection-card-caption";
    const textWrap = document.createElement("div");
    textWrap.append(titleEl);
    if (subEl) textWrap.append(subEl);
    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "collection-card-menu";
    menuBtn.appendChild(createSvgIcon("more"));
    menuBtn.title = `Действия — ${title}`;
    menuBtn.setAttribute("aria-label", menuBtn.title);
    menuBtn.setAttribute("aria-haspopup", "menu");
    menuBtn.setAttribute("aria-expanded", "false");
    menuBtn.onclick = (event) => {
      event.stopPropagation();
      if (playlistMenuTrigger === menuBtn && !el.playlistMenu.classList.contains("hidden")) {
        closePlaylistMenu(false);
        return;
      }
      const rect = menuBtn.getBoundingClientRect();
      openPlaylistMenu(resolvedMenu, rect.right, rect.bottom + 6, menuBtn, true);
    };
    caption.append(textWrap, menuBtn);
    card.appendChild(caption);
  } else {
    card.appendChild(titleEl);
    if (subEl) card.appendChild(subEl);
  }
  return card;
}

function showLandingStatus(message = "", details = "") {
  el.landingStatus.textContent = message;
  el.landingStatus.title = details;
  el.landingStatus.classList.toggle("hidden", !message);
  el.btnRefreshLanding.disabled = state.landingRequestId !== null;
  el.landingView.setAttribute("aria-busy", String(el.btnRefreshLanding.disabled));
}



document.documentElement.classList.toggle("android-app", androidApp);
document.documentElement.classList.toggle("ios-app", iosApp);
if (mobileApp) {
  const pins = document.getElementById("android-pins");
  pins.append(el.sidebar.querySelector(".playlist-section-heading"), el.playlistsList);
}

function finishLandingRequest(requestId, feed, error) {
  if (state.landingRequestId !== requestId) return;
  state.landingRequestId = null;
  if (error) {
    showLandingStatus("Не удалось обновить раздел. Попробуйте ещё раз.", String(error));
    return;
  }
  state.landingFeed = feed;
  saveCatalogSnapshot("landing", feed);
  const pinCandidates = [...(feed?.personal || []), ...(feed?.releases || [])].map((entry) => ({
    item: landingPinItem(entry),
    isPinned: entry.isPinned,
  }));
  syncPinnedMetadataAndApiPins(pinCandidates);
  showLandingStatus();
  renderLanding(feed);
}

function requestLanding(force = false) {
  if (state.uid !== null) refreshServerPins();
  if (state.landingRequestId !== null) return;
  const uid = state.uid;
  const requestId = ++state.nextRequestId;
  state.landingRequestId = requestId;
  showLandingStatus(state.landingFeed ? "Обновление…" : "Загрузка подборок и чарта…");
  if (!state.landingFeed && uid !== null) {
    loadCatalogSnapshot(uid, "landing").then((snapshot) => {
      if (state.uid !== uid || state.landingRequestId !== requestId || state.landingFeed || !snapshot) return;
      state.landingFeed = snapshot;
      showLandingStatus("Обновление…");
      renderLanding(snapshot);
    });
  }
  invoke("load_landing", { requestId, force }).catch((error) => finishLandingRequest(requestId, null, error));
}

function resetLanding() {
  state.landingRequestId = null;
  state.landingFeed = null;
  chartExpanded = false;
  stopChartAnimation();
  el.btnExpandChart.classList.add("hidden");
  el.landingContent.classList.add("hidden");
  for (const section of [el.landingPersonal, el.landingReleases, el.landingChart]) section.replaceChildren();
  el.btnPlayChart.disabled = true;
  showLandingStatus();
}

function chartMovement({ progress, shift }) {
  const change = Math.abs(shift || 0);
  if (progress === "new") return { direction: "new", icon: null, text: "NEW", description: "Новый трек в чарте" };
  if (progress === "up" || progress !== "down" && shift > 0) {
    return { direction: "up", icon: "arrowUp", text: change ? String(change) : "", description: change ? `Подъём на ${change}` : "Подъём в чарте" };
  }
  if (progress === "down" || shift < 0) {
    return { direction: "down", icon: "arrowDown", text: change ? String(change) : "", description: change ? `Снижение на ${change}` : "Снижение в чарте" };
  }
  return null;
}

function playLandingChart(startIndex) {
  const tracks = state.landingFeed?.chart.map(({ track }) => track);
  if (tracks?.length) invoke("play_tracks", { tracks, startIndex }).catch(showError);
}

function cleanLandingText(value) {
  const decoder = document.createElement("textarea");
  decoder.innerHTML = String(value ?? "").replaceAll("<", "&lt;");
  return decoder.value.replace(/<br\s*\/?>/gi, " ").replace(/<\/?[a-z][^>]*>/gi, "").replace(/\s+/g, " ").trim();
}

function renderLanding(feed) {
  for (const [container, empty, cards] of [
    [el.landingPersonal, el.landingPersonalEmpty, feed.personal],
    [el.landingReleases, el.landingReleasesEmpty, feed.releases],
  ]) {
    const scrollLeft = container.scrollLeft;
    container.replaceChildren(...cards.map((entry) => {
      const album = entry.target.kind === "album";
      const title = cleanLandingText(entry.title);
      const pinItem = album
        ? { kind: "album", id: String(entry.target.id), ownerUid: null, title, coverUri: entry.coverUri || "" }
        : { kind: "playlist", id: String(entry.target.playlistKind), ownerUid: Number(entry.target.uid), title, coverUri: entry.coverUri || "" };
      return createMediaCard({
        uri: entry.coverUri,
        title,
        subtitle: cleanLandingText(entry.description) || (album ? "Альбом" : "Плейлист"),
        isLanding: true,
        fallbackIcon: album ? "disc" : "musicNote",
        pinItem,
        onPlay: () => album
          ? autoplayAlbum({ id: entry.target.id, title })
          : openPlaylist({ uid: entry.target.uid, kind: entry.target.playlistKind, title, coverUri: entry.coverUri || "", cover: entry.coverUri ? { uri: entry.coverUri } : null }, true),
        onClick: () => album
          ? openAlbumPage({ id: entry.target.id, title, coverUri: entry.coverUri || "" })
          : openPlaylist({ uid: entry.target.uid, kind: entry.target.playlistKind, title, coverUri: entry.coverUri || "", cover: entry.coverUri ? { uri: entry.coverUri } : null }),
      });
    }));
    container.scrollLeft = scrollLeft;
    empty.classList.toggle("hidden", cards.length > 0);
  }
  el.landingContent.classList.remove("hidden");
  renderLandingChart();
  requestAnimationFrame(syncLandingCarouselArrows);
}

function syncLandingCarouselArrows() {
  for (const btn of document.querySelectorAll("[data-carousel-target]")) {
    const container = document.getElementById(btn.dataset.carouselTarget);
    if (!container) continue;
    const dir = Number(btn.dataset.carouselDir || 1);
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    const hasOverflow = maxScroll > 8;
    btn.classList.toggle("hidden", !hasOverflow);
    btn.disabled = dir < 0 ? container.scrollLeft <= 4 : container.scrollLeft >= maxScroll - 4;
  }
}

for (const btn of document.querySelectorAll("[data-carousel-target]")) {
  btn.onclick = () => {
    const container = document.getElementById(btn.dataset.carouselTarget);
    if (!container) return;
    const dir = Number(btn.dataset.carouselDir || 1);
    const step = Math.max(container.clientWidth * 0.78, 220);
    container.scrollBy({ left: dir * step, behavior: "smooth" });
  };
}
for (const carousel of [el.landingPersonal, el.landingReleases]) {
  carousel?.addEventListener("scroll", () => syncLandingCarouselArrows(), { passive: true });
}

function createLandingChartRow(entry, index) {
  return renderTrackRow(entry.track, index, () => playLandingChart(index), {
    chart: entry, chartTile: chartLayout === "tiles",
    active: String(state.currentTrack?.id) === String(entry.track.id),
  });
}

function chartTileColumns(chartLength) {
  const chart = el.landingChart;
  const capacity = Math.floor((chart.clientWidth + 10) / 180);
  return [8, 6, 4, 3, 2, 1].find((columns) => {
    const preview = Math.min(chartLength, columns === 4 || columns === 8 ? 8 : 6);
    return columns <= Math.max(1, capacity) && preview % columns === 0;
  });
}

function syncChartLayoutControls(chartLength, tileColumns, chartPreviewCount) {
  el.landingChart.style.setProperty("--chart-tile-columns", tileColumns ?? "");
  el.landingChart.toggleAttribute("data-compact-tiles", chartLayout === "tiles" && !chartExpanded);
  el.landingChart.dataset.layout = chartLayout;
  document.querySelectorAll("[data-chart-layout]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.chartLayout === chartLayout));
  });
  el.btnPlayChart.disabled = !chartLength;
  el.landingChartEmpty.classList.toggle("hidden", chartLength > 0);
  el.btnExpandChart.classList.toggle("hidden", chartLength <= chartPreviewCount);
  el.btnExpandChart.setAttribute("aria-expanded", String(chartExpanded));
  el.btnExpandChart.textContent = chartExpanded ? "Свернуть" : "Показать весь чарт (" + chartLength + ")";
}

function stopChartAnimation() {
  chartAnimation?.cancel();
  chartAnimation = null;
  el.landingChart.style.removeProperty("overflow");
}

function renderLandingChart() {
  stopChartAnimation();
  const chart = state.landingFeed?.chart ?? [];
  const tileColumns = chartLayout === "tiles" ? chartTileColumns(chart.length) : null;
  const chartPreviewCount = tileColumns === 4 || tileColumns === 8 ? 8 : 6;
  chartExpanded &&= chart.length > chartPreviewCount;
  syncChartLayoutControls(chart.length, tileColumns, chartPreviewCount);
  const entries = chartExpanded ? chart : chart.slice(0, chartPreviewCount);
  el.landingChart.replaceChildren(...entries.map(createLandingChartRow));
}

function toggleLandingChart() {
  const chart = state.landingFeed?.chart ?? [];
  const tileColumns = chartLayout === "tiles" ? chartTileColumns(chart.length) : null;
  const chartPreviewCount = tileColumns === 4 || tileColumns === 8 ? 8 : 6;
  if (chart.length <= chartPreviewCount) return;
  const container = el.landingChart;
  const from = layoutRect(container).height;
  stopChartAnimation();
  chartExpanded = !chartExpanded;
  syncChartLayoutControls(chart.length, tileColumns, chartPreviewCount);
  const extra = Array.from(container.children).slice(chartPreviewCount);
  if (chartExpanded) {
    if (!extra.length) container.append(...chart.slice(chartPreviewCount).map((entry, index) =>
      createLandingChartRow(entry, chartPreviewCount + index)));
  } else {
    extra.forEach((row) => row.remove());
  }
  const to = layoutRect(container).height;
  if (!isWindowEffectsActive() || reducedMotion.matches || Math.abs(from - to) < 1) return;
  if (!chartExpanded) container.append(...extra);
  container.style.overflow = "clip";
  chartAnimation = container.animate([{ height: from + "px" }, { height: to + "px" }],
    { duration: 250, easing: "ease-out", fill: "both" });
  chartAnimation.onfinish = () => {
    if (!chartExpanded) extra.forEach((row) => row.remove());
    stopChartAnimation();
  };
}

new ResizeObserver(() => {
  const length = state.landingFeed?.chart.length;
  if (!length || chartLayout !== "tiles" || !el.landingChart.clientWidth) return;
  const columns = chartTileColumns(length);
  if (el.landingChart.style.getPropertyValue("--chart-tile-columns") !== String(columns)) {
    if (chartExpanded) {
      const previewCount = columns === 4 || columns === 8 ? 8 : 6;
      if (length > previewCount) {
        syncChartLayoutControls(length, columns, previewCount);
        return;
      }
    }
    renderLandingChart();
  }
}).observe(el.landingChart);

el.btnRefreshLanding.onclick = () => requestLanding(true);
el.btnPlayChart.onclick = () => playLandingChart(0);
el.btnExpandChart.onclick = toggleLandingChart;
document.querySelectorAll("[data-chart-layout]").forEach((button) => {
  button.onclick = () => {
    if (chartLayout === button.dataset.chartLayout) return;
    chartLayout = button.dataset.chartLayout;
    saveUiPreference(chartLayoutKey, chartLayout);
    renderLandingChart();
  };
});

function appendUniqueItems(existing, incoming, key = (item) => String(item.id)) {
  const seen = new Set(existing.map(key));
  return existing.concat(incoming.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }));
}

function syncPaginationControls() {
  el.btnMoreArtistTracks.classList.toggle("hidden", state.currentScreen?.kind !== "artist" || !state.browseHasMore);
  const artistPending = state.browseRequestId !== null && state.browseRequestId !== state.appliedBrowseRequestId;
  el.btnMoreArtistTracks.disabled = artistPending;
  el.btnMoreArtistTracks.textContent = artistPending ? "Загрузка…" : "Загрузить ещё";
  const searchButton = document.getElementById("btn-more-search-results");
  if (searchButton) {
    searchButton.disabled = state.searchRequestId !== null;
    searchButton.textContent = searchButton.disabled ? "Загрузка…" : "Загрузить ещё";
  }
}

el.btnMoreArtistTracks.onclick = () => {
  const screen = state.currentScreen;
  if (screen?.kind !== "artist" || !state.browseHasMore || el.btnMoreArtistTracks.disabled) return;
  requestBrowse("load_artist", { artistId: screen.artist.id, page: state.browsePage + 1 }, true);
  syncPaginationControls();
};

function renderSearchResults(results) {
  destroyVirtualTrackListsIn(el.searchPanel);
  el.searchPanel.innerHTML = "";
  state.lastSearchResults = results;
  if (state.currentScreen?.kind === "search") {
    state.currentScreen.results = results;
  }

  let hasAny = false;
  const genreMatch = matchSearchGenre(state.lastSearchQuery);
  if (genreMatch) {
    hasAny = true;
    const genreCard = document.createElement("button");
    genreCard.type = "button";
    genreCard.className = "search-genre-wave";
    if (genreMatch.colors?.[0]) genreCard.style.setProperty("--genre-accent", genreMatch.colors[0]);
    if (genreMatch.colors?.[1]) genreCard.style.setProperty("--genre-accent-2", genreMatch.colors[1]);
    genreCard.onclick = () => startGenreWave(genreMatch.tag, genreMatch.label, { openWave: true });

    const iconWrap = document.createElement("span");
    iconWrap.className = "search-genre-wave-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.appendChild(createSvgIcon("wave"));

    const copy = document.createElement("span");
    copy.className = "search-genre-wave-copy";
    const title = document.createElement("span");
    title.className = "search-genre-wave-title";
    title.textContent = genreMatch.label;
    const sub = document.createElement("span");
    sub.className = "search-genre-wave-sub";
    sub.textContent = "Моя волна по жанру";
    copy.append(title, sub);

    const play = document.createElement("span");
    play.className = "search-genre-wave-play";
    play.setAttribute("aria-hidden", "true");
    play.appendChild(createSvgIcon("play"));

    genreCard.append(iconWrap, copy, play);
    el.searchPanel.appendChild(genreCard);
  }

  if (results.tracks?.length) {
    hasAny = true;
    const h = document.createElement("h3");
    h.textContent = "Треки";
    el.searchPanel.appendChild(h);
    const list = document.createElement("div");
    list.className = "tracks-list";
    el.searchPanel.appendChild(list);
    mountVirtualTrackList({
      listEl: list,
      scrollEl: el.searchPanel,
      items: results.tracks,
      defaultStride: compactViewport.matches || window.innerWidth <= 900 ? 58 : 66,
      renderItem: (track, idx) => renderTrackRow(track, idx, async () => {
        openScreen({ kind: "searchTracks", query: state.lastSearchQuery, tracks: results.tracks });
        await invoke("play_tracks", { tracks: results.tracks, startIndex: idx });
      }, { active: state.currentTrack?.id === track.id }),
    });
  }

  if (results.albums?.length) {
    hasAny = true;
    const h = document.createElement("h3");
    h.textContent = "Альбомы";
    el.searchPanel.appendChild(h);
    const grid = document.createElement("div");
    grid.className = "cards-grid";
    results.albums.forEach((album) => {
      const artists = (album.artists || []).map((a) => a.name).join(", ");
      grid.appendChild(createMediaCard({
        uri: album.coverUri,
        title: album.title,
        subtitle: artists || (album.year ? String(album.year) : "Альбом"),
        fallbackIcon: "disc",
        pinItem: pinFromAlbum(album),
        menuTarget: albumToMenuTarget(album),
        onPlay: album.available === false ? null : () => autoplayAlbum(album),
        onClick: () => openAlbumPage(album),
      }));
    });
    el.searchPanel.appendChild(grid);
  }

  if (results.artists?.length) {
    hasAny = true;
    const h = document.createElement("h3");
    h.textContent = "Исполнители";
    el.searchPanel.appendChild(h);
    const grid = document.createElement("div");
    grid.className = "cards-grid";
    results.artists.forEach((artist) => {
      const card = createMediaCard({
        uri: artist.cover?.uri,
        title: artist.name,
        subtitle: "Исполнитель",
        fallbackIcon: "artist",
        fallbackText: (artist.name || "").trim().charAt(0).toUpperCase(),
        pinItem: pinFromArtist(artist),
        menuTarget: artistToMenuTarget(artist),
        onClick: () => openArtistPage(artist),
      });
      card.classList.add("card-artist");
      grid.appendChild(card);
    });
    el.searchPanel.appendChild(grid);
  }

  if (results.playlists?.length) {
    hasAny = true;
    const h = document.createElement("h3");
    h.textContent = "Плейлисты";
    el.searchPanel.appendChild(h);
    const grid = document.createElement("div");
    grid.className = "cards-grid";
    results.playlists.forEach((pl) => {
      grid.appendChild(createMediaCard({
        uri: playlistCoverUri(pl),
        title: pl.title,
        subtitle: pl.trackCount ? `${pl.trackCount} треков` : "Плейлист",
        pinItem: pinFromPlaylist(pl),
        menuTarget: pl,
        onPlay: () => openPlaylist(pl, true),
        onClick: () => openPlaylist(pl, false),
      }));
    });
    el.searchPanel.appendChild(grid);
  }

  if (!hasAny) {
    showSearchStatus("Ничего не найдено");
  }
  if (results.hasMore) {
    const more = document.createElement("button");
    more.id = "btn-more-search-results";
    more.type = "button";
    more.className = "btn-secondary catalog-more";
    more.onclick = () => {
      const screen = state.currentScreen;
      if (screen?.kind !== "search" || el.searchInput.value.trim() !== screen.query || state.searchRequestId !== null) return;
      requestCatalog("search", { query: screen.query, page: (screen.page ?? 0) + 1 }, "searchRequestId");
      syncPaginationControls();
    };
    el.searchPanel.appendChild(more);
    syncPaginationControls();
  }
  mobileHooks.afterSearchResults?.(results);
  featuresHooks.afterSearchResults?.(results);
}

// --- Настройки звука, кривая АЧХ и эквалайзер ---
function fmtDb(db) {
  const num = Number(db) || 0;
  const txt = Number.isInteger(num) ? num.toFixed(0) : num.toFixed(1);
  return `${num > 0 ? "+" : ""}${txt} dB`;
}

function resolvedQualityTier() {
  return state.webFreeMode ? "lq" : state.quality === "lossless" ? "lossless"
    : ["hq", "nq"].includes(state.quality) ? "hq" : "lq";
}

function syncQualityBadge() {
  if (!el.playerQualityBadge) return;
  const fallbackTier = resolvedQualityTier();
  const fallbackLabels = { lossless: "LOSSLESS", hq: "HQ", lq: "LQ" };
  const fmt = state.streamFormat && state.currentTrack && String(state.streamFormat.trackId) === String(state.currentTrack.id)
    ? state.streamFormat
    : null;
  if (fmt) {
    const detail = fmt.bitrateKbps ? `${fmt.codec} • ${fmt.bitrateKbps} kbps` : fmt.codec;
    el.playerQualityBadge.textContent = detail;
    el.playerQualityBadge.dataset.quality = fmt.lossless ? "lossless" : (fmt.bitrateKbps >= 256 ? "hq" : fallbackTier);
    el.playerQualityBadge.title = `Фактический поток: ${detail} (открыть настройки звука)`;
    return;
  }
  el.playerQualityBadge.textContent = fallbackLabels[fallbackTier] || "HQ";
  el.playerQualityBadge.dataset.quality = fallbackTier;
  el.playerQualityBadge.title = `Качество звука: ${fallbackLabels[fallbackTier] || "HQ"} (открыть настройки звука)`;
}

function renderQualityControls() {
  const selected = resolvedQualityTier();
  syncQualityBadge();
  el.webQualityHint.classList.toggle("hidden", !state.webFreeMode);
  el.eqQualityGroup.querySelectorAll("input[type=radio]").forEach((input) => {
    input.disabled = state.webFreeMode && input.value !== "lq";
    input.checked = input.value === selected;
    input.closest("label").title = input.disabled ? el.webQualityHint.textContent : "";
  });
}

function renderCrossfadeControls() {
  if (!el.eqCrossfadeGroup) return;
  const numeric = Number(state.crossfadeSecs);
  const selected = String([0, 3, 4, 5].includes(numeric) ? numeric : 4);
  el.eqCrossfadeGroup.querySelectorAll("input[type=radio]").forEach((input) => {
    input.checked = input.value === selected;
  });
}

function buildSmoothCurvePath(pts) {
  if (!pts.length) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = Math.max(7, Math.min(113, p1.y + (p2.y - p0.y) / 6));
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = Math.max(7, Math.min(113, p2.y - (p3.y - p1.y) / 6));
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

const eqPlotWidth = 640;
const eqPlotCenter = 60;
const eqPlotX = EQ_FREQS.map((_, index) => (index + 0.5) * eqPlotWidth / EQ_FREQS.length);
const eqBandInputs = EQ_FREQS.map((name, index) => {
  const column = document.createElement("label");
  column.className = "eq-band-col";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "-12";
  slider.max = "12";
  slider.step = "0.5";
  slider.className = "eq-band-slider";
  slider.setAttribute("aria-label", name.endsWith("k") ? name.slice(0, -1) + " кГц" : name + " Гц");
  const frequency = document.createElement("span");
  frequency.className = "eq-band-freq";
  frequency.textContent = name;
  const output = document.createElement("output");
  output.className = "eq-band-val";
  column.append(slider, frequency, output);
  el.eqBands.appendChild(column);
  slider.oninput = () => {
    state.eq.bandsDb[index] = Number(slider.value);
    state.eq.presetName = "Свой";
    setSelectedEqPreset("Свой");
    output.textContent = fmtDb(slider.value);
    slider.setAttribute("aria-valuetext", output.textContent);
    renderEqCurve();
    scheduleEqualizer();
  };
  slider.onchange = flushEqualizer;
  return { slider, output };
});

function allCustomEqPresets() {
  return Array.isArray(state.customEqPresets) ? state.customEqPresets : [];
}

function currentEqPresetDisplayName() {
  const preset = state.eq.presetName === "Усиление басов" ? "Бас" : state.eq.presetName;
  if (Object.hasOwn(EQ_PRESETS, preset) || allCustomEqPresets().some((p) => p.name === preset)) {
    return preset;
  }
  return "Свой";
}

let eqPresetOptions = [];

function rebuildEqPresetMenu() {
  if (!el.eqPresetsMenu) return;
  el.eqPresetsMenu.replaceChildren();
  const builtIn = ["Свой", ...Object.keys(EQ_PRESETS)].map((name) => ({ name, custom: false }));
  const custom = allCustomEqPresets()
    .filter((p) => p?.name && !Object.hasOwn(EQ_PRESETS, p.name) && p.name !== "Свой")
    .map((p) => ({ name: p.name, custom: true }));
  eqPresetOptions = [...builtIn, ...custom].map(({ name, custom: isCustom }) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "eq-preset-option";
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.tabIndex = -1;
    option.dataset.value = name;
    const label = document.createElement("span");
    label.textContent = name;
    const check = document.createElement("span");
    check.className = "eq-preset-check";
    check.setAttribute("aria-hidden", "true");
    check.appendChild(createSvgIcon("check"));
    option.append(label, check);
    option.onclick = () => selectEqPreset(name);
    if (isCustom) {
      const row = document.createElement("div");
      row.className = "eq-preset-row";
      row.setAttribute("role", "presentation");
      const del = document.createElement("button");
      del.type = "button";
      del.className = "eq-preset-del";
      del.textContent = "×";
      del.title = `Удалить профиль «${name}»`;
      del.setAttribute("aria-label", `Удалить профиль «${name}»`);
      del.onclick = async (event) => {
        event.stopPropagation();
        try {
          await invoke("delete_custom_eq_preset", { name });
          state.customEqPresets = allCustomEqPresets().filter((p) => p.name !== name);
          if (state.eq.presetName === name) {
            state.eq.presetName = "Свой";
            pushEqualizer();
          }
          rebuildEqPresetMenu();
          renderEqualizerUi();
          showToast(`Профиль «${name}» удалён`, true);
        } catch (error) {
          showError(error);
        }
      };
      row.append(option, del);
      el.eqPresetsMenu.appendChild(row);
    } else {
      el.eqPresetsMenu.appendChild(option);
    }
    return option;
  });
  setSelectedEqPreset(currentEqPresetDisplayName());
}

function setSelectedEqPreset(name) {
  el.eqPresetsValue.textContent = name;
  eqPresetOptions.forEach((option) => {
    option.setAttribute("aria-selected", String(option.dataset.value === name));
  });
}

rebuildEqPresetMenu();

const EQ_PRESET_PREAMP = {};

function syncBuiltinEqPresetsFromRust() {
  invoke("get_builtin_eq_presets")
    .then((presets) => {
      if (!Array.isArray(presets) || !presets.length) return;
      Object.keys(EQ_PRESETS).forEach((key) => { delete EQ_PRESETS[key]; });
      presets.forEach((item) => {
        if (item?.name && Array.isArray(item.bandsDb) && item.bandsDb.length === 10) {
          EQ_PRESETS[item.name] = item.bandsDb.map((v) => Number(v) || 0);
          EQ_PRESET_PREAMP[item.name] = Number(item.preampDb) || 0;
        }
      });
      rebuildEqPresetMenu();
    })
    .catch(() => {});
}
syncBuiltinEqPresetsFromRust();

function isEqPresetMenuOpen() {
  return !el.eqPresetsMenu.classList.contains("hidden");
}

function closeEqPresetMenu(restoreFocus = false, immediate = false) {
  if (!isEqPresetMenuOpen() || el.eqPresetsMenu.classList.contains("is-closing")) return;
  el.eqPresets.setAttribute("aria-expanded", "false");
  if (restoreFocus) el.eqPresets.focus();
  if (!immediate && mobileHooks.animateSheetClose?.(el.eqPresetsMenu, () => {
    el.eqPresetsMenu.classList.add("hidden");
  })) {
    return;
  }
  el.eqPresetsMenu.classList.add("hidden");
  mobileHooks.onSheetClose?.(el.eqPresetsMenu);
}

function positionEqPresetMenu() {
  if (mobileHooks.active) {
    el.eqPresetsMenu.style.removeProperty("left");
    el.eqPresetsMenu.style.removeProperty("top");
    el.eqPresetsMenu.style.removeProperty("bottom");
    el.eqPresetsMenu.style.removeProperty("width");
    el.eqPresetsMenu.style.removeProperty("maxHeight");
    return;
  }
  if (compactViewport.matches) {
    Object.assign(el.eqPresetsMenu.style, { left: "50%", top: "50%", bottom: "auto",
      width: "min(400px, calc(100vw - 28px))", maxHeight: "min(65dvh, 360px)" });
    return;
  }
  const rect = layoutRect(el.eqPresets);
  const viewportHeight = window.innerHeight / layoutScale();
  const spaceAbove = rect.top - 16;
  const spaceBelow = viewportHeight - rect.bottom - 16;
  el.eqPresetsMenu.style.left = `${rect.left}px`;
  el.eqPresetsMenu.style.width = `${rect.width}px`;
  const naturalHeight = Math.min(el.eqPresetsMenu.scrollHeight || 340, 340);
  if (spaceBelow >= naturalHeight || spaceBelow >= spaceAbove) {
    el.eqPresetsMenu.style.top = `${rect.bottom + 6}px`;
    el.eqPresetsMenu.style.bottom = "auto";
    el.eqPresetsMenu.style.maxHeight = `${Math.max(120, spaceBelow)}px`;
  } else {
    el.eqPresetsMenu.style.top = "auto";
    el.eqPresetsMenu.style.bottom = `${viewportHeight - rect.top + 6}px`;
    el.eqPresetsMenu.style.maxHeight = `${Math.max(120, spaceAbove)}px`;
  }
}

function openEqPresetMenu() {
  el.eqPresetsMenu.classList.remove("hidden");
  el.eqPresets.setAttribute("aria-expanded", "true");
  positionEqPresetMenu();
  const active = eqPresetOptions.find((option) => option.getAttribute("aria-selected") === "true") || eqPresetOptions[0];
  active.focus({ preventScroll: true });
  active.scrollIntoView({ block: "nearest" });
  mobileHooks.onEqPresetMenuOpen?.();
}

function selectEqPreset(name) {
  state.eq.presetName = name;
  const custom = allCustomEqPresets().find((p) => p?.name === name);
  if (Object.hasOwn(EQ_PRESETS, name)) {
    if (Object.hasOwn(EQ_PRESET_PREAMP, name)) state.eq.preampDb = EQ_PRESET_PREAMP[name];
    state.eq.bandsDb = [...EQ_PRESETS[name]];
    state.eq.enabled = true;
  } else if (custom) {
    state.eq.preampDb = Number(custom.preampDb) || 0;
    state.eq.bandsDb = Array.isArray(custom.bandsDb) && custom.bandsDb.length === 10
      ? custom.bandsDb.map((v) => Number(v) || 0) : [...state.eq.bandsDb];
    state.eq.enabled = true;
  }
  closeEqPresetMenu(true);
  renderEqualizerUi();
  pushEqualizer();
}

el.eqCurveSvg.innerHTML = `
  <defs><linearGradient id="eqCurveGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="currentColor" stop-opacity="0.22" />
    <stop offset="100%" stop-color="currentColor" stop-opacity="0.02" />
  </linearGradient></defs>
  ${eqPlotX.map((x) => `<line class="eq-grid-line" x1="${x}" y1="7" x2="${x}" y2="113" />`).join("")}
  ${[7, 60, 113].map((y) => `<line class="eq-grid-line ${y === 60 ? "eq-grid-zero" : ""}" x1="0" y1="${y}" x2="640" y2="${y}" />`).join("")}
  <path class="eq-curve-area" fill="url(#eqCurveGrad)" />
  <path class="eq-curve-line" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />`;
const eqCurveArea = el.eqCurveSvg.querySelector(".eq-curve-area");
const eqCurveLine = el.eqCurveSvg.querySelector(".eq-curve-line");

function renderEqCurve() {
  const enabled = state.eq.enabled;
  el.eqCurveSvg.classList.toggle("disabled", !enabled);
  const points = eqPlotX.map((x, index) => ({
    x, y: eqPlotCenter - (enabled ? Math.max(-12, Math.min(12, state.eq.bandsDb[index] || 0)) : 0) * (53 / 12),
  }));
  const path = buildSmoothCurvePath(points);
  eqCurveLine.setAttribute("d", path);
  eqCurveArea.setAttribute("d", `${path} L ${points.at(-1).x} 113 L ${points[0].x} 113 Z`);
}

function formatPitchText(semitones) {
  const val = Math.round((Number(semitones) || 0) * 2) / 2;
  if (Math.abs(val) < 0.01) return "0 st";
  return `${val > 0 ? `+${val}` : val} st`;
}

function formatBalanceText(balance) {
  const val = Number(balance) || 0;
  if (Math.abs(val) < 0.02) return "Центр";
  const pct = Math.round(Math.abs(val) * 100);
  return val < 0 ? `L ${pct}%` : `R ${pct}%`;
}

function syncDeviceBindingStatus() {
  if (!el.eqDeviceBindingStatus || !el.btnBindDeviceEq) return;
  const deviceKey = el.eqAudioDevice?.value || "default";
  const boundPreset = state.deviceEqPresets?.[deviceKey] || null;
  const currentPreset = currentEqPresetDisplayName();
  el.eqDeviceBindingStatus.textContent = boundPreset
    ? `Авто-профиль устройства: «${boundPreset}»`
    : "Авто-профиль к устройству не привязан";
  el.btnBindDeviceEq.textContent = boundPreset && boundPreset === currentPreset
    ? `Отвязать «${boundPreset}» от устройства`
    : "Привязать текущий пресет к устройству";
}

function syncSoundFxControls() {
  const pitch = Math.max(-12, Math.min(12, Number(state.pitchSemitones ?? 0)));
  if (el.soundPitch) el.soundPitch.value = pitch;
  if (el.soundPitchVal) el.soundPitchVal.textContent = formatPitchText(pitch);
  if (el.btnPitchReset) el.btnPitchReset.disabled = Math.abs(pitch) < 0.01;

  const balance = Math.max(-1, Math.min(1, Number(state.eq.balance ?? 0)));
  if (el.soundBalance) el.soundBalance.value = balance;
  if (el.soundBalanceVal) el.soundBalanceVal.textContent = formatBalanceText(balance);
  if (el.btnBalanceReset) el.btnBalanceReset.disabled = Math.abs(balance) < 0.02;

  const width = Math.max(0, Math.min(2, Number(state.eq.stereoWidth ?? 1)));
  if (el.soundStereoWidth) el.soundStereoWidth.value = width;
  if (el.soundStereoWidthVal) el.soundStereoWidthVal.textContent = `${Math.round(width * 100)}%`;
  if (el.btnStereoWidthReset) el.btnStereoWidthReset.disabled = Math.abs(width - 1) < 0.01;

  if (el.soundCrossfeed) el.soundCrossfeed.checked = Boolean(state.eq.crossfeedEnabled);
  if (el.soundSkipSilence) el.soundSkipSilence.checked = Boolean(state.skipSilence);
}

function renderEqualizerUi() {
  el.eqEnabled.checked = state.eq.enabled;
  el.eqNormalize.checked = state.eq.normalizeVolume;
  el.eqLevel.value = state.eq.preampDb ?? 0;
  el.eqLevelValue.textContent = fmtDb(el.eqLevel.value);
  el.eqLevel.setAttribute("aria-valuetext", el.eqLevelValue.textContent);
  setSelectedEqPreset(currentEqPresetDisplayName());
  eqBandInputs.forEach(({ slider, output }, index) => {
    slider.value = state.eq.bandsDb[index] || 0;
    slider.disabled = !state.eq.enabled;
    output.textContent = fmtDb(slider.value);
    slider.setAttribute("aria-valuetext", output.textContent);
  });
  syncSoundFxControls();
  syncDeviceBindingStatus();
  renderEqCurve();
  syncEqualizerButtonUi();
}

let eqTimer = null;
let pendingEq = null;

function scheduleEqualizer() {
  clearTimeout(eqTimer);
  eqTimer = setTimeout(pushEqualizer, 90);
}

function flushEqualizer() {
  if (eqTimer !== null) pushEqualizer();
}

function pushEqualizer() {
  clearTimeout(eqTimer);
  eqTimer = null;
  const equalizer = {
    ...state.eq,
    balance: Number(state.eq.balance ?? 0),
    stereoWidth: Number(state.eq.stereoWidth ?? 1),
    crossfeedEnabled: Boolean(state.eq.crossfeedEnabled),
    bandsDb: [...state.eq.bandsDb],
  };
  pendingEq = equalizer;
  invoke("set_equalizer", { equalizer }).catch((error) => {
    if (pendingEq === equalizer) pendingEq = null;
    showError(error);
  });
}

function sameEqualizer(first, second) {
  return first.enabled === second.enabled && first.normalizeVolume === second.normalizeVolume
    && first.presetName === second.presetName && (first.preampDb ?? 0) === (second.preampDb ?? 0)
    && Math.abs((first.balance ?? 0) - (second.balance ?? 0)) < 0.005
    && Math.abs((first.stereoWidth ?? 1) - (second.stereoWidth ?? 1)) < 0.005
    && Boolean(first.crossfeedEnabled) === Boolean(second.crossfeedEnabled)
    && first.bandsDb.every((gain, index) => gain === second.bandsDb[index]);
}

el.eqQualityGroup.onchange = (event) => {
  const quality = event.target.value;
  const previous = state.quality;
  state.quality = quality;
  renderQualityControls();
  invoke("set_quality", { quality }).catch((error) => {
    if (state.quality === quality) state.quality = previous;
    renderQualityControls();
    showError(error);
  });
};

if (el.eqCrossfadeGroup) {
  el.eqCrossfadeGroup.onchange = (event) => {
    const secs = Number(event.target.value);
    if (![0, 3, 4, 5].includes(secs)) return;
    const previous = state.crossfadeSecs;
    state.crossfadeSecs = secs;
    renderCrossfadeControls();
    invoke("set_crossfade_secs", { secs }).catch((error) => {
      if (state.crossfadeSecs === secs) state.crossfadeSecs = previous;
      renderCrossfadeControls();
      showError(error);
    });
  };
}

let cachedAudioDevices = { defaultDevice: null, devices: [] };
let audioDevicesLoaded = false;

function renderAudioDeviceOptions() {
  if (!el.eqAudioDevice) return;
  const selected = state.settings?.audioOutputDevice || "";
  const select = el.eqAudioDevice;
  select.replaceChildren();

  const defOption = document.createElement("option");
  defOption.value = "";
  defOption.textContent = cachedAudioDevices.defaultDevice
    ? `Системное по умолчанию (${cachedAudioDevices.defaultDevice})`
    : "Системное по умолчанию";
  select.appendChild(defOption);

  const devices = Array.isArray(cachedAudioDevices.devices) ? cachedAudioDevices.devices : [];
  for (const name of devices) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    select.appendChild(opt);
  }
  if (selected && !devices.includes(selected)) {
    const missing = document.createElement("option");
    missing.value = selected;
    missing.textContent = `${selected} (не подключено)`;
    select.appendChild(missing);
  }
  select.value = selected;
  syncDeviceBindingStatus();
}

async function refreshAudioDevices() {
  if (mobileApp || !el.eqAudioDevice) return;
  try {
    const list = await invoke("list_audio_devices");
    cachedAudioDevices = list || { defaultDevice: null, devices: [] };
    audioDevicesLoaded = true;
    renderAudioDeviceOptions();
  } catch (error) {
    if (!audioDevicesLoaded) renderAudioDeviceOptions();
    showError(error);
  }
}

if (el.eqAudioDevice) {
  el.eqAudioDevice.onchange = () => {
    const nextValue = el.eqAudioDevice.value || null;
    const prevValue = state.settings?.audioOutputDevice ?? null;
    if (state.settings) state.settings.audioOutputDevice = nextValue;
    syncDeviceBindingStatus();
    invoke("set_audio_device", { deviceName: nextValue }).catch((error) => {
      if (state.settings) state.settings.audioOutputDevice = prevValue;
      renderAudioDeviceOptions();
      showError(error);
    });
  };
}
if (el.btnRefreshAudioDevices) {
  el.btnRefreshAudioDevices.onclick = () => refreshAudioDevices();
}
if (el.btnBindDeviceEq) {
  el.btnBindDeviceEq.onclick = () => {
    const deviceKey = el.eqAudioDevice?.value || "default";
    const currentPreset = currentEqPresetDisplayName();
    const alreadyBound = state.deviceEqPresets?.[deviceKey] === currentPreset;
    if (!alreadyBound && currentPreset === "Свой") {
      showToast("Выберите готовый или сохранённый профиль эквалайзера перед привязкой", true);
      return;
    }
    const nextPreset = alreadyBound ? null : currentPreset;
    invoke("bind_device_eq_preset", { deviceKey, presetName: nextPreset })
      .then(() => {
        showToast(nextPreset ? `Пресет «${nextPreset}» привязан к устройству` : "Привязка устройства к пресету снята", true);
      })
      .catch(showError);
  };
}

let pitchPushTimer = null;
function pushPitchSemitones(value) {
  clearTimeout(pitchPushTimer);
  pitchPushTimer = null;
  invoke("set_pitch_semitones", { semitones: Number(value) || 0 }).catch(showError);
}

if (el.soundPitch) {
  el.soundPitch.oninput = () => {
    state.pitchSemitones = Number(el.soundPitch.value) || 0;
    syncSoundFxControls();
    clearTimeout(pitchPushTimer);
    pitchPushTimer = setTimeout(() => pushPitchSemitones(state.pitchSemitones), 110);
  };
  el.soundPitch.onchange = () => {
    state.pitchSemitones = Number(el.soundPitch.value) || 0;
    syncSoundFxControls();
    pushPitchSemitones(state.pitchSemitones);
  };
}
if (el.btnPitchReset) {
  el.btnPitchReset.onclick = () => {
    state.pitchSemitones = 0;
    syncSoundFxControls();
    pushPitchSemitones(0);
  };
}

if (el.soundBalance) {
  el.soundBalance.oninput = () => {
    state.eq.balance = Number(el.soundBalance.value) || 0;
    syncSoundFxControls();
    scheduleEqualizer();
  };
  el.soundBalance.onchange = flushEqualizer;
}
if (el.btnBalanceReset) {
  el.btnBalanceReset.onclick = () => {
    state.eq.balance = 0;
    syncSoundFxControls();
    pushEqualizer();
  };
}

if (el.soundStereoWidth) {
  el.soundStereoWidth.oninput = () => {
    state.eq.stereoWidth = Number(el.soundStereoWidth.value);
    syncSoundFxControls();
    scheduleEqualizer();
  };
  el.soundStereoWidth.onchange = flushEqualizer;
}
if (el.btnStereoWidthReset) {
  el.btnStereoWidthReset.onclick = () => {
    state.eq.stereoWidth = 1;
    syncSoundFxControls();
    pushEqualizer();
  };
}

if (el.soundCrossfeed) {
  el.soundCrossfeed.onchange = () => {
    state.eq.crossfeedEnabled = Boolean(el.soundCrossfeed.checked);
    pushEqualizer();
  };
}
if (el.soundSkipSilence) {
  el.soundSkipSilence.onchange = () => {
    const enabled = Boolean(el.soundSkipSilence.checked);
    state.skipSilence = enabled;
    invoke("set_skip_silence", { enabled }).catch(showError);
  };
}

el.eqPresets.onclick = () => {
  if (isEqPresetMenuOpen()) closeEqPresetMenu(false);
  else openEqPresetMenu();
};

el.eqPresets.onkeydown = (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!isEqPresetMenuOpen()) openEqPresetMenu();
  }
};

el.eqPresetsMenu.onkeydown = (event) => {
  const idx = eqPresetOptions.indexOf(document.activeElement);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    const next = eqPresetOptions[(idx + 1) % eqPresetOptions.length];
    next.focus();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    const prev = eqPresetOptions[(idx - 1 + eqPresetOptions.length) % eqPresetOptions.length];
    prev.focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    eqPresetOptions[0].focus();
  } else if (event.key === "End") {
    event.preventDefault();
    eqPresetOptions[eqPresetOptions.length - 1].focus();
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeEqPresetMenu(true);
  } else if (event.key === "Tab") {
    closeEqPresetMenu(false);
  }
};

el.eqEnabled.onchange = () => {
  state.eq.enabled = el.eqEnabled.checked;
  renderEqualizerUi();
  pushEqualizer();
};

if (el.btnEqReset) {
  el.btnEqReset.onclick = () => {
    state.eq.preampDb = 0;
    state.eq.bandsDb = [...EQ_PRESETS["По умолчанию"]];
    state.eq.presetName = "По умолчанию";
    renderEqualizerUi();
    pushEqualizer();
  };
}

function setEqSaveRowOpen(open) {
  if (!el.eqSaveRow) return;
  el.eqSaveRow.classList.toggle("hidden", !open);
  if (open && el.eqSaveName) {
    const existing = allCustomEqPresets().some((p) => p.name === state.eq.presetName) ? state.eq.presetName : "";
    el.eqSaveName.value = existing;
    el.eqSaveName.focus();
    el.eqSaveName.select?.();
  }
}

async function confirmSaveCustomEqPreset() {
  const name = (el.eqSaveName?.value || "").trim();
  if (!name) {
    el.eqSaveName?.focus();
    return;
  }
  if (Object.hasOwn(EQ_PRESETS, name) || name === "Свой") {
    showToast("Выберите другое имя профиля", false);
    return;
  }
  const preset = {
    name,
    preampDb: Number(state.eq.preampDb) || 0,
    bandsDb: state.eq.bandsDb.map((v) => Number(v) || 0),
  };
  try {
    await invoke("save_custom_eq_preset", { preset });
    state.customEqPresets = [...allCustomEqPresets().filter((p) => p.name !== name), preset];
    state.eq.presetName = name;
    setEqSaveRowOpen(false);
    rebuildEqPresetMenu();
    renderEqualizerUi();
    pushEqualizer();
    showToast(`Профиль «${name}» сохранён`, true);
  } catch (error) {
    showError(error);
  }
}

if (el.btnSaveEqPreset) {
  el.btnSaveEqPreset.onclick = () => {
    if (!el.eqSaveRow) return;
    setEqSaveRowOpen(el.eqSaveRow.classList.contains("hidden"));
  };
}
if (el.btnEqSaveCancel) el.btnEqSaveCancel.onclick = () => setEqSaveRowOpen(false);
if (el.btnEqSaveConfirm) el.btnEqSaveConfirm.onclick = () => confirmSaveCustomEqPreset();
if (el.eqSaveName) {
  el.eqSaveName.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      confirmSaveCustomEqPreset();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setEqSaveRowOpen(false);
    }
  };
}

el.eqNormalize.onchange = () => {
  state.eq.normalizeVolume = el.eqNormalize.checked;
  pushEqualizer();
};

el.eqLevel.oninput = () => {
  state.eq.preampDb = Number(el.eqLevel.value);
  el.eqLevelValue.textContent = fmtDb(el.eqLevel.value);
  el.eqLevel.setAttribute("aria-valuetext", el.eqLevelValue.textContent);
  scheduleEqualizer();
};
el.eqLevel.onchange = flushEqualizer;

const EQ_SPECTRUM_BAND_WEIGHTS = [
  [0.95, 0.08, 0.00],
  [1.00, 0.16, 0.00],
  [0.86, 0.34, 0.02],
  [0.52, 0.68, 0.08],
  [0.24, 0.96, 0.18],
  [0.10, 1.00, 0.34],
  [0.04, 0.78, 0.62],
  [0.00, 0.46, 0.88],
  [0.00, 0.24, 1.00],
  [0.00, 0.12, 0.90],
];

const eqSpectrumState = {
  bars: el.eqSpectrum ? [...el.eqSpectrum.children] : [],
  levels: new Float32Array(10).fill(0.16),
  target: [0, 0, 0],
  lastSpectrumAt: 0,
  frame: null,
  lastTick: 0,
};

function setEqSpectrum(spectrum) {
  if (!spectrum) return;
  eqSpectrumState.target = [spectrum.bass, spectrum.mid, spectrum.treble].map((v) =>
    Number.isFinite(v) ? Math.max(0, v) : 0,
  );
  eqSpectrumState.lastSpectrumAt = performance.now();
}

function drawEqSpectrum(now) {
  eqSpectrumState.frame = null;
  if (!el.eqSpectrum || !eqSpectrumState.bars.length) return;
  const open = !el.eqModal.classList.contains("hidden");
  if (!open || !isWindowVisible()) return;

  const playing = state.playbackPhase === "playing";
  el.eqSpectrum.classList.toggle("is-playing", playing);
  const dt = eqSpectrumState.lastTick ? Math.min(0.06, (now - eqSpectrumState.lastTick) / 1000) : 0.016;
  eqSpectrumState.lastTick = now;

  let bands = eqSpectrumState.target;
  if (playing) {
    const clock = performance.now();
    const webAudio = waveVisual.readWebAudioSpectrum(clock);
    if (webAudio) {
      bands = [webAudio.bass, webAudio.mid, webAudio.treble];
    } else if (!eqSpectrumState.lastSpectrumAt || clock - eqSpectrumState.lastSpectrumAt > 450) {
      bands = [0, 0, 0];
    }
  } else {
    bands = [0, 0, 0];
  }

  const bass = 1 - Math.exp(-bands[0] * 12.5);
  const mid = 1 - Math.exp(-bands[1] * 13.5);
  const treble = 1 - Math.exp(-bands[2] * 16.0);
  const attack = 1 - Math.exp(-dt / 0.032);
  const decay = 1 - Math.exp(-dt / 0.14);

  let moving = playing;
  for (let i = 0; i < eqSpectrumState.bars.length; i += 1) {
    const [wb, wm, wt] = EQ_SPECTRUM_BAND_WEIGHTS[i];
    const targetLevel = Math.min(1, 0.16 + 0.84 * (bass * wb + mid * wm + treble * wt));
    const current = eqSpectrumState.levels[i];
    const rate = targetLevel > current ? attack : decay;
    const next = current + (targetLevel - current) * rate;
    eqSpectrumState.levels[i] = next;
    eqSpectrumState.bars[i].style.transform = `scaleY(${next.toFixed(3)})`;
    if (next > 0.175) moving = true;
  }

  if (moving) {
    eqSpectrumState.frame = requestAnimationFrame(drawEqSpectrum);
  } else {
    eqSpectrumState.lastTick = 0;
  }
}

function syncEqSpectrum() {
  if (!el.eqSpectrum || !eqSpectrumState.bars.length) return;
  const open = !el.eqModal.classList.contains("hidden");
  const playing = state.playbackPhase === "playing";
  el.eqSpectrum.classList.toggle("is-playing", open && playing);
  if (!open || !isWindowVisible()) {
    if (eqSpectrumState.frame !== null) {
      cancelAnimationFrame(eqSpectrumState.frame);
      eqSpectrumState.frame = null;
    }
    eqSpectrumState.lastTick = 0;
    return;
  }
  if (eqSpectrumState.frame === null) {
    eqSpectrumState.lastTick = 0;
    eqSpectrumState.frame = requestAnimationFrame(drawEqSpectrum);
  }
}

if (el.playerQualityBadge) {
  el.playerQualityBadge.onclick = () => el.btnEq.click();
}
syncQualityBadge();

let lastEqReturnFocus = null;

function syncEqualizerButtonUi() {
  const eqEnabled = Boolean(state.eq?.enabled);
  const open = !el.eqModal.classList.contains("hidden");
  if (mp.eqBtn) {
    mp.eqBtn.setAttribute("aria-pressed", String(eqEnabled));
    mp.eqBtn.classList.toggle("is-active", eqEnabled);
  }
  if (!el.desktopPlayerEq) return;
  el.desktopPlayerEq.setAttribute("aria-expanded", String(open));
  el.desktopPlayerEq.classList.toggle("is-eq-active", eqEnabled);
}

function openSoundSettings(returnFocusTarget = null) {
  if (typeof window.__ymStudioOpenEqualizer === "function" && window.__ymStudioOpenEqualizer()) {
    return;
  }
  lastEqReturnFocus = returnFocusTarget || document.activeElement;
  closeProfilePopover(false);
  setPlayerMoreOpen(false);
  if (mobileHooks.onSoundSettingsOpen?.(() => {
    renderQualityControls();
    renderAudioDeviceOptions();
    refreshAudioDevices();
    renderEqualizerUi();
    syncEqualizerButtonUi();
    el.btnCloseEq?.focus({ preventScroll: true });
  })) {
    syncEqualizerButtonUi();
    syncWaveAnimation();
    return;
  }
  renderQualityControls();
  renderAudioDeviceOptions();
  refreshAudioDevices();
  renderEqualizerUi();
  el.eqModal?.classList.remove("hidden");
  syncEqualizerButtonUi();
  syncWaveAnimation();
  el.btnCloseEq?.focus();
}

el.btnEq.onclick = () => openSoundSettings(el.btnPlayerMore);
if (el.desktopPlayerEq) {
  el.desktopPlayerEq.onclick = () => openSoundSettings(el.desktopPlayerEq);
}
if (el.desktopPlayerTrack) {
  el.desktopPlayerTrack.oncontextmenu = (event) => {
    if (!state.currentTrack) return;
    event.preventDefault();
    showTrackMenu(state.currentTrack, event.clientX, event.clientY);
  };
}

function closeSoundSettings() {
  closeEqPresetMenu(false, true);
  flushEqualizer();
  const restoreFocus = () => {
    syncWaveAnimation();
    if (mobileHooks.afterCloseSoundSettings?.()) return;
    if (isMobilePlayerOpen() && mp.eqBtn) mp.eqBtn.focus();
    else if (el.playerDock.classList.contains("desktop-player-bar") && el.desktopPlayerEq) el.desktopPlayerEq.focus();
    else if (lastEqReturnFocus?.isConnected) lastEqReturnFocus.focus();
    else el.btnPlayerMore.focus();
  };
  if (mobileHooks.onSoundSettingsClose?.(restoreFocus)) {
    syncEqualizerButtonUi();
    return;
  }
  el.eqModal?.classList.add("hidden");
  syncEqualizerButtonUi();
  restoreFocus();
}

el.eqModal?.querySelector(".eq-scroll")?.addEventListener("scroll", () => closeEqPresetMenu(false));
window.addEventListener("resize", () => {
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  if (isProfilePopoverOpen()) positionProfilePopover();
  syncLandingCarouselArrows();
});

el.btnCloseEq.onclick = closeSoundSettings;
el.eqModal.onclick = (event) => {
  if (isEqPresetMenuOpen() && !el.eqPresets.contains(event.target) && !el.eqPresetsMenu.contains(event.target)) {
    closeEqPresetMenu(false);
    return;
  }
  if (event.target === el.eqModal) closeSoundSettings();
};
el.eqModal.onkeydown = (event) => {
  if (event.key === "Escape") {
    if (isEqPresetMenuOpen()) closeEqPresetMenu(true);
    else closeSoundSettings();
  }
};

const DEFAULT_DISCORD_ID = "1578804661425537216";
let discordPreferences = { enabled: true, showOnPause: false, showTrackDetails: true };
let pendingDiscordPreferences = null;
let discordPreferenceRequest = Promise.resolve();
const discordControls = {
  enabled: el.rpcEnabled,
  showOnPause: el.rpcPaused,
  showTrackDetails: el.rpcDetails,
};

function renderDiscordPreferences() {
  for (const [key, control] of Object.entries(discordControls)) {
    control.checked = discordPreferences[key];
    control.disabled = key !== "enabled" && !discordPreferences.enabled;
  }
  const connected = discordPreferences.enabled && Boolean(state.discordStatus?.connected);
  el.rpcDot.classList.toggle("connected", connected);
  el.rpcLabel.textContent = connected ? "Статус: подключён" : "Статус: отключён";
  el.rpcLabel.parentElement.title = discordPreferences.enabled ? state.discordStatus?.lastError || "" : "";
}

for (const [key, control] of Object.entries(discordControls)) {
  control.onchange = () => {
    const next = { ...discordPreferences, [key]: control.checked };
    discordPreferences = pendingDiscordPreferences = next;
    renderDiscordPreferences();
    discordPreferenceRequest = discordPreferenceRequest
      .then(() => invoke("set_discord_preferences", { preferences: next }))
      .catch((error) => {
        if (pendingDiscordPreferences === next) {
          pendingDiscordPreferences = null;
          discordPreferences = state.settings?.discordPreferences || { ...next, [key]: !next[key] };
          renderDiscordPreferences();
        }
        el.discordIdFeedback.textContent = String(error);
      });
  };
}

let zoomRequest = Promise.resolve();
let appliedUiScale = 100;
function requestUiScale(percent) {
  zoomRequest = zoomRequest.then(async () => {
    try {
      await invoke("set_ui_scale", { percent });
      appliedUiScale = percent;
      saveUiPreference(uiScaleKey, String(percent));
    } catch (error) {
      if (uiScale === percent) {
        uiScale = appliedUiScale;
        renderInterfacePreferences();
      }
      showError(String(error));
    }
  });
}

function renderThemePreferences() {
  const active = activeAccent();
  el.baseThemePicker?.querySelectorAll("[data-base-theme]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.baseTheme === baseTheme));
  });
  el.settingCustomTheme.checked = customThemeEnabled;
  el.settingReplacePlayerColors.checked = replacePlayerColors;
  el.settingReplacePlayerColors.disabled = !customThemeEnabled;
  el.settingDisableWaveAnimation.checked = disableWaveAnimation;
  renderWaveVisualizerUi();
  let matchesPreset = false;
  for (const swatch of el.themePalette.querySelectorAll("[data-theme-color]")) {
    const selected = swatch.dataset.themeColor === active;
    matchesPreset ||= selected;
    swatch.setAttribute("aria-pressed", String(selected));
    swatch.disabled = !customThemeEnabled;
  }
  const picker = el.settingCustomThemeColor;
  const custom = picker.parentElement;
  custom.classList.toggle("is-selected", !matchesPreset);
  custom.style.setProperty("--custom-swatch-color", customThemeSwatch || "transparent");
  const pickerValue = (customThemeSwatch || customThemeColor).toLowerCase();
  if (picker.value !== pickerValue) picker.value = pickerValue;
  picker.title = customThemeSwatch ? `Свой цвет · ${customThemeSwatch}` : "Выбрать свой цвет";
  picker.disabled = !customThemeEnabled;
}

function renderDesktopUiScale() {
  el.desktopUiScale.value = uiScale;
  el.desktopUiScale.setAttribute("aria-valuetext", uiScale + "%");
  el.desktopUiScaleNumber.value = uiScale;
}

function setDesktopUiScale(percent) {
  uiScale = Number.isFinite(percent) ? Math.min(150, Math.max(75, Math.round(percent))) : uiScale;
  document.documentElement.style.setProperty("--desktop-ui-scale", uiScale / 100);
  saveUiPreference(uiScaleKey, String(uiScale));
  renderDesktopUiScale();
  positionProfilePopover();
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  if (el.wavePills.matches(":popover-open")) positionWaveSettings();
  syncMiniPlayerClearance();
}

function renderInterfacePreferences() {
  renderSidebarSide();
  renderThemePreferences();
  el.settingAdaptiveBackground.checked = adaptiveBackground;
  if (mobileApp) {
    el.settingUiScale.value = uiScale;
    el.settingUiScaleValue.textContent = uiScale + "%";
    el.settingUiScale.setAttribute("aria-valuetext", el.settingUiScaleValue.textContent);
  }
}

function selectSettingsTab(tabName) {
  el.settingsModal.querySelectorAll("[data-settings-tab]").forEach((button) => {
    const active = button.dataset.settingsTab === tabName;
    button.setAttribute("aria-pressed", String(active));
    document.getElementById(button.getAttribute("aria-controls")).classList.toggle("hidden", !active);
  });
  el.settingsModal.querySelector(".settings-scroll").scrollTop = 0;
}

function openSettingsModal(tabName = "interface") {
  if (mobileApp && tabName === "discord") tabName = "interface";
  const fromPopover = el.profilePopover.contains(document.activeElement);
  closeProfilePopover(fromPopover);
  if (mobileHooks.onSettingsOpen?.(tabName, () => {
    renderDiscordPreferences();
    renderInterfacePreferences();
    refreshAutostartSetting();
  })) {
    syncWaveAnimation();
    return;
  }
  renderDiscordPreferences();
  renderInterfacePreferences();
  refreshAutostartSetting();
  selectSettingsTab(tabName);
  if (!el.settingsModal.open) {
    el.settingsModal.showModal();
  }
  syncWaveAnimation();
  el.settingsModal.scrollTop = 0;
  const activeTab = el.settingsModal.querySelector(`[data-settings-tab="${tabName}"]`);
  activeTab?.focus({ preventScroll: true });
}

el.btnSettingsBack.onclick = () => {
  if (mobileHooks.onSettingsBack?.()) return;
  el.settingsModal.close();
  openProfilePopover(false);
};
el.btnCloseSettings.onclick = () => {
  if (mobileHooks.closeSettingsModal?.()) return;
  el.settingsModal.close();
};
getVersion().then((version) => {
  document.getElementById("settings-version").textContent = `v${version}`;
  const mobileVer = document.getElementById("mobile-settings-version");
  if (mobileVer) mobileVer.textContent = `Sonata Beta · v${version}`;
}).catch(console.warn);
if (el.btnMobileOpenLegal) {
  el.btnMobileOpenLegal.onclick = () => openLegalDialog();
}
el.settingsModal.addEventListener("click", (event) => {
  if (event.target === el.settingsModal) {
    const bounds = el.settingsModal.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) {
      if (!mobileHooks.closeSettingsModal?.()) el.settingsModal.close();
    }
    return;
  }
  const tab = event.target.closest("[data-settings-tab]");
  if (tab) selectSettingsTab(tab.dataset.settingsTab);
  const position = event.target.closest("[data-wave-position]")?.dataset.wavePosition;
  if (position) setWaveSettingsPosition(position);
  const nextStyle = event.target.closest("[data-wave-style]")?.dataset.waveStyle;
  if (nextStyle) setWaveStyle(nextStyle);
  const nextMode = event.target.closest("[data-wave-mode]")?.dataset.waveMode;
  if (nextMode) setWaveMode(nextMode);
  const side = event.target.closest("[data-sidebar-side]")?.dataset.sidebarSide;
  if (side) setSidebarSide(side);
});

if (el.baseThemePicker) {
  el.baseThemePicker.onclick = (event) => {
    const next = event.target.closest("[data-base-theme]")?.dataset.baseTheme;
    if (!next || next === baseTheme) return;
    baseTheme = ["midnight", "oled", "graphite", "vinyl"].includes(next) ? next : "midnight";
    saveUiPreference("ym.ui.baseTheme", baseTheme);
    applyBaseTheme();
    renderThemePreferences();
  };
}
el.settingCustomTheme.onchange = () => {
  customThemeEnabled = el.settingCustomTheme.checked;
  saveUiPreference("customThemeEnabled", String(customThemeEnabled));
  applyTheme();
};
el.themePalette.onclick = (event) => {
  const color = event.target.closest("[data-theme-color]")?.dataset.themeColor;
  if (!color) return;
  customThemeColor = color;
  saveUiPreference("customThemeColor", color);
  applyTheme();
};
el.settingCustomThemeColor.onclick = () => {
  if (!customThemeSwatch || customThemeSwatch === customThemeColor) return;
  customThemeColor = customThemeSwatch;
  saveUiPreference("customThemeColor", customThemeColor);
  applyTheme();
};
el.settingCustomThemeColor.oninput = el.settingCustomThemeColor.onchange = () => {
  const color = el.settingCustomThemeColor.value.toUpperCase();
  if (color === customThemeSwatch && color === customThemeColor) return;
  customThemeSwatch = customThemeColor = color;
  saveUiPreference("customThemeSwatch", color);
  saveUiPreference("customThemeColor", color);
  applyTheme();
};
el.settingReplacePlayerColors.onchange = () => {
  replacePlayerColors = el.settingReplacePlayerColors.checked;
  saveUiPreference("replacePlayerColors", String(replacePlayerColors));
  applyTheme();
};
el.settingDisableWaveAnimation.onchange = () => {
  disableWaveAnimation = el.settingDisableWaveAnimation.checked;
  saveUiPreference("disableWaveAnimation", String(disableWaveAnimation));
  syncWaveAnimation();
};
el.settingAdaptiveBackground.onchange = () => {
  adaptiveBackground = el.settingAdaptiveBackground.checked;
  saveUiPreference("ym.ui.adaptiveBackground", adaptiveBackground ? "on" : "off");
  applyAdaptiveBackground();
};

let liquidGlassMapBuilt = false;

function buildLiquidGlassDisplacementMap() {
  if (liquidGlassMapBuilt || !el.liquidGlassDispImg) return;
  liquidGlassMapBuilt = true;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = (size - 1) * 0.5;
  const radius = size * 0.16;
  const box = half - radius;
  const bezel = size * 0.15;

  for (let y = 0; y < size; y++) {
    const ay = Math.abs(y - half);
    const py = ay - box;
    for (let x = 0; x < size; x++) {
      const ax = Math.abs(x - half);
      const px = ax - box;
      const qx = Math.max(px, 0);
      const qy = Math.max(py, 0);
      const outside = Math.hypot(qx, qy);
      const inside = Math.min(Math.max(px, py), 0);
      const signedDist = outside + inside - radius;
      const depthInto = -signedDist;

      let nx = 0;
      let ny = 0;
      let strength = 0;
      if (depthInto > 0 && depthInto < bezel) {
        const t = 1 - depthInto / bezel;
        strength = Math.pow(t, 1.85);
        if (outside > 0.001) {
          nx = (qx / outside) * Math.sign(x - half);
          ny = (qy / outside) * Math.sign(y - half);
        } else if (px > py) {
          nx = Math.sign(x - half);
        } else {
          ny = Math.sign(y - half);
        }
      }
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + nx * strength * 124)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + ny * strength * 124)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  el.liquidGlassDispImg.setAttribute("href", canvas.toDataURL("image/png"));
}

let lgOptionsTimer = null;

function pushLiquidGlassOptions() {
  clearTimeout(lgOptionsTimer);
  lgOptionsTimer = null;
  const strength = Math.max(0, Math.min(100, Math.round(Number(state.liquidGlassStrength ?? 65))));
  const opacity = Math.max(20, Math.min(90, Math.round(Number(state.liquidGlassOpacity ?? 52))));
  invoke("set_liquid_glass_options", { strength, opacity }).catch(showError);
}

function scheduleLiquidGlassOptions() {
  clearTimeout(lgOptionsTimer);
  lgOptionsTimer = setTimeout(pushLiquidGlassOptions, 110);
}

function applyLiquidGlass() {
  const on = !mobileApp && state.liquidGlass !== false;
  const strength = Math.max(0, Math.min(100, Math.round(Number(state.liquidGlassStrength ?? 65))));
  const opacity = Math.max(20, Math.min(90, Math.round(Number(state.liquidGlassOpacity ?? 52))));
  document.body?.classList.toggle("liquid-glass-on", on);
  if (el.settingLiquidGlass) el.settingLiquidGlass.checked = Boolean(state.liquidGlass);
  if (el.liquidGlassSubcontrols) el.liquidGlassSubcontrols.classList.toggle("hidden", !on);
  if (el.settingLgStrength) el.settingLgStrength.value = strength;
  if (el.settingLgStrengthVal) el.settingLgStrengthVal.textContent = `${strength}%`;
  if (el.settingLgOpacity) el.settingLgOpacity.value = opacity;
  if (el.settingLgOpacityVal) el.settingLgOpacityVal.textContent = `${opacity}%`;
  document.documentElement.style.setProperty("--lg-alpha", `${opacity}%`);
  if (el.liquidGlassDispMap) {
    el.liquidGlassDispMap.setAttribute("scale", on ? String(((strength / 100) * 34).toFixed(1)) : "0");
  }
  if (on) buildLiquidGlassDisplacementMap();
}

let lgPointerRaf = null;
let lgPointerEvent = null;

document.addEventListener("pointermove", (event) => {
  if (mobileApp || state.liquidGlass === false || !isWindowEffectsActive()) return;
  lgPointerEvent = event;
  if (lgPointerRaf !== null) return;
  lgPointerRaf = requestAnimationFrame(() => {
    lgPointerRaf = null;
    const ev = lgPointerEvent;
    if (!ev || !isWindowEffectsActive()) return;
    const target = ev.target?.closest?.(
      ".track-capsule, .multi-select-bar.glass-panel, .wave-settings-popover.glass-panel, .command-palette.glass-panel",
    );
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const gx = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
    const gy = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / rect.height) * 100));
    target.style.setProperty("--lg-gx", `${gx.toFixed(1)}%`);
    target.style.setProperty("--lg-gy", `${gy.toFixed(1)}%`);
  });
}, { passive: true });

if (el.settingLiquidGlass) {
  el.settingLiquidGlass.onchange = () => {
    const enabled = Boolean(el.settingLiquidGlass.checked);
    state.liquidGlass = enabled;
    applyLiquidGlass();
    invoke("set_liquid_glass", { enabled }).catch(showError);
  };
}
if (el.settingLgStrength) {
  el.settingLgStrength.oninput = () => {
    state.liquidGlassStrength = Number(el.settingLgStrength.value);
    applyLiquidGlass();
    scheduleLiquidGlassOptions();
  };
  el.settingLgStrength.onchange = pushLiquidGlassOptions;
}
if (el.settingLgOpacity) {
  el.settingLgOpacity.oninput = () => {
    state.liquidGlassOpacity = Number(el.settingLgOpacity.value);
    applyLiquidGlass();
    scheduleLiquidGlassOptions();
  };
  el.settingLgOpacity.onchange = pushLiquidGlassOptions;
}
let webModeSaving = false;

function renderWebMode() {
  const forced = Boolean(state.profile && !state.profile.hasPlus);
  const previous = state.webFreeMode;
  state.webFreeMode = forced || Boolean(state.settings?.webFreeMode);
  el.settingWebFreeMode.checked = state.webFreeMode;
  el.settingWebFreeMode.disabled = forced || webModeSaving;
  el.webModeRequired.classList.toggle("hidden", !forced);
  el.webPlayerRow.classList.toggle("hidden", !state.webFreeMode);
  el.navOffline.classList.toggle("hidden", state.webFreeMode);
  if (state.webFreeMode && !previous) {
    offlineLibraryRequest += 1;
    state.offlineTracks.clear();
    state.offlineDownloads.clear();
    state.offlinePlaylists = [];
    state.offlinePlaylistJob = null;
    state.offlineUsedBytes = 0;
    state.offlineLibraryLoaded = false;
    el.offlinePlaylists.replaceChildren();
    el.offlinePlaylists.classList.add("hidden");
    if (state.currentScreen?.kind === "offline") openScreen({ kind: "landing" });
  }
  syncOfflineControls();
  syncLikedFilterUi();
  if (state.currentScreen?.kind === "liked") renderTracks();
  renderQualityControls();
  renderAudioCacheSettings();
}

el.settingWebFreeMode.onchange = async () => {
  const enabled = el.settingWebFreeMode.checked;
  webModeSaving = true;
  el.settingWebFreeMode.disabled = true;
  try {
    await invoke("set_web_free_mode", { enabled });
  } catch (error) {
    showError(error);
  } finally {
    webModeSaving = false;
    renderWebMode();
  }
};

el.btnOpenWebPlayer.onclick = () => invoke("open_profile_link", { destination: "music" }).catch(showError);

function closeActionValue(settings) {
  return settings?.closeActionAsked ? (settings.closeToTray ? "tray" : "exit") : "ask";
}

el.settingCloseAction.onchange = async () => {
  const { value } = el.settingCloseAction;
  el.settingCloseAction.disabled = true;
  try {
    await invoke("set_close_action", { closeToTray: value === "ask" ? null : value === "tray" });
  } catch (error) {
    el.settingCloseAction.value = closeActionValue(state.settings);
    showError(error);
  } finally {
    el.settingCloseAction.disabled = false;
  }
};

if (el.settingMiniOnTray) {
  el.settingMiniOnTray.onchange = async () => {
    const enabled = el.settingMiniOnTray.checked;
    el.settingMiniOnTray.disabled = true;
    try {
      await invoke("set_mini_on_tray_minimize", { enabled });
    } catch (error) {
      el.settingMiniOnTray.checked = Boolean(state.settings?.miniOnTrayMinimize);
      showError(error);
    } finally {
      el.settingMiniOnTray.disabled = false;
    }
  };
}

let scrobblerDirty = false;
let lastfmPendingToken = "";
let savedLastfmSessionKey = "";
let savedLastfmUsername = "";

function syncScrobblerFieldsVisibility() {
  if (el.lbConfigFields && el.settingLbEnabled) {
    el.lbConfigFields.classList.toggle("hidden", !el.settingLbEnabled.checked);
  }
  if (el.lfmConfigFields && el.settingLfmEnabled) {
    el.lfmConfigFields.classList.toggle("hidden", !el.settingLfmEnabled.checked);
  }
  if (el.lfmAuthStatus) {
    el.lfmAuthStatus.textContent = savedLastfmSessionKey
      ? `Подключён${savedLastfmUsername ? `: ${savedLastfmUsername}` : ""}`
      : "Не подключён (укажите API Key и Secret своего приложения Last.fm).";
  }
}

function applyScrobblerFromSettings(cfg) {
  if (!cfg || !el.settingLbEnabled) return;
  el.settingLbEnabled.checked = Boolean(cfg.listenbrainzEnabled);
  el.settingLbToken.value = cfg.listenbrainzToken || "";
  el.settingLfmEnabled.checked = Boolean(cfg.lastfmEnabled);
  el.settingLfmKey.value = cfg.lastfmApiKey || "";
  el.settingLfmSecret.value = cfg.lastfmApiSecret || "";
  savedLastfmSessionKey = cfg.lastfmSessionKey || "";
  savedLastfmUsername = cfg.lastfmUsername || "";
  syncScrobblerFieldsVisibility();
}

function collectScrobblerPayload() {
  return {
    listenbrainzEnabled: Boolean(el.settingLbEnabled?.checked),
    listenbrainzToken: (el.settingLbToken?.value || "").trim(),
    lastfmEnabled: Boolean(el.settingLfmEnabled?.checked),
    lastfmApiKey: (el.settingLfmKey?.value || "").trim(),
    lastfmApiSecret: (el.settingLfmSecret?.value || "").trim(),
    lastfmSessionKey: savedLastfmSessionKey,
    lastfmUsername: savedLastfmUsername,
  };
}

for (const input of [el.settingLbToken, el.settingLfmKey, el.settingLfmSecret]) {
  if (input) input.oninput = () => { scrobblerDirty = true; };
}
if (el.settingLbEnabled) {
  el.settingLbEnabled.onchange = () => {
    scrobblerDirty = true;
    syncScrobblerFieldsVisibility();
  };
}
if (el.settingLfmEnabled) {
  el.settingLfmEnabled.onchange = () => {
    scrobblerDirty = true;
    syncScrobblerFieldsVisibility();
  };
}
if (el.btnLfmBeginAuth) {
  el.btnLfmBeginAuth.onclick = async () => {
    const apiKey = (el.settingLfmKey?.value || "").trim();
    if (!apiKey) {
      showError("Сначала введите Last.fm API Key");
      return;
    }
    el.btnLfmBeginAuth.disabled = true;
    try {
      lastfmPendingToken = await invoke("lastfm_begin_auth", { apiKey });
      if (el.btnLfmFinishAuth) el.btnLfmFinishAuth.disabled = !lastfmPendingToken;
      showToast("Разрешите доступ в браузере и нажмите «2. Подтвердить вход»", true);
    } catch (error) {
      showError(error);
    } finally {
      el.btnLfmBeginAuth.disabled = false;
    }
  };
}
if (el.btnLfmFinishAuth) {
  el.btnLfmFinishAuth.onclick = async () => {
    const apiKey = (el.settingLfmKey?.value || "").trim();
    const apiSecret = (el.settingLfmSecret?.value || "").trim();
    if (!lastfmPendingToken) return;
    el.btnLfmFinishAuth.disabled = true;
    try {
      const session = await invoke("lastfm_finish_auth", { apiKey, apiSecret, token: lastfmPendingToken });
      savedLastfmSessionKey = session.sessionKey || "";
      savedLastfmUsername = session.username || "";
      lastfmPendingToken = "";
      syncScrobblerFieldsVisibility();
      scrobblerDirty = false;
      await invoke("set_scrobbler_settings", { scrobbler: collectScrobblerPayload() });
      showToast(`Last.fm подключён: ${savedLastfmUsername || "активно"}`, true);
    } catch (error) {
      el.btnLfmFinishAuth.disabled = false;
      showError(error);
    }
  };
}
if (el.btnSaveScrobbler) {
  el.btnSaveScrobbler.onclick = async () => {
    el.btnSaveScrobbler.disabled = true;
    try {
      scrobblerDirty = false;
      await invoke("set_scrobbler_settings", { scrobbler: collectScrobblerPayload() });
      showToast("Настройки скробблинга сохранены", true);
    } catch (error) {
      showError(error);
    } finally {
      el.btnSaveScrobbler.disabled = false;
    }
  };
}

async function finishWindowClose(closeToTray) {
  for (const button of [el.btnCloseToTray, el.btnCloseApp]) button.disabled = true;
  el.windowCloseError.classList.add("hidden");
  try {
    await invoke("finish_window_close", { closeToTray, remember: el.rememberWindowClose.checked });
    el.windowCloseDialog.close();
  } catch (error) {
    el.windowCloseError.textContent = String(error);
    el.windowCloseError.classList.remove("hidden");
  } finally {
    for (const button of [el.btnCloseToTray, el.btnCloseApp]) button.disabled = false;
  }
}

el.btnCloseToTray.onclick = () => finishWindowClose(true);
el.btnCloseApp.onclick = () => finishWindowClose(false);
listen("ym://confirm-window-close", () => {
  if (el.windowCloseDialog.open) return;
  closeWaveSettings(true);
  closeProfilePopover(false);
  el.rememberWindowClose.checked = true;
  el.windowCloseError.classList.add("hidden");
  el.windowCloseDialog.showModal();
  syncWaveAnimation();
  document.getElementById("window-close-title").focus();
}).catch(console.warn);

async function refreshAutostartSetting() {
  if (!el.settingAutostart) return;
  try {
    if (mobileApp) return;
    const enabled = Boolean(await invoke("get_autostart_enabled"));
    state.autostartEnabled = enabled;
    el.settingAutostart.checked = enabled;
  } catch (error) {
    console.warn("Не удалось проверить автозапуск Windows:", error);
  }
}

if (el.settingAutostart) {
  el.settingAutostart.onchange = async () => {
    const enabled = el.settingAutostart.checked;
    el.settingAutostart.disabled = true;
    try {
      const actual = Boolean(await invoke("set_autostart_enabled", { enabled }));
      state.autostartEnabled = actual;
      el.settingAutostart.checked = actual;
    } catch (error) {
      el.settingAutostart.checked = state.autostartEnabled;
      showError(error);
    } finally {
      el.settingAutostart.disabled = false;
    }
  };
}
refreshAutostartSetting();

const disclaimerKey = "ym_disclaimer_accepted_v2";
let disclaimerAccepted = readUiPreference(disclaimerKey, ["true"], "") === "true";

function openLegalDialog() {
  el.btnAcceptLegal.textContent = disclaimerAccepted ? "Закрыть" : "Принимаю и продолжить";
  if (!el.legalDialog.open) el.legalDialog.showModal();
  syncWaveAnimation();
  document.getElementById("legal-title").focus();
}

for (const dialog of [el.settingsModal, el.logsModal, el.legalDialog, el.playlistDialog, el.windowCloseDialog, el.localInfoDialog, el.quoteCardDialog]) {
  dialog?.addEventListener("close", syncWaveAnimation);
}

el.btnOpenLegal.onclick = openLegalDialog;
el.legalDialog.addEventListener("cancel", (event) => {
  if (!disclaimerAccepted) event.preventDefault();
});
el.btnAcceptLegal.onclick = () => {
  if (!disclaimerAccepted) saveUiPreference(disclaimerKey, "true");
  disclaimerAccepted = true;
  el.legalDialog.close();
};
if (!disclaimerAccepted) openLegalDialog();

const wallpaperFit = document.getElementById("wallpaper-fit");
const resetWallpaperView = document.getElementById("btn-reset-wallpaper-view");
const defaultWallpaperView = { fitMode: "auto", zoom: 100, offsetX: 0, offsetY: 0 };
const wallpaperSliders = [
  { key: "zoom", id: "wallpaper-zoom", unit: "%" },
  { key: "offsetX", id: "wallpaper-offset-x", unit: "%" },
  { key: "offsetY", id: "wallpaper-offset-y", unit: "%" },
  { key: "dim", id: "wallpaper-dim", unit: "%" },
  { key: "blur", id: "wallpaper-blur", unit: " px" },
  { key: "panelTransparency", id: "wallpaper-transparency", unit: "%" },
].map((slider) => ({
  ...slider,
  input: document.getElementById(slider.id),
  output: document.getElementById(slider.id + "-value"),
}));
const defaultInterfaceFont = { mode: "default" };
let interfaceFontFace = null;
let interfaceFontReady = false;
let interfaceFontBusy = false;
let systemFontTimer;
let pendingSystemFont;
let systemFontWrites = Promise.resolve();

function showInterfaceFontError(message) {
  el.interfaceFontStatus.textContent = message;
  el.interfaceFontStatus.classList.toggle("hidden", !message);
}

function updateInterfaceFontControls() {
  el.chooseInterfaceFont.disabled = el.resetInterfaceFont.disabled = el.systemInterfaceFont.disabled =
    !interfaceFontReady || interfaceFontBusy;
}

function applyInterfaceFont(selection, face = null) {
  if (interfaceFontFace) document.fonts.delete(interfaceFontFace);
  interfaceFontFace = face;
  if (face) document.fonts.add(face);
  const root = document.documentElement.style;
  if (selection.mode === "default") {
    root.removeProperty("--app-font-family");
  } else {
    const name = selection.mode === "file" ? "UserCustomFont" : CSS.escape(selection.name);
    root.setProperty("--app-font-family", `"${name}", var(--default-app-font-family)`);
  }
  el.interfaceFontActive.textContent = selection.name || "По умолчанию";
}

function loadInterfaceFont(path) {
  const face = new FontFace("UserCustomFont", `url("${convertFileSrc(path)}")`, { display: "swap" });
  return face.load().catch(() => { throw new Error("Не удалось прочитать файл шрифта."); });
}

function savePendingSystemFont() {
  clearTimeout(systemFontTimer);
  if (pendingSystemFont !== undefined) {
    const name = pendingSystemFont;
    pendingSystemFont = undefined;
    systemFontWrites = systemFontWrites
      .then(() => invoke("set_system_interface_font", { name }))
      .catch((error) => showInterfaceFontError(String(error)));
  }
  return systemFontWrites;
}

el.systemInterfaceFont.oninput = () => {
  showInterfaceFontError("");
  const name = el.systemInterfaceFont.value.trim();
  pendingSystemFont = name;
  applyInterfaceFont(name ? { mode: "system", name } : defaultInterfaceFont);
  clearTimeout(systemFontTimer);
  systemFontTimer = setTimeout(savePendingSystemFont, 180);
};
el.systemInterfaceFont.onchange = savePendingSystemFont;

async function changeInterfaceFont(chooseFile) {
  interfaceFontBusy = true;
  updateInterfaceFontControls();
  showInterfaceFontError("");
  let staged;
  try {
    await savePendingSystemFont();
    if (chooseFile) {
      staged = await invoke("choose_interface_font");
      if (!staged) return;
      const face = await loadInterfaceFont(staged.path);
      const selection = await invoke("commit_interface_font", { token: staged.token });
      applyInterfaceFont(selection, face);
    } else {
      const selection = await invoke("reset_interface_font");
      applyInterfaceFont(selection);
    }
    el.systemInterfaceFont.value = "";
    showInterfaceFontError("");
  } catch (error) {
    if (staged) await invoke("discard_interface_font", { token: staged.token }).catch(console.warn);
    showInterfaceFontError(error.message || String(error));
  } finally {
    interfaceFontBusy = false;
    updateInterfaceFontControls();
  }
}

el.chooseInterfaceFont.onclick = () => changeInterfaceFont(true);
el.resetInterfaceFont.onclick = () => changeInterfaceFont(false);
invoke("get_interface_font").then(async (selection) => {
  const face = selection.mode === "file" ? await loadInterfaceFont(selection.path) : null;
  applyInterfaceFont(selection, face);
  if (selection.mode === "system") el.systemInterfaceFont.value = selection.name;
}).catch((error) => showInterfaceFontError(error.message || String(error))).finally(() => {
  interfaceFontReady = true;
  updateInterfaceFontControls();
});

let wallpaperOptions = { dim: 45, blur: 0, panelTransparency: 55, ...defaultWallpaperView };
let wallpaper = { path: null, dataUrl: null, video: false };
let wallpaperReady = false;
let wallpaperBusy = false;
let wallpaperSaveTimer;
let wallpaperSave = Promise.resolve();
const mobileWallpaperInput = document.getElementById("mobile-wallpaper-input");
const MOBILE_WALLPAPER_DB = "ym-mobile-wallpapers";
const MOBILE_WALLPAPER_STORE = "wallpapers";
const MOBILE_WALLPAPER_RECORD_KEY = "active";
const MOBILE_WALLPAPER_DATA_KEY = "ym.mobile.wallpaperData";
const MOBILE_WALLPAPER_OPTIONS_KEY = "ym.mobile.wallpaperOptions";
const MOBILE_WALLPAPER_LS_LIMIT = 2_500_000;
const MOBILE_WALLPAPER_CANVAS_LIMIT = 6_000_000;
const isMobileWallpaperMode = () => mobileApp || compactViewport.matches;
let lastWallpaperMobileMode = isMobileWallpaperMode();
let mobileWallpaperLoadId = 0;

function readMobileWallpaperOptions() {
  const defaults = { dim: 45, blur: 0, panelTransparency: 55, ...defaultWallpaperView };
  try {
    const raw = localStorage.getItem(MOBILE_WALLPAPER_OPTIONS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaults;
    const merged = { ...defaults };
    for (const { key, input } of wallpaperSliders) {
      const value = Number(parsed[key]);
      if (!Number.isFinite(value)) continue;
      const min = Number(input.min);
      const max = Number(input.max);
      merged[key] = Math.min(max, Math.max(min, value));
    }
    if (["auto", "cover", "contain"].includes(parsed.fitMode)) {
      merged.fitMode = parsed.fitMode;
    }
    return merged;
  } catch {
    return defaults;
  }
}

function saveMobileWallpaperOptions(options) {
  saveUiPreference(MOBILE_WALLPAPER_OPTIONS_KEY, JSON.stringify(options));
}

function withIdbTimeout(promise, ms = 600, fallback = null) {
  let timer;
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function openMobileWallpaperDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return withIdbTimeout(new Promise((resolve) => {
    try {
      const req = indexedDB.open(MOBILE_WALLPAPER_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(MOBILE_WALLPAPER_STORE)) {
          req.result.createObjectStore(MOBILE_WALLPAPER_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }), 500, null);
}

async function readMobileWallpaperRecord() {
  const db = await openMobileWallpaperDb();
  if (db) {
    const record = await withIdbTimeout(new Promise((resolve) => {
      try {
        const tx = db.transaction(MOBILE_WALLPAPER_STORE, "readonly");
        const req = tx.objectStore(MOBILE_WALLPAPER_STORE).get(MOBILE_WALLPAPER_RECORD_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    }), 500, null);
    if (record?.dataUrl) return record;
  }
  try {
    const dataUrl = localStorage.getItem(MOBILE_WALLPAPER_DATA_KEY);
    return dataUrl?.startsWith("data:") ? { dataUrl } : null;
  } catch {
    return null;
  }
}

async function writeMobileWallpaperRecord(record) {
  let savedLs = false;
  try {
    if (record.dataUrl.length <= MOBILE_WALLPAPER_LS_LIMIT) {
      localStorage.setItem(MOBILE_WALLPAPER_DATA_KEY, record.dataUrl);
      savedLs = true;
    } else {
      localStorage.removeItem(MOBILE_WALLPAPER_DATA_KEY);
    }
  } catch {
    savedLs = false;
  }
  let savedIdb = false;
  const db = await openMobileWallpaperDb();
  if (db) {
    savedIdb = await withIdbTimeout(new Promise((resolve) => {
      try {
        const tx = db.transaction(MOBILE_WALLPAPER_STORE, "readwrite");
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
        tx.objectStore(MOBILE_WALLPAPER_STORE).put(record, MOBILE_WALLPAPER_RECORD_KEY);
      } catch {
        resolve(false);
      }
    }), 700, false);
  }
  if (!savedIdb && !savedLs) {
    throw new Error("Не удалось сохранить обои в память устройства.");
  }
}

async function clearMobileWallpaperRecord() {
  try { localStorage.removeItem(MOBILE_WALLPAPER_DATA_KEY); } catch { /* Ignore */ }
  const db = await openMobileWallpaperDb();
  if (db) {
    await withIdbTimeout(new Promise((resolve) => {
      try {
        const tx = db.transaction(MOBILE_WALLPAPER_STORE, "readwrite");
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.objectStore(MOBILE_WALLPAPER_STORE).delete(MOBILE_WALLPAPER_RECORD_KEY);
      } catch {
        resolve(false);
      }
    }), 500, false);
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string" && reader.result.startsWith("data:")) {
        resolve(reader.result);
      } else {
        reject(new Error("Не удалось прочитать выбранное изображение."));
      }
    };
    reader.onerror = () => reject(new Error("Не удалось прочитать выбранное изображение."));
    reader.readAsDataURL(file);
  });
}

async function prepareMobileWallpaperDataUrl(file) {
  const raw = await readFileAsDataUrl(file);
  const animated = file.type === "image/gif" || file.type === "image/svg+xml";
  if (animated || raw.length <= MOBILE_WALLPAPER_CANVAS_LIMIT) return raw;
  return new Promise((resolve) => {
    const img = new Image();
    const releaseImageDecoder = () => {
      img.onload = null;
      img.onerror = null;
      revokeObjectUrl(img.getAttribute("src") || img.src);
      img.removeAttribute("src");
    };
    img.onload = () => {
      const canvas = document.createElement("canvas");
      try {
        const maxSide = 2160;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.9);
        resolve(compressed.startsWith("data:") ? compressed : raw);
      } catch {
        resolve(raw);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        releaseImageDecoder();
      }
    };
    img.onerror = () => {
      releaseImageDecoder();
      resolve(raw);
    };
    img.src = raw;
  });
}

function showWallpaperStatus(message) {
  el.wallpaperStatus.textContent = message;
  el.wallpaperStatus.hidden = !message;
}

function renderWallpaperOptions() {
  const { dim, blur, panelTransparency, fitMode, zoom, offsetX, offsetY } = wallpaperOptions;
  wallpaperFit.value = fitMode;
  document.body.style.setProperty("--wallpaper-zoom", zoom / 100);
  document.body.style.setProperty("--wallpaper-offset-x", offsetX + "%");
  document.body.style.setProperty("--wallpaper-offset-y", offsetY + "%");
  document.body.style.setProperty("--wallpaper-dim", dim / 100);
  document.body.style.setProperty("--wallpaper-blur-px", blur + "px");
  document.body.classList.toggle("wallpaper-blurred", blur > 0);
  document.body.classList.toggle("wallpaper-transformed", zoom !== 100 || offsetX !== 0 || offsetY !== 0);
  document.body.style.setProperty("--wallpaper-transparency", panelTransparency / 100);
  for (const { key, input, output, unit } of wallpaperSliders) {
    input.value = wallpaperOptions[key];
    output.value = wallpaperOptions[key] + unit;
  }
  refreshWallpaperFit();
}

function setWallpaperLayerVisible(visible) {
  el.wallpaperLayer.hidden = !visible;
  document.body.classList.toggle("has-custom-wallpaper", visible);
  waveVisual.setWallpaper(visible);
  syncWallpaperPlayback();
}

function syncWallpaperPlayback() {
  const video = el.wallpaperVideo;
  const play = wallpaper.video && isWindowEffectsActive() && !el.wallpaperLayer.hidden;
  video.autoplay = play;
  if (play) {
    if (video.paused) video.play().catch(() => {});
  } else {
    video.pause();
  }
}

function resolvedWallpaperFit() {
  if (wallpaperOptions.fitMode !== "auto") return wallpaperOptions.fitMode;
  const ratio = wallpaper.video
    ? el.wallpaperVideo.videoWidth / el.wallpaperVideo.videoHeight
    : el.wallpaperImage.naturalWidth / el.wallpaperImage.naturalHeight;
  const viewRatio = window.innerWidth / window.innerHeight;
  return Math.max(ratio / viewRatio, viewRatio / ratio) > 1.35 ? "contain" : "cover";
}

function refreshWallpaperFit() {
  document.body.style.setProperty("--wallpaper-fit", resolvedWallpaperFit());
  document.body.style.setProperty("--wallpaper-preview-ratio", window.innerWidth / Math.max(1, window.innerHeight));
  drawWallpaperPreview();
}

function drawWallpaperPreview() {
  const video = el.wallpaperVideo;
  if (!wallpaper.video || !video.videoWidth || video.readyState < 2) return;
  const preview = el.wallpaperPreviewVideo;
  const width = 320;
  const height = Math.max(1, Math.round(width * window.innerHeight / Math.max(1, window.innerWidth)));
  if (preview.width !== width) preview.width = width;
  if (preview.height !== height) preview.height = height;
  const { zoom, offsetX, offsetY } = wallpaperOptions;
  const fit = resolvedWallpaperFit() === "contain" ? Math.min : Math.max;
  const scale = fit(width / video.videoWidth, height / video.videoHeight) * zoom / 100;
  const drawWidth = video.videoWidth * scale;
  const drawHeight = video.videoHeight * scale;
  const x = (width - drawWidth) / 2 + width * offsetX / 100;
  const y = (height - drawHeight) / 2 + height * offsetY / 100;
  const context = preview.getContext("2d");
  context.clearRect(0, 0, width, height);
  context.save();
  context.beginPath();
  const frameWidth = width * zoom / 100;
  const frameHeight = height * zoom / 100;
  context.rect((width - frameWidth) / 2 + width * offsetX / 100,
    (height - frameHeight) / 2 + height * offsetY / 100, frameWidth, frameHeight);
  context.clip();
  context.drawImage(video, x, y, drawWidth, drawHeight);
  context.restore();
  preview.hidden = false;
}

let wallpaperRawImageUrl = null;
let wallpaperBakedUrl = null;
let wallpaperBakeToken = 0;

function clearBakedWallpaperUrl() {
  if (wallpaperBakedUrl) {
    revokeObjectUrl(wallpaperBakedUrl);
    wallpaperBakedUrl = null;
  }
}

function applyWallpaperImageSrc(src) {
  for (const image of [el.wallpaperImage, el.wallpaperPreviewImage]) {
    image.hidden = !src;
    setElementMediaSrc(image, src || null);
  }
}

function bakeWallpaperImage(sourceUrl, blurPx) {
  const token = ++wallpaperBakeToken;
  if (!sourceUrl) {
    clearBakedWallpaperUrl();
    applyWallpaperImageSrc(null);
    return;
  }
  const img = new Image();
  img.onload = () => {
    if (token !== wallpaperBakeToken) return;
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    if (!natW || !natH) {
      applyWallpaperImageSrc(sourceUrl);
      return;
    }
    const maxEdge = blurPx > 0 ? 960 : 1920;
    const largest = Math.max(natW, natH);
    const scale = largest > maxEdge ? maxEdge / largest : 1;
    // Skip re-encoding if already <= 1920px and no blur requested.
    if (scale === 1 && blurPx <= 0) {
      clearBakedWallpaperUrl();
      applyWallpaperImageSrc(sourceUrl);
      return;
    }
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      applyWallpaperImageSrc(sourceUrl);
      return;
    }
    if (blurPx > 0) {
      const scaledBlur = Math.max(0.5, blurPx * scale * 0.85);
      const pad = Math.ceil(scaledBlur * 2);
      ctx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
      ctx.drawImage(img, -pad, -pad, w + pad * 2, h + pad * 2);
      ctx.filter = "none";
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }
    canvas.toBlob((blob) => {
      if (token !== wallpaperBakeToken) return;
      if (!blob) {
        applyWallpaperImageSrc(sourceUrl);
        return;
      }
      const nextUrl = URL.createObjectURL(blob);
      clearBakedWallpaperUrl();
      wallpaperBakedUrl = nextUrl;
      applyWallpaperImageSrc(nextUrl);
    }, "image/jpeg", 0.88);
  };
  img.onerror = () => {
    if (token !== wallpaperBakeToken) return;
    applyWallpaperImageSrc(sourceUrl);
  };
  img.src = sourceUrl;
}

function showWallpaper(next) {
  wallpaper = next || { path: null, dataUrl: null, video: false };
  wallpaperBakeToken += 1;
  wallpaperRawImageUrl = null;
  clearBakedWallpaperUrl();
  const video = el.wallpaperVideo;
  setElementMediaSrc(video, null, { reloadMedia: true });
  video.hidden = true;
  el.wallpaperPreviewVideo.hidden = true;
  applyWallpaperImageSrc(null);
  const source = wallpaper.path ? convertFileSrc(wallpaper.path) : wallpaper.dataUrl;
  if (!source) {
    setWallpaperLayerVisible(false);
    return;
  }
  if (wallpaper.video && !wallpaper.dataUrl) {
    video.muted = true;
    video.hidden = false;
    setElementMediaSrc(video, source);
  } else {
    wallpaperRawImageUrl = source;
    bakeWallpaperImage(source, wallpaperOptions.blur || 0);
  }
  setWallpaperLayerVisible(true);
}

function wallpaperMediaError(event) {
  if ((!wallpaper.path && !wallpaper.dataUrl) || !event.currentTarget.getAttribute("src")) return;
  setWallpaperLayerVisible(false);
  showWallpaperStatus("Не удалось открыть обои. Проверьте формат или кодек файла.");
}

function renderWallpaperButtons() {
  const hasWallpaper = Boolean(wallpaper.path || wallpaper.dataUrl);
  el.chooseWallpaper.disabled = !wallpaperReady || wallpaperBusy;
  el.resetWallpaper.disabled = !wallpaperReady || wallpaperBusy || !hasWallpaper;
  wallpaperFit.disabled = !wallpaperReady;
  resetWallpaperView.disabled = !wallpaperReady;
  for (const { input } of wallpaperSliders) input.disabled = !wallpaperReady;
}

async function changeWallpaper(command) {
  wallpaperBusy = true;
  renderWallpaperButtons();
  showWallpaperStatus("");
  try {
    const next = await invoke(command);
    if (next) showWallpaper(next);
  } catch (error) {
    showWallpaperStatus(String(error));
  } finally {
    wallpaperBusy = false;
    renderWallpaperButtons();
  }
}

async function applyMobileWallpaperFile(file) {
  if (!file) return;
  const looksLikeImage = file.type.startsWith("image/")
    || /\.(avif|bmp|gif|heic|heif|jpe?g|png|svg|webp)$/i.test(file.name || "");
  if (!looksLikeImage) {
    showWallpaperStatus("Выберите файл изображения (PNG, JPG, WebP и т.д.).");
    return;
  }
  wallpaperBusy = true;
  renderWallpaperButtons();
  showWallpaperStatus("");
  try {
    const dataUrl = await prepareMobileWallpaperDataUrl(file);
    await writeMobileWallpaperRecord({ dataUrl, name: file.name || "wallpaper", type: file.type || "image/*" });
    showWallpaper({ path: null, dataUrl, video: false });
  } catch (error) {
    showWallpaperStatus(error?.message || String(error));
  } finally {
    wallpaperBusy = false;
    if (mobileWallpaperInput) mobileWallpaperInput.value = "";
    renderWallpaperButtons();
  }
}

async function resetMobileWallpaper() {
  wallpaperBusy = true;
  renderWallpaperButtons();
  showWallpaperStatus("");
  try {
    await clearMobileWallpaperRecord();
    showWallpaper({ path: null, dataUrl: null, video: false });
  } catch (error) {
    showWallpaperStatus(error?.message || String(error));
  } finally {
    wallpaperBusy = false;
    renderWallpaperButtons();
  }
}

async function initWallpaper() {
  const loadId = ++mobileWallpaperLoadId;
  const mobileMode = isMobileWallpaperMode();
  lastWallpaperMobileMode = mobileMode;
  wallpaperReady = false;
  renderWallpaperButtons();
  if (mobileMode) {
    wallpaperOptions = readMobileWallpaperOptions();
    renderWallpaperOptions();
    try {
      const record = await readMobileWallpaperRecord();
      if (loadId !== mobileWallpaperLoadId) return;
      showWallpaper({ path: null, dataUrl: record?.dataUrl || null, video: false });
      showWallpaperStatus("");
    } catch (error) {
      if (loadId !== mobileWallpaperLoadId) return;
      showWallpaper({ path: null, dataUrl: null, video: false });
      showWallpaperStatus(error?.message || String(error));
    } finally {
      if (loadId === mobileWallpaperLoadId) {
        wallpaperReady = true;
        renderWallpaperButtons();
      }
    }
    return;
  }
  try {
    const saved = await invoke("get_wallpaper");
    if (loadId !== mobileWallpaperLoadId) return;
    wallpaperOptions = { ...defaultWallpaperView, ...saved.options };
    renderWallpaperOptions();
    showWallpaper(saved);
  } catch (error) {
    if (loadId !== mobileWallpaperLoadId) return;
    showWallpaperStatus(String(error));
  } finally {
    if (loadId === mobileWallpaperLoadId) {
      wallpaperReady = true;
      renderWallpaperButtons();
    }
  }
}

function saveWallpaperOptions() {
  clearTimeout(wallpaperSaveTimer);
  const options = { ...wallpaperOptions };
  if (isMobileWallpaperMode()) {
    saveMobileWallpaperOptions(options);
    return;
  }
  wallpaperSave = wallpaperSave.then(() => invoke("set_wallpaper_options", { options }))
    .catch((error) => showWallpaperStatus(String(error)));
}

for (const { input, key } of wallpaperSliders) {
  input.oninput = () => {
    wallpaperOptions[key] = input.valueAsNumber;
    renderWallpaperOptions();
    clearTimeout(wallpaperSaveTimer);
    wallpaperSaveTimer = setTimeout(saveWallpaperOptions, 180);
  };
  input.onchange = () => {
    saveWallpaperOptions();
    if (key === "blur" && wallpaperRawImageUrl && !wallpaper.video) {
      bakeWallpaperImage(wallpaperRawImageUrl, wallpaperOptions.blur || 0);
    }
  };
}

el.chooseWallpaper.onclick = () => {
  if (isMobileWallpaperMode()) {
    if (!wallpaperReady || wallpaperBusy || !mobileWallpaperInput) return;
    mobileWallpaperInput.value = "";
    mobileWallpaperInput.click();
    return;
  }
  changeWallpaper("choose_wallpaper");
};
el.resetWallpaper.onclick = () => {
  if (isMobileWallpaperMode()) {
    resetMobileWallpaper();
    return;
  }
  changeWallpaper("reset_wallpaper");
};
if (mobileWallpaperInput) {
  mobileWallpaperInput.onchange = () => {
    const file = mobileWallpaperInput.files?.[0];
    if (file) applyMobileWallpaperFile(file);
  };
}
wallpaperFit.onchange = () => {
  wallpaperOptions.fitMode = wallpaperFit.value;
  renderWallpaperOptions();
  saveWallpaperOptions();
};
resetWallpaperView.onclick = () => {
  Object.assign(wallpaperOptions, defaultWallpaperView);
  renderWallpaperOptions();
  saveWallpaperOptions();
  if (wallpaperRawImageUrl && !wallpaper.video) {
    bakeWallpaperImage(wallpaperRawImageUrl, wallpaperOptions.blur || 0);
  }
};
el.wallpaperImage.addEventListener("load", refreshWallpaperFit);
el.wallpaperVideo.addEventListener("loadedmetadata", refreshWallpaperFit);
el.wallpaperVideo.addEventListener("loadeddata", refreshWallpaperFit);
window.addEventListener("resize", refreshWallpaperFit);
el.wallpaperVideo.addEventListener("error", wallpaperMediaError);
el.wallpaperImage.addEventListener("error", wallpaperMediaError);
const snowfallKey = "ym_snowfall_config";
const snowfallSliders = [...el.snowfallControls.querySelectorAll("input[type=range]")].map((input) => ({
  key: input.id.slice("snowfall-".length),
  input,
  output: input.parentElement.querySelector("output"),
}));
const snowfallConfig = loadSnowfallConfig();
const snowfallContext = el.snowfallCanvas.getContext("2d");
let snowfallSprite;
let snowfallFrame = null;
let snowfallTime = null;
let snowfallFrameIndex = 0;
let snowfallWidth = 0;
let snowfallHeight = 0;
const flakes = [];
const snowfallObserver = new ResizeObserver(resizeSnowfall);

function snowfallDensity() {
  if (isMobileViewport()) {
    return Math.min(25, Math.max(20, Math.round((snowfallConfig.density || 80) / 4)));
  }
  // Cut desktop flake count by ~35% for lower compositor/CPU cost without losing atmosphere.
  return Math.max(12, Math.round(snowfallConfig.density * 0.65));
}

function loadSnowfallConfig() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(snowfallKey));
  } catch {
    // Keep defaults if storage is unavailable or malformed.
  }
  const defaultEnabled = !isMobileViewport() && !reducedMotion.matches;
  const config = {
    enabled: typeof saved?.enabled === "boolean" ? saved.enabled
      : readUiPreference("ym_snowfall_enabled", ["true", "false"], String(defaultEnabled)) === "true",
  };
  for (const { key, input } of snowfallSliders) {
    if (Number.isFinite(saved?.[key])) input.value = saved[key];
    config[key] = input.valueAsNumber;
  }
  return config;
}

function renderSnowfallControls() {
  el.settingSnowfall.checked = snowfallConfig.enabled;
  el.snowfallControls.inert = !snowfallConfig.enabled;
  for (const { key, input, output } of snowfallSliders) {
    const value = snowfallConfig[key];
    input.value = value;
    output.value = key === "density" ? String(value) : value.toFixed(1) + "x";
    input.setAttribute("aria-valuetext", output.value);
  }
}

function resizeSnowfall() {
  if (el.snowfallCanvas.hidden) return;
  const canvas = el.snowfallCanvas;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  // Cap DPR to 1.0 on desktop (0.75 mobile) to keep 2D canvas fillrate cheap and crisp.
  const maxScale = isMobileViewport() ? 0.75 : 1.0;
  const scale = Math.min(window.devicePixelRatio || 1, maxScale);
  const pixelsWide = Math.max(1, Math.round(width * scale));
  const pixelsHigh = Math.max(1, Math.round(height * scale));
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide;
    canvas.height = pixelsHigh;
    snowfallContext.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  }
  if (snowfallWidth && snowfallHeight && (snowfallWidth !== width || snowfallHeight !== height)) {
    for (const flake of flakes) {
      flake.x *= width / snowfallWidth;
      flake.y *= height / snowfallHeight;
    }
  }
  snowfallWidth = width;
  snowfallHeight = height;
  if (isMobileViewport()) flakes.length = Math.min(flakes.length, snowfallDensity());
  if (!flakes.length) fillSnowfallPool(snowfallDensity(), 1);
}

function fillSnowfallPool(density, visibility) {
  while (flakes.length < density) {
    const depth = Math.random();
    flakes.push({
      x: Math.random() * snowfallWidth,
      y: Math.random() * snowfallHeight,
      radius: 1.2 + 2.4 * depth,
      opacity: 0.25 + 0.6 * Math.random(),
      visibility,
      speed: 13 + 28 * depth + Math.random() * 9,
      drift: -4 + 8 * Math.random(),
      phase: Math.random() * Math.PI * 2,
      sway: 0.5 + Math.random() * 0.9,
    });
  }
}

function drawSnowfall(now) {
  if (!snowfallConfig.enabled || !isWindowEffectsActive() || !windowFocused) {
    snowfallFrame = snowfallTime = null;
    snowfallFrameIndex = 0;
    return;
  }
  snowfallFrame = requestAnimationFrame(drawSnowfall);
  // Skip every 2nd rAF tick: exact, jitter-free 30 FPS on 60 Hz with 2x lower GPU fillrate.
  const tick = snowfallFrameIndex;
  snowfallFrameIndex = (snowfallFrameIndex + 1) & 1;
  if (tick === 1) return;
  const elapsed = snowfallTime === null ? 0.033 : Math.min((now - snowfallTime) / 1000, 0.06);
  snowfallTime = now;
  const { size, intensity } = snowfallConfig;
  const density = snowfallDensity();
  const motion = elapsed * intensity;
  const fade = elapsed / 0.25;
  fillSnowfallPool(density, 0);
  snowfallContext.clearRect(0, 0, snowfallWidth, snowfallHeight);
  for (let index = 0; index < flakes.length; index += 1) {
    const flake = flakes[index];
    flake.visibility = index < density ? Math.min(1, flake.visibility + fade) : Math.max(0, flake.visibility - fade);
    if (!flake.visibility) continue;

    const radius = flake.radius * size;
    flake.phase += flake.sway * elapsed;
    flake.x += (flake.drift + Math.sin(flake.phase) * 11) * motion;
    flake.y += flake.speed * motion;
    if (flake.y > snowfallHeight + radius) {
      flake.y = -radius;
      flake.x = Math.random() * snowfallWidth;
    }
    if (flake.x < -radius) flake.x = snowfallWidth + radius;
    else if (flake.x > snowfallWidth + radius) flake.x = -radius;
    snowfallContext.globalAlpha = flake.opacity * flake.visibility;
    snowfallContext.drawImage(snowfallSprite, flake.x - radius, flake.y - radius, 2 * radius, 2 * radius);
  }
  while (flakes.length > density && flakes.at(-1).visibility === 0) flakes.pop();
}

function syncSnowfall() {
  if (!snowfallContext) return;
  const mobilePaused = isMobileViewport() && (state.currentView !== "wave" || isMobileOverlayBlockingCanvas());
  const play = snowfallConfig.enabled && isWindowEffectsActive() && windowFocused && !mobilePaused;
  if (play && snowfallFrame === null) {
    if (!snowfallSprite) {
      snowfallSprite = document.createElement("canvas");
      snowfallSprite.width = snowfallSprite.height = 24;
      const context = snowfallSprite.getContext("2d");
      const glow = context.createRadialGradient(12, 12, 0, 12, 12, 12);
      glow.addColorStop(0, "#fff");
      glow.addColorStop(0.42, "rgba(246, 250, 255, 0.85)");
      glow.addColorStop(1, "rgba(223, 239, 255, 0)");
      context.fillStyle = glow;
      context.fillRect(0, 0, 24, 24);
    }
    el.snowfallCanvas.hidden = false;
    resizeSnowfall();
    snowfallObserver.observe(document.documentElement);
    snowfallFrame = requestAnimationFrame(drawSnowfall);
  } else if (!play && snowfallFrame !== null) {
    cancelAnimationFrame(snowfallFrame);
    snowfallObserver.disconnect();
    snowfallFrame = snowfallTime = null;
    snowfallFrameIndex = 0;
    snowfallContext.clearRect(0, 0, snowfallWidth, snowfallHeight);
    el.snowfallCanvas.hidden = true;
  }
}

function applySnowfallSettings() {
  renderSnowfallControls();
  saveUiPreference(snowfallKey, JSON.stringify(snowfallConfig));
  syncSnowfall();
}

renderSnowfallControls();
el.settingSnowfall.onchange = () => {
  snowfallConfig.enabled = el.settingSnowfall.checked;
  applySnowfallSettings();
};
for (const { key, input } of snowfallSliders) {
  input.oninput = () => {
    snowfallConfig[key] = input.valueAsNumber;
    applySnowfallSettings();
  };
}

function syncWindowEffects() {
  const visible = isWindowVisible();
  const wasVisible = lastWindowEffectsActive;
  lastWindowEffectsActive = visible;
  document.documentElement.classList.toggle("effects-paused", !visible);
  document.body?.classList.toggle("window-hidden", !visible);
  document.body?.classList.toggle("window-unfocused", !windowFocused);
  if (!visible) {
    stopChartAnimation();
    stopSeekSmoothLoop();
  }
  syncWallpaperPlayback();
  syncSnowfall();
  syncWaveAnimation();
  syncMobilePlayerShot();
  if (visible && wasVisible === false) {
    renderPosition(state.positionMs);
    syncActiveLyric(state.positionMs, true);
    scheduleNextCoverPreload();
  }
}

document.addEventListener("visibilitychange", syncWindowEffects);
window.addEventListener("focus", () => {
  windowFocused = true;
  document.body?.classList.remove("window-unfocused");
  syncSnowfall();
  syncWaveAnimation();
});
window.addEventListener("blur", () => {
  windowFocused = false;
  document.body?.classList.add("window-unfocused");
  syncSnowfall();
  syncWaveAnimation();
});
listen("ym://wallpaper-visible", ({ payload }) => {
  nativeWindowVisible = Boolean(payload);
  syncWindowEffects();
}).catch(console.warn);
listen("ym://window-active", ({ payload }) => {
  if (payload && !nativeWindowVisible) {
    nativeWindowVisible = true;
    syncWindowEffects();
  }
}).catch(console.warn);
syncWindowEffects();
initWallpaper();
applyLiquidGlass();

const cacheSizeFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1, useGrouping: false });
let audioCacheStatus = null;
let audioCacheBusy = false;

function renderAudioCacheSettings() {
  if (state.webFreeMode) {
    el.settingAudioCacheLimit.value = "0";
    el.settingAudioCacheLimit.disabled = true;
    el.btnClearAudioCache.disabled = true;
    el.audioCacheUsage.textContent = "Дисковый кэш отключён в веб-режиме";
    return;
  }
  if (!audioCacheStatus) return;
  const { usedBytes, limitMb } = audioCacheStatus;
  if (!audioCacheBusy) el.settingAudioCacheLimit.value = String(limitMb);
  el.settingAudioCacheLimit.disabled = audioCacheBusy;
  el.btnClearAudioCache.disabled = audioCacheBusy || usedBytes === 0;
  const size = usedBytes && usedBytes < 0.1 * 1024 ** 2 ? "< 0,1" : cacheSizeFormat.format(usedBytes / 1024 ** 2);
  el.audioCacheUsage.textContent = `Занято: ${size} МБ из ${limitMb} МБ`;
}

async function updateAudioCache(command, args) {
  audioCacheBusy = true;
  renderAudioCacheSettings();
  try {
    await invoke(command, args);
  } catch (error) {
    showError(error);
  } finally {
    audioCacheBusy = false;
    renderAudioCacheSettings();
  }
}

el.settingAudioCacheLimit.onchange = () => updateAudioCache("set_audio_cache_limit", {
  limitMb: Number(el.settingAudioCacheLimit.value),
});
el.btnClearAudioCache.onclick = () => updateAudioCache("clear_audio_cache");
if (androidApp) {
  document.getElementById("legacy-ui-scale-row").hidden = false;
  el.settingUiScale.oninput = () => {
    uiScale = el.settingUiScale.valueAsNumber;
    renderInterfacePreferences();
  };
  el.settingUiScale.onchange = () => requestUiScale(uiScale);
  if (uiScale !== 100) requestUiScale(uiScale);
} else {
  el.desktopUiScale.oninput = () => {
    el.desktopUiScaleNumber.value = el.desktopUiScale.value;
    el.desktopUiScale.setAttribute("aria-valuetext", el.desktopUiScale.value + "%");
  };
  el.desktopUiScale.onchange = () => setDesktopUiScale(el.desktopUiScale.valueAsNumber);
  el.desktopUiScaleNumber.oninput = () => {
    if (!el.desktopUiScaleNumber.value || !el.desktopUiScaleNumber.validity.valid) return;
    el.desktopUiScale.value = el.desktopUiScaleNumber.valueAsNumber;
    el.desktopUiScale.setAttribute("aria-valuetext", el.desktopUiScale.value + "%");
  };
  const commitUiScaleNumber = () => setDesktopUiScale(el.desktopUiScaleNumber.valueAsNumber);
  el.desktopUiScaleNumber.onchange = commitUiScaleNumber;
  el.desktopUiScaleNumber.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitUiScaleNumber();
    }
  };
  el.desktopUiScaleReset.onclick = () => setDesktopUiScale(100);
  let lastEscScaleResetAt = 0;
  window.addEventListener("keydown", (event) => {
    const isZeroShortcut = (event.ctrlKey || event.metaKey)
      && !event.altKey
      && !event.shiftKey
      && (event.code === "Digit0" || event.code === "Numpad0" || event.key === "0");
    if (isZeroShortcut) {
      if (event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      lastEscScaleResetAt = 0;
      setDesktopUiScale(100);
      return;
    }
    if (
      event.key === "Escape"
      && !event.repeat
      && !event.ctrlKey
      && !event.altKey
      && !event.metaKey
      && !event.shiftKey
      && !compactViewport.matches
      && uiScale < 100
    ) {
      const now = performance.now();
      if (lastEscScaleResetAt && now - lastEscScaleResetAt <= 450) {
        lastEscScaleResetAt = 0;
        event.preventDefault();
        event.stopPropagation();
        setDesktopUiScale(100);
        showToast("Масштаб интерфейса сброшен до 100%", true);
        return;
      }
      lastEscScaleResetAt = now;
      return;
    }
    if (event.key !== "Escape") {
      lastEscScaleResetAt = 0;
    }
  }, true);
  setDesktopUiScale(uiScale);
}
syncWavePositionButtons();
applyTheme();
syncWaveAnimation();

async function loadAppLogs(openModal = true) {
  if (openModal && !el.logsModal.open) {
    el.logsContent.textContent = "Загрузка…";
    el.logsModal.showModal();
    syncWaveAnimation();
  }
  try {
    const snap = await invoke("read_app_logs");
    el.logsPath.textContent = snap.path;
    el.logsContent.textContent = snap.content || "Журнал пока пуст.";
    el.logsContent.scrollTop = el.logsContent.scrollHeight;
  } catch (err) {
    el.logsContent.textContent = String(err);
  }
}

el.btnOpenLogs.onclick = () => loadAppLogs();
el.btnRefreshLogs.onclick = () => loadAppLogs(false);
el.btnClearLogs.onclick = async () => {
  try {
    await invoke("clear_app_logs");
    await loadAppLogs(false);
    showToast("Журнал очищен", true);
  } catch (err) {
    showError(String(err));
  }
};
el.btnCloseLogs.onclick = () => el.logsModal.close();

let discordIdDirty = false;
let discordIdSaving = false;
el.settingDiscordId.oninput = () => {
  discordIdDirty = true;
  el.discordIdFeedback.textContent = "";
};
async function saveDiscordId(clientId) {
  if (discordIdSaving) return;
  discordIdSaving = true;
  const controls = Array.from(el.discordIdForm.elements).filter((element) => element.matches("input, button"));
  controls.forEach((element) => { element.disabled = true; });
  el.discordIdFeedback.textContent = "";
  try {
    await invoke("set_discord_client_id", { clientId });
    el.settingDiscordId.value = clientId;
    discordIdDirty = false;
    el.discordIdFeedback.textContent = "Client ID сохранён";
  } catch (error) {
    el.discordIdFeedback.textContent = String(error);
  } finally {
    discordIdSaving = false;
    controls.forEach((element) => { element.disabled = false; });
  }
}
el.discordIdForm.onsubmit = (event) => {
  event.preventDefault();
  saveDiscordId(el.settingDiscordId.value.trim());
};
el.btnResetDiscordId.onclick = () => saveDiscordId(DEFAULT_DISCORD_ID);

function setRightDrawer(mode) {
  state.rightDrawer = mode;
  const lyricsOpen = mode === "lyrics";
  const queueOpen = mode === "queue";
  el.lyricsPanel.classList.toggle("hidden", !lyricsOpen);
  el.playQueuePanel.classList.toggle("hidden", !queueOpen);
  el.btnLyrics.setAttribute("aria-expanded", String(lyricsOpen));
  el.btnPlayQueue.setAttribute("aria-expanded", String(queueOpen));
  el.desktopPlayerLyrics.setAttribute("aria-expanded", String(lyricsOpen));
  el.desktopPlayerQueue.setAttribute("aria-expanded", String(queueOpen));
  setPlayerMoreOpen(false);
  if (lyricsOpen) loadCurrentLyrics();
  if (queueOpen) renderPlayQueue(true);
}

let queueFilterCache = { tracksRef: null, query: "", indices: null };
let queueFilterInFlight = null;
let queueFilterSeq = 0;

function renderPlayQueue(scrollToCurrent = false) {
  const scrollTop = el.playQueueBody.scrollTop;
  queueDrag = null;
  const revision = state.queueRevision;
  const filterQuery = (el.queueFilterInput?.value || "").trim();
  const totalCount = state.queueTracks.length;
  const yandexQueueCount = state.queueTracks.filter((t) => t?.id && !String(t.id).startsWith("local:")).length;
  if (el.btnSaveQueuePlaylist) el.btnSaveQueuePlaylist.disabled = state.uid === null || yandexQueueCount === 0;
  if (el.btnExportQueue) el.btnExportQueue.disabled = totalCount === 0;
  el.btnClearPlayQueue.disabled = totalCount <= Number(state.currentIndex !== null) && !state.waveActive;

  let displayEntries;
  if (filterQuery && totalCount) {
    if (queueFilterCache.tracksRef === state.queueTracks && queueFilterCache.query === filterQuery
        && Array.isArray(queueFilterCache.indices)) {
      displayEntries = queueFilterCache.indices
        .filter((i) => Number.isInteger(i) && i >= 0 && i < totalCount)
        .map((origIdx) => ({ track: state.queueTracks[origIdx], origIdx }));
    } else {
      displayEntries = state.queueTracks.map((track, origIdx) => ({ track, origIdx }));
      if (!queueFilterInFlight || queueFilterInFlight.tracksRef !== state.queueTracks
          || queueFilterInFlight.query !== filterQuery) {
        queueFilterInFlight = { tracksRef: state.queueTracks, query: filterQuery };
        const tracksSnapshot = state.queueTracks;
        const seq = ++queueFilterSeq;
        invoke("filter_track_list", { tracks: tracksSnapshot, query: filterQuery })
          .then((indices) => {
            if (seq !== queueFilterSeq || state.queueTracks !== tracksSnapshot) return;
            queueFilterCache = { tracksRef: tracksSnapshot, query: filterQuery, indices: Array.isArray(indices) ? indices : [] };
            if (state.rightDrawer === "queue") renderPlayQueue(false);
          })
          .catch(() => {})
          .finally(() => {
            if (queueFilterInFlight?.tracksRef === tracksSnapshot && queueFilterInFlight?.query === filterQuery) {
              queueFilterInFlight = null;
            }
          });
      }
    }
    el.playQueueCount.textContent = `Показано ${displayEntries.length} из ${formatPluralNoun(totalCount, "трек", "трека", "треков")}`;
  } else {
    displayEntries = state.queueTracks.map((track, origIdx) => ({ track, origIdx }));
    el.playQueueCount.textContent = formatPluralNoun(totalCount, "трек", "трека", "треков");
  }

  if (!displayEntries.length) {
    destroyVirtualTrackList(el.playQueueBody);
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.style.padding = "12px 4px";
    empty.textContent = totalCount ? "Ничего не найдено в очереди" : "Очередь пуста";
    el.playQueueBody.replaceChildren(empty);
    return;
  }

  const canDragQueue = !filterQuery && state.queueTracks.length > 1;
  const createQueueRow = ({ track, origIdx }) => {
    const row = renderTrackRow(track, origIdx, () => {
      invoke("play_at", { index: origIdx }).catch(showError);
    }, {
      queueMode: true, active: origIdx === state.currentIndex,
      remove: () => editQueue({ type: "remove", index: origIdx }, revision),
    });
    row.draggable = canDragQueue;
    row.ondragstart = (event) => {
      if (!canDragQueue || event.target !== row || revision !== state.queueRevision) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(origIdx));
      queueDrag = { from: origIdx, revision, target: null };
      row.classList.add("is-dragging");
    };
    row.ondragend = () => {
      row.classList.remove("is-dragging");
      queueDrag?.target?.classList.remove("drop-before", "drop-after");
      queueDrag = null;
      requestAnimationFrame(() => syncVirtualTrackListsIn(el.playQueueBody));
    };
    const isAfter = (event) => {
      const { top, height } = row.getBoundingClientRect();
      return event.clientY > top + height / 2;
    };
    row.ondragover = (event) => {
      if (!canDragQueue || queueDrag?.revision !== revision) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      queueDrag.target?.classList.remove("drop-before", "drop-after");
      queueDrag.target = row;
      row.classList.add(isAfter(event) ? "drop-after" : "drop-before");
    };
    row.ondragleave = (event) => {
      if (!row.contains(event.relatedTarget)) row.classList.remove("drop-before", "drop-after");
    };
    row.ondrop = (event) => {
      if (!canDragQueue || queueDrag?.revision !== revision) return;
      event.preventDefault();
      const { from } = queueDrag;
      const boundary = origIdx + Number(isAfter(event));
      const to = boundary - Number(from < boundary);
      if (to !== from) editQueue({ type: "move", from, to }, revision);
    };
    return row;
  };
  const currentEntryIdx = !filterQuery && state.currentIndex !== null
    ? Math.min(state.currentIndex, displayEntries.length - 1)
    : null;
  const targetIndex = scrollToCurrent ? currentEntryIdx : null;
  mountVirtualTrackList({
    listEl: el.playQueueBody,
    scrollEl: el.playQueueBody,
    items: displayEntries,
    defaultStride: 58,
    scrollToIndex: targetIndex,
    isLocked: () => queueDrag !== null,
    renderItem: createQueueRow,
  });
  if (targetIndex === null) {
    el.playQueueBody.scrollTop = scrollTop;
    syncVirtualTrackListsIn(el.playQueueBody);
  }
}

let queueDrag = null;

function editQueue(edit, revision = state.queueRevision) {
  invoke("edit_queue", { revision, edit }).catch(showError);
}

if (el.queueFilterInput) {
  el.queueFilterInput.oninput = () => {
    if (state.rightDrawer === "queue") renderPlayQueue(false);
  };
}
if (el.btnExportQueue) {
  el.btnExportQueue.onclick = () => runExportTracks("Очередь", state.queueTracks);
}
el.btnClearPlayQueue.onclick = () => editQueue({ type: "clear" });
if (el.btnSaveQueuePlaylist) {
  el.btnSaveQueuePlaylist.onclick = () => {
    const yandexTracks = state.queueTracks.filter((t) => t?.id && !String(t.id).startsWith("local:"));
    if (yandexTracks.length) openPlaylistDialog(null, yandexTracks);
  };
}

el.btnLyrics.onclick = () => {
  if (compactViewport.matches) {
    setRightDrawer("none");
    openLyricsOverlay();
  } else {
    setRightDrawer(state.rightDrawer === "lyrics" ? "none" : "lyrics");
  }
};
function syncCompactLayout() {
  document.querySelector(".desktop-ui-scale-settings").hidden = mobileApp;
  el.searchInput.placeholder = compactViewport.matches
    ? "Поиск в музыке" : "Поиск треков, артистов, альбомов";
  placePlayerDock();
  positionProfilePopover();
}

compactViewport.addEventListener("change", () => {
  closeWaveSettings(true);
  if (!compactViewport.matches) closeMobilePlayer(true);
  if (isMobileWallpaperMode() !== lastWallpaperMobileMode) initWallpaper();
  syncCompactLayout();
  syncSnowfall();
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  renderWaveView();
  renderMediaIsland(state.currentTrack, state.playbackPhase);
  renderPosition(state.positionMs);
});
syncCompactLayout();

function syncMiniPlayerClearance() {
  const dock = el.playerDock;
  const mainArea = el.mainContent?.parentElement;
  if (!dock || !mainArea) return;
  if (!mobileApp && !compactViewport.matches) {
    mainArea.style.removeProperty("--mini-player-clearance");
    return;
  }
  const dockRect = layoutRect(dock);
  const areaRect = layoutRect(mainArea);
  const occupied = dockRect.height > 0 && areaRect.height > 0
    ? Math.max(dockRect.height, areaRect.bottom - dockRect.top)
    : dockRect.height;
  const clearance = occupied > 0 ? Math.ceil(occupied) + 24 : 0;
  mainArea.style.setProperty("--mini-player-clearance", clearance + "px");
}

const { playerDock } = el;
const miniPlayerResizeObserver = new ResizeObserver(() => {
  syncInlineVolumeState();
  syncMiniPlayerClearance();
  if (mobileApp && compactViewport.matches) renderMediaIsland(state.currentTrack, state.playbackPhase);
});
miniPlayerResizeObserver.observe(playerDock);
if (playerDock.closest(".main-area")) {
  miniPlayerResizeObserver.observe(playerDock.closest(".main-area"));
}
syncMiniPlayerClearance();

el.btnCloseLyrics.onclick = () => setRightDrawer("none");
el.btnPlayQueue.onclick = () => setRightDrawer(state.rightDrawer === "queue" ? "none" : "queue");
el.desktopPlayerLyrics.onclick = () => el.btnLyrics.click();
el.desktopPlayerQueue.onclick = () => el.btnPlayQueue.click();
el.btnClosePlayQueue.onclick = () => setRightDrawer("none");
el.btnExpandLyrics.onclick = openLyricsOverlay;
el.npOpenLyrics.onclick = () => {
  if (!state.currentTrack) return;
  if (Date.now() < suppressCapsuleClickUntil) return;
  if (compactViewport.matches) openMobilePlayer();
  else openLyricsOverlay();
};
el.btnMinimizeLyrics.onclick = closeLyricsOverlay;
el.lyricsOverlay.oncancel = (event) => {
  event.preventDefault();
  if (el.contextMenu.parentElement === el.lyricsOverlay) {
    hideContextMenu();
    el.lyricsMore.focus();
  } else {
    closeLyricsOverlay();
  }
};
el.lyricsOverlay.onanimationend = el.lyricsOverlay.onanimationcancel = (event) => {
  if (event.target === el.lyricsOverlay && event.animationName === "lyrics-overlay-out") finishLyricsOverlay();
};
el.lyricsCover.onerror = () => el.lyricsCover.classList.add("hidden");
el.npCover.onerror = () => {
  el.npCover.classList.add("hidden");
  el.npCoverFallback.classList.remove("hidden");
};
el.lyricsPrev.onclick = () => el.btnPrev.click();
el.lyricsPlay.onclick = () => el.btnPlay.click();
el.lyricsNext.onclick = () => el.btnNext.click();
el.lyricsLike.onclick = () => el.btnNpLike.click();
el.lyricsDislike.onclick = dislikeCurrentTrack;
el.lyricsMore.onclick = (event) => {
  event.stopPropagation();
  if (el.contextMenu.parentElement === el.lyricsOverlay) {
    hideContextMenu();
    return;
  }
  if (!state.currentTrack) return;
  const anchor = el.lyricsMore.getBoundingClientRect();
  showTrackMenu(state.currentTrack, anchor.right - 220, anchor.bottom + 8, true);
};

function openArtistPage(artist) {
  if (!artist?.id) return;
  openScreen({ kind: "artist", artist });
}



el.btnHeroPlay.onclick = () => {
  const tracks = state.currentScreen?.kind === "liked" ? getDisplayedLikedTracks() : state.browseTracks;
  if (tracks.length) {
    invoke("play_tracks", { tracks, startIndex: 0 }).catch(showError);
  }
};
if (el.btnHeroLike) {
  el.btnHeroLike.onclick = () => {
    if (state.currentScreen?.kind !== "artist") return;
    toggleArtistLiked(state.currentScreen.artist);
  };
}
if (el.btnHeroMore) {
  el.btnHeroMore.onclick = (event) => {
    event.stopPropagation();
    if (!activeHeroMenuTarget) return;
    if (playlistMenuTrigger === el.btnHeroMore && !el.playlistMenu.classList.contains("hidden")) {
      closePlaylistMenu(false);
      return;
    }
    const rect = el.btnHeroMore.getBoundingClientRect();
    openPlaylistMenu(activeHeroMenuTarget, rect.left, rect.bottom + 6, el.btnHeroMore, true);
  };
}

el.btnLikedBack.onclick = () => openScreen({ kind: "collection" });
el.btnCollectionSectionBack.onclick = () => openScreen({ kind: "collection" });
el.btnRefreshCollection.onclick = () => {
  requestLikes();
  refreshPlaylistList();
  requestCollectionMedia(true);
};
el.btnCollectionOpenLiked.onclick = () => openScreen({ kind: "liked" });
el.btnCollectionPlayLiked.onclick = () => {
  if (state.likedTracks.length) {
    invoke("play_tracks", { tracks: state.likedTracks, startIndex: 0 }).catch(showError);
  } else {
    requestCatalog("load_liked", { autoplay: true }, "autoplayRequestId");
  }
};
el.btnCollectionArtistsMore.onclick = () => {
  openScreen({ kind: "collection", section: state.collectionSection === "artists" ? null : "artists" });
};
el.btnCollectionPlaylistsMore.onclick = () => {
  openScreen({ kind: "collection", section: state.collectionSection === "playlists" ? null : "playlists" });
};
el.btnCollectionAlbumsMore.onclick = () => {
  openScreen({ kind: "collection", section: state.collectionSection === "albums" ? null : "albums" });
};
if (el.btnCollectionOpenRecent) {
  el.btnCollectionOpenRecent.onclick = () => openScreen({ kind: "recent" });
}
if (el.btnCollectionPlayRecent) {
  el.btnCollectionPlayRecent.onclick = () => {
    if (state.recentTracks.length) {
      invoke("play_tracks", { tracks: state.recentTracks, startIndex: 0 }).catch(showError);
    }
  };
}
if (el.btnCollectionClearRecent) {
  el.btnCollectionClearRecent.onclick = () => clearRecentTracks();
}
if (el.btnCollectionPinRecent) {
  el.btnCollectionPinRecent.onclick = () => toggleSidebarPin(pinForRecent());
}
if (el.btnClearRecent) {
  el.btnClearRecent.onclick = () => clearRecentTracks();
}

document.querySelectorAll("[data-playlist-tab]").forEach((btn) => {
  btn.onclick = () => {
    const tab = btn.dataset.playlistTab;
    if (state.collectionPlaylistTab === tab) return;
    state.collectionPlaylistTab = tab;
    renderCollectionPlaylists();
  };
});

document.querySelectorAll("[data-album-tab]").forEach((btn) => {
  btn.onclick = () => {
    const tab = btn.dataset.albumTab;
    if (state.collectionAlbumTab === tab) return;
    state.collectionAlbumTab = tab;
    renderCollectionAlbums();
  };
});

el.likedFilterInput.oninput = () => {
  state.likedFilterQuery = el.likedFilterInput.value;
  clearTrackSelection();
  if (state.currentScreen?.kind === "liked") {
    scheduleLikedQueryFromRust(false);
    if (!state.likedFilterQuery.trim()) renderTracks();
  }
};
el.likedSortSelect.onchange = () => {
  state.likedSortMode = el.likedSortSelect.value;
  clearTrackSelection();
  if (state.currentScreen?.kind === "liked") {
    scheduleLikedQueryFromRust(true);
    if (state.likedFilterMode === "all" && state.likedSortMode === "recent" && !state.likedFilterQuery.trim()) {
      renderTracks();
    }
  }
};
document.querySelectorAll("[data-liked-filter]").forEach((btn) => {
  btn.onclick = () => {
    const mode = btn.dataset.likedFilter || "all";
    if (state.likedFilterMode === mode) return;
    state.likedFilterMode = mode;
    clearTrackSelection();
    syncLikedFilterUi();
    if (state.currentScreen?.kind === "liked") {
      scheduleLikedQueryFromRust(true);
      if (state.likedFilterMode === "all" && state.likedSortMode === "recent" && !state.likedFilterQuery.trim()) {
        renderTracks();
      }
    }
  };
});

el.wavePlayBtn.onclick = () => {
  waveVisual.resumeAudioContext();
  if (compactViewport.matches && state.waveActive && ["playing", "paused"].includes(state.playbackPhase)) {
    el.btnPlay.click();
    return;
  }
  if (state.waveActive) {
    invoke("toggle_pause").catch(showError);
  } else if (!state.waveStarting) {
    state.waveStarting = true;
    renderWaveView();
    invoke("start_wave").catch((err) => {
      state.waveStarting = false;
      renderWaveView();
      showError(err);
    });
  }
};

function canDislikeCurrentTrack() {
  return Boolean(state.currentTrack) && ["playing", "paused"].includes(state.playbackPhase);
}

function dislikeCurrentTrack() {
  if (canDislikeCurrentTrack()) {
    invoke("dislike_track", { trackId: String(state.currentTrack.id) }).catch(showError);
  }
}

el.waveDislikeBtn.onclick = dislikeCurrentTrack;
const waveSettingsObserver = new ResizeObserver((entries) => {
  if (compactViewport.matches || !el.wavePills.matches(":popover-open")) return;
  const layoutChanged = entries.some(({ target }) => target !== el.wavePills && target !== el.waveSettingsButton);
  if ((layoutChanged || waveManualPosition) && el.wavePills.classList.contains("is-expanded")) positionWaveSettings();
  else updateWaveSettingsOrigin();
});
el.waveSettingsHeader.addEventListener("pointerdown", (event) => {
  if (compactViewport.matches) return;
  if (event.button !== 0 || !event.isPrimary || event.target.closest("button")) return;
  if (!el.wavePills.classList.contains("is-expanded")) return;
  el.waveSettingsHeader.setPointerCapture(event.pointerId);
  const rect = el.wavePills.getBoundingClientRect();
  waveDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
    offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, moved: false };
  event.preventDefault();
});

window.addEventListener("pointermove", (event) => {
  if (waveDrag?.pointerId !== event.pointerId) return;
  if (!waveDrag.moved && Math.hypot(event.clientX - waveDrag.startX, event.clientY - waveDrag.startY) < 4) return;
  const workspace = layoutRect(el.mainContent);
  const scale = layoutScale();
  waveManualPosition = { x: (event.clientX - waveDrag.offsetX) / scale - workspace.left,
    y: (event.clientY - waveDrag.offsetY) / scale - workspace.top };
  waveManualPosition = positionWaveSettings();
  if (!waveDrag.moved) {
    waveDrag.moved = true;
    el.wavePills.classList.add("is-dragging");
    syncWavePositionButtons();
  }
});

function finishWaveDrag(event) {
  if (waveDrag?.pointerId !== event.pointerId) return;
  if (waveDrag.moved) saveUiPreference(waveManualPositionKey, JSON.stringify(waveManualPosition));
  waveDrag = null;
  el.wavePills.classList.remove("is-dragging");
}

window.addEventListener("pointerup", finishWaveDrag, true);
window.addEventListener("pointercancel", finishWaveDrag, true);
el.waveSettingsHeader.addEventListener("lostpointercapture", finishWaveDrag);

el.wavePills.addEventListener("beforetoggle", (event) => {
  const opening = event.newState === "open";
  el.waveSettingsButton?.setAttribute("aria-expanded", String(opening));
  document.getElementById("btn-wave-dock-tune")?.setAttribute("aria-expanded", String(opening));
  if (opening) {
    closeProfilePopover(false);
    if (isMobileViewport()) {
      return;
    }
    renderWaveSettings();
    positionWaveSettings();
    for (const element of [el.mainContent, el.searchInput, el.seekWrap, el.waveSettingsButton, el.wavePills]) {
      if (element) waveSettingsObserver.observe(element);
    }
  } else {
    clearTimeout(waveSettingsCloseTimer);
    if (waveSettingsOpenRaf !== null) {
      cancelAnimationFrame(waveSettingsOpenRaf);
      waveSettingsOpenRaf = null;
    }
    el.wavePills.classList.remove("is-expanded", "is-closing", "is-sliding");
    el.waveView?.classList.remove("wave-settings-open", "wave-hero-hidden");
    el.waveView?.style.removeProperty("--wave-hero-shift");
    el.wavePills.inert = true;
    waveSettingsObserver.disconnect();
  }
});

el.wavePills.addEventListener("toggle", () => {
  const open = el.wavePills.matches(":popover-open");
  if (!open) {
    el.wavePills.classList.remove("is-expanded");
    el.waveView?.classList.remove("wave-settings-open", "wave-hero-hidden");
    el.waveView?.style.removeProperty("--wave-hero-shift");
    el.waveSettingsButton.setAttribute("aria-expanded", "false");
    document.getElementById("btn-wave-dock-tune")?.setAttribute("aria-expanded", "false");
  }
  if (compactViewport.matches) syncWaveAnimation();
});

let waveDockTuneWasOpen = false;
let waveSettingsBtnWasOpen = false;
document.addEventListener("pointerdown", (event) => {
  const tuneBtn = document.getElementById("btn-wave-dock-tune");
  waveDockTuneWasOpen = Boolean(
    tuneBtn?.contains(event.target)
    && el.wavePills.matches(":popover-open")
    && el.wavePills.classList.contains("is-expanded")
  );
  waveSettingsBtnWasOpen = Boolean(
    el.waveSettingsButton?.contains(event.target)
    && el.wavePills.matches(":popover-open")
    && el.wavePills.classList.contains("is-expanded")
  );
}, true);

el.waveSettingsButton.onclick = (event) => {
  event.preventDefault();
  const isOpen = el.wavePills.matches(":popover-open") && el.wavePills.classList.contains("is-expanded");
  if (waveSettingsBtnWasOpen || isOpen) closeWaveSettings();
  else openWaveSettings();
  waveSettingsBtnWasOpen = false;
};

el.wavePills.addEventListener("transitionend", (event) => {
  if (event.target === el.wavePills && event.propertyName === "transform") finishWaveSettingsClose();
});

el.wavePills.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.classList.contains("wave-settings-close")) {
    event.preventDefault();
    closeWaveSettings();
    focusWaveToggleButton();
    return;
  }
  const { filter, value, waveGenre, waveStyle: nextWaveStyle } = button.dataset;
  if (nextWaveStyle) {
    setWaveStyle(nextWaveStyle);
    return;
  }
  if (waveGenre) {
    const filters = state.pendingWaveSettings?.filters ?? state.waveFilters;
    if (activeWaveGenreTag() === waveGenre) {
      applyWaveFilters({ ...filters }, BASE_WAVE_STATION);
    } else {
      const label = button.textContent.trim();
      applyWaveFilters({ ...filters }, buildGenreWaveStation(waveGenre, label));
    }
    return;
  }
  if (filter) {
    const filters = state.pendingWaveSettings?.filters ?? state.waveFilters;
    applyWaveFilters({ ...filters, [filter]: filters[filter] === value ? DEFAULT_WAVE_FILTERS[filter] : value });
    return;
  }
  renderWaveSettings();
});

el.wavePinButton.onclick = () => toggleSidebarPin(currentWavePin());

el.waveSettingsReset.onclick = () => {
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, activeWaveGenreTag() ? BASE_WAVE_STATION : null);
};

// Dock Wave Tune button toggles the exact same popover anchored above the floating player.
const waveDockTuneBtn = document.getElementById("btn-wave-dock-tune");
if (waveDockTuneBtn) {
  waveDockTuneBtn.addEventListener("click", () => {
    const isOpen = el.wavePills.matches(":popover-open") && el.wavePills.classList.contains("is-expanded");
    if (waveDockTuneWasOpen || isOpen) {
      closeWaveSettings();
    } else {
      openWaveSettings();
    }
    waveDockTuneWasOpen = false;
  });
}

// Switch between "Волна" and "Визуал" tabs inside the My Wave settings popover.
el.wavePills?.querySelectorAll("[data-wave-tab-btn]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextTab = btn.dataset.waveTabBtn === "visual" ? "visual" : "wave";
    el.wavePills.dataset.waveTab = nextTab;
    el.wavePills.querySelectorAll("[data-wave-tab-btn]").forEach((tab) => {
      tab.setAttribute("aria-selected", String(tab.dataset.waveTabBtn === nextTab));
    });
    if (el.wavePills.classList.contains("is-expanded")) syncWaveHeroClearance();
  });
});

function applyWaveFilters(filters, station = null) {
  const requestId = ++state.nextRequestId;
  const item = station === BASE_WAVE_STATION ? BASE_WAVE_STATION : (station || displayedWavePin());
  const applied = filters ?? { ...DEFAULT_WAVE_FILTERS };
  state.pendingWaveSettings = { filters: applied, requestId, item: item === BASE_WAVE_STATION ? null : item };
  refreshWavePalette();
  renderWaveSettings();
  waveSettingsCommand = waveSettingsCommand.then(() => {
    if (state.pendingWaveSettings?.requestId === requestId) {
      return item ? invoke("start_pinned_wave", { station: { seeds: item.seeds, filters: applied }, requestId })
        : invoke("set_wave_settings", { filters: applied, requestId });
    }
  }).catch((error) => {
    if (state.pendingWaveSettings?.requestId !== requestId) return;
    state.pendingWaveSettings = null;
    state.waveStarting = false;
    renderWaveView();
    showError(error);
  });
}

el.waveSettingsClear.onclick = () => {
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, activeWaveGenreTag() ? BASE_WAVE_STATION : null);
  focusWaveToggleButton();
};

el.btnOauthWindow.onclick = () => invoke("open_oauth_window").catch(showError);

el.tokenForm.onsubmit = (e) => {
  e.preventDefault();
  const val = el.tokenInput.value.trim();
  if (!val) return;
  el.authError.classList.add("hidden");
  invoke("sign_in", { token: val }).catch(showError);
};

el.navLanding.onclick = () => openScreen({ kind: "landing" });
el.navOffline.onclick = () => openScreen({ kind: "offline" });

el.navCollection.onclick = () => openScreen({ kind: "collection" });
if (el.navHistory) el.navHistory.onclick = () => openScreen({ kind: "recent" });

el.navWave.onclick = () => openScreen({ kind: "wave" });

el.searchInput.oninput = () => {
  clearTimeout(searchTimer);
  state.searchRequestId = null;
  syncSearchClearButton();
  const q = el.searchInput.value.trim();
  if (!q) {
    state.lastSearchQuery = "";
    state.lastSearchResults = null;
    if (state.currentScreen?.kind === "search") {
      state.currentScreen.query = "";
      state.currentScreen.results = null;
      showSearchStatus("Введите запрос для поиска треков, альбомов, исполнителей и плейлистов");
    } else {
      destroyVirtualTrackListsIn(el.searchPanel);
      el.searchPanel.replaceChildren();
    }
    return;
  }
  searchTimer = setTimeout(() => {
    openScreen({ kind: "search", query: q });
  }, 300);
};

if (el.btnClearSearch) {
  el.btnClearSearch.onclick = () => {
    el.searchInput.value = "";
    el.searchInput.oninput();
    el.searchInput.focus({ preventScroll: true });
  };
}

el.searchInput.onkeydown = (event) => {
  if (event.key === "Enter") {
    const q = el.searchInput.value.trim();
    if (q) {
      clearTimeout(searchTimer);
      openScreen({ kind: "search", query: q });
    }
  }
};

function setPlayerSleepMenuOpen(open) {
  if (!el.playerSleepMenu || !el.btnPlayerSleep) return;
  el.playerSleepMenu.classList.toggle("hidden", !open);
  el.btnPlayerSleep.setAttribute("aria-expanded", String(open));
}

function setPlayerSpeedMenuOpen(open) {
  if (!el.playerSpeedMenu || !el.btnPlayerSpeed) return;
  el.playerSpeedMenu.classList.toggle("hidden", !open);
  el.btnPlayerSpeed.setAttribute("aria-expanded", String(open));
}

function renderPlaybackSpeed() {
  const speed = Number(state.playbackSpeed) || 1;
  const label = `${Number(speed.toFixed(2))}×`;
  const nonDefault = Math.abs(speed - 1) > 0.01;
  if (el.playerSpeedVal) el.playerSpeedVal.textContent = label;
  if (el.btnPlayerSpeed) el.btnPlayerSpeed.setAttribute("aria-pressed", String(nonDefault));
  if (el.playerSpeedBadge) {
    el.playerSpeedBadge.classList.toggle("hidden", !nonDefault);
    el.playerSpeedBadge.textContent = label;
  }
  for (const btn of el.playerSpeedOptions || []) {
    btn.setAttribute("aria-pressed", String(Math.abs(Number(btn.dataset.speedOption) - speed) < 0.01));
  }
}

if (el.playerSpeedBadge) {
  el.playerSpeedBadge.onclick = () => {
    state.playbackSpeed = 1.0;
    renderPlaybackSpeed();
    invoke("set_playback_speed", { speed: 1.0 }).catch(showError);
    showToast("Скорость воспроизведения: 1×", true);
  };
}

function setPlayerAbMenuOpen(open) {
  if (!el.playerAbMenu || !el.btnPlayerAb) return;
  el.playerAbMenu.classList.toggle("hidden", !open);
  el.btnPlayerAb.setAttribute("aria-expanded", String(open));
  if (open) renderAbLoopUi();
}

function renderAbLoopUi() {
  const track = state.currentTrack;
  const duration = Number(track?.durationMs) || 0;
  const a = state.abLoop?.startMs ?? null;
  const b = state.abLoop?.endMs ?? null;

  if (el.btnPlayerAb) el.btnPlayerAb.disabled = !track?.id || duration <= 0;
  if (!track?.id && el.playerAbMenu) setPlayerAbMenuOpen(false);
  if (el.btnAbSetA) el.btnAbSetA.disabled = !track?.id || duration <= 0;
  if (el.btnAbSetB) el.btnAbSetB.disabled = !track?.id || duration <= 0;
  if (el.btnAbClear) el.btnAbClear.disabled = a === null && b === null;

  if (el.playerAbVal) {
    el.playerAbVal.textContent = (a !== null && b !== null)
      ? `${fmtTime(a)}–${fmtTime(b)}`
      : a !== null ? `A ${fmtTime(a)}`
      : b !== null ? `B ${fmtTime(b)}`
      : "Выкл";
  }

  if (el.seekAbRange) {
    if (!track?.id || duration <= 0 || (a === null && b === null)) {
      el.seekAbRange.classList.add("hidden");
    } else if (a !== null && b !== null) {
      const lo = Math.max(0, Math.min(a, b));
      const hi = Math.min(duration, Math.max(a, b));
      const leftPct = (lo / duration) * 100;
      const widthPct = Math.max(0.8, ((hi - lo) / duration) * 100);
      el.seekAbRange.style.left = `${leftPct}%`;
      el.seekAbRange.style.width = `${widthPct}%`;
      el.seekAbRange.classList.remove("hidden");
    } else {
      const point = a ?? b ?? 0;
      const leftPct = Math.max(0, Math.min(99, (point / duration) * 100));
      el.seekAbRange.style.left = `${leftPct}%`;
      el.seekAbRange.style.width = "4px";
      el.seekAbRange.classList.remove("hidden");
    }
  }
}

async function setAbPointA() {
  if (!state.currentTrack?.id) return;
  const pos = Math.max(0, Math.round(Number(state.positionMs) || 0));
  try {
    await invoke("set_ab_loop", { startMs: pos, endMs: state.abLoop?.endMs ?? null });
    showToast(`Точка A: ${fmtTime(pos)}`, true);
  } catch (error) {
    showError(error);
  }
}

async function setAbPointB() {
  if (!state.currentTrack?.id) return;
  const pos = Math.max(0, Math.round(Number(state.positionMs) || 0));
  const startMs = state.abLoop?.startMs ?? 0;
  try {
    await invoke("set_ab_loop", { startMs, endMs: pos });
    showToast(`Петля A–B: ${fmtTime(Math.min(startMs, pos))} – ${fmtTime(Math.max(startMs, pos))}`, true);
  } catch (error) {
    showError(error);
  }
}

async function clearAbLoop() {
  try {
    await invoke("set_ab_loop", { startMs: null, endMs: null });
    showToast("Петля A–B сброшена", true);
  } catch (error) {
    showError(error);
  }
}

function currentTrackBookmarks() {
  const trackId = state.currentTrack?.id ? String(state.currentTrack.id) : "";
  if (!trackId) return [];
  return (Array.isArray(state.bookmarks) ? state.bookmarks : [])
    .filter((b) => String(b?.trackId || "") === trackId)
    .slice()
    .sort((a, b) => Number(a.positionMs) - Number(b.positionMs));
}

function setPlayerBookmarksMenuOpen(open) {
  if (!el.playerBookmarksMenu || !el.btnPlayerBookmarks) return;
  el.playerBookmarksMenu.classList.toggle("hidden", !open);
  el.btnPlayerBookmarks.setAttribute("aria-expanded", String(open));
  if (open) renderTrackBookmarks();
}

function renderTrackBookmarks() {
  const track = state.currentTrack;
  const trackId = track?.id ? String(track.id) : "";
  const duration = Number(track?.durationMs) || 0;
  const list = currentTrackBookmarks();

  if (el.playerBookmarksVal) el.playerBookmarksVal.textContent = String(list.length);
  if (el.btnPlayerBookmarks) el.btnPlayerBookmarks.disabled = !trackId;
  if (!trackId && el.playerBookmarksMenu) setPlayerBookmarksMenuOpen(false);

  if (el.seekBookmarks) {
    el.seekBookmarks.replaceChildren();
    if (trackId && duration > 0 && list.length) {
      for (const bm of list) {
        const pos = Number(bm.positionMs) || 0;
        const pct = Math.max(0.5, Math.min(99.5, (pos / duration) * 100));
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "seek-bookmark-dot";
        dot.style.left = `${pct}%`;
        const tip = bm.label ? `${fmtTime(pos)} — ${bm.label}` : `Закладка ${fmtTime(pos)}`;
        dot.title = tip;
        dot.setAttribute("aria-label", tip);
        dot.onclick = (event) => {
          event.stopPropagation();
          invoke("seek_ms", { positionMs: Math.round(pos) }).catch(showError);
        };
        el.seekBookmarks.appendChild(dot);
      }
    }
  }

  if (el.playerBookmarksList) {
    el.playerBookmarksList.replaceChildren();
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.style.cssText = "font-size:12px;padding:4px 6px;";
      empty.textContent = "Нет закладок для этого трека";
      el.playerBookmarksList.appendChild(empty);
      return;
    }
    for (const bm of list) {
      const row = document.createElement("div");
      row.className = "player-bookmark-row";
      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "player-bookmark-jump";
      const pos = Number(bm.positionMs) || 0;
      jump.textContent = bm.label ? `${fmtTime(pos)} · ${bm.label}` : fmtTime(pos);
      jump.title = jump.textContent;
      jump.onclick = (event) => {
        event.stopPropagation();
        invoke("seek_ms", { positionMs: Math.round(pos) }).catch(showError);
        setPlayerMoreOpen(false);
      };
      const del = document.createElement("button");
      del.type = "button";
      del.className = "player-bookmark-del";
      del.textContent = "×";
      del.title = "Удалить закладку";
      del.setAttribute("aria-label", `Удалить закладку ${jump.textContent}`);
      del.onclick = async (event) => {
        event.stopPropagation();
        try {
          const updated = await invoke("remove_track_bookmark", { id: bm.id });
          if (Array.isArray(updated)) state.bookmarks = updated;
          renderTrackBookmarks();
        } catch (error) {
          showError(error);
        }
      };
      row.append(jump, del);
      el.playerBookmarksList.appendChild(row);
    }
  }
}

async function addBookmarkAtCurrentPosition(customLabel = null) {
  const trackId = state.currentTrack?.id ? String(state.currentTrack.id) : "";
  if (!trackId) return;
  const posMs = Math.max(0, Math.round(Number(state.positionMs) || 0));
  const label = (customLabel ?? el.bookmarkLabelInput?.value ?? "").trim();
  try {
    const updated = await invoke("add_track_bookmark", { trackId, positionMs: posMs, label });
    if (Array.isArray(updated)) state.bookmarks = updated;
    if (el.bookmarkLabelInput && customLabel === null) el.bookmarkLabelInput.value = "";
    renderTrackBookmarks();
    showToast(`Закладка добавлена (${fmtTime(posMs)})`, true);
  } catch (error) {
    showError(error);
  }
}

function setPlayerMoreOpen(open) {
  if (open) {
    closeProfilePopover(false);
    updateMobileSleepLabel();
    renderPlaybackSpeed();
    renderTrackBookmarks();
    renderAbLoopUi();
  } else {
    setPlayerSleepMenuOpen(false);
    setPlayerSpeedMenuOpen(false);
    setPlayerBookmarksMenuOpen(false);
    setPlayerAbMenuOpen(false);
  }
  el.playerMoreMenu.classList.toggle("hidden", !open);
  el.btnPlayerMore.setAttribute("aria-expanded", String(open));
}

if (el.btnPlayerSleep) {
  el.btnPlayerSleep.onclick = (event) => {
    event.stopPropagation();
    setPlayerSpeedMenuOpen(false);
    setPlayerBookmarksMenuOpen(false);
    setPlayerAbMenuOpen(false);
    setPlayerSleepMenuOpen(el.playerSleepMenu.classList.contains("hidden"));
  };
}

if (el.btnPlayerSpeed) {
  el.btnPlayerSpeed.onclick = (event) => {
    event.stopPropagation();
    setPlayerSleepMenuOpen(false);
    setPlayerBookmarksMenuOpen(false);
    setPlayerAbMenuOpen(false);
    setPlayerSpeedMenuOpen(el.playerSpeedMenu.classList.contains("hidden"));
  };
}

if (el.btnPlayerBookmarks) {
  el.btnPlayerBookmarks.onclick = (event) => {
    event.stopPropagation();
    setPlayerSleepMenuOpen(false);
    setPlayerSpeedMenuOpen(false);
    setPlayerAbMenuOpen(false);
    setPlayerBookmarksMenuOpen(el.playerBookmarksMenu.classList.contains("hidden"));
  };
}

if (el.btnPlayerAb) {
  el.btnPlayerAb.onclick = (event) => {
    event.stopPropagation();
    setPlayerSleepMenuOpen(false);
    setPlayerSpeedMenuOpen(false);
    setPlayerBookmarksMenuOpen(false);
    setPlayerAbMenuOpen(el.playerAbMenu.classList.contains("hidden"));
  };
}
if (el.playerAbMenu) el.playerAbMenu.onclick = (event) => event.stopPropagation();
if (el.btnAbSetA) el.btnAbSetA.onclick = (event) => { event.stopPropagation(); setAbPointA(); };
if (el.btnAbSetB) el.btnAbSetB.onclick = (event) => { event.stopPropagation(); setAbPointB(); };
if (el.btnAbClear) el.btnAbClear.onclick = (event) => { event.stopPropagation(); clearAbLoop(); };

if (el.playerBookmarksMenu) {
  el.playerBookmarksMenu.onclick = (event) => event.stopPropagation();
}
if (el.btnAddBookmark) {
  el.btnAddBookmark.onclick = (event) => {
    event.stopPropagation();
    addBookmarkAtCurrentPosition();
  };
}
if (el.bookmarkLabelInput) {
  el.bookmarkLabelInput.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      addBookmarkAtCurrentPosition();
    }
  };
}

for (const btn of el.playerSpeedOptions || []) {
  btn.onclick = (event) => {
    event.stopPropagation();
    const speed = Number(btn.dataset.speedOption || 1);
    state.playbackSpeed = speed;
    renderPlaybackSpeed();
    invoke("set_playback_speed", { speed }).catch(showError);
    setPlayerMoreOpen(false);
    el.btnPlayerMore.focus();
  };
}

for (const btn of el.playerSleepOptions || []) {
  btn.onclick = (event) => {
    event.stopPropagation();
    setMobileSleepTimer(btn.dataset.sleepOption);
    setPlayerMoreOpen(false);
    el.btnPlayerMore.focus();
  };
}

el.btnPlayerMore.onclick = (event) => {
  event.stopPropagation();
  const next = el.playerMoreMenu.classList.contains("hidden");
  if (next) setMainVolumeOpen(false);
  setPlayerMoreOpen(next);
};

el.btnPlayerAddToPlaylist.onclick = (event) => {
  event.stopPropagation();
  const track = state.currentTrack;
  if (!track?.id) return;
  const anchor = el.btnPlayerMore.getBoundingClientRect();
  setPlayerMoreOpen(false);
  showTrackMenu(track, anchor.right, anchor.top, false, null, true);
};

el.btnPlayerAlbum.onclick = () => {
  const album = state.currentTrack?.albums?.find((a) => a?.id);
  setPlayerMoreOpen(false);
  if (album) openAlbumPage(album);
};

el.btnPlayerOffline.onclick = () => {
  const track = state.currentTrack;
  if (!track?.id || state.webFreeMode) return;
  setPlayerMoreOpen(false);
  el.btnPlayerMore.focus();
  if (state.offlineTracks.has(String(track.id))) {
    removeOfflineTrack(track.id);
  } else {
    downloadOfflineTrack(track);
  }
};

el.btnPlayerArtist.onclick = () => {
  const artist = state.currentTrack?.artists?.find((a) => a?.id);
  setPlayerMoreOpen(false);
  if (artist) openArtistPage(artist);
};
if (el.btnPlayerShare) {
  el.btnPlayerShare.onclick = async () => {
    const track = state.currentTrack;
    setPlayerMoreOpen(false);
    await copyShareLink(trackShareUrl(track));
  };
}

if (!mobileApp) {
  window.addEventListener("mousedown", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
    }
  }, { capture: true });

  window.addEventListener("auxclick", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
    }
  }, { capture: true });

  window.addEventListener("mouseup", (event) => {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
      event.stopPropagation();
      handleMouseSideNavigation(event.button === 3 ? -1 : 1);
    }
  }, { capture: true });

  window.addEventListener("popstate", (event) => {
    if (navHistory.ignorePopCount > 0) {
      navHistory.ignorePopCount -= 1;
      return;
    }
    if (state.uid === null || el.appShell.classList.contains("hidden")) return;
    const navId = event.state?.ymNavId;
    const idx = navHistory.stack.findIndex((item) => item.id === navId);
    if (idx < 0 || idx === navHistory.index) return;
    navHistory.index = idx;
    if (el.commandPalette?.open) el.commandPalette.close();
    if (el.quoteCardDialog?.open) el.quoteCardDialog.close();
    if (el.localInfoDialog?.open) el.localInfoDialog.close();
    if (!el.eqModal.classList.contains("hidden")) closeSoundSettings();
    if (el.settingsModal.open) el.settingsModal.close();
    if (el.logsModal.open) el.logsModal.close();
    if (el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing")) {
      closeLyricsOverlay();
    }
    openScreen(navHistory.stack[idx].screen, { fromHistory: true });
  });
}

document.addEventListener("pointerdown", (event) => {
  const dockTuneBtn = document.getElementById("btn-wave-dock-tune");
  if (!el.wavePills.contains(event.target)
      && !el.waveSettingsControl.contains(event.target)
      && !dockTuneBtn?.contains(event.target)
      && !el.sidebarToggle.contains(event.target)) {
    closeWaveSettings();
  }
  if (!el.playerMoreBox.contains(event.target)) setPlayerMoreOpen(false);
  if (!el.volumeBox.contains(event.target)) setMainVolumeOpen(false);
  if (el.multiPlaylistMenu && !el.multiPlaylistMenu.classList.contains("hidden")
      && !el.multiPlaylistMenu.contains(event.target)
      && !el.btnMultiPlaylist?.contains(event.target)) {
    closeMultiPlaylistMenu();
  }
  if (isProfilePopoverOpen() && !el.profilePopover.contains(event.target) && !el.profileTrigger.contains(event.target)) {
    closeProfilePopover(false);
  }
});

el.btnShuffle.onclick = () => invoke("toggle_shuffle").catch(showError);
el.btnPlay.onclick = () => {
  waveVisual.resumeAudioContext();
  invoke("toggle_pause").catch(showError);
};
el.btnPrev.onclick = () => invoke("prev_track").catch(showError);
el.btnNext.onclick = () => invoke("next_track").catch(showError);
for (const [id, control] of [
  ["btn-wave-mobile-prev", el.btnPrev], ["btn-wave-mobile-next", el.btnNext],
  ["btn-wave-mobile-dislike", el.waveDislikeBtn],
]) {
  document.getElementById(id).onclick = () => {
    setPlayerMoreOpen(false);
    control.click();
  };
}

el.btnNpLike.onclick = () => toggleTrackLike(state.currentTrack);

function renderPlaybackOptions() {
  const labels = { none: "Повтор выключен", all: "Повтор очереди", one: "Повтор одного трека" };
  const shortLabels = { none: "Выкл", all: "Очередь", one: "1 трек" };
  el.btnRepeat.dataset.repeat = state.repeatMode;
  el.btnRepeat.setAttribute("aria-pressed", String(state.repeatMode !== "none"));
  el.btnRepeat.title = labels[state.repeatMode];
  el.btnRepeat.setAttribute("aria-label", el.btnRepeat.title);
  el.playerMoreRepeatVal.textContent = shortLabels[state.repeatMode];
  const shuffleOn = Boolean(state.shuffle && !state.waveActive);
  el.btnShuffle.disabled = state.waveActive;
  el.btnShuffle.setAttribute("aria-pressed", String(shuffleOn));
  el.btnShuffle.setAttribute("aria-checked", String(shuffleOn));
  el.btnShuffle.title = state.waveActive ? "Перемешивание недоступно в Моей волне" : "Перемешать";
  el.btnShuffle.setAttribute("aria-label", el.btnShuffle.title);
  el.desktopPlayerShuffle.disabled = el.btnShuffle.disabled;
  el.desktopPlayerRepeat.dataset.repeat = state.repeatMode;
  for (const [desktop, original] of [[el.desktopPlayerShuffle, el.btnShuffle], [el.desktopPlayerRepeat, el.btnRepeat]]) {
    desktop.title = original.title;
    desktop.setAttribute("aria-label", original.title);
    desktop.setAttribute("aria-pressed", original.getAttribute("aria-pressed"));
  }
  renderMobilePlayerOptions();
}

el.btnRepeat.onclick = () => {
  const order = ["none", "all", "one"];
  const mode = order[(order.indexOf(state.repeatMode) + 1) % order.length];
  state.repeatMode = mode;
  renderPlaybackOptions();
  invoke("set_repeat", { mode }).catch(showError);
};

el.desktopPlayerShuffle.onclick = () => el.btnShuffle.click();
el.desktopPlayerRepeat.onclick = () => el.btnRepeat.click();

el.seekWrap.onmousemove = (e) => {
  if (e.target.closest(".np-artist-link:enabled")) {
    el.seekTooltip.classList.add("hidden");
    return;
  }
  const totalMs = state.currentTrack?.durationMs || 0;
  if (!totalMs) {
    el.seekTooltip.classList.add("hidden");
    return;
  }
  const rect = el.seekWrap.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  el.seekTooltip.textContent = fmtTime(ratio * totalMs);
  el.seekTooltip.style.left = el.playerDock.classList.contains("desktop-player-bar")
    ? `clamp(24px, ${ratio * 100}%, calc(100% - 24px))` : `${ratio * 100}%`;
  el.seekTooltip.classList.remove("hidden");
};
el.seekWrap.onmouseleave = () => el.seekTooltip.classList.add("hidden");

function renderLyricsSeekFill() {
  const percentage = Number(el.lyricsSeekSlider.value) / 10;
  el.lyricsTrackTimeline.style.setProperty("--lyrics-progress", `${percentage}%`);
  const duration = state.currentTrack?.durationMs || 0;
  el.lyricsSeekSlider.setAttribute("aria-valuetext", fmtTime(duration * percentage / 100) + " / " + fmtTime(duration));
}

let suppressMpSeekChange = false;

function bindSeekSlider(slider) {
  slider.oninput = () => {
    state.isSeeking = true;
    const duration = state.currentTrack?.durationMs || 0;
    const fraction = Number(slider.value) / 1000;
    if (slider === el.seekSlider) {
      updateMainSeekFill(fraction);
      el.timeElapsed.textContent = fmtTime(duration * fraction);
    } else if (slider === el.lyricsSeekSlider) {
      renderLyricsSeekFill();
      el.lyricsTimeElapsed.textContent = fmtTime(duration * fraction);
    } else if (slider === mp.seek) {
      mp.seekWrap.style.setProperty("--mobile-seek-pct", `${(fraction * 100).toFixed(2)}%`);
      mp.elapsed.textContent = fmtTime(duration * fraction);
    }
  };
  slider.onchange = () => {
    if (slider === mp.seek && suppressMpSeekChange) return;
    const totalMs = state.currentTrack?.durationMs || 0;
    state.isSeeking = false;
    if (totalMs) {
      const targetMs = Math.round((Number(slider.value) / 1000) * totalMs);
      seekSmooth.anchorMs = targetMs;
      seekSmooth.anchorAt = performance.now();
      state.positionMs = targetMs;
      invoke("seek_ms", { positionMs: targetMs }).catch(showError);
    }
    syncSeekAnimationLoop();
  };
  slider.onpointercancel = () => {
    state.isSeeking = false;
    renderPosition(state.positionMs);
  };
}

bindSeekSlider(el.seekSlider);
bindSeekSlider(el.lyricsSeekSlider);
if (mp.seek) bindSeekSlider(mp.seek);

function clampFraction(clientX, rect) {
  return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
}

let suppressCapsuleClickUntil = 0;
const activeSwipeCleanups = new Set();

function resetPendingSwipeAnimations() {
  for (const cleanup of activeSwipeCleanups) {
    cleanup();
  }
}

el.btnNpLike.addEventListener("click", (event) => {
  if (Date.now() < suppressCapsuleClickUntil) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  event.stopPropagation();
});

el.seekWrap.addEventListener("click", (event) => {
  if (!compactViewport.matches || !state.currentTrack) return;
  if (event.target.closest("#btn-np-like")) return;
  if (Date.now() < suppressCapsuleClickUntil) return;
  event.stopPropagation();
  openMobilePlayer();
});

el.playerBar.addEventListener("click", (event) => {
  if (!compactViewport.matches || !state.currentTrack) return;
  if (event.target.closest("button, input, a, .player-more-menu, .volume-popover")) return;
  if (Date.now() < suppressCapsuleClickUntil) return;
  openMobilePlayer();
});

if (mobileWaveEl.pauseBtn) {
  mobileWaveEl.pauseBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    el.btnPlay.click();
  });
}

if (mobileWaveEl.artistBtn) {
  mobileWaveEl.artistBtn.addEventListener("click", (event) => {
    if (!mobileWavePrimaryArtist?.id) return;
    if (Date.now() < suppressWaveClickUntil) return;
    event.stopPropagation();
    openArtistPage(mobileWavePrimaryArtist);
  });
}

if (mobileWaveEl.visual) {
  mobileWaveEl.visual.addEventListener("click", (event) => {
    if (!compactViewport.matches || !state.currentTrack) return;
    if (Date.now() < suppressWaveClickUntil) return;
    event.stopPropagation();
    openMobilePlayer();
  });
}

if (el.btnMobileWaveSearch) {
  el.btnMobileWaveSearch.hidden = !mobileApp;
  el.btnMobileWaveSearch.addEventListener("click", () => {
    state.searchOpenedFromWave = true;
    openScreen({
      kind: "search",
      query: state.lastSearchQuery || "",
      results: state.lastSearchQuery ? state.lastSearchResults : null,
    });
    requestAnimationFrame(() => {
      el.searchInput?.focus();
    });
  });
}

if (el.btnSearchBack) {
  el.btnSearchBack.addEventListener("click", () => {
    state.searchOpenedFromWave = false;
    clearSearchBoxForNavigation();
    openScreen({ kind: "wave" });
  });
}

let suppressWaveClickUntil = 0;

function getAdjacentTrackForSwipe(direction) {
  if (direction > 0) {
    if (state.nextTrack) return state.nextTrack;
    if (Number.isInteger(state.currentIndex) && state.queueTracks?.length) {
      if (state.currentIndex + 1 < state.queueTracks.length) return state.queueTracks[state.currentIndex + 1];
      if (state.repeatMode === "all" && state.queueTracks.length > 1) return state.queueTracks[0];
    }
    return null;
  }
  if (Number.isInteger(state.currentIndex) && state.currentIndex > 0 && state.queueTracks?.length) {
    return state.queueTracks[state.currentIndex - 1] || null;
  }
  return null;
}

function bindMiniPlayerSwipe() {
  const dock = el.playerDock;
  if (!dock) return;
  const peek = el.miniPlayerPeek;
  let gesture = null;
  let resetTimer = null;
  let peekDir = 0;

  const movingNodes = () => [el.waveCoverDock, el.playerBar].filter(Boolean);

  const clearInstant = () => {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    activeSwipeCleanups.delete(clearInstant);
    dock.classList.remove("is-swiping");
    dock.classList.add("is-swipe-reset");
    for (const node of movingNodes()) {
      node.style.transform = "";
      node.style.opacity = "";
    }
    if (peek) {
      peek.classList.add("hidden");
      peek.style.transform = "";
      peek.style.opacity = "";
    }
    peekDir = 0;
    requestAnimationFrame(() => dock.classList.remove("is-swipe-reset"));
  };

  const populatePeek = (dir) => {
    if (!peek || peekDir === dir) return;
    peekDir = dir;
    const adjTrack = getAdjacentTrackForSwipe(dir);
    const title = adjTrack?.title || (dir > 0 ? "Следующий трек" : "Предыдущий трек");
    const artist = adjTrack?.artists?.map((item) => item.name).filter(Boolean).join(", ")
      || (!adjTrack && state.waveActive ? "Моя волна" : "");
    if (el.miniPeekTitle) el.miniPeekTitle.textContent = title;
    if (el.miniPeekArtist) {
      el.miniPeekArtist.textContent = artist;
      el.miniPeekArtist.classList.toggle("hidden", !artist);
    }
    if (el.miniPeekCover) {
      const coverUrl = trackCoverUrl(adjTrack, 80) || "";
      if ((el.miniPeekCover.getAttribute("src") || "") !== coverUrl) {
        setElementMediaSrc(el.miniPeekCover, coverUrl || null);
      }
      el.miniPeekCover.classList.toggle("hidden", !coverUrl);
    }
    peek.classList.remove("hidden");
  };

  const updateDrag = (dx) => {
    const width = Math.max(240, dock.clientWidth || 320);
    const dir = dx < 0 ? 1 : -1;
    populatePeek(dir);
    const progress = Math.min(1, Math.abs(dx) / width);
    const currentOpacity = Math.max(0.25, 1 - progress * 0.75);
    for (const node of movingNodes()) {
      node.style.transform = `translate3d(${dx.toFixed(1)}px, 0, 0)`;
      node.style.opacity = currentOpacity.toFixed(3);
    }
    if (peek) {
      const peekX = dir > 0 ? width + dx : -width + dx;
      peek.style.transform = `translate3d(${peekX.toFixed(1)}px, 0, 0)`;
      peek.style.opacity = Math.min(1, 0.25 + progress * 0.9).toFixed(3);
    }
  };

  const snapOrCommit = (commit) => {
    if (!gesture) return;
    const { axis, dx, dy, startTime, width } = gesture;
    gesture = null;
    if (!axis) return;
    suppressCapsuleClickUntil = Date.now() + 450;
    if (axis === "y") {
      if (commit && dy < -34) openMobilePlayer();
      return;
    }
    dock.classList.remove("is-swiping");
    const elapsed = Math.max(1, Date.now() - startTime);
    const flick = elapsed < 250 && Math.abs(dx) >= 24;
    if (commit && state.currentTrack && (dx < -42 || (dx < 0 && flick))) {
      for (const node of movingNodes()) {
        node.style.transform = `translate3d(${-width}px, 0, 0)`;
        node.style.opacity = "0";
      }
      if (peek) {
        peek.style.transform = "translate3d(0, 0, 0)";
        peek.style.opacity = "1";
      }
      activeSwipeCleanups.add(clearInstant);
      resetTimer = setTimeout(clearInstant, 380);
      invoke("next_track").catch(() => {
        clearInstant();
      });
      return;
    }
    if (commit && state.currentTrack && (dx > 42 || (dx > 0 && flick))) {
      for (const node of movingNodes()) {
        node.style.transform = `translate3d(${width}px, 0, 0)`;
        node.style.opacity = "0";
      }
      if (peek) {
        peek.style.transform = "translate3d(0, 0, 0)";
        peek.style.opacity = "1";
      }
      activeSwipeCleanups.add(clearInstant);
      resetTimer = setTimeout(clearInstant, 380);
      invoke("prev_track").catch(() => {
        clearInstant();
      });
      return;
    }
    for (const node of movingNodes()) {
      node.style.transform = "";
      node.style.opacity = "";
    }
    if (peek) {
      const targetX = peekDir > 0 ? width : -width;
      peek.style.transform = `translate3d(${targetX}px, 0, 0)`;
      peek.style.opacity = "0";
    }
    resetTimer = setTimeout(clearInstant, 230);
  };

  const canSwipeDock = (target) => compactViewport.matches
    && state.currentView !== "wave"
    && Boolean(state.currentTrack)
    && !target.closest(".player-more-menu, .volume-popover");

  dock.addEventListener("click", (event) => {
    if (Date.now() < suppressCapsuleClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  dock.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || !canSwipeDock(event.target)) return;
    clearInstant();
    const touch = event.touches[0];
    gesture = {
      kind: "touch",
      id: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      width: Math.max(240, dock.clientWidth || 320),
      dx: 0,
      dy: 0,
      axis: null,
    };
  }, { passive: true });

  dock.addEventListener("touchmove", (event) => {
    if (!gesture || gesture.kind !== "touch") return;
    const touch = [...event.touches].find((t) => t.identifier === gesture.id);
    if (!touch) return;
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    if (!gesture.axis) {
      if (Math.hypot(dx, dy) <= 9) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        gesture.axis = dy < 0 ? "y" : "cancel";
        if (gesture.axis === "cancel") {
          gesture = null;
          return;
        }
      } else {
        gesture.axis = "x";
        dock.classList.add("is-swiping");
      }
    }
    gesture.dx = dx;
    gesture.dy = dy;
    if (gesture.axis === "x") {
      event.preventDefault();
      updateDrag(dx);
    }
  }, { passive: false });

  dock.addEventListener("touchend", () => {
    if (gesture?.kind === "touch") snapOrCommit(true);
  });

  dock.addEventListener("touchcancel", () => {
    if (gesture?.kind === "touch") snapOrCommit(false);
  });

  dock.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || event.button !== 0 || !canSwipeDock(event.target)) return;
    clearInstant();
    gesture = {
      kind: "pointer",
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: Date.now(),
      width: Math.max(240, dock.clientWidth || 320),
      dx: 0,
      dy: 0,
      axis: null,
      captured: false,
    };
  });

  dock.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.axis) {
      if (Math.hypot(dx, dy) <= 9) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        gesture.axis = dy < 0 ? "y" : "cancel";
        if (gesture.axis === "cancel") {
          gesture = null;
          return;
        }
      } else {
        gesture.axis = "x";
        dock.classList.add("is-swiping");
        if (!gesture.captured) {
          gesture.captured = true;
          try { dock.setPointerCapture(event.pointerId); } catch {}
        }
      }
    }
    gesture.dx = dx;
    gesture.dy = dy;
    if (gesture.axis === "x") {
      event.preventDefault();
      updateDrag(dx);
    }
  });

  dock.addEventListener("pointerup", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    if (gesture.captured) {
      try { dock.releasePointerCapture(event.pointerId); } catch {}
    }
    snapOrCommit(true);
  });

  dock.addEventListener("pointercancel", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    if (gesture.captured) {
      try { dock.releasePointerCapture(event.pointerId); } catch {}
    }
    snapOrCommit(false);
  });
}

bindMiniPlayerSwipe();

function bindHorizontalTrackSwipe({
  surface,
  getVisualTarget,
  canStart,
  onAfterSwipe = null,
  threshold = 46,
}) {
  if (!surface) return;
  let gesture = null;
  let resetTimer = null;
  let suppressClickUntil = 0;

  const snapInstant = () => {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    activeSwipeCleanups.delete(snapInstant);
    const target = getVisualTarget();
    if (!target) return;
    target.classList.remove("is-swiping");
    target.classList.add("is-swipe-reset");
    target.style.transform = "";
    target.style.opacity = "";
    requestAnimationFrame(() => target.classList.remove("is-swipe-reset"));
  };

  const resetVisual = (direction = 0) => {
    const target = getVisualTarget();
    if (!target) return;
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    target.classList.remove("is-swiping");
    if (!direction) {
      target.style.transform = "";
      target.style.opacity = "";
      return;
    }
    target.style.transform = `translate3d(${direction * 116}px, 0, 0)`;
    target.style.opacity = "0";
    activeSwipeCleanups.add(snapInstant);
    resetTimer = setTimeout(snapInstant, 320);
  };

  const updateDrag = (dx) => {
    const target = getVisualTarget();
    if (!target) return;
    const clamped = Math.max(-180, Math.min(180, dx * 0.78));
    const opacity = Math.max(0.35, 1 - Math.abs(dx) / 260);
    target.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
    target.style.opacity = opacity.toFixed(3);
  };

  const finish = (commit) => {
    if (!gesture) return;
    const { active, dx, startTime } = gesture;
    gesture = null;
    if (!active) return;
    suppressClickUntil = Date.now() + 450;
    if (onAfterSwipe) onAfterSwipe(suppressClickUntil);
    const elapsed = Math.max(1, Date.now() - startTime);
    const flick = elapsed < 250 && Math.abs(dx) >= 24;
    if (commit && state.currentTrack && (dx < -threshold || (dx < 0 && flick))) {
      resetVisual(-1);
      invoke("next_track").catch(() => snapInstant());
      return;
    }
    if (commit && state.currentTrack && (dx > threshold || (dx > 0 && flick))) {
      resetVisual(1);
      invoke("prev_track").catch(() => snapInstant());
      return;
    }
    resetVisual(0);
  };

  surface.addEventListener("click", (event) => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || !canStart(event.target)) return;
    if (resetTimer) snapInstant();
    const touch = event.touches[0];
    gesture = { kind: "touch", id: touch.identifier, startX: touch.clientX, startY: touch.clientY, startTime: Date.now(), dx: 0, active: false };
  }, { passive: true });

  surface.addEventListener("touchmove", (event) => {
    if (!gesture || gesture.kind !== "touch") return;
    const touch = [...event.touches].find((t) => t.identifier === gesture.id);
    if (!touch) return;
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    if (!gesture.active) {
      if (Math.hypot(dx, dy) <= 9) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        gesture = null;
        return;
      }
      gesture.active = true;
      getVisualTarget()?.classList.add("is-swiping");
    }
    if (gesture.active) {
      event.preventDefault();
      gesture.dx = dx;
      updateDrag(dx);
    }
  }, { passive: false });

  surface.addEventListener("touchend", () => {
    if (gesture?.kind === "touch") finish(true);
  });

  surface.addEventListener("touchcancel", () => {
    if (gesture?.kind === "touch") finish(false);
  });

  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || event.button !== 0 || !canStart(event.target)) return;
    if (resetTimer) snapInstant();
    gesture = { kind: "pointer", id: event.pointerId, startX: event.clientX, startY: event.clientY, startTime: Date.now(), dx: 0, active: false, captured: false };
  });

  surface.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.active) {
      if (Math.hypot(dx, dy) <= 9) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        gesture = null;
        return;
      }
      gesture.active = true;
      getVisualTarget()?.classList.add("is-swiping");
      if (!gesture.captured) {
        gesture.captured = true;
        try { surface.setPointerCapture(event.pointerId); } catch {}
      }
    }
    if (gesture.active) {
      event.preventDefault();
      gesture.dx = dx;
      updateDrag(dx);
    }
  });

  surface.addEventListener("pointerup", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    if (gesture.captured) {
      try { surface.releasePointerCapture(event.pointerId); } catch {}
    }
    finish(true);
  });

  surface.addEventListener("pointercancel", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    if (gesture.captured) {
      try { surface.releasePointerCapture(event.pointerId); } catch {}
    }
    finish(false);
  });
}

bindHorizontalTrackSwipe({
  surface: el.waveView,
  getVisualTarget: () => mobileWaveEl.heroCopy,
  canStart: (target) => compactViewport.matches
    && state.currentView === "wave"
    && !target.closest("#wave-pills, .wave-settings-popover, input, select, textarea"),
  onAfterSwipe: (until) => {
    suppressWaveClickUntil = until;
    suppressCapsuleClickUntil = until;
  },
});

if (mp.overlay) {
  const mpStage = mp.overlay.querySelector(".mobile-player-stage");
  bindHorizontalTrackSwipe({
    surface: mp.overlay,
    getVisualTarget: () => mpStage,
    canStart: (target) => compactViewport.matches
      && isMobilePlayerOpen()
      && Boolean(state.currentTrack)
      && mp.queueSheet?.classList.contains("hidden") !== false
      && mp.playlistSheet?.classList.contains("hidden") !== false
      && mp.sleepSheet?.classList.contains("hidden") !== false
      && !target.closest("#mobile-player-seek-wrap, .mobile-player-subsheet, input, select, textarea"),
  });

  let dismissGesture = null;
  const resetOverlayDrag = () => {
    mp.overlay.classList.remove("is-swiping");
    mp.overlay.style.transform = "";
  };

  mp.overlay.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || !isMobilePlayerOpen()) return;
    if (mp.overlay.dataset.playerMode === "lyrics") return;
    if (mp.scroll.scrollTop > 1) return;
    if (mp.queueSheet?.classList.contains("hidden") === false
        || mp.playlistSheet?.classList.contains("hidden") === false
        || mp.sleepSheet?.classList.contains("hidden") === false) return;
    if (event.target.closest("#mobile-player-seek-wrap, .mobile-player-subsheet, input, select, textarea, button, a")) return;
    const touch = event.touches[0];
    dismissGesture = { id: touch.identifier, startX: touch.clientX, startY: touch.clientY, startTime: Date.now(), dy: 0, active: false };
  }, { passive: true });

  mp.overlay.addEventListener("touchmove", (event) => {
    if (!dismissGesture) return;
    const touch = [...event.touches].find((t) => t.identifier === dismissGesture.id);
    if (!touch) return;
    const dx = touch.clientX - dismissGesture.startX;
    const dy = touch.clientY - dismissGesture.startY;
    if (!dismissGesture.active) {
      if (Math.hypot(dx, dy) <= 10) return;
      if (dy <= 0 || Math.abs(dx) >= Math.abs(dy) * 0.85 || mp.scroll.scrollTop > 1) {
        dismissGesture = null;
        return;
      }
      dismissGesture.active = true;
      mp.overlay.classList.add("is-swiping");
    }
    if (dismissGesture.active) {
      event.preventDefault();
      dismissGesture.dy = Math.max(0, dy);
      mp.overlay.style.transform = `translateY(${dismissGesture.dy.toFixed(1)}px)`;
    }
  }, { passive: false });

  const finishOverlayDismiss = (commit) => {
    if (!dismissGesture) return;
    const { active, dy, startTime } = dismissGesture;
    dismissGesture = null;
    if (!active) return;
    const dt = Math.max(1, Date.now() - startTime);
    resetOverlayDrag();
    if (commit && (dy > 88 || (dy > 38 && dt < 250))) {
      closeMobilePlayer(false);
    }
  };

  mp.overlay.addEventListener("touchend", () => finishOverlayDismiss(true));
  mp.overlay.addEventListener("touchcancel", () => finishOverlayDismiss(false));
}

if (mp.seekWrap) {
  let mpScrubId = null;
  let mpScrubFraction = 0;

  const updateMpScrub = (clientX) => {
    const duration = state.currentTrack?.durationMs || 0;
    if (!duration) return;
    mpScrubFraction = clampFraction(clientX, mp.seekWrap.getBoundingClientRect());
    mp.seek.value = String(Math.round(mpScrubFraction * 1000));
    mp.seekWrap.style.setProperty("--mobile-seek-pct", `${(mpScrubFraction * 100).toFixed(2)}%`);
    mp.elapsed.textContent = fmtTime(duration * mpScrubFraction);
  };

  mp.seekWrap.addEventListener("pointerdown", (event) => {
    const duration = state.currentTrack?.durationMs || 0;
    if (!duration || !["playing", "paused"].includes(state.playbackPhase)) return;
    mpScrubId = event.pointerId;
    state.isSeeking = true;
    try { mp.seekWrap.setPointerCapture(event.pointerId); } catch {}
    updateMpScrub(event.clientX);
  });

  mp.seekWrap.addEventListener("pointermove", (event) => {
    if (mpScrubId !== event.pointerId) return;
    event.preventDefault();
    updateMpScrub(event.clientX);
  });

  mp.seekWrap.addEventListener("touchmove", (event) => {
    if (mpScrubId !== null) event.preventDefault();
  }, { passive: false });

  const endMpScrub = (event, commit) => {
    if (mpScrubId !== event.pointerId) return;
    try { mp.seekWrap.releasePointerCapture(event.pointerId); } catch {}
    mpScrubId = null;
    state.isSeeking = false;
    const duration = state.currentTrack?.durationMs || 0;
    if (commit && duration) {
      suppressMpSeekChange = true;
      queueMicrotask(() => { suppressMpSeekChange = false; });
      invoke("seek_ms", { positionMs: Math.round(mpScrubFraction * duration) }).catch(showError);
    } else {
      renderPosition(state.positionMs);
    }
  };

  mp.seekWrap.addEventListener("pointerup", (event) => endMpScrub(event, true));
  mp.seekWrap.addEventListener("pointercancel", (event) => endMpScrub(event, false));
}

if (mp.overlay) {
  const hideMobileShot = () => mp.shot.classList.remove("is-visible");
  mp.shot.addEventListener("playing", revealMobilePlayerShot);
  mp.shot.addEventListener("loadeddata", revealMobilePlayerShot);
  mp.shot.addEventListener("canplay", revealMobilePlayerShot);
  mp.shot.addEventListener("abort", hideMobileShot);
  mp.shot.addEventListener("emptied", hideMobileShot);
  mp.shot.addEventListener("error", () => {
    hideMobileShot();
    mp.shot.pause();
  });
  mp.closeBtn.onclick = () => closeMobilePlayer(false);
  mp.queueBtn.onclick = openMobileQueueSheet;
  mp.queueClose.onclick = closeMobileQueueSheet;
  mp.queueClear.onclick = () => editQueue({ type: "clear" });
  mp.cover.onerror = () => {
    mp.cover.classList.add("hidden");
    mp.coverFallback.classList.remove("hidden");
  };
  mp.artistAvatar.onerror = () => {
    mp.artistAvatar.classList.add("hidden");
    mp.artistFallback.classList.remove("hidden");
  };
  mp.shuffle.onclick = () => el.btnShuffle.click();
  mp.prev.onclick = () => el.btnPrev.click();
  mp.play.onclick = () => el.btnPlay.click();
  mp.next.onclick = () => el.btnNext.click();
  mp.like.onclick = () => el.btnNpLike.click();
  mp.repeat.onclick = () => el.btnRepeat.click();
  mp.lyricsBtn.onclick = () => {
    if (!state.currentTrack) return;
    if (mobileHooks.toggleInlineLyrics?.()) return;
    openLyricsOverlay();
  };
  mp.offlineBtn.onclick = () => el.btnPlayerOffline.click();
  if (mp.playlistBtn) mp.playlistBtn.onclick = openMobilePlaylistSheet;
  if (mp.playlistClose) mp.playlistClose.onclick = closeMobilePlaylistSheet;
  mp.moreBtn.onclick = (event) => {
    event.stopPropagation();
    if (!state.currentTrack) return;
    mobileHooks.onMobileMoreMenuOpen?.();
    const anchor = mp.moreBtn.getBoundingClientRect();
    showTrackMenu(state.currentTrack, anchor.right - 220, anchor.bottom + 8);
  };
  mp.trackWave.onclick = () => startTrackWave(state.currentTrack);
  mp.artistOpen.onclick = () => {
    if (mobileCurrentArtist?.id) openArtistPage(mobileCurrentArtist);
  };
  mp.artistLike.onclick = () => toggleArtistLiked(mobileCurrentArtist);
  mp.eqBtn.onclick = () => el.btnEq.click();
  if (mp.sleepBtn) mp.sleepBtn.onclick = openMobileSleepSheet;
  mp.sleepClose.onclick = closeMobileSleepSheet;
  for (const btn of mp.sleepOptions) {
    btn.onclick = () => {
      setMobileSleepTimer(btn.dataset.sleepOption);
      closeMobileSleepSheet();
    };
  }
}

for (const slider of [el.volumeSlider, el.lyricsVolumeSlider]) {
  slider.oninput = () => applySliderVolume(Number(slider.value));
}

function setLyricsVolumeOpen(open) {
  el.lyricsVolumeToggle.setAttribute("aria-expanded", String(open));
  el.lyricsVolumePopover.inert = !open;
}

el.lyricsVolumeToggle.onclick = (event) => {
  const toggles = event.detail === 0 || event.pointerType === "touch";
  const expanded = el.lyricsVolumeToggle.getAttribute("aria-expanded") === "true";
  setLyricsVolumeOpen(!toggles || !expanded);
};

el.lyricsVolumeBox.onpointerenter = (event) => {
  if (event.pointerType === "mouse") setLyricsVolumeOpen(true);
};

el.lyricsVolumeBox.onpointerleave = (event) => {
  if (event.pointerType === "mouse" && document.activeElement !== el.lyricsVolumeSlider) {
    setLyricsVolumeOpen(false);
  }
};

el.lyricsVolumeBox.onfocusout = (event) => {
  if (!el.lyricsVolumeBox.contains(event.relatedTarget) && !el.lyricsVolumeBox.matches(":hover")) {
    setLyricsVolumeOpen(false);
  }
};

el.lyricsOverlay.addEventListener("pointerdown", (event) => {
  if (!el.lyricsVolumeBox.contains(event.target)) setLyricsVolumeOpen(false);
});

function isInlineVolumeActive() {
  return Boolean(
    !mobileApp
    && !compactViewport.matches
    && el.playerDock.classList.contains("desktop-player-bar")
    && el.volumePopover
    && getComputedStyle(el.volumePopover).position === "static",
  );
}

function syncInlineVolumeState() {
  if (!el.volumePopover || !el.btnMute) return;
  if (isInlineVolumeActive()) {
    el.volumePopover.inert = false;
    el.btnMute.setAttribute("aria-expanded", "false");
  } else {
    const expanded = el.btnMute.getAttribute("aria-expanded") === "true";
    el.volumePopover.inert = !expanded;
  }
}

function setMainVolumeOpen(open) {
  if (isInlineVolumeActive()) {
    el.btnMute.setAttribute("aria-expanded", "false");
    el.volumePopover.inert = false;
    return;
  }
  if (open) closeProfilePopover(false);
  el.btnMute.setAttribute("aria-expanded", String(open));
  el.volumePopover.inert = !open;
}

el.btnMute.onclick = (event) => {
  if (isInlineVolumeActive()) {
    setPlayerMoreOpen(false);
    toggleMute();
    return;
  }
  const toggles = event.detail === 0 || event.pointerType === "touch";
  const expanded = el.btnMute.getAttribute("aria-expanded") === "true";
  setPlayerMoreOpen(false);
  if (!toggles && expanded) {
    toggleMute();
    return;
  }
  setMainVolumeOpen(!toggles || !expanded);
};

el.volumeBox.onpointerenter = (event) => {
  if (event.pointerType === "mouse") {
    setPlayerMoreOpen(false);
    setMainVolumeOpen(true);
  }
};

el.volumeBox.onpointerleave = (event) => {
  if (event.pointerType === "mouse" && document.activeElement !== el.volumeSlider) {
    setMainVolumeOpen(false);
  }
};

el.volumeBox.onfocusout = (event) => {
  if (!el.volumeBox.contains(event.relatedTarget) && !el.volumeBox.matches(":hover")) {
    setMainVolumeOpen(false);
  }
};

function toggleMute() {
  const current = Number(el.volumeSlider.value);
  if (current > 0) {
    applySliderVolume(0, true);
  } else {
    applySliderVolume(state.lastNonZeroVolumePct || 50, true);
  }
}

function adjustVolumeWithWheel(event) {
  if (!event.deltaY) return;
  event.preventDefault();
  const delta = event.deltaY < 0 ? 2 : -2;
  applySliderVolume(Number(el.volumeSlider.value) + delta);
}

el.volumeBox.addEventListener("wheel", adjustVolumeWithWheel, { passive: false });
el.lyricsVolumeBox.addEventListener("wheel", adjustVolumeWithWheel, { passive: false });

reducedMotion.addEventListener("change", syncWaveAnimation);

function isEditableTarget(target) {
  const input = target?.closest("input, textarea, select, [contenteditable]");
  if (!input) return false;
  if (input.tagName === "INPUT" && ["range", "checkbox", "radio", "button", "submit", "reset"].includes(input.type)) {
    return false;
  }
  return true;
}

function isInteractiveControl(target) {
  return Boolean(target?.closest("button, a, summary, [role='button'], [role='option'], [role='switch'], [tabindex]:not([tabindex='-1'])"));
}

window.addEventListener("keydown", (event) => {
  if (event.isComposing || el.appShell.classList.contains("hidden")) return;

  if (!mobileApp && (event.ctrlKey || event.metaKey) && !event.altKey && event.code === "KeyP") {
    event.preventDefault();
    if (el.commandPalette?.open) el.commandPalette.close();
    else openCommandPalette();
    return;
  }

  if (el.settingsModal.open || el.playlistDialog.open || el.logsModal.open || el.legalDialog.open
      || el.windowCloseDialog.open || el.clearOfflineDialog.open || el.commandPalette?.open
      || el.localInfoDialog?.open || el.quoteCardDialog?.open
      || !el.eqModal.classList.contains("hidden")
      || document.querySelector(".hotkeys-dialog[open]")) return;

  if (el.wavePills.classList.contains("is-expanded")) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeWaveSettings();
      focusWaveToggleButton();
      return;
    }
    if (event.key === "Tab" && el.wavePills.dataset.placement === "center") {
      const focusable = [...el.wavePills.querySelectorAll("button:not(:disabled), [tabindex='0']")];
      const index = focusable.indexOf(document.activeElement);
      if (index < 0 || index === (event.shiftKey ? 0 : focusable.length - 1)) {
        event.preventDefault();
        focusable.at(event.shiftKey ? -1 : 0)?.focus();
      }
      return;
    }
    if (el.wavePills.contains(event.target)) return;
  }

  if (event.key === "Tab" && isProfilePopoverOpen()) {
    const buttons = [...el.profilePopover.querySelectorAll("button:not(:disabled)")]
      .filter((button) => button.tabIndex >= 0 && button.getClientRects().length);
    const index = buttons.indexOf(document.activeElement);
    const boundary = event.shiftKey ? 0 : buttons.length - 1;
    if (index < 0 || index === boundary) {
      event.preventDefault();
      const target = buttons.at(event.shiftKey ? -1 : 0) ?? el.profilePopover;
      target.focus();
    }
    return;
  }

  if (event.code === "Escape" && !el.lyricsOverlay.open) {
    if (isMobilePlayerOpen() && el.eqModal.classList.contains("hidden") && el.contextMenu.classList.contains("hidden")) {
      event.preventDefault();
      if (!mp.queueSheet.classList.contains("hidden")) closeMobileQueueSheet();
      else if (mp.playlistSheet && !mp.playlistSheet.classList.contains("hidden")) closeMobilePlaylistSheet();
      else if (!mp.sleepSheet.classList.contains("hidden")) closeMobileSleepSheet();
      else closeMobilePlayer(false);
      return;
    }
    if (isProfilePopoverOpen()) {
      event.preventDefault();
      closeProfilePopover(true);
      return;
    }
    if (!el.playlistMenu.classList.contains("hidden")) {
      event.preventDefault();
      closePlaylistMenu(true);
      return;
    }
    if (!el.contextMenu.classList.contains("hidden")) {
      event.preventDefault();
      hideContextMenu();
      return;
    }
    if (!el.playerMoreMenu.classList.contains("hidden")) {
      event.preventDefault();
      setPlayerMoreOpen(false);
      el.btnPlayerMore.focus();
      return;
    }
    if (el.btnMute.getAttribute("aria-expanded") === "true") {
      event.preventDefault();
      setMainVolumeOpen(false);
      el.btnMute.focus();
      return;
    }
    if (multiSelectIndices.size > 0) {
      event.preventDefault();
      clearTrackSelection();
      return;
    }
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === "KeyA") {
    if (el.lyricsOverlay.open) return;
    if (state.currentView === "queue" && multiSelectEntries.length > 0 && !isEditableTarget(event.target)) {
      event.preventDefault();
      window.getSelection?.()?.removeAllRanges?.();
      multiSelectIndices.clear();
      for (let i = 0; i < multiSelectEntries.length; i++) multiSelectIndices.add(i);
      multiSelectAnchor = 0;
      syncMultiSelectUi();
      return;
    }
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.code === "KeyF" || event.code === "KeyK")) {
    if (el.lyricsOverlay.open) return;
    event.preventDefault();
    closeProfilePopover(false);
    el.searchInput.focus();
    el.searchInput.select();
    return;
  }

  if (event.ctrlKey || event.altKey || event.metaKey) return;

  if (event.code === "Space") {
    if (isEditableTarget(event.target) || isInteractiveControl(event.target)) return;
    event.preventDefault();
    invoke("toggle_pause").catch(showError);
    return;
  }

  if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
    if (isEditableTarget(event.target)) return;
    if (event.shiftKey) {
      event.preventDefault();
      invoke(event.code === "ArrowRight" ? "next_track" : "prev_track").catch(showError);
      return;
    }
    const durationMs = state.currentTrack?.durationMs || 0;
    if (!durationMs || !["playing", "paused"].includes(state.playbackPhase)) return;
    event.preventDefault();
    const deltaMs = event.code === "ArrowRight" ? 5000 : -5000;
    const targetMs = Math.max(0, Math.min(durationMs, (state.positionMs || 0) + deltaMs));
    invoke("seek_ms", { positionMs: targetMs }).catch(showError);
    return;
  }

  if (event.code === "KeyM" && !event.shiftKey) {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    toggleMute();
    return;
  }

  if (event.code === "KeyL" && !event.shiftKey) {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    if (el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing")) {
      closeLyricsOverlay();
    } else if (state.currentTrack) {
      openLyricsOverlay();
    } else {
      el.btnLyrics.click();
    }
  }
});

listen("ym://state", ({ payload }) => {
  switch (payload.type) {
    case "authorized": {
      if (state.uid === payload.uid) {
        renderProfile(payload);
        const wasWeb = state.webFreeMode;
        renderWebMode();
        if (wasWeb && !state.webFreeMode) refreshOfflineLibrary();
        break;
      }
      syncPlaylistGroups([], []);
      resetServerPins();
      state.pinnedSidebarItems = [];
      state.playlistsReady = false;
      state.playlistTrackEdit = null;
      state.likedTracks = [];
      state.likedLoaded = false;
      state.recentTracks = [];
      state.lastRecordedRecentKey = null;
      state.streamFormat = null;
      state.likedFilterQuery = "";
      state.likedFilterMode = "all";
      state.likedSortMode = "recent";
      state.likedArtists = [];
      state.likedAlbums = [];
      state.upcomingAlbums = [];
      state.collectionMediaLoaded = false;
      state.collectionRequestId = null;
      state.collectionSection = null;
      if (el.playlistDialog.open) el.playlistDialog.close();
      closePlaylistMenu(false);
      state.uid = payload.uid;
      loadRecentTracksForUser(payload.uid);
      state.lastRecordedRecentKey = null;
      resetLanding();
      state.offlineTracks.clear();
      state.offlineDownloads.clear();
      state.offlinePlaylists = [];
      state.offlinePlaylistJob = null;
      state.offlineUsedBytes = 0;
      state.offlineLibraryLoaded = false;
      el.startupSplash?.classList.add("hidden");
      el.authScreen.classList.add("hidden");
      el.tokenInput.value = "";
      el.appShell.classList.remove("hidden");
      renderProfile(payload);
      state.currentScreen = null;
      renderWebMode();
      loadPinnedSidebarItemsForUser(payload.uid);
      renderSidebarPlaylists();
      state.lastNonSearchScreen = { kind: "collection" };
      const restored = payload.offline ? { kind: "offline" } : restoreScreen();
      const screen = state.webFreeMode && restored.kind === "offline" ? { kind: "landing" } : restored;
      openScreen(screen, { replaceHistory: true });
      if (screen.kind !== "offline") refreshOfflineLibrary();
      if (payload.offline) break;
      if (screen.kind !== "liked" && state.likedRequestId === null) {
        requestLikes();
      }
      refreshPlaylistList();
      requestCollectionMedia(true);
      break;
    }
    case "signedOut":
      el.profileSignoutSubmit.disabled = false;
      el.startupSplash?.classList.add("hidden");
      el.authScreen.classList.remove("hidden");
      el.tokenInput.value = "";
      if (state.uid === null) break;
      resetServerPins();
      closeMobilePlayer(true);
      clearMobileSleepTimer();
      mobileArtistBriefCache.clear();
      mobileSimilarCache.clear();
      mobileTrackAddedPlaylists.clear();
      mobileCurrentArtist = null;
      state.waveStation = null;
      state.wavePin = null;
      state.uid = null;
      resetNavHistory();
      catalogSnapshots.clear();
      closePlaylistMenu(false);
      resetLanding();
      state.offlineTracks.clear();
      state.offlineDownloads.clear();
      state.offlinePlaylists = [];
      state.offlinePlaylistJob = null;
      state.offlineUsedBytes = 0;
      state.offlineLibraryLoaded = false;
      if (el.clearOfflineDialog.open) el.clearOfflineDialog.close("cancel");
      closeProfilePopover(false);
      renderProfile(null);
      renderWebMode();
      if (el.logsModal.open) el.logsModal.close();
      if (el.settingsModal.open) el.settingsModal.close();
      if (el.playlistDialog.open) el.playlistDialog.close();
      state.playlistTrackEdit = null;
      state.playlistView = null;
      state.queueTracks = [];
      state.currentIndex = null;
      state.browseTracks = [];
      state.browseRequestId = null;
      state.likedRequestId = null;
      state.playlistRequestId = null;
      state.collectionRequestId = null;
      state.autoplayRequestId = null;
      syncPlaylistGroups([], []);
      state.pinnedSidebarItems = [];
      state.playlistsReady = false;
      state.likedIds.clear();
      state.likedTracks = [];
      state.likedLoaded = false;
      state.recentTracks = [];
      state.lastRecordedRecentKey = null;
      state.streamFormat = null;
      state.likedFilterQuery = "";
      state.likedFilterMode = "all";
      state.likedSortMode = "recent";
      state.likedArtists = [];
      state.likedAlbums = [];
      state.upcomingAlbums = [];
      state.collectionMediaLoaded = false;
      state.collectionSection = null;
      state.pendingLikedChanges.clear();
      state.pendingLikeEdits.clear();
      state.likedCount = 0;
      state.currentScreen = null;
      state.searchOpenedFromWave = false;
      syncSearchBackButton();
      state.lastNonSearchScreen = { kind: "collection" };
      state.lastSearchQuery = "";
      state.lastSearchResults = null;
      state.waveStarting = false;
      clearSearchBoxForNavigation();
      setPlayerMoreOpen(false);
      setMainVolumeOpen(false);
      setRightDrawer("none");
      renderPlayQueue();
      renderSidebarPlaylists();
      state.waveActive = false;
      state.pendingWaveSettings = null;
      finishLyricsOverlay();
      renderPlayback(null, 0, "idle");
      setActiveView("queue");
      el.appShell.classList.add("hidden");
      el.authScreen.classList.remove("hidden");
      el.tokenInput.value = "";
      break;
    case "offlineDownloadProgress":
      if (state.webFreeMode || payload.uid !== state.uid) break;
      if (["checking", "downloading", "saving"].includes(payload.stage)) {
        state.offlineDownloads.add(String(payload.trackId));
      } else {
        state.offlineDownloads.delete(String(payload.trackId));
        if (payload.stage === "completed") refreshOfflineLibrary();
      }
      syncOfflineControls();
      break;
    case "settingsUpdated":
      state.settings = payload.settings;
      el.settingCloseAction.value = closeActionValue(payload.settings);
      if (el.settingMiniOnTray) el.settingMiniOnTray.checked = Boolean(payload.settings.miniOnTrayMinimize);
      if (!scrobblerDirty) applyScrobblerFromSettings(payload.settings.scrobbler);
      const incomingEq = payload.settings.equalizer;
      if (incomingEq && eqTimer === null && (!pendingEq || sameEqualizer(incomingEq, pendingEq))) {
        state.eq = {
          preampDb: 0,
          balance: 0,
          stereoWidth: 1,
          crossfeedEnabled: false,
          ...incomingEq,
        };
        pendingEq = null;
      }
      state.quality = payload.settings.quality || "lossless";
      state.crossfadeSecs = payload.settings.crossfadeSecs ?? 4;
      state.playbackSpeed = payload.settings.playbackSpeed ?? 1.0;
      state.pitchSemitones = Number(payload.settings.pitchSemitones ?? 0);
      state.skipSilence = Boolean(payload.settings.skipSilence);
      state.deviceEqPresets = (payload.settings.deviceEqPresets && typeof payload.settings.deviceEqPresets === "object")
        ? payload.settings.deviceEqPresets
        : {};
      state.customEqPresets = Array.isArray(payload.settings.customEqPresets) ? payload.settings.customEqPresets : [];
      state.bookmarks = Array.isArray(payload.settings.bookmarks) ? payload.settings.bookmarks : [];
      state.liquidGlass = payload.settings.liquidGlass !== false;
      state.liquidGlassStrength = Number(payload.settings.liquidGlassStrength ?? 65);
      state.liquidGlassOpacity = Number(payload.settings.liquidGlassOpacity ?? 52);
      rebuildEqPresetMenu();
      renderPlaybackSpeed();
      renderTrackBookmarks();
      applyLiquidGlass();
      const wasWeb = state.webFreeMode;
      renderWebMode();
      if (wasWeb && !state.webFreeMode && state.profile) refreshOfflineLibrary();
      applySliderVolume(actualVolumeToSlider(payload.settings.volume), false);
      if (!discordIdDirty) el.settingDiscordId.value = payload.settings.discordClientId || "";
      const savedDiscord = payload.settings.discordPreferences;
      if (savedDiscord && (!pendingDiscordPreferences ||
          Object.keys(discordControls).every((key) => pendingDiscordPreferences[key] === savedDiscord[key]))) {
        discordPreferences = savedDiscord;
        pendingDiscordPreferences = null;
      }
      renderDiscordPreferences();
      renderQualityControls();
      renderCrossfadeControls();
      renderAudioDeviceOptions();
      if (!el.eqModal.classList.contains("hidden")) {
        renderEqualizerUi();
      }
      break;
    case "audioCacheStatus":
      audioCacheStatus = payload.status;
      renderAudioCacheSettings();
      break;
    case "discordStatus":
      state.discordStatus = payload;
      renderDiscordPreferences();
      break;
    case "waveSpectrum":
      if (waveMotion.subscribed && isWindowVisible()) {
        if (waveIsVisible()) waveVisual.setSpectrum(payload.spectrum);
        if (!el.eqModal.classList.contains("hidden")) setEqSpectrum(payload.spectrum);
        if (el.lyricsOverlay.open && !el.lyricsOverlay.classList.contains("is-closing")) {
          applyLyricsReactiveTint(payload.spectrum);
        }
        window.dispatchEvent(new CustomEvent("ym:spectrum", { detail: payload.spectrum }));
      }
      break;
    case "waveState":
      state.waveActive = Boolean(payload.active);
      state.waveStarting = false;
      state.waveFilters = { ...DEFAULT_WAVE_FILTERS, ...payload.filters };
      state.waveStation = payload.station || null;
      if (!state.waveStation || state.waveStation.seeds.join(",") === "user:onyourwave") state.wavePin = null;
      else if (state.pendingWaveSettings?.item && state.pendingWaveSettings.requestId === payload.requestId
          && state.pendingWaveSettings.item.seeds.join(",") === state.waveStation.seeds.join(",")) {
        state.wavePin = state.pendingWaveSettings.item;
      }
      renderPlaybackOptions();
      renderMobilePlayerHeading();
      if (state.pendingWaveSettings?.requestId === payload.requestId) {
        state.pendingWaveSettings = null;
      }
      renderWaveView();
      break;
    case "playbackOptions":
      state.repeatMode = payload.repeat;
      state.shuffle = payload.shuffle;
      renderPlaybackOptions();
      break;
    case "queueUpdated":
      state.queueTracks = payload.tracks || [];
      state.currentIndex = payload.currentIndex;
      state.nextTrack = payload.nextTrack || null;
      state.queueRevision = payload.revision;
      scheduleNextCoverPreload();
      if (state.rightDrawer === "queue") renderPlayQueue(false);
      if (isMobilePlayerOpen() && !mp.queueSheet.classList.contains("hidden")) {
        renderMobileQueueSheet(false);
      }
      break;
    case "viewTracksLoaded": {
      let tracks = payload.tracks || [];
      if (payload.source === "liked" && payload.requestId === state.likedRequestId
          && payload.requestId !== state.appliedLikedRequestId) {
        state.appliedLikedRequestId = payload.requestId;
        tracks = applyLikedCatalog(tracks, true);
        saveCatalogSnapshot("liked", { tracks });
      }
      if (state.currentView === "queue" && payload.requestId === state.browseRequestId && payload.source === state.activeBrowseSource
          && payload.requestId !== state.appliedBrowseRequestId) {
        state.appliedBrowseRequestId = payload.requestId;
        if (state.currentScreen?.kind === "artist") {
          const previous = state.browseTracks.length;
          state.browseTracks = payload.page > 0 ? appendUniqueItems(state.browseTracks, tracks) : tracks;
          state.browseHasMore = payload.hasMore && (payload.page === 0 || state.browseTracks.length > previous);
          state.browsePage = payload.page;
        } else {
          state.playlistView = payload.playlist ?? null;
          state.browseTracks = payload.source === "liked"
            ? tracks.filter((track) => state.likedIds.has(String(track.id)))
            : tracks;
          if (payload.source === "liked" || payload.source.startsWith("playlist:")) {
            saveCatalogSnapshot(payload.source, {
              tracks: state.browseTracks,
              playlist: state.playlistView,
            });
          }
        }
        renderTracks();
        if (pendingExportPlaylist && payload.source === pendingExportPlaylist.source) {
          const exportTitle = pendingExportPlaylist.title;
          pendingExportPlaylist = null;
          runExportTracks(exportTitle, state.browseTracks);
        }
        if (payload.source.startsWith("album:") && state.currentScreen?.kind === "album") {
          const derivedCover = albumCoverUri(state.currentScreen.album);
          if (derivedCover && !state.currentScreen.album.coverUri) {
            state.currentScreen.album.coverUri = derivedCover;
          }
          const albumPin = pinFromAlbum(state.currentScreen.album);
          if (albumPin) syncPinnedMetadataAndApiPins([{ item: albumPin }]);
          syncHeroPinButton();
          syncHeroHeader();
        } else if (payload.source.startsWith("artist:") && state.currentScreen?.kind === "artist") {
          const fallbackCover = tracks[0]?.coverUri || tracks[0]?.albums?.[0]?.coverUri || "";
          const artistPin = pinFromArtist({
            ...state.currentScreen.artist,
            coverUri: artistAvatarUri(state.currentScreen.artist) || fallbackCover,
          });
          if (artistPin) syncPinnedMetadataAndApiPins([{ item: artistPin }]);
          syncHeroPinButton();
        }
      }
      break;
    }
    case "playlistsPreview":
      if (payload.requestId !== state.playlistRequestId || state.playlistsReady) break;
      syncPlaylistGroups(payload.playlists || [], state.likedPlaylists);
      updatePlaylistList();
      if (state.currentScreen?.kind === "playlist") syncHeroHeader();
      if (isMobilePlayerOpen()) renderMobilePlayerPlaylists();
      if (!el.contextMenu.classList.contains("hidden") && !el.ctxPlaylistsSubmenu.classList.contains("hidden")) {
        renderTrackPlaylistOptions(state.contextTrack);
      }
      break;
    case "playlistsLoaded":
      if (payload.requestId !== state.playlistRequestId) break;
      state.playlistsReady = true;
      syncPlaylistGroups(payload.playlists || [], payload.likedPlaylists || []);
      saveCatalogSnapshot("playlists", { created: state.createdPlaylists, liked: state.likedPlaylists });
      syncPinnedMetadataAndApiPins(state.playlists.map((pl) => ({ item: pinFromPlaylist(pl), isPinned: pl.isPinned })));
      updatePlaylistList();
      if (state.currentScreen?.kind === "playlist") syncHeroHeader();
      if (isMobilePlayerOpen()) renderMobilePlayerPlaylists();
      if (!el.contextMenu.classList.contains("hidden") && !el.ctxPlaylistsSubmenu.classList.contains("hidden")) {
        renderTrackPlaylistOptions(state.contextTrack);
      }
      break;
    case "collectionMediaLoaded":
      if (payload.requestId !== state.collectionRequestId) break;
      state.collectionRequestId = null;
      state.collectionMediaLoaded = true;
      state.likedArtists = payload.artists || [];
      syncMobilePlayerArtistLike();
      syncHeroLikeButton();
      state.likedAlbums = payload.albums || [];
      state.upcomingAlbums = payload.upcomingAlbums || [];
      saveCatalogSnapshot("collection-media", {
        artists: state.likedArtists,
        albums: state.likedAlbums,
        upcomingAlbums: state.upcomingAlbums,
      });
      syncPinnedMetadataAndApiPins(
        [...state.likedAlbums, ...state.upcomingAlbums].map((album) => ({
          item: pinFromAlbum(album),
          isPinned: album.isPinned,
        })),
      );
      renderCollectionRefreshState();
      if (state.currentView === "collection") {
        renderCollectionArtists();
        renderCollectionAlbums();
      } else if (state.currentView === "queue") {
        syncHeroHeader();
      }
      break;
    case "playlistTracksChanged":
      deleteCatalogSnapshot(`playlist:${payload.uid}:${payload.kind}`);
      refreshOpenPlaylist(payload);
      break;
    case "searchResults":
      if (state.currentView === "search" && payload.requestId === state.searchRequestId && state.currentScreen?.kind === "search") {
        state.searchRequestId = null;
        const screen = state.currentScreen;
        const incoming = payload.results || {};
        const previous = screen.results;
        screen.page = payload.page;
        if (payload.page > 0 && previous) {
          const merged = {
            tracks: appendUniqueItems(previous.tracks, incoming.tracks),
            albums: appendUniqueItems(previous.albums, incoming.albums),
            artists: appendUniqueItems(previous.artists, incoming.artists),
            playlists: appendUniqueItems(previous.playlists, incoming.playlists, playlistKey),
          };
          merged.hasMore = incoming.hasMore && Object.keys(merged).some((key) => merged[key].length > previous[key].length);
          const scrollTop = el.searchPanel.scrollTop;
          renderSearchResults(merged);
          el.searchPanel.scrollTop = scrollTop;
          syncVirtualTrackListsIn(el.searchPanel);
        } else {
          renderSearchResults(incoming);
        }
      }
      break;
    case "landingLoaded":
      finishLandingRequest(payload.requestId, payload.feed);
      break;
    case "landingPreview":
      if (state.landingRequestId === payload.requestId && !state.landingFeed && payload.feed) {
        state.landingFeed = payload.feed;
        showLandingStatus("Обновление…");
        renderLanding(payload.feed);
      }
      break;
    case "requestFailed":
      if (payload.requestId === state.landingRequestId) {
        finishLandingRequest(payload.requestId, null, payload.message);
        break;
      }
      for (const key of ["browseRequestId", "likedRequestId", "playlistRequestId", "collectionRequestId", "searchRequestId", "autoplayRequestId"]) {
        if (payload.requestId === state[key]) {
          state[key] = null;
          // Один запрос «Мне нравится» одновременно наполняет раздел и обновляет лайки.
          if (key === "browseRequestId" && payload.requestId === state.likedRequestId) {
            state.likedRequestId = null;
          }
          if (key === "collectionRequestId") renderCollectionRefreshState();
          syncPaginationControls();
          syncOfflinePlaylistControls();
          showError(payload.message);
          break;
        }
      }
      break;
    case "trackLikeUpdated": {
      const trackId = String(payload.trackId);
      const pending = state.pendingLikeEdits.get(trackId);
      if (pending && pending.liked !== payload.liked) break;
      const track = pending?.track ?? [state.currentTrack, ...state.queueTracks, ...state.likedTracks, ...state.browseTracks]
        .find((item) => item?.id != null && String(item.id) === trackId);
      const change = { liked: payload.liked, track };
      rememberTrackLike(trackId, change);
      applyTrackLike(trackId, change);
      if (payload.liked && !track && state.currentView === "queue" && state.activeBrowseSource === "liked"
          && !state.browseTracks.some((item) => String(item.id) === trackId)) {
        requestBrowse("load_liked", { autoplay: false }, true);
      }
      break;
    }
    case "lyricsLoaded":
      if (lyricsTargetTrack()?.id === payload.trackId) {
        renderLyricsContent(payload.lyrics, payload.parsed ?? null, Boolean(payload.plusRequired));
      }
      break;
    case "playbackPosition":
      renderPosition(payload.positionMs);
      break;
    case "abLoopUpdated":
      state.abLoop = { startMs: payload.startMs ?? null, endMs: payload.endMs ?? null };
      renderAbLoopUi();
      break;
    case "localFilesUpdated":
      state.localFiles = Array.isArray(payload.tracks) ? payload.tracks : [];
      if (state.localFolderMode) {
        refreshLocalFolderData().then(() => {
          if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
        });
      } else {
        state.localFolderGroups = [];
        if (state.currentScreen?.kind === "offline" && state.offlineTab === "local") renderOfflineTracks();
      }
      break;
    case "playbackState":
      state.nextTrack = payload.track ? (payload.nextTrack ?? null) : null;
      renderPlayback(payload.track, payload.positionMs, payload.phase);
      syncSidebarPinnedActive();
      scheduleNextCoverPreload();
      break;
    case "streamFormat":
      state.streamFormat = payload.format || null;
      syncQualityBadge();
      break;
    case "info":
      showToast(payload.message, true);
      break;
    case "error":
      if (state.waveStarting) {
        state.waveStarting = false;
        renderWaveView();
      }
      showError(payload.message);
      break;
  }
}).then(() => invoke("sync_ui"));

listen("ym://volume-changed", ({ payload }) => {
  if (typeof payload === "number") applySliderVolume(actualVolumeToSlider(payload), false);
}).catch(console.warn);

window.__ymHandleAndroidBack = () => {
  if (mobileHooks.handleAndroidBack) {
    return mobileHooks.handleAndroidBack();
  }
  if (!el.contextMenu.classList.contains("hidden")) {
    hideContextMenu();
    return true;
  }
  if (!el.playlistMenu.classList.contains("hidden")) {
    closePlaylistMenu(false);
    return true;
  }
  if (mobileApp && !islandPanel.hidden) {
    setMediaIslandOpen(false);
    return true;
  }
  if (isProfilePopoverOpen()) {
    closeProfilePopover(false);
    return true;
  }
  if (el.wavePills.matches(":popover-open")) {
    closeWaveSettings(true);
    return true;
  }
  if (el.lyricsOverlay.open) {
    closeLyricsOverlay();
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
  if (el.settingsModal.open) {
    el.settingsModal.close();
    return true;
  }
  if (el.legalDialog.open) {
    if (disclaimerAccepted) {
      el.legalDialog.close();
      return true;
    }
    return false;
  }
  if (!el.eqModal.classList.contains("hidden")) {
    if (isEqPresetMenuOpen()) closeEqPresetMenu(false);
    else closeSoundSettings();
    return true;
  }
  if (isMobilePlayerOpen()) {
    if (!mp.queueSheet.classList.contains("hidden")) closeMobileQueueSheet();
    else if (mp.playlistSheet && !mp.playlistSheet.classList.contains("hidden")) closeMobilePlaylistSheet();
    else if (!mp.sleepSheet.classList.contains("hidden")) closeMobileSleepSheet();
    else closeMobilePlayer(false);
    return true;
  }
  if (!el.playerMoreMenu.classList.contains("hidden")) {
    setPlayerMoreOpen(false);
    return true;
  }
  if (state.rightDrawer !== "none") {
    setRightDrawer("none");
    return true;
  }
  if (!el.appShell.classList.contains("hidden")) {
    const kind = state.currentScreen?.kind;
    if (kind === "offline" && state.activeBrowseSource !== "offline") {
      openScreen({ kind: "offline" });
      return true;
    }
    if (kind === "search" && state.searchOpenedFromWave) {
      state.searchOpenedFromWave = false;
      clearSearchBoxForNavigation();
      openScreen({ kind: "wave" });
      return true;
    }
    if (["artist", "album", "playlist", "liked", "recent", "search", "searchTracks"].includes(kind)
        || (kind === "collection" && state.collectionSection !== null)) {
      openScreen({ kind: "collection" });
      return true;
    }
  }
  return false;
};

if (el.btnMultiClear) el.btnMultiClear.onclick = () => clearTrackSelection();

if (el.btnMultiEnqueue) el.btnMultiEnqueue.onclick = enqueueSelectedTracks;
if (el.btnMultiOffline) el.btnMultiOffline.onclick = downloadSelectedOfflineTracks;

if (el.btnMultiPlaylist && el.multiPlaylistMenu) {
  el.btnMultiPlaylist.onclick = (event) => {
    event.stopPropagation();
    const opening = el.multiPlaylistMenu.classList.contains("hidden");
    if (!opening) {
      closeMultiPlaylistMenu();
      return;
    }
    const buttons = buildBatchPlaylistButtons(closeMultiPlaylistMenu);
    if (!buttons) {
      showToast("Локальные треки нельзя добавить в облачный плейлист", false);
      return;
    }
    el.multiPlaylistMenu.replaceChildren(...buttons);
    el.multiPlaylistMenu.classList.remove("hidden");
    el.btnMultiPlaylist.setAttribute("aria-expanded", "true");
  };
}

if (el.btnMultiRemove) el.btnMultiRemove.onclick = removeSelectedTracksBatch;

let paletteItems = [];
let paletteActiveIdx = 0;
let paletteLocalRankedCache = { query: "", poolRef: null, indices: [] };
let paletteLocalInFlight = null;
let paletteRemoteCache = { query: "", results: null };
let paletteRemoteTimer = null;
let paletteSearchSeq = 0;

function getPaletteTrackPool() {
  return [...state.browseTracks, ...state.likedTracks, ...state.localFiles, ...state.queueTracks];
}

function schedulePaletteSearch(queryRaw) {
  const q = (queryRaw || "").trim();
  clearTimeout(paletteRemoteTimer);
  if (q.length < 2) {
    paletteLocalRankedCache = { query: "", poolRef: null, indices: [] };
    paletteRemoteCache = { query: "", results: null };
    return;
  }

  const pool = getPaletteTrackPool();
  if ((!paletteLocalInFlight || paletteLocalInFlight.query !== q) && paletteLocalRankedCache.query !== q) {
    paletteLocalInFlight = { query: q };
    invoke("rank_palette_tracks", { tracks: pool, query: q, limit: 12 })
      .then((indices) => {
        if ((el.commandPaletteInput?.value || "").trim() !== q) return;
        paletteLocalRankedCache = { query: q, poolRef: pool, indices: Array.isArray(indices) ? indices : [] };
        if (el.commandPalette?.open) renderCommandPaletteList();
      })
      .catch(() => {})
      .finally(() => {
        if (paletteLocalInFlight?.query === q) paletteLocalInFlight = null;
      });
  }

  if (paletteRemoteCache.query !== q && state.uid !== null) {
    const seq = ++paletteSearchSeq;
    paletteRemoteTimer = setTimeout(() => {
      invoke("quick_search_catalog", { query: q })
        .then((results) => {
          if (seq !== paletteSearchSeq || (el.commandPaletteInput?.value || "").trim() !== q) return;
          paletteRemoteCache = { query: q, results: results || null };
          if (el.commandPalette?.open) renderCommandPaletteList();
        })
        .catch(() => {});
    }, 240);
  }
}

function buildCommandPaletteItems(queryRaw) {
  const qTrim = (queryRaw || "").trim();
  const q = qTrim.toLocaleLowerCase();
  const items = [];
  const add = (title, sub, kind, run) => {
    if (q && !`${title} ${sub} ${kind}`.toLocaleLowerCase().includes(q)) return;
    items.push({ title, sub, kind, run });
  };

  add("Моя волна", "Перейти к персональному потоку", "Экран", () => openScreen({ kind: "wave" }));
  add("Для вас", "Подборки и чарты", "Экран", () => openScreen({ kind: "landing" }));
  add("Коллекция", "Плейлисты, альбомы, исполнители", "Экран", () => openScreen({ kind: "collection" }));
  add("Мне нравится", "Любимые треки", "Экран", () => openScreen({ kind: "liked" }));
  add("История прослушиваний", "Недавно прослушанные треки", "Экран", () => openScreen({ kind: "recent" }));
  if (!state.webFreeMode) {
    add("Скачанные треки", "Офлайн-библиотека", "Экран", () => {
      state.offlineTab = "yandex";
      openScreen({ kind: "offline" });
    });
  }
  if (!mobileApp) {
    add("Локальные файлы (с ПК)", "MP3 / FLAC / M4A", "Экран", () => {
      state.offlineTab = "local";
      openScreen({ kind: "offline" });
    });
  }

  add("Пауза / Продолжить", state.currentTrack?.title || "Управление плеером", "Плеер", () => invoke("toggle_pause").catch(showError));
  add("Следующий трек", "Переключить вперёд", "Плеер", () => invoke("next_track").catch(showError));
  add("Предыдущий трек", "Переключить назад", "Плеер", () => invoke("prev_track").catch(showError));
  add("Перемешать очередь", state.shuffle ? "Сейчас включено" : "Сейчас выключено", "Плеер", () => invoke("toggle_shuffle").catch(showError));
  add("Режим повтора", `Текущий: ${state.repeatMode}`, "Плеер", () => el.btnRepeat.click());
  add("Выключить / включить звук", "Mute", "Плеер", () => toggleMute());
  if (state.currentTrack?.id) {
    add("Поставить закладку таймкода", `${state.currentTrack.title} · ${fmtTime(state.positionMs)}`, "Закладка", () => addBookmarkAtCurrentPosition(""));
    add("Петля A–B: точка A", `Установить A на ${fmtTime(state.positionMs)} ([)`, "Петля A–B", () => setAbPointA());
    add("Петля A–B: точка B", `Установить B на ${fmtTime(state.positionMs)} (])`, "Петля A–B", () => setAbPointB());
    if (state.abLoop?.startMs !== null || state.abLoop?.endMs !== null) {
      add("Петля A–B: сбросить", "Отключить зацикливание отрезка (\\)", "Петля A–B", () => clearAbLoop());
    }
    add("Текст песни", state.currentTrack.title, "Окно", () => openLyricsOverlay());
  }
  add("Эквалайзер и звук", "Пресеты, 10 полос, качество, устройства", "Окно", () => openSoundSettings());
  add("Очередь воспроизведения", `${state.queueTracks.length} треков`, "Панель", () => setRightDrawer(state.rightDrawer === "queue" ? "none" : "queue"));
  add("Настройки", "Интерфейс, жидкое стекло, звук, скробблинг", "Окно", () => openSettingsModal());
  if (!mobileApp) {
    add("Мини-плеер", "Открыть / закрыть компактное окно", "Окно", () => invoke("toggle_mini_player").catch(showError));
    add("Жидкое стекло (Liquid Glass)", state.liquidGlass ? "Сейчас включено" : "Сейчас выключено", "Вид", () => {
      state.liquidGlass = !state.liquidGlass;
      applyLiquidGlass();
      invoke("set_liquid_glass", { enabled: state.liquidGlass }).catch(showError);
    });
    add("Импорт плейлиста (.m3u8 / .txt)", "Создать плейлист из файла", "Импорт", () => el.btnImportPlaylist?.click());
    if (state.queueTracks.length) {
      add("Экспорт текущей очереди (.m3u8 / .txt)", `${state.queueTracks.length} треков`, "Экспорт", () => runExportTracks("Очередь", state.queueTracks));
      const yandexQueue = state.queueTracks.filter((t) => t?.id && !String(t.id).startsWith("local:"));
      if (yandexQueue.length) {
        add("Сохранить очередь как плейлист", `${yandexQueue.length} треков`, "Плейлист", () => openPlaylistDialog(null, yandexQueue));
      }
    }
    if (state.currentView === "queue" && state.browseTracks.length) {
      add("Экспорт открытого списка (.m3u8 / .txt)", el.queueTitle?.textContent || "Плейлист", "Экспорт", () => runExportTracks(el.queueTitle?.textContent || "Плейлист", state.browseTracks));
    }
  }

  for (const speed of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
    add(`Скорость воспроизведения: ${speed}×`, Math.abs(state.playbackSpeed - speed) < 0.01 ? "Активна" : "Pitch-preserving WSOLA", "Скорость", () => {
      state.playbackSpeed = speed;
      renderPlaybackSpeed();
      invoke("set_playback_speed", { speed }).catch(showError);
    });
  }
  add("Пропуск цифровой тишины", state.skipSilence ? "Сейчас включён" : "Сейчас выключен", "Звук", () => {
    state.skipSilence = !state.skipSilence;
    syncSoundFxControls();
    invoke("set_skip_silence", { enabled: state.skipSilence }).catch(showError);
  });
  add("Crossfeed для наушников", state.eq.crossfeedEnabled ? "Сейчас включён" : "Сейчас выключен", "Звук", () => {
    state.eq.crossfeedEnabled = !state.eq.crossfeedEnabled;
    syncSoundFxControls();
    pushEqualizer();
  });
  if (Math.abs(state.pitchSemitones || 0) >= 0.01) {
    add("Сбросить высоту тона (Pitch Shift)", `Текущий сдвиг: ${formatPitchText(state.pitchSemitones)}`, "Звук", () => {
      state.pitchSemitones = 0;
      syncSoundFxControls();
      pushPitchSemitones(0);
    });
  }

  for (const name of [...Object.keys(EQ_PRESETS), ...allCustomEqPresets().map((p) => p.name)]) {
    add(`Эквалайзер: ${name}`, state.eq.presetName === name ? "Активный пресет" : "Применить профиль", "Эквалайзер", () => selectEqPreset(name));
  }

  for (const genre of WAVE_GENRES) {
    add(`Волна по жанру: ${genre.label}`, "Запустить Мою волну", "Волна", () => {
      const station = buildGenreWaveStation(genre.tag, genre.label);
      openScreen({ kind: "wave" });
      applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, station);
    });
  }

  for (const pl of state.playlists) {
    add(pl.title || "Плейлист", pl.owner?.name || (isOwnPlaylist(pl) ? "Мой плейлист" : "Плейлист"), "Плейлист", () => openPlaylist(pl, false));
  }

  if (q.length >= 2) {
    const addedIds = new Set();
    if (paletteLocalRankedCache.query === qTrim && Array.isArray(paletteLocalRankedCache.poolRef)) {
      for (const idx of paletteLocalRankedCache.indices) {
        const track = paletteLocalRankedCache.poolRef[idx];
        const tid = String(track?.id || "");
        if (!tid || addedIds.has(tid)) continue;
        addedIds.add(tid);
        const artists = (track.artists || []).map((a) => a.name).filter(Boolean).join(", ");
        items.push({
          title: track.title || "Трек",
          sub: artists || "Включить трек",
          kind: tid.startsWith("local:") ? "Локальный" : "Библиотека",
          run: () => invoke("play_tracks", { tracks: [track], startIndex: 0 }).catch(showError),
        });
      }
    }

    if (paletteRemoteCache.query === qTrim && paletteRemoteCache.results) {
      const res = paletteRemoteCache.results;
      for (const artist of (res.artists || []).slice(0, 3)) {
        items.push({
          title: artist.name || "Исполнитель",
          sub: "Открыть страницу исполнителя",
          kind: "Каталог · Артист",
          run: () => openArtistPage(artist),
        });
      }
      for (const album of (res.albums || []).slice(0, 3)) {
        const by = (album.artists || []).map((a) => a.name).filter(Boolean).join(", ");
        items.push({
          title: album.title || "Альбом",
          sub: by || "Открыть альбом",
          kind: "Каталог · Альбом",
          run: () => openAlbumPage(album),
        });
      }
      for (const track of (res.tracks || []).slice(0, 8)) {
        const tid = String(track?.id || "");
        if (!tid || addedIds.has(tid)) continue;
        addedIds.add(tid);
        const artists = (track.artists || []).map((a) => a.name).filter(Boolean).join(", ");
        items.push({
          title: track.title || "Трек",
          sub: artists || "Включить из поиска",
          kind: "Каталог · Трек",
          run: () => invoke("play_tracks", { tracks: [track], startIndex: 0 }).catch(showError),
        });
      }
    }
  }

  return items.slice(0, 60);
}

function renderCommandPaletteList() {
  if (!el.commandPaletteList) return;
  paletteItems = buildCommandPaletteItems(el.commandPaletteInput?.value || "");
  if (paletteActiveIdx >= paletteItems.length) paletteActiveIdx = Math.max(0, paletteItems.length - 1);
  if (!paletteItems.length) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.style.cssText = "padding:14px 12px;font-size:13px;";
    empty.textContent = "Ничего не найдено";
    el.commandPaletteList.replaceChildren(empty);
    return;
  }
  const nodes = paletteItems.map((item, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cmd-item";
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(idx === paletteActiveIdx));
    const main = document.createElement("span");
    main.className = "cmd-item-main";
    const t = document.createElement("span");
    t.className = "cmd-item-title";
    t.textContent = item.title;
    main.appendChild(t);
    if (item.sub) {
      const s = document.createElement("span");
      s.className = "cmd-item-sub";
      s.textContent = item.sub;
      main.appendChild(s);
    }
    const kind = document.createElement("span");
    kind.className = "cmd-item-kind";
    kind.textContent = item.kind;
    btn.append(main, kind);
    btn.onclick = () => {
      el.commandPalette?.close();
      item.run();
    };
    return btn;
  });
  el.commandPaletteList.replaceChildren(...nodes);
}

function openCommandPalette() {
  if (!el.commandPalette || mobileApp || el.appShell.classList.contains("hidden")) return;
  closeProfilePopover(false);
  hideContextMenu();
  closePlaylistMenu();
  setPlayerMoreOpen(false);
  if (el.commandPaletteInput) el.commandPaletteInput.value = "";
  paletteActiveIdx = 0;
  renderCommandPaletteList();
  if (!el.commandPalette.open) el.commandPalette.showModal();
  el.commandPaletteInput?.focus();
}

if (el.btnCommandPalette) {
  el.btnCommandPalette.onclick = () => openCommandPalette();
}

if (el.commandPaletteInput) {
  el.commandPaletteInput.oninput = () => {
    paletteActiveIdx = 0;
    schedulePaletteSearch(el.commandPaletteInput.value);
    renderCommandPaletteList();
  };
  el.commandPaletteInput.onkeydown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (paletteItems.length) {
        paletteActiveIdx = (paletteActiveIdx + 1) % paletteItems.length;
        renderCommandPaletteList();
        el.commandPaletteList?.children[paletteActiveIdx]?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (paletteItems.length) {
        paletteActiveIdx = (paletteActiveIdx - 1 + paletteItems.length) % paletteItems.length;
        renderCommandPaletteList();
        el.commandPaletteList?.children[paletteActiveIdx]?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = paletteItems[paletteActiveIdx];
      if (item) {
        el.commandPalette?.close();
        item.run();
      }
    }
  };
}
if (el.commandPalette) {
  el.commandPalette.addEventListener("click", (event) => {
    if (event.target === el.commandPalette) el.commandPalette.close();
  });
}

window.__ymAppBridge = {
  el,
  mp,
  state,
  invoke,
  mobileApp,
  openScreen,
  applySliderVolume,
  dislikeCurrentTrack,
  launchPinnedWave,
  toggleTrackLike,
  copyShareLink,
  showToast,
  showError,
  syncActiveLyric,
  openLyricsOverlay,
  closeLyricsOverlay,
  isEditableTarget,
  renderLyricsContent,
  renderTracks,
  syncVirtualTrackListsIn,
  openCommandPalette,
  openSettingsModal,
  setPlayerMoreOpen,
  clearTrackSelection,
  runExportTracks,
  syncSoundSettingsUi: () => {
    renderQualityControls();
    renderAudioDeviceOptions();
    refreshAudioDevices();
    renderEqualizerUi();
    syncEqualizerButtonUi();
  },
  addBookmarkAtCurrentPosition,
  setAbPointA,
  setAbPointB,
  clearAbLoop,
  refreshBrowseFilter: () => {
    browseFilterCache = { query: "", tracksRef: null, indices: null };
    clearTrackSelection();
    renderTracks();
  },
};

if (mobileApp) {
  window.__ymMobileBridge = {
    el,
    mp,
    state,
    invoke,
    mobileApp,
    androidApp,
    iosApp,
    compactViewport,
    openScreen,
    selectSettingsTab,
    openSoundSettings,
    closeSoundSettings,
    openProfilePopover,
    closeProfilePopover,
    isProfilePopoverOpen,
    hideContextMenu,
    closePlaylistMenu,
    isEqPresetMenuOpen,
    closeEqPresetMenu,
    closeWaveSettings,
    closeLyricsOverlay,
    openMobilePlayer,
    closeMobilePlayer,
    isMobilePlayerOpen,
    closeMobileQueueSheet,
    openMobilePlaylistSheet,
    closeMobilePlaylistSheet,
    openMobileSleepSheet,
    closeMobileSleepSheet,
    setPlayerMoreOpen,
    setRightDrawer,
    loadCurrentLyrics,
    syncActiveLyric,
    syncVirtualTrackListsIn,
    syncWaveAnimation,
    syncSnowfall,
    renderPosition,
    clearSearchBoxForNavigation,
    refreshOfflineLibrary,
    editQueue,
    openAlbumPage,
    openArtistPage,
    openPlaylist,
    reorderPinnedSidebarItems,
    isDisclaimerAccepted: () => disclaimerAccepted,
    showToast,
    showError,
    trackCoverUrl,
    shareTrack,
  };
}
