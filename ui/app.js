// Интерфейс YM Desktop. Автор проекта — awiex.
const { getVersion } = window.__TAURI__.app;
const { convertFileSrc, invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const androidApp = /Android/i.test(navigator.userAgent);
const compactViewport = window.matchMedia("(max-width: 768px)");
document.documentElement.toggleAttribute("data-desktop", !androidApp);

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
  currentScreen: null,
  lastSearchQuery: "",
  lastSearchResults: null,
  rightDrawer: "none",
  coverColorKey: null,
  discordStatus: null,
  lastNonZeroVolumePct: 66,
  lyricsTrackId: null,
  lyrics: { synced: false, lines: [] },
  activeLyricIndex: -1,
  quality: "lossless",
  webFreeMode: false,
  eq: {
    enabled: true,
    normalizeVolume: false,
    preampDb: 0,
    presetName: "По умолчанию",
    bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  settings: null,
  profile: null,
  autostartEnabled: false,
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
  clearOfflineDialog: document.getElementById("clear-offline-dialog"),
  offlinePlaylists: document.getElementById("offline-playlists"),
  offlineEmpty: document.getElementById("offline-empty"),
  offlinePlaylistProgress: document.getElementById("offline-playlist-progress"),
  ctxOffline: document.getElementById("ctx-offline"),
  navCollection: document.getElementById("nav-collection"),
  playlistsList: document.getElementById("playlists-list"),
  rpcDot: document.getElementById("rpc-dot"),
  rpcLabel: document.getElementById("rpc-label"),
  searchInput: document.getElementById("search-input"),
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
  collectionSubtitle: document.getElementById("collection-subtitle"),
  btnRefreshCollection: document.getElementById("btn-refresh-collection"),
  collectionLikedSection: document.getElementById("collection-liked-section"),
  btnCollectionOpenLiked: document.getElementById("btn-collection-open-liked"),
  collectionLikedCount: document.getElementById("collection-liked-count"),
  btnCollectionPlayLiked: document.getElementById("btn-collection-play-liked"),
  collectionLikedGrid: document.getElementById("collection-liked-grid"),
  collectionLikedEmpty: document.getElementById("collection-liked-empty"),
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
  heroKicker: document.getElementById("hero-kicker"),
  queueTitle: document.getElementById("queue-title"),
  queueCount: document.getElementById("queue-count"),
  btnLikedBack: document.getElementById("btn-liked-back"),
  likedToolbar: document.getElementById("liked-toolbar"),
  likedFilterInput: document.getElementById("liked-filter-input"),
  likedSortSelect: document.getElementById("liked-sort-select"),
  likedFilterEmpty: document.getElementById("liked-filter-empty"),
  btnHeroPlay: document.getElementById("btn-hero-play"),
  btnMoreArtistTracks: document.getElementById("btn-more-artist-tracks"),
  btnCreatePlaylist: document.getElementById("btn-create-playlist"),
  btnPinHero: document.getElementById("btn-pin-hero"),
  btnDeletePlaylist: document.getElementById("btn-delete-playlist"),
  playlistMenu: document.getElementById("playlist-menu"),
  playlistMenuPlay: document.getElementById("playlist-menu-play"),
  playlistMenuPin: document.getElementById("playlist-menu-pin"),
  playlistMenuMoveUp: document.getElementById("playlist-menu-move-up"),
  playlistMenuMoveDown: document.getElementById("playlist-menu-move-down"),
  playlistMenuDownload: document.getElementById("playlist-menu-download"),
  playlistMenuShare: document.getElementById("playlist-menu-share"),
  playlistMenuDelete: document.getElementById("playlist-menu-delete"),
  playlistDialog: document.getElementById("playlist-dialog"),
  playlistDialogForm: document.getElementById("playlist-dialog-form"),
  playlistDialogTitle: document.getElementById("playlist-dialog-title"),
  playlistCreateFields: document.getElementById("playlist-create-fields"),
  playlistName: document.getElementById("playlist-name"),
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
  btnClearPlayQueue: document.getElementById("btn-clear-play-queue"),
  playQueueBody: document.getElementById("play-queue-body"),
  btnPlayQueue: document.getElementById("btn-play-queue"),
  btnClosePlayQueue: document.getElementById("btn-close-play-queue"),
  lyricsOverlay: document.getElementById("lyrics-overlay"),
  lyricsOverlayCopy: document.getElementById("lyrics-overlay-copy"),
  btnExpandLyrics: document.getElementById("btn-expand-lyrics"),
  btnMinimizeLyrics: document.getElementById("btn-minimize-lyrics"),
  npOpenLyrics: document.getElementById("np-open-lyrics"),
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
  desktopPlayerTools: document.querySelector(".desktop-player-tools"),
  desktopPlayerLyrics: document.getElementById("desktop-player-lyrics"),
  desktopPlayerQueue: document.getElementById("desktop-player-queue"),
  desktopPlayerShuffle: document.getElementById("desktop-player-shuffle"),
  desktopPlayerRepeat: document.getElementById("desktop-player-repeat"),
  trackCapsuleTime: document.querySelector(".track-capsule-time"),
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
  btnPlayerAlbum: document.getElementById("btn-player-album"),
  btnPlayerAddToPlaylist: document.getElementById("btn-player-add-to-playlist"),
  btnPlayerOffline: document.getElementById("btn-player-offline"),
  btnPlayerArtist: document.getElementById("btn-player-artist"),
  seekWrap: document.getElementById("seek-wrap"),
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
  ctxEnqueue: document.getElementById("ctx-enqueue"),
  ctxArtist: document.getElementById("ctx-artist"),
  ctxAlbum: document.getElementById("ctx-album"),
  ctxCopy: document.getElementById("ctx-copy"),
  ctxRemovePlaylistTrack: document.getElementById("ctx-remove-playlist-track"),
  ctxPlaylistTrigger: document.getElementById("ctx-playlist-trigger"),
  ctxPlaylistsSubmenu: document.getElementById("ctx-playlists-submenu"),
  btnEq: document.getElementById("btn-eq"),
  eqModal: document.getElementById("eq-modal"),
  btnCloseEq: document.getElementById("btn-close-eq"),
  eqQualityGroup: document.getElementById("eq-quality-group"),
  eqEnabled: document.getElementById("eq-enabled"),
  eqNormalize: document.getElementById("eq-normalize"),
  eqPresets: document.getElementById("eq-presets"),
  eqPresetsValue: document.getElementById("eq-presets-value"),
  eqPresetsMenu: document.getElementById("eq-presets-menu"),
  eqCurveSvg: document.getElementById("eq-curve-svg"),
  eqBands: document.getElementById("eq-bands"),
  eqLevel: document.getElementById("eq-level"),
  eqLevelValue: document.getElementById("eq-level-value"),
  settingsModal: document.getElementById("settings-modal"),
  btnSettingsBack: document.getElementById("btn-settings-back"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  btnOpenLogs: document.getElementById("btn-open-logs"),
  settingDiscordId: document.getElementById("setting-discord-id"),
  discordIdForm: document.getElementById("discord-id-form"),
  discordIdFeedback: document.getElementById("discord-id-feedback"),
  btnResetDiscordId: document.getElementById("btn-reset-discord-id"),
  rpcEnabled: document.getElementById("rpc-enabled"),
  rpcPaused: document.getElementById("rpc-paused"),
  rpcDetails: document.getElementById("rpc-details"),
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
  settingAutostart: document.getElementById("setting-autostart"),
  settingCloseAction: document.getElementById("setting-close-action"),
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
  shareBtn: document.getElementById("mobile-player-share"),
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
  repeatLabel: document.getElementById("mobile-player-repeat-label"),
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
  sleepOptions: [...document.querySelectorAll("[data-sleep-option]")],
};

const mobileArtistBriefCache = new Map();
const mobileArtistBriefInflight = new Map();
const mobileWaveAvgColorCache = new Map();
const mobileSimilarCache = new Map();
const mobileTrackAddedPlaylists = new Map();
const mobileListenerFormat = new Intl.NumberFormat("ru-RU");
let mobileCurrentArtist = null;
let mobileDetailsRequestId = 0;
let mobileWaveWasPlaying = false;
let mobileWaveStageRequestId = 0;
let mobileWaveStageKey = "";
let mobileClosingTimer = null;
let mobileSleepMode = null;
let mobileSleepDeadline = null;
let mobileSleepTimerId = null;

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
      if (brief) mobileArtistBriefCache.set(id, brief);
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

function trackCoverUrl(track, size = 200) {
  const local = state.offlineTracks.get(String(track?.id))?.coverPath;
  return local ? convertFileSrc(local) : coverUrl(track?.coverUri || track?.albums?.[0]?.coverUri, size);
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

function clearSearchBoxForNavigation() {
  clearTimeout(searchTimer);
  state.searchRequestId = null;
  el.searchInput.value = "";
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

function openScreen(screen) {
  closeMobilePlayer(true);
  if (state.webFreeMode && screen.kind === "offline") screen = { kind: "landing" };
  closeProfilePopover(false);
  hideContextMenu();
  closePlaylistMenu();
  state.currentScreen = screen;
  state.browseRequestId = null;
  state.browsePage = 0;
  state.browseHasMore = false;
  state.playlistView = null;
  el.btnLikedBack.classList.toggle("hidden", screen.kind !== "liked");
  el.likedToolbar.classList.toggle("hidden", screen.kind !== "liked");
  if (screen.kind !== "liked") el.likedFilterEmpty.classList.add("hidden");
  el.btnDeletePlaylist.classList.toggle("hidden", screen.kind !== "playlist" || !isOwnPlaylist(screen.pl));
  el.btnClearOffline.classList.toggle("hidden", screen.kind !== "offline" || Boolean(screen.savedPlaylist));
  el.offlinePlaylists.classList.add("hidden");
  el.offlineEmpty.classList.add("hidden");
  el.btnHeroPlay.textContent = (screen.kind === "offline" || screen.kind === "liked") ? "Слушать всё" : "Слушать";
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
      state.activeBrowseSource = "liked";
      el.heroKicker.textContent = "Коллекция";
      el.queueTitle.textContent = "Мне нравится";
      syncLikedFilterUi();
      setViewAmbient("liked");
      setActiveView("queue");
      if (state.likedTracks.length) {
        state.browseTracks = state.likedTracks.filter((track) => state.likedIds.has(String(track.id)));
        renderTracks();
        requestBrowse("load_liked", { autoplay: false }, true);
      } else {
        requestBrowse("load_liked", { autoplay: false });
      }
      break;
    case "offline":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      el.navOffline.classList.add("active");
      if (screen.savedPlaylist) {
        state.activeBrowseSource = savedPlaylistKey(screen.savedPlaylist);
        el.heroKicker.textContent = "Скачанный плейлист";
        el.queueTitle.textContent = screen.savedPlaylist.title || "Скачанный плейлист";
      } else {
        state.activeBrowseSource = "offline";
        el.heroKicker.textContent = "На устройстве";
        el.queueTitle.textContent = "Скачанное";
      }
      setViewAmbient("collection");
      setActiveView("queue");
      renderOfflineTracks();
      refreshOfflineLibrary();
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
    case "playlist":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.activePlaylistKey = `${screen.pl.uid}:${screen.pl.kind}`;
      state.activeBrowseSource = `playlist:${screen.pl.uid}:${screen.pl.kind}`;
      syncSidebarPinnedActive();
      el.heroKicker.textContent = "Плейлист";
      el.queueTitle.textContent = screen.pl.title;
      setViewAmbient("playlist");
      setActiveView("queue");
      requestBrowse("load_playlist", { uid: screen.pl.uid, kind: screen.pl.kind, autoplay: false });
      break;
    case "album":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.activeBrowseSource = `album:${screen.album.id}`;
      syncSidebarPinnedActive();
      el.heroKicker.textContent = "Альбом";
      el.queueTitle.textContent = screen.album.title;
      setViewAmbient("album");
      setActiveView("queue");
      requestBrowse("load_album", { albumId: screen.album.id });
      break;
    case "artist":
      clearSearchBoxForNavigation();
      clearSidebarActive();
      state.activeBrowseSource = `artist:${screen.artist.id}`;
      el.heroKicker.textContent = "Исполнитель";
      el.queueTitle.textContent = screen.artist.name;
      setViewAmbient("artist");
      setActiveView("queue");
      requestBrowse("load_artist", { artistId: screen.artist.id, page: 0 });
      break;
    case "search":
      clearTimeout(searchTimer);
      if (el.searchInput.value.trim() !== screen.query) {
        el.searchInput.value = screen.query;
      }
      state.lastSearchQuery = screen.query;
      setViewAmbient("search", false);
      setActiveView("search");
      if (screen.results) {
        state.lastSearchResults = screen.results;
        renderSearchResults(screen.results);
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
      el.heroKicker.textContent = "Поиск";
      el.queueTitle.textContent = screen.query ? `Поиск: ${screen.query}` : "Результаты поиска";
      setViewAmbient("search");
      renderTracks();
      setActiveView("queue");
      break;
  }
}

function placePlayerDock() {
  const inMobileWave = compactViewport.matches && state.currentView === "wave";
  const inMobileWavePaused = inMobileWave && !isMobileWavePlaying();
  const hideEmptyMobileMini = compactViewport.matches && state.currentView !== "wave" && !state.currentTrack;
  const desktopPanel = !androidApp && !compactViewport.matches && state.currentView !== "wave";
  const mainArea = el.mainContent.parentElement;
  const parent = desktopPanel ? mainArea : inMobileWave ? el.mobileWavePlayer : el.mainContent;
  if (el.playerDock.parentElement !== parent) parent.appendChild(el.playerDock);
  el.playerDock.classList.toggle("hidden", hideEmptyMobileMini);

  if (desktopPanel !== el.playerDock.classList.contains("desktop-player-panel")) {
    el.playerDock.classList.toggle("desktop-player-panel", desktopPanel);
    if (desktopPanel) {
      el.desktopPlayerTrack.append(el.waveCoverDock, el.trackCapsuleLabel, el.btnNpLike, el.playerMoreBox);
      el.desktopPlayerTools.prepend(el.trackCapsuleTime);
      el.desktopPlayerTools.append(el.volumeBox);
    } else {
      el.playerDock.prepend(el.waveCoverDock);
      el.trackCapsuleContent.append(el.trackCapsuleLabel, el.trackCapsuleTime);
      el.playerBar.prepend(el.volumeBox);
      el.transportControls.before(el.playerMoreBox);
    }
    setMainVolumeOpen(false);
  }
  if (desktopPanel) return;
  if (inMobileWavePaused) {
    if (el.btnNpLike.parentElement !== el.seekWrap) el.seekWrap.appendChild(el.btnNpLike);
  } else if (el.btnNpLike.parentElement !== el.playerBar) {
    el.seekWrap.after(el.btnNpLike);
  }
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
  if (androidApp) renderMediaIsland(state.currentTrack, state.playbackPhase);
  el.waveView.classList.toggle("hidden", view !== "wave");
  el.collectionView.classList.toggle("hidden", view !== "collection");
  el.queuePanel.classList.toggle("hidden", view !== "queue");
  el.searchPanel.classList.toggle("hidden", view !== "search");
  el.landingView.classList.toggle("hidden", view !== "landing");
  el.ambientBg.style.opacity = view === "wave" ? "0" : "1";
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
        if (value !== null) catalogSnapshots.set(fullKey, value);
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
  catalogSnapshots.set(fullKey, value);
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
let customThemeEnabled = readUiPreference("customThemeEnabled", ["true", "false"], "false") === "true";
let customThemeColor = readThemeColor("customThemeColor", defaultAccent);
let customThemeSwatch = readThemeColor("customThemeSwatch", null);
let replacePlayerColors = readUiPreference("replacePlayerColors", ["true", "false"], "false") === "true";
let themePlayerPalette = null;

let waveMode = readUiPreference("ym.wave.mode", ["simple", "reactive"], "reactive");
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
const uiScaleOptions = androidApp ? ["90", "100", "110"] : Array.from({ length: 200 }, (_, index) => String(index + 1));
let uiScale = Number(readUiPreference(uiScaleKey, uiScaleOptions, "100"));

function layoutScale() {
  return androidApp || compactViewport.matches ? 1 : uiScale / 100;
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

function applyTheme() {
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
    ? [[255, 0.28], [0, 0.27], [108, 0.35], [255, 0.47]].map(([tone, weight]) =>
      rgb.map((channel) => Math.round(channel + (tone - channel) * weight)))
    : null;
  refreshWavePalette();
  syncPlayerProgressPalette();
  applyAdaptiveBackground();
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
  const base = stationPalette || preset || cover || DEFAULT_WAVE_COLOR_STRINGS;
  const resolved = themePlayerPalette
    ? themePlayerPalette.map((rgb) => `rgb(${rgb.join(", ")})`)
    : stationPalette || resolveTrackPalette(track, base, { cover, preset });

  const accentRgb = waveHexToRgb(activeAccent());
  const useCoverPure = Boolean(!themePlayerPalette && !stationPalette && track && cover);
  const themeMixWeights = [0.24, 0.18, 0.20, 0.48];
  const colors = useCoverPure || themePlayerPalette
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

    // Discard pure black (L < 10%) and pure white (L > 92%) pixels.
    if (l < 0.10 || l > 0.92) continue;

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
  if (palette) {
    el.lyricsOverlay.style.setProperty("--lyrics-base", `rgb(${tone(palette[1], 0.13)})`);
    el.lyricsOverlay.style.setProperty("--lyrics-glow", `rgb(${tone(palette[0], 0.29)})`);
    if (mp.overlay) {
      mp.overlay.style.setProperty("--lyrics-base", `rgb(${tone(palette[1], 0.13)})`);
      mp.overlay.style.setProperty("--lyrics-glow", `rgb(${tone(palette[0], 0.29)})`);
    }
    el.playerBar.style.setProperty("--player-cover-glow", `rgba(${palette[0].join(", ")}, 0.17)`);
    document.body.style.setProperty("--glass-cover-a", `rgb(${palette[0].join(", ")})`);
    document.body.style.setProperty("--glass-cover-b", `rgb(${palette[2].join(", ")})`);
  } else {
    el.lyricsOverlay.style.removeProperty("--lyrics-base");
    el.lyricsOverlay.style.removeProperty("--lyrics-glow");
    if (mp.overlay) {
      mp.overlay.style.removeProperty("--lyrics-base");
      mp.overlay.style.removeProperty("--lyrics-glow");
    }
    el.playerBar.style.removeProperty("--player-cover-glow");
    document.body.style.removeProperty("--glass-cover-a");
    document.body.style.removeProperty("--glass-cover-b");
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
  const workspace = layoutRect(el.mainContent);
  const inset = 16;
  const sideTop = Math.max(workspace.top + inset, layoutRect(el.searchInput).bottom + inset);
  const sideBottom = Math.min(workspace.bottom - inset, layoutRect(el.seekWrap).top - inset);
  const placement = waveManualPosition ? "manual"
    : window.innerWidth / layoutScale() < 760 || sideBottom - sideTop < 200 ? "center" : waveSettingsPosition;
  const side = placement === "left" || placement === "right";
  const top = side ? sideTop : workspace.top + inset;
  const bottom = side ? sideBottom : workspace.bottom - inset;
  const width = Math.min(460, Math.max(0, workspace.width - 2 * inset));
  const panel = el.wavePills;
  panel.classList.toggle("is-sliding", animate);
  panel.dataset.placement = placement;
  panel.style.setProperty("--wave-panel-width", width + "px");
  panel.style.setProperty("--wave-panel-height", Math.max(0, bottom - top) + "px");
  let left = placement === "left" ? workspace.left + inset
    : placement === "right" ? workspace.right - width - inset : workspace.left + (workspace.width - width) / 2;
  let centerY = (top + bottom) / 2;
  let clampedPosition = null;
  if (waveManualPosition) {
    const height = panel.offsetHeight;
    left = Math.min(workspace.right - inset - width, Math.max(workspace.left + inset, workspace.left + waveManualPosition.x));
    const panelTop = Math.min(Math.max(top, bottom - height), Math.max(top, workspace.top + waveManualPosition.y));
    centerY = panelTop + height / 2;
    clampedPosition = { x: left - workspace.left, y: panelTop - workspace.top };
  }
  panel.style.setProperty("--wave-panel-left", left + "px");
  panel.style.setProperty("--wave-panel-center-y", centerY + "px");
  if (panel.matches(":popover-open")) updateWaveSettingsOrigin();
  return clampedPosition;
}

function updateWaveSettingsOrigin() {
  const panel = el.wavePills;
  const button = layoutRect(el.waveSettingsButton);
  const height = parseFloat(getComputedStyle(panel).height);
  const left = parseFloat(panel.style.getPropertyValue("--wave-panel-left"));
  const top = parseFloat(panel.style.getPropertyValue("--wave-panel-center-y")) - height / 2;
  panel.style.setProperty("--origin-x", `${button.left + button.width / 2 - left}px`);
  panel.style.setProperty("--origin-y", `${button.top + button.height / 2 - top}px`);
}

function syncMobileWaveCoverTint(track = state.currentTrack) {
  if (!el.waveView) return;
  if (!compactViewport.matches || !track || state.playbackPhase !== "playing") {
    return;
  }
  const remoteUrl = coverUrl(track?.coverUri || track?.albums?.[0]?.coverUri, 100);
  const localPath = state.offlineTracks.get(String(track?.id))?.coverPath || "";
  const colorKey = `${track.id}:${localPath || remoteUrl}`;
  const cached = mobileWaveAvgColorCache.get(colorKey);
  if (cached) {
    el.waveView.style.setProperty("--mobile-wave-cover-rgb", cached.join(", "));
    return;
  }
  const fallbackAccent = coverColor(track?.derivedColors?.accent) || coverColor(track?.albums?.[0]?.derivedColors?.accent);
  const fallbackRgb = fallbackAccent ? waveHexToRgb(fallbackAccent) : (coverPalette?.[0] || seedGradient(colorKey)[0]);
  el.waveView.style.setProperty("--mobile-wave-cover-rgb", fallbackRgb.join(", "));
}

function updateCoverPalette(track) {
  if (!track) {
    if (state.coverColorKey === null) return;
    state.coverColorKey = null;
    applyCoverPalette(DEFAULT_WAVE_PALETTE);
    return;
  }
  const remoteUrl = coverUrl(track?.coverUri || track?.albums?.[0]?.coverUri, 100);
  const localPath = state.offlineTracks.get(String(track?.id))?.coverPath || "";
  const colorKey = `${track.id}:${localPath || remoteUrl}`;
  if (state.coverColorKey === colorKey) {
    syncMobileWaveCoverTint(track);
    return;
  }
  state.coverColorKey = colorKey;

  const cachedPalette = coverPaletteCache.get(colorKey);
  if (cachedPalette) {
    mobileWaveAvgColorCache.set(colorKey, cachedPalette.avg);
    applyCoverPalette(cachedPalette.colors, cachedPalette.neutral);
    syncMobileWaveCoverTint(track);
    return;
  }

  if (!remoteUrl && !localPath) {
    const fallback = fallbackCoverColors(track, colorKey);
    mobileWaveAvgColorCache.set(colorKey, fallback.colors[0]);
    applyCoverPalette(fallback.colors, fallback.neutral);
    syncMobileWaveCoverTint(track);
    return;
  }

  const applyFallback = () => {
    if (state.coverColorKey !== colorKey) return;
    const fallback = fallbackCoverColors(track, colorKey);
    mobileWaveAvgColorCache.set(colorKey, fallback.colors[0]);
    applyCoverPalette(fallback.colors, fallback.neutral);
    syncMobileWaveCoverTint(track);
  };

  invoke("fetch_cover_data_url", {
    url: remoteUrl || null,
    localPath: localPath || null,
  })
    .then((dataUrl) => {
      if (state.coverColorKey !== colorKey || !dataUrl) return;
      const img = new Image();
      img.onload = () => {
        if (state.coverColorKey !== colorKey) return;
        try {
          const size = 24;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;
          const extracted = extractCoverPaletteFromImageData(data, size * size);
          if (coverPaletteCache.size >= 120) {
            const oldestKey = coverPaletteCache.keys().next().value;
            if (oldestKey !== undefined) coverPaletteCache.delete(oldestKey);
          }
          coverPaletteCache.set(colorKey, extracted);
          mobileWaveAvgColorCache.set(colorKey, extracted.avg);
          applyCoverPalette(extracted.colors, extracted.neutral);
          syncMobileWaveCoverTint(track);
        } catch {
          applyFallback();
        }
      };
      img.onerror = applyFallback;
      img.src = dataUrl;
    })
    .catch(applyFallback);
}

function waveIsVisible() {
  return nativeWindowVisible && !document.hidden && !el.lyricsOverlay.open && state.currentView === "wave"
    && !el.appShell.classList.contains("hidden")
    && !(compactViewport.matches && el.wavePills.matches(":popover-open"));
}

function syncWaveAnimation() {
  const visible = waveIsVisible();
  const playing = state.playbackPhase === "playing";
  const reactive = waveMode === "reactive";
  const reduced = disableWaveAnimation || reducedMotion.matches;
  el.waveView.classList.toggle("wave-still", disableWaveAnimation);
  waveVisual.setState({ visible, playing, reactive, reduced, desktop: !androidApp && !compactViewport.matches });
  const subscribed = Boolean(waveVisual.ctx && visible && playing && reactive && !reduced);
  if (subscribed === waveMotion.subscribed) return;
  waveMotion.subscribed = subscribed;
  invoke("set_wave_reactivity", { visible: subscribed, revision: ++waveMotion.revision }).catch(console.warn);
}

let waveSettingsCloseTimer;

function openWaveSettings() {
  const panel = el.wavePills;
  const reopening = panel.matches(":popover-open");
  clearTimeout(waveSettingsCloseTimer);
  panel.inert = false;
  if (compactViewport.matches) {
    if (!reopening) panel.showPopover({ source: el.waveSettingsButton });
    panel.classList.add("is-expanded");
    el.waveSettingsButton.setAttribute("aria-expanded", "true");
    syncWaveAnimation();
    return;
  }
  if (!reopening) {
    panel.classList.add("is-preparing");
    panel.showPopover({ source: el.waveSettingsButton });
    if (waveManualPosition) positionWaveSettings();
  }
  updateWaveSettingsOrigin();
  panel.getBoundingClientRect(); // Commit the collapsed style before expanding.
  panel.classList.remove("is-preparing");
  panel.classList.add("is-expanded");
  if (reopening) positionWaveSettings(true);
  el.waveSettingsButton.setAttribute("aria-expanded", "true");
}

function closeWaveSettings(immediate = false) {
  const panel = el.wavePills;
  if (!panel.matches(":popover-open")) return;
  if (immediate || reducedMotion.matches) {
    panel.hidePopover();
    return;
  }
  if (!panel.classList.contains("is-expanded")) return;

  if (panel.classList.contains("is-sliding")) {
    // Start the collapse from the visible position if a placement transition is still running.
    const { left, top } = getComputedStyle(panel);
    panel.classList.remove("is-sliding");
    panel.style.setProperty("--wave-panel-left", left);
    panel.style.setProperty("--wave-panel-center-y", top);
  }
  if (!compactViewport.matches) updateWaveSettingsOrigin();
  panel.classList.remove("is-expanded");
  panel.inert = true;
  el.waveSettingsButton.setAttribute("aria-expanded", "false");
  const duration = parseFloat(getComputedStyle(panel).getPropertyValue("--wave-close-duration"));
  waveSettingsCloseTimer = setTimeout(finishWaveSettingsClose, duration + 40);
}

function finishWaveSettingsClose() {
  const panel = el.wavePills;
  if (!panel.classList.contains("is-expanded") && panel.matches(":popover-open")) panel.hidePopover();
}

function renderWaveSettings() {
  syncWavePinButton();
  const applied = state.pendingWaveSettings?.filters ?? state.waveFilters;
  const labels = {};
  el.wavePills.querySelectorAll("[data-filter]").forEach((button) => {
    const { filter, value } = button.dataset;
    button.setAttribute("aria-pressed", String(applied[filter] === value));
    if (applied[filter] === value) labels[filter] = button.textContent.trim();
  });
  el.wavePills.querySelectorAll("[data-wave-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.waveMode === waveMode));
  });
  const summary = [labels.diversity, labels.moodEnergy, labels.activity, labels.language].filter(Boolean).join(" • ");
  el.waveSettingsSummary.textContent = summary || "Настроить";
  el.waveSettingsButton.setAttribute("aria-label", summary ? `Настроить Мою волну. Активные фильтры — ${summary}` : "Настроить Мою волну");
  el.waveSettingsButton.title = summary;
  el.waveSettingsControl.toggleAttribute("data-active", Boolean(summary));
  el.waveSettingsControl.dataset.mood = applied.moodEnergy;
  el.waveSettingsClear.classList.toggle("hidden", !summary);
  el.waveSettingsReset.disabled = !summary;
}

const mobileWaveEl = {
  heroCopy: document.querySelector("#wave-view .wave-hero-copy"),
  stage: document.getElementById("mobile-wave-playing-stage"),
  artistHeading: document.getElementById("mobile-wave-artist-heading"),
  visual: document.getElementById("mobile-wave-visual"),
  artistPhoto: document.getElementById("mobile-wave-artist-photo"),
  largeCover: document.getElementById("mobile-wave-large-cover"),
  miniCover: document.getElementById("mobile-wave-mini-cover"),
  pauseBtn: document.getElementById("btn-wave-mobile-pause"),
};

function syncMobileWaveImg(img, src) {
  if (!img) return;
  if (!src) {
    img.hidden = true;
    img.removeAttribute("src");
    img.onload = null;
    img.onerror = null;
    return;
  }
  img.hidden = false;
  img.onload = () => { img.hidden = false; };
  img.onerror = () => {
    img.hidden = true;
    img.removeAttribute("src");
  };
  if (img.getAttribute("src") !== src) img.src = src;
}

function applyMobileWaveArtistPhoto(src, reqId) {
  if (!mobileWaveEl.visual || !mobileWaveEl.artistPhoto) return;
  if (!src) {
    mobileWaveEl.visual.classList.remove("has-artist-photo");
    mobileWaveEl.artistPhoto.removeAttribute("src");
    mobileWaveEl.artistPhoto.onload = null;
    mobileWaveEl.artistPhoto.onerror = null;
    return;
  }
  if (mobileWaveEl.artistPhoto.getAttribute("src") === src && mobileWaveEl.artistPhoto.complete && mobileWaveEl.artistPhoto.naturalWidth > 0) {
    mobileWaveEl.visual.classList.add("has-artist-photo");
    return;
  }
  mobileWaveEl.visual.classList.remove("has-artist-photo");
  mobileWaveEl.artistPhoto.onload = () => {
    if (reqId !== mobileWaveStageRequestId || !isMobileWavePlaying()) return;
    mobileWaveEl.visual.classList.add("has-artist-photo");
  };
  mobileWaveEl.artistPhoto.onerror = () => {
    if (reqId !== mobileWaveStageRequestId) return;
    mobileWaveEl.visual.classList.remove("has-artist-photo");
    mobileWaveEl.artistPhoto.removeAttribute("src");
  };
  mobileWaveEl.artistPhoto.src = src;
}

function renderMobileWaveStage(track, playingStage) {
  if (!mobileWaveEl.stage) return;
  mobileWaveEl.stage.hidden = !compactViewport.matches || !track;
  mobileWaveEl.stage.inert = !playingStage || !track;
  mobileWaveEl.stage.setAttribute("aria-hidden", String(!playingStage || !track));
  if (!track) {
    mobileWaveStageRequestId += 1;
    mobileWaveStageKey = "";
    return;
  }
  if (!playingStage) {
    mobileWaveStageRequestId += 1;
    return;
  }

  const artists = (track.artists || []).filter((a) => a?.name);
  const primaryArtist = track.artists?.find((a) => a?.id) || artists[0] || null;
  const artistId = primaryArtist?.id ? String(primaryArtist.id) : "";
  const headingText = artists.map((a) => a.name).join(", ") || track.title || "Моя волна";
  if (mobileWaveEl.artistHeading.textContent !== headingText) {
    mobileWaveEl.artistHeading.textContent = headingText;
  }

  const largeCoverSrc = trackCoverUrl(track, 600);
  const miniCoverSrc = trackCoverUrl(track, 200);
  const cachedBrief = artistId ? mobileArtistBriefCache.get(artistId) : null;
  const cachedArtistSrc = coverUrl(
    artistAvatarUri(primaryArtist) || artistAvatarUri(cachedBrief?.artist),
    600,
  );
  const key = `${track.id}|${artistId}|${largeCoverSrc}|${cachedArtistSrc}`;
  if (mobileWaveStageKey === key) return;
  mobileWaveStageKey = key;

  const reqId = ++mobileWaveStageRequestId;
  syncMobileWaveImg(mobileWaveEl.largeCover, largeCoverSrc);
  syncMobileWaveImg(mobileWaveEl.miniCover, miniCoverSrc);

  if (cachedArtistSrc) {
    applyMobileWaveArtistPhoto(cachedArtistSrc, reqId);
    return;
  }

  applyMobileWaveArtistPhoto("", reqId);
  if (!artistId || mobileArtistBriefCache.has(artistId)) return;
  fetchArtistBriefCached(artistId)
    .then((brief) => {
      if (reqId !== mobileWaveStageRequestId || !isMobileWavePlaying()) return;
      if (String(state.currentTrack?.id || "") !== String(track.id || "")) return;
      const fetchedSrc = coverUrl(artistAvatarUri(brief?.artist), 600);
      if (!fetchedSrc) return;
      mobileWaveStageKey = `${track.id}|${artistId}|${largeCoverSrc}|${fetchedSrc}`;
      applyMobileWaveArtistPhoto(fetchedSrc, reqId);
    })
    .catch(() => {});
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

function createCoverBox({ uri, title, size = 100, src = coverUrl(uri, size), wrapClass, imgClass, fallbackClass, fallbackText = "♪" }) {
  const wrap = document.createElement("div");
  wrap.className = wrapClass;
  const fallback = document.createElement("div");
  fallback.className = fallbackClass;
  fallback.style.background = playlistFallbackGradient(title || fallbackText);
  fallback.textContent = fallbackText;
  wrap.appendChild(fallback);
  if (src) {
    const img = document.createElement("img");
    img.className = imgClass;
    img.loading = "lazy";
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
  if (pl.itemType === "album") {
    return pl.id ? `https://music.yandex.ru/album/${encodeURIComponent(pl.id)}` : "";
  }
  if (pl.playlistUuid) return `https://music.yandex.ru/playlists/${encodeURIComponent(pl.playlistUuid)}`;
  const owner = encodeURIComponent(pl.owner?.login || String(pl.uid));
  return `https://music.yandex.ru/users/${owner}/playlists/${pl.kind}`;
}

function menuTargetToPinItem(target) {
  if (!target) return null;
  if (target.itemType === "wave") return normalizePinnedItem(target);
  if (target.itemType === "album") return pinFromAlbum(target);
  return pinFromPlaylist(target);
}

function closePlaylistMenu(restoreFocus = false) {
  if (!el.playlistMenu) return;
  const wasOpen = !el.playlistMenu.classList.contains("hidden");
  el.playlistMenu.classList.add("hidden");
  if (playlistMenuTrigger) {
    playlistMenuTrigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && wasOpen) playlistMenuTrigger.focus({ preventScroll: true });
    playlistMenuTrigger = null;
  }
  playlistMenuTarget = null;
}

function syncPlaylistMenuState() {
  if (!playlistMenuTarget || el.playlistMenu.classList.contains("hidden")) return;
  const isAlbum = playlistMenuTarget.itemType === "album";
  const hideDownload = isAlbum || playlistMenuTarget.itemType === "wave" || Boolean(state.webFreeMode);
  el.playlistMenuDownload.classList.toggle("hidden", hideDownload);
  if (!hideDownload) {
    const busySame = state.offlinePlaylistJob
      && Number(state.offlinePlaylistJob.owner) === Number(playlistMenuTarget.uid)
      && Number(state.offlinePlaylistJob.kind) === Number(playlistMenuTarget.kind);
    el.playlistMenuDownload.textContent = playlistDownloadLabel(playlistMenuTarget);
    el.playlistMenuDownload.disabled = state.webFreeMode || Boolean(state.offlinePlaylistJob) || busySame;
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
  const shareUrl = isWave ? "" : playlistShareUrl(pl);
  el.playlistMenuPlay.disabled = isAlbum && pl.available === false;
  el.playlistMenuShare.classList.toggle("hidden", isWave || Boolean(pl.liked));
  el.playlistMenuShare.disabled = !shareUrl;
  el.playlistMenuDelete.classList.toggle("hidden", isWave || isAlbum || !isOwnPlaylist(pl));
  el.playlistMenu.classList.remove("hidden");
  syncPlaylistMenuState();

  const scale = layoutScale();
  const x = Math.max(12, Math.min(preferredX / scale, window.innerWidth / scale - el.playlistMenu.offsetWidth - 12));
  const y = Math.max(12, Math.min(preferredY / scale, window.innerHeight / scale - el.playlistMenu.offsetHeight - 12));
  el.playlistMenu.style.left = `${x}px`;
  el.playlistMenu.style.top = `${y}px`;
  if (focusFirst) el.playlistMenuPlay.focus({ preventScroll: true });
}

el.playlistMenuPlay.onclick = () => {
  const target = playlistMenuTarget;
  closePlaylistMenu();
  if (!target) return;
  if (target.itemType === "wave") launchPinnedWave(target);
  else if (target.itemType === "album") autoplayAlbum(target);
  else openPlaylist(target, true);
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

el.playlistMenuShare.onclick = async () => {
  const target = playlistMenuTarget;
  const url = playlistShareUrl(target);
  closePlaylistMenu();
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast(target?.itemType === "album" ? "Ссылка на альбом скопирована" : "Ссылка на плейлист скопирована", true);
  } catch {
    showError("Не удалось скопировать ссылку");
  }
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

function openPlaylistDialog(playlist = null) {
  playlistDialogTarget = playlist;
  const deleting = Boolean(playlist);
  el.playlistDialogForm.reset();
  el.playlistCreateFields.classList.toggle("hidden", deleting);
  el.playlistName.required = !deleting;
  el.playlistName.disabled = deleting;
  el.playlistDeleteMessage.classList.toggle("hidden", !deleting);
  el.playlistDeleteMessage.textContent = deleting ? `Удалить плейлист «${playlist.title}»?` : "";
  el.playlistDialogError.classList.add("hidden");
  el.playlistDialogTitle.textContent = deleting ? "Удалить плейлист" : "Создать плейлист";
  el.btnSubmitPlaylistDialog.textContent = deleting ? "Удалить" : "Создать";
  el.btnSubmitPlaylistDialog.className = deleting ? "btn-secondary playlist-destructive" : "btn-primary";
  el.playlistDialog.showModal();
  (deleting ? el.btnCancelPlaylistDialog : el.playlistName).focus();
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
  if (!target && !title) {
    el.playlistDialogError.textContent = "Введите название плейлиста";
    el.playlistDialogError.classList.remove("hidden");
    el.playlistName.focus();
    return;
  }
  el.playlistDialogError.classList.add("hidden");
  el.btnCancelPlaylistDialog.disabled = el.btnSubmitPlaylistDialog.disabled = true;
  try {
    if (target) {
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
      const row = el.tracksList.children[index];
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
        const nextRow = el.tracksList.children[Math.min(index, state.browseTracks.length - 1)];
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

function openAlbumPage(album) {
  if (!album?.id) return;
  openScreen({ kind: "album", album });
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
  return remote || selected || normalizePinnedItem({ kind: "wave", ...station });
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
  syncPinButtonElement(el.wavePinButton, pinned, true);
  const label = pinned ? "Открепить эту волну из меню" : "Закрепить эту волну в меню";
  el.wavePinButton.querySelector(".hero-pin-label").textContent = label;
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
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z");
  svg.appendChild(path);
  return svg;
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
  const pinnedKeys = new Set(state.pinnedSidebarItems.map(pinnedItemKey));
  document.querySelectorAll(".card-pin-btn[data-pin-key]").forEach((button) => {
    syncPinButtonElement(button, pinnedKeys.has(button.dataset.pinKey), false);
  });
  syncHeroPinButton();
  syncWavePinButton();
  syncPlaylistMenuState();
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
    showToast(pinned ? "Пресет закреплён на этом устройстве" : "Пресет откреплён", true);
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
function createCardPinButton(getItem) {
  const item = normalizePinnedItem(typeof getItem === "function" ? getItem() : getItem);
  if (!item) return null;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "card-pin-btn";
  btn.dataset.pinKey = pinnedItemKey(item);
  syncPinButtonElement(btn, isSidebarPinned(item), false);
  btn.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const latest = typeof getItem === "function" ? getItem() : getItem;
    toggleSidebarPin(latest);
  };
  return btn;
}

function isPinnedItemActive(item) {
  if (!item) return false;
  if (item.kind === "wave") return state.currentScreen?.kind === "wave" && Boolean(state.waveStation || state.pendingWaveSettings?.item) && pinnedItemKey(currentWavePin()) === pinnedItemKey(item);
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
    const cover = createCoverBox({
      uri: item.coverUri, title: item.title, size: 100,
      wrapClass: "playlist-item-cover-wrap" + (wave ? " playlist-item-wave-cover" : ""),
      imgClass: "playlist-item-thumb", fallbackClass: "playlist-item-fallback",
      fallbackText: wave ? "" : "♪",
    });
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
    if (wave && item.subtitle !== item.title) {
      const subtitle = document.createElement("small");
      subtitle.className = "playlist-item-subtitle";
      subtitle.textContent = item.subtitle;
      caption.append(subtitle);
    }
    btn.appendChild(caption);

    if (items.length > 1) {
      const controls = document.createElement("span");
      controls.className = "playlist-item-reorder";
      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "playlist-reorder-btn";
      upBtn.textContent = "↑";
      upBtn.title = "Переместить выше";
      upBtn.setAttribute("aria-label", `Переместить «${item.title}» выше`);
      upBtn.disabled = index === 0;
      upBtn.onclick = (e) => {
        e.stopPropagation();
        movePinnedSidebarItem(index, -1);
      };
      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "playlist-reorder-btn";
      downBtn.textContent = "↓";
      downBtn.title = "Переместить ниже";
      downBtn.setAttribute("aria-label", `Переместить «${item.title}» ниже`);
      downBtn.disabled = index === items.length - 1;
      downBtn.onclick = (e) => {
        e.stopPropagation();
        movePinnedSidebarItem(index, 1);
      };
      controls.append(upBtn, downBtn);
      btn.appendChild(controls);
    }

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
    const tile = document.createElement("div");
    tile.className = "collection-track-tile" + (String(state.currentTrack?.id) === String(track.id) ? " active" : "");
    if (track.id != null) tile.dataset.trackId = String(track.id);
    tile.onclick = () => {
      invoke("play_tracks", { tracks: state.likedTracks, startIndex: idx }).catch(showError);
    };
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
    playHint.textContent = "▶";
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
    likeBtn.className = "icon-btn" + (liked ? " active" : "");
    likeBtn.textContent = liked ? "♥" : "♡";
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
    frag.appendChild(tile);
  });
  el.collectionLikedGrid.appendChild(frag);
}

function renderCollectionArtists() {
  const expanded = state.collectionSection === "artists";
  el.collectionArtistsList.classList.toggle("is-expanded", expanded);
  el.collectionArtistsList.replaceChildren();
  el.collectionArtistsCount.textContent = state.likedArtists.length
    ? formatPluralNoun(state.likedArtists.length, "исполнитель", "исполнителя", "исполнителей")
    : "";
  el.collectionArtistsEmpty.classList.toggle("hidden", state.likedArtists.length > 0);
  if (!state.likedArtists.length) return;

  const frag = document.createDocumentFragment();
  state.likedArtists.forEach((artist) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "collection-artist-card";
    card.onclick = () => openArtistPage(artist);

    const avatar = createCoverBox({
      uri: artistAvatarUri(artist),
      title: artist.name,
      size: 200,
      wrapClass: "collection-artist-avatar-wrap",
      imgClass: "collection-artist-avatar",
      fallbackClass: "collection-artist-fallback",
      fallbackText: (artist.name || "♫").trim().charAt(0).toUpperCase() || "♫",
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
  playBtn.textContent = "▶";
  playBtn.title = `Слушать «${pl.title}»`;
  playBtn.onclick = (e) => {
    e.stopPropagation();
    openPlaylist(pl, true);
  };
  const pinBtn = createCardPinButton(() => pinFromPlaylist(pl));
  if (pinBtn) coverWrap.appendChild(pinBtn);
  coverWrap.appendChild(playBtn);

  const caption = document.createElement("div");
  caption.className = "collection-card-caption";
  const textWrap = document.createElement("div");
  const title = document.createElement("div");
  title.className = "collection-card-title";
  title.textContent = pl.title;
  const sub = document.createElement("div");
  sub.className = "collection-card-sub";
  const ownerName = !isOwnPlaylist(pl) && pl.owner?.login ? `${pl.owner.login} · ` : "";
  sub.textContent = pl.trackCount ? `${ownerName}${formatPluralNoun(pl.trackCount, "трек", "трека", "треков")}` : "Плейлист";
  textWrap.append(title, sub);

  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.className = "collection-card-menu";
  menuBtn.textContent = "⋯";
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
    tile.textContent = "+";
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
    const card = document.createElement("div");
    card.className = "collection-card";
    card.onclick = () => openAlbumPage(album);
    card.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPlaylistMenu(albumToMenuTarget(album), e.clientX, e.clientY, card);
    };

    const coverWrap = createCoverBox({
      uri: album.coverUri,
      title: album.title,
      size: 300,
      wrapClass: "collection-cover-wrap",
      imgClass: "collection-cover-img",
      fallbackClass: "collection-cover-fallback",
      fallbackText: "💿",
    });

    const pinBtn = createCardPinButton(() => pinFromAlbum(album));
    if (pinBtn) coverWrap.appendChild(pinBtn);

    if (tab === "upcoming") {
      const badge = document.createElement("span");
      badge.className = "landing-card-badge";
      badge.textContent = formatReleaseDateLabel(album.releaseDate);
      coverWrap.appendChild(badge);
    }
    if (album.available !== false) {
      const playBtn = document.createElement("button");
      playBtn.className = "collection-play-btn";
      playBtn.type = "button";
      playBtn.textContent = "▶";
      playBtn.title = `Слушать «${album.title}»`;
      playBtn.onclick = (e) => {
        e.stopPropagation();
        autoplayAlbum(album);
      };
      coverWrap.appendChild(playBtn);
    }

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
      sub.textContent = artists || "Скоро выйдет";
    } else {
      sub.textContent = [artists, album.year ? String(album.year) : ""].filter(Boolean).join(" · ") || "Альбом";
    }

    card.append(coverWrap, titleRow, sub);
    frag.appendChild(card);
  });
  el.collectionAlbumsGrid.appendChild(frag);
}

function renderCollectionView() {
  const focused = state.collectionSection;
  el.collectionView.querySelector(".year-recap-entry").classList.toggle("hidden", Boolean(focused));
  if (androidApp) document.getElementById("android-pins").classList.toggle("hidden", Boolean(focused));
  const titles = {
    artists: "Любимые исполнители",
    playlists: "Мои плейлисты",
    albums: "Любимые альбомы",
  };
  el.btnCollectionSectionBack.classList.toggle("hidden", !focused);
  el.collectionSubtitle.classList.toggle("hidden", Boolean(focused));
  el.collectionTitle.textContent = focused ? (titles[focused] || "Коллекция") : "Коллекция";

  el.collectionLikedSection.classList.toggle("hidden", Boolean(focused));
  el.collectionArtistsSection.classList.toggle("hidden", Boolean(focused && focused !== "artists"));
  el.collectionPlaylistsSection.classList.toggle("hidden", Boolean(focused && focused !== "playlists"));
  el.collectionAlbumsSection.classList.toggle("hidden", Boolean(focused && focused !== "albums"));

  renderCollectionRefreshState();
  renderCollectionLikedSection();
  renderCollectionArtists();
  renderCollectionPlaylists();
  renderCollectionAlbums();
}

// --- Парсинг и караоке-отрисовка LRC ---
function parseLrcLyrics(raw) {
  if (!raw || !raw.trim()) {
    return { synced: false, lines: [] };
  }

  const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]/g;
  const wordTagRegex = /<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/g;
  const metaTagRegex = /^\[(ar|ti|al|au|by|length|re|ve|tool|id|#):.*\]$/i;
  let offsetMs = 0;
  const parsed = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]) || 0;
      continue;
    }
    if (metaTagRegex.test(trimmed)) continue;

    const times = [];
    timeTagRegex.lastIndex = 0;
    let m;
    while ((m = timeTagRegex.exec(trimmed)) !== null) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] || "";
      let msFrac = 0;
      if (fracRaw.length === 1) msFrac = Number(fracRaw) * 100;
      else if (fracRaw.length === 2) msFrac = Number(fracRaw) * 10;
      else if (fracRaw.length >= 3) msFrac = Number(fracRaw.slice(0, 3));
      times.push(Math.max(0, min * 60000 + sec * 1000 + msFrac + offsetMs));
    }

    if (times.length) {
      const cleanText = trimmed
        .replace(timeTagRegex, "")
        .replace(wordTagRegex, "")
        .replace(/\s{2,}/g, " ")
        .trim();
      for (const timeMs of times) {
        parsed.push({ timeMs, text: cleanText });
      }
    }
  }

  if (parsed.length > 0) {
    parsed.sort((a, b) => a.timeMs - b.timeMs);
    const compacted = [];
    for (const entry of parsed) {
      if (!entry.text && compacted.length === 0) continue;
      compacted.push({
        timeMs: entry.timeMs,
        text: entry.text || "• • •",
      });
    }
    while (compacted.length && compacted[compacted.length - 1].text === "• • •") {
      compacted.pop();
    }
    return { synced: compacted.length > 0, lines: compacted };
  }

  const plainLines = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((text) => ({ timeMs: null, text }));
  return { synced: false, lines: plainLines };
}

function setLyricsMessage(message) {
  state.lyrics = { synced: false, lines: [] };
  state.activeLyricIndex = -1;
  el.lyricsBody.textContent = message;
  el.lyricsBody.classList.add("muted");
  el.lyricsHint.classList.add("hidden");
}

function lyricsIsVisible() {
  return el.lyricsOverlay.open
    ? !el.lyricsOverlay.classList.contains("is-closing")
    : !el.lyricsPanel.classList.contains("hidden");
}

function loadCurrentLyrics() {
  const trackId = state.currentTrack?.id ?? null;
  if (trackId !== null && state.lyricsTrackId === trackId) {
    syncActiveLyric(state.positionMs, true);
    return;
  }
  state.lyricsTrackId = trackId;
  if (!trackId) {
    setLyricsMessage("Выберите трек");
    return;
  }
  setLyricsMessage("Загрузка текста...");
  invoke("fetch_lyrics", { trackId }).catch(() => {
    if (state.currentTrack?.id === trackId) renderLyricsContent(null);
  });
}

function renderLyricsContent(raw) {
  const parsed = parseLrcLyrics(raw);
  if (!parsed.lines.length) {
    setLyricsMessage("Текст песни отсутствует");
    return;
  }
  state.lyrics = parsed;
  state.activeLyricIndex = -1;
  el.lyricsBody.innerHTML = "";
  el.lyricsBody.classList.remove("muted");
  el.lyricsHint.classList.toggle("hidden", !parsed.synced);

  const frag = document.createDocumentFragment();
  parsed.lines.forEach((line) => {
    if (parsed.synced && line.timeMs !== null) {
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
  syncActiveLyric(state.positionMs, true);
}

function syncActiveLyric(positionMs, forceScroll = false) {
  if (!state.lyrics.synced || !state.lyrics.lines.length) return;
  if (!lyricsIsVisible()) return;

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
  if (state.activeLyricIndex >= 0 && children[state.activeLyricIndex]) {
    children[state.activeLyricIndex].classList.remove("active");
  }
  state.activeLyricIndex = nextIdx;
  if (nextIdx >= 0 && children[nextIdx]) {
    children[nextIdx].classList.add("active");
    children[nextIdx].scrollIntoView({
      behavior: forceScroll || reducedMotion.matches ? "instant" : "smooth",
      block: "center",
    });
  }
}

let lyricsOverlayCloseTimer = null;

function openLyricsOverlay() {
  if (el.lyricsOverlay.open) return;
  closeWaveSettings(true);
  closeProfilePopover(false);
  hideContextMenu();
  setPlayerMoreOpen(false);
  setMainVolumeOpen(false);
  el.lyricsOverlayCopy.appendChild(el.lyricsBody);
  el.lyricsOverlay.appendChild(el.statusToast);
  renderLyricsOverlayPlayback();
  el.lyricsOverlay.showModal();
  syncWaveAnimation();
  renderPosition(state.positionMs);
  loadCurrentLyrics();
}

function finishLyricsOverlay() {
  clearTimeout(lyricsOverlayCloseTimer);
  lyricsOverlayCloseTimer = null;
  if (!el.lyricsOverlay.open) return;
  setLyricsVolumeOpen(false);
  hideContextMenu();
  el.lyricsOverlay.close();
  el.lyricsOverlay.classList.remove("is-closing");
  statusToastHome.appendChild(el.statusToast);
  el.lyricsPanel.appendChild(el.lyricsBody);
  state.isSeeking = false;
  renderPosition(state.positionMs);
  syncActiveLyric(state.positionMs, true);
  syncWaveAnimation();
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
  const track = state.currentTrack;
  const url = trackCoverUrl(track, 400) || null;
  if (url !== el.lyricsCover.getAttribute("src")) {
    if (url) el.lyricsCover.src = url;
    else el.lyricsCover.removeAttribute("src");
    el.lyricsCover.classList.toggle("hidden", !url);
  }
  const artist = track?.artists?.map((item) => item.name).filter(Boolean).join(", ");
  const caption = track ? [artist, track.title].filter(Boolean).join(" — ") : el.npTitle.textContent;
  el.lyricsTrackTitle.textContent = caption;
  el.lyricsTrackTimeline.title = caption;
  el.lyricsDislike.disabled = !canDislikeCurrentTrack();
  el.lyricsMore.disabled = !track;
  if (state.contextTrack?.id !== track?.id) hideContextMenu();
  el.lyricsPlay.dataset.icon = state.playbackPhase === "loading" ? "pending" : state.isPaused ? "play" : "pause";
  el.lyricsPlay.setAttribute("aria-label", el.btnPlay.title);
  el.lyricsTimeTotal.textContent = el.timeTotal.textContent;
  el.lyricsSeekSlider.disabled = !track?.durationMs || !["playing", "paused"].includes(state.playbackPhase);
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

function showTrackMenu(track, preferredX, preferredY, inLyrics = false, remove = null, playlistsOnly = false) {
  closeProfilePopover(false);
  state.contextTrack = track;
  (inLyrics ? el.lyricsOverlay : contextMenuHome).appendChild(el.contextMenu);
  el.lyricsMore.setAttribute("aria-expanded", String(inLyrics));
  el.contextMenu.classList.toggle("playlists-only", playlistsOnly);
  el.ctxPlaylistTrigger.disabled = !track.id;

  const menu = el.contextMenu;
  function positionMenu() {
    const scale = layoutScale();
    const x = Math.max(12, Math.min(preferredX / scale, window.innerWidth / scale - menu.offsetWidth - 12));
    const y = Math.max(12, Math.min(preferredY / scale, window.innerHeight / scale - menu.offsetHeight - 12));
    menu.style.left = x + "px";
    menu.style.top = y + "px";
  }

  function showPlaylists(open) {
    el.ctxPlaylistTrigger.setAttribute("aria-expanded", String(open));
    el.ctxPlaylistsSubmenu.classList.toggle("hidden", !open);
    if (open) renderTrackPlaylistOptions(track);
    positionMenu();
    if (open) el.ctxPlaylistsSubmenu.querySelector("button")?.focus({ preventScroll: true });
  }
  el.ctxPlaylistTrigger.onclick = () => {
    showPlaylists(el.ctxPlaylistsSubmenu.classList.contains("hidden"));
  };

  const artist = track.artists?.find((a) => a?.id);
  const album = track.albums?.find((a) => a?.id);
  el.ctxArtist.classList.toggle("hidden", !artist);
  el.ctxAlbum.classList.toggle("hidden", !album);
  syncOfflineMenu();
  el.ctxRemovePlaylistTrack.classList.toggle("hidden", !remove);
  el.ctxRemovePlaylistTrack.onclick = remove ? () => {
    hideContextMenu();
    remove();
  } : null;

  menu.classList.remove("hidden");
  showPlaylists(playlistsOnly);
  if (!playlistsOnly) (inLyrics ? el.ctxEnqueue : el.ctxPlaylistTrigger).focus({ preventScroll: true });
}

function hideContextMenu() {
  el.contextMenu.classList.add("hidden");
  if (el.contextMenu.parentElement !== contextMenuHome) contextMenuHome.appendChild(el.contextMenu);
  el.lyricsMore.setAttribute("aria-expanded", "false");
}

document.addEventListener("click", (event) => {
  if (!el.contextMenu.contains(event.target) && !el.lyricsMore.contains(event.target)) hideContextMenu();
});

el.ctxEnqueue.onclick = () => {
  if (state.contextTrack) {
    invoke("enqueue_next", { track: state.contextTrack }).catch(showError);
  }
  hideContextMenu();
};

el.ctxOffline.onclick = () => {
  const track = state.contextTrack;
  hideContextMenu();
  if (!track?.id) return;
  if (state.offlineTracks.has(String(track.id))) removeOfflineTrack(track.id);
  else downloadOfflineTrack(track);
};

el.ctxArtist.onclick = () => {
  const artist = state.contextTrack?.artists?.find((a) => a?.id);
  hideContextMenu();
  if (el.lyricsOverlay.open) closeLyricsOverlay();
  if (artist) openArtistPage(artist);
};

el.ctxAlbum.onclick = () => {
  const album = state.contextTrack?.albums?.find((a) => a?.id);
  hideContextMenu();
  if (el.lyricsOverlay.open) closeLyricsOverlay();
  if (album) openAlbumPage(album);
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

function renderTrackRow(track, idx, onPlay, { queueMode = false, active = false, remove = null, chart = null, chartTile = false } = {}) {
  const row = document.createElement("div");
  row.className = "track-row" + (queueMode ? " play-queue-row" : "") + (active ? " active" : "");
  if (queueMode) row.dataset.queueIdx = String(idx);
  else if (track.id) row.dataset.trackId = track.id;
  row.onclick = onPlay;
  row.oncontextmenu = (e) => openTrackContextMenu(e, track, queueMode ? null : remove);

  const idxSpan = document.createElement("span");
  idxSpan.className = "track-idx";
  idxSpan.textContent = chart ? `#${chart.position}` : queueMode && active ? "▶" : String(idx + 1);
  if (chart) {
    idxSpan.classList.add("chart-rank");
    const change = chartMovement(chart);
    if (change) {
      const progress = document.createElement("span");
      progress.className = "chart-movement";
      progress.dataset.direction = change.direction;
      progress.textContent = change.label;
      progress.title = change.description;
      progress.setAttribute("aria-label", change.description);
      idxSpan.appendChild(progress);
    }
  }

  const cover = createCoverBox({
    src: trackCoverUrl(track, chartTile ? 300 : 100),
    title: chart ? cleanLandingText(track.title) : track.title,
    wrapClass: "track-cover-wrap",
    imgClass: "track-cover",
    fallbackClass: "track-cover-fallback",
  });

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
  more.textContent = "•••";
  more.title = "Действия с треком";
  more.setAttribute("aria-label", `Действия с треком — ${track.title}`);
  more.onclick = (event) => {
    event.stopPropagation();
    const anchor = more.getBoundingClientRect();
    showTrackMenu(track, anchor.right, anchor.bottom, false, queueMode ? null : remove);
  };

  if (queueMode) {
    const coverImage = cover.querySelector("img");
    if (coverImage) coverImage.draggable = false;
    actions.append(offlineButton, more, createTrackRemoveButton(track, "Удалить из очереди", remove));
    row.append(idxSpan, cover, info, dur, actions);
    return row;
  }

  const liked = state.likedIds.has(String(track.id));
  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.dataset.likeTrackId = track.id || "";
  likeBtn.className = "icon-btn" + (liked ? " active" : "");
  likeBtn.textContent = liked ? "♥" : "♡";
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
  actions.append(likeBtn, offlineButton, more);
  row.append(idxSpan, cover, info, actions, dur);
  if (remove) {
    row.classList.add("has-playlist-action");
    row.append(createTrackRemoveButton(track, "Удалить из плейлиста", remove));
  }
  return row;
}

function createTrackRemoveButton(track, action, remove) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-btn track-remove-btn";
  button.textContent = "✕";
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
        btn.classList.toggle("active", liked);
        btn.textContent = liked ? "♥" : "♡";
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
      btn.classList.toggle("active", liked);
      btn.textContent = liked ? "♥" : "♡";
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
      const row = !liked && displayedIndex >= 0 ? el.tracksList.children[displayedIndex] : null;
      const restoreFocus = row?.contains(document.activeElement);
      const ghost = captureTrackRemoval(row);
      state.browseTracks = next;
      renderTracks();
      animateTrackRemoval(ghost);
      if (restoreFocus) {
        const nextRow = el.tracksList.children[Math.min(Math.max(0, displayedIndex), Math.max(0, el.tracksList.children.length - 1))];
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
  if (!trackId || state.pendingLikeEdits.has(trackId)) return;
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

function getDisplayedLikedTracks() {
  let list = state.browseTracks.slice();
  const mode = state.webFreeMode && state.likedFilterMode === "offline" ? "all" : state.likedFilterMode;
  if (mode === "offline") {
    list = list.filter((track) => state.offlineTracks.has(String(track.id)));
  } else if (mode === "explicit") {
    list = list.filter(isExplicitItem);
  } else if (mode === "clean") {
    list = list.filter((track) => !isExplicitItem(track));
  }
  const q = state.likedFilterQuery.trim().toLowerCase();
  if (q) {
    list = list.filter((track) => {
      const title = (track.title || "").toLowerCase();
      const artists = (track.artists || []).map((a) => a.name || "").join(" ").toLowerCase();
      const albums = (track.albums || []).map((a) => a.title || "").join(" ").toLowerCase();
      return title.includes(q) || artists.includes(q) || albums.includes(q);
    });
  }
  switch (state.likedSortMode) {
    case "oldest":
      list.reverse();
      break;
    case "title":
      list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "ru"));
      break;
    case "artist":
      list.sort((a, b) => (a.artists?.[0]?.name || "").localeCompare(b.artists?.[0]?.name || "", "ru"));
      break;
    case "duration":
      list.sort((a, b) => Number(a.durationMs || 0) - Number(b.durationMs || 0));
      break;
    default:
      break;
  }
  return list;
}

function renderTracks() {
  const isLiked = state.currentScreen?.kind === "liked";
  const displayTracks = isLiked ? getDisplayedLikedTracks() : state.browseTracks;
  el.btnHeroPlay.disabled = displayTracks.length === 0;
  if (isLiked) {
    const total = state.browseTracks.length;
    el.queueCount.textContent = displayTracks.length !== total
      ? `Показано ${displayTracks.length} из ${formatPluralNoun(total, "трек", "трека", "треков")}`
      : formatPluralNoun(total, "трек", "трека", "треков");
    el.likedFilterEmpty.classList.toggle("hidden", total === 0 || displayTracks.length > 0);
  } else {
    el.queueCount.textContent = `${state.playlistView?.total ?? state.browseTracks.length} треков`;
    el.likedFilterEmpty.classList.add("hidden");
  }
  el.tracksList.innerHTML = "";
  const frag = document.createDocumentFragment();

  const playlist = state.currentScreen?.pl;
  const view = state.playlistView;
  const album = state.currentScreen?.kind === "album" ? state.currentScreen.album : null;
  const editable = isOwnPlaylist(playlist) && view?.revision != null;
  displayTracks.forEach((track, idx) => {
    const remove = editable ? () => removeTrackFromOpenPlaylist(playlist, view, idx, track) : null;
    const rowTrack = album?.id && !track.albums?.some((item) => item?.id)
      ? { ...track, albums: [album] } : track;
    frag.appendChild(renderTrackRow(rowTrack, idx, () => {
      invoke("play_tracks", { tracks: displayTracks, startIndex: idx }).catch(showError);
    }, { active: state.currentTrack?.id === track.id, remove }));
  });

  el.tracksList.appendChild(frag);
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
  const saved = state.offlineTracks.has(id);
  const pending = state.offlineDownloads.has(id);
  const action = pending ? "pending" : saved ? "saved" : "download";
  button.hidden = !id || state.webFreeMode;
  button.disabled = pending || state.webFreeMode;
  button.dataset.status = action;
  button.title = pending ? "Скачивается…" : saved
    ? (button.dataset.offlineLibrary ? "Удалить из скачанного" : "Скачано")
    : "Скачать";
  button.setAttribute("aria-label", button.title);
  button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${offlineIcons[action]}</svg>`;
}

function syncOfflineMenu() {
  const id = String(state.contextTrack?.id || "");
  const pending = state.offlineDownloads.has(id);
  el.ctxOffline.classList.toggle("hidden", !id || state.webFreeMode);
  el.ctxOffline.disabled = pending || state.webFreeMode;
  el.ctxOffline.textContent = pending ? "Скачивается…" : state.offlineTracks.has(id)
    ? "Удалить из скачанного"
    : "Скачать";
}

function syncPlayerOfflineAction() {
  const id = String(state.currentTrack?.id || "");
  const saved = state.offlineTracks.has(id);
  const pending = state.offlineDownloads.has(id);
  const button = el.btnPlayerOffline;
  button.classList.toggle("hidden", state.webFreeMode);
  button.disabled = !id || pending || state.webFreeMode;
  button.firstElementChild.textContent = pending
    ? "Скачивается…"
    : saved
      ? "Удалить из скачанного"
      : "Скачать трек";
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

function currentPlaylistForOffline() {
  if (state.currentScreen?.kind === "playlist" && state.currentScreen.pl) {
    return state.currentScreen.pl;
  }
  if (state.currentScreen?.kind === "liked" && state.uid !== null) {
    return { uid: state.uid, kind: 3, title: "Мне нравится" };
  }
  return null;
}

function playlistDownloadLabel(pl) {
  if (!pl) return "Скачать плейлист";
  const owner = Number(pl.uid ?? pl.owner?.uid ?? state.uid);
  const kind = Number(pl.kind);
  const job = state.offlinePlaylistJob;
  if (job && Number(job.owner) === owner && Number(job.kind) === kind) {
    return "Скачивается…";
  }
  return findSavedOfflinePlaylist(owner, kind) ? "Обновить скачанное" : "Скачать плейлист";
}

function syncOfflinePlaylistControls() {
  const currentPl = currentPlaylistForOffline();
  const canDownloadCurrent = !state.webFreeMode && Boolean(currentPl);
  el.btnDownloadPlaylist.classList.toggle("hidden", !canDownloadCurrent);
  if (canDownloadCurrent) {
    el.btnDownloadPlaylist.textContent = playlistDownloadLabel(currentPl);
    el.btnDownloadPlaylist.disabled = Boolean(state.offlinePlaylistJob)
      || (state.browseTracks.length === 0 && state.browseRequestId !== null);
  } else {
    el.btnDownloadPlaylist.disabled = true;
  }

  const inSavedPlaylist = !state.webFreeMode
    && state.currentScreen?.kind === "offline"
    && Boolean(state.currentScreen.savedPlaylist);
  el.btnOfflinePlaylistsBack.classList.toggle("hidden", !inSavedPlaylist);

  const job = !state.webFreeMode ? state.offlinePlaylistJob : null;
  if (job) {
    el.offlinePlaylistProgress.textContent = job.total > 0
      ? `Скачивается «${job.title}»: ${job.done} / ${job.total}`
      : `Подготовка плейлиста «${job.title}»…`;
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
    el.offlineEmpty.classList.toggle("hidden", !state.offlineLibraryLoaded || count > 0);
    return;
  }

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

async function downloadOfflinePlaylist(ownerArg, kindArg, titleArg) {
  if (state.webFreeMode) return;
  const uid = state.uid;
  const owner = Number(ownerArg);
  const kind = Number(kindArg);
  if (!uid || !Number.isFinite(owner) || !Number.isFinite(kind) || state.offlinePlaylistJob) return;
  const title = titleArg || (kind === 3 ? "Мне нравится" : "Плейлист");
  const job = { uid, owner, kind, title, done: 0, total: 0 };
  state.offlinePlaylistJob = job;
  syncOfflineControls();
  try {
    const library = await invoke("prepare_offline_playlist", { owner, kind, expectedUid: uid });
    if (uid !== state.uid || state.webFreeMode || state.offlinePlaylistJob !== job) return;
    applyOfflineLibrary(library);
    if (state.currentScreen?.kind === "offline") renderOfflineTracks();
    else if (state.currentScreen?.kind === "liked" && state.likedFilterMode === "offline") renderTracks();
    const saved = findSavedOfflinePlaylist(owner, kind);
    const trackIds = saved?.trackIds || [];
    const missing = trackIds.filter((id) => !state.offlineTracks.has(String(id)));
    job.total = trackIds.length;
    job.done = trackIds.length - missing.length;
    syncOfflinePlaylistControls();

    let downloaded = 0;
    let failed = 0;
    for (const trackId of missing) {
      if (uid !== state.uid || state.webFreeMode || state.offlinePlaylistJob !== job) break;
      const id = String(trackId);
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
      job.done += 1;
      syncOfflinePlaylistControls();
    }
    if (uid === state.uid && state.offlinePlaylistJob === job) {
      await refreshOfflineLibrary();
      if (failed > 0 && downloaded === 0 && job.total > 0) {
        showError(`Не удалось скачать треки плейлиста «${title}»`);
      } else if (failed > 0) {
        showToast(`Плейлист «${title}» скачан с пропусками (${failed})`, false);
      } else {
        showToast(`Плейлист «${title}» сохранён для офлайна`, true);
      }
    }
  } catch (error) {
    if (uid === state.uid && error !== "Загрузка отменена") showError(error);
  } finally {
    if (state.offlinePlaylistJob === job) state.offlinePlaylistJob = null;
    syncOfflineControls();
  }
}

el.btnOfflinePlaylistsBack.onclick = () => openScreen({ kind: "offline" });
el.btnDownloadPlaylist.onclick = () => {
  const pl = currentPlaylistForOffline();
  if (pl) downloadOfflinePlaylist(pl.uid, pl.kind, pl.title);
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
};
el.clearOfflineDialog.onclose = () => {
  if (el.clearOfflineDialog.returnValue === "clear") removeOfflineTrack(null);
};

function renderNowPlayingCover(track) {
  const src = trackCoverUrl(track);
  if (src && el.npCover.getAttribute("src") !== src) el.npCover.src = src;
  if (!src) el.npCover.removeAttribute("src");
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
  if (!androidApp) return;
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
    if (cover) islandCover.src = cover;
    else islandCover.removeAttribute("src");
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
  const property = compactViewport.matches ? "--seek-fraction" : "--seek-pct";
  const value = compactViewport.matches ? String(progress) : progress * 100 + "%";
  if (el.seekWrap.style.getPropertyValue(property) !== value) {
    el.seekWrap.style.setProperty(property, value);
  }
  if (compactViewport.matches && el.playerDock.style.getPropertyValue("--seek-fraction") !== value) {
    el.playerDock.style.setProperty("--seek-fraction", value);
  }
  if (!islandPanel.hidden) island.style.setProperty("--island-progress", String(progress));
}

function renderPosition(positionMs) {
  state.positionMs = positionMs || 0;
  if (document.hidden) return;
  const elapsed = fmtTime(state.positionMs);
  if ((!state.isSeeking || compactViewport.matches || androidApp) && el.timeElapsed.textContent !== elapsed) {
    el.timeElapsed.textContent = elapsed;
  }
  const lyricsVisible = el.lyricsOverlay.open && lyricsIsVisible();
  const duration = state.currentTrack?.durationMs || 0;
  if (!state.isSeeking || !duration) {
    const fraction = seekFraction();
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
  renderMobilePlayerPosition(state.positionMs);
  syncActiveLyric(state.positionMs);
}

function renderPlayback(track, positionMs, phase) {
  const prevTrackId = state.currentTrack?.id ?? null;
  const trackChanged = prevTrackId !== track?.id;
  const phaseChanged = state.playbackPhase !== phase;
  state.currentTrack = track;
  state.playbackPhase = phase;
  state.isPaused = phase !== "playing";
  if (isMobilePlayerOpen()) syncMobilePlayerShot();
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
  syncPlayerOfflineAction();
  renderNowPlayingCover(track);
  renderMediaIsland(track, phase);
  el.timeTotal.textContent = fmtTime(track?.durationMs);
  el.seekSlider.disabled = !track?.durationMs || !["playing", "paused"].includes(phase);
  if (trackChanged || el.seekSlider.disabled) state.isSeeking = false;

  if (trackChanged) {
    if (lyricsIsVisible()) loadCurrentLyrics();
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
  const liked = Boolean(state.currentTrack && state.likedIds.has(String(state.currentTrack.id)));
  el.btnNpLike.disabled = !state.currentTrack;
  el.btnNpLike.setAttribute("aria-pressed", String(liked));
  el.lyricsLike.setAttribute("aria-pressed", String(liked));
  el.lyricsLike.disabled = !state.currentTrack;
  if (mp.like) {
    mp.like.disabled = !state.currentTrack;
    mp.like.setAttribute("aria-pressed", String(liked));
  }
}

function isArtistLiked(artistId) {
  if (!artistId) return false;
  const targetId = String(artistId);
  return state.likedArtists.some((artist) => String(artist?.id) === targetId);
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
  mp.offlineBtn.classList.toggle("hidden", state.webFreeMode);
  mp.offlineBtn.disabled = !id || pending || state.webFreeMode;
  mp.offlineBtn.classList.toggle("is-added", saved);
  mp.offlineBtn.setAttribute("aria-pressed", String(saved));
  mp.offlineLabel.textContent = pending ? "Загрузка…" : saved ? "Скачано" : "Скачать";
}

function renderMobilePlayerOptions() {
  if (!mp.overlay) return;
  const repeatLabels = { none: "Повтор", all: "Повтор: все", one: "Повтор: 1" };
  mp.repeat.dataset.repeat = state.repeatMode;
  mp.repeat.setAttribute("aria-pressed", String(state.repeatMode !== "none"));
  mp.repeatLabel.textContent = repeatLabels[state.repeatMode] || "Повтор";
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

function createMobileRowCover(uri, altText, fallbackChar = "♪") {
  const wrap = document.createElement("div");
  wrap.className = "mobile-player-row-cover";
  const fallback = document.createElement("span");
  fallback.setAttribute("aria-hidden", "true");
  fallback.textContent = fallbackChar;
  wrap.appendChild(fallback);
  const src = coverUrl(uri, 100);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = altText || "";
    img.loading = "lazy";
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
  mp.artistFallback.textContent = (merged.name || "♫").trim().charAt(0).toUpperCase() || "♫";
  if (src) {
    if (mp.artistAvatar.getAttribute("src") !== src) mp.artistAvatar.src = src;
    mp.artistAvatar.classList.remove("hidden");
    mp.artistFallback.classList.add("hidden");
  } else {
    mp.artistAvatar.removeAttribute("src");
    mp.artistAvatar.classList.add("hidden");
    mp.artistFallback.classList.remove("hidden");
  }
  syncMobilePlayerArtistLike();
}

function renderMobilePlayerSimilar(tracks, statusMessage = "") {
  if (!mp.similarList) return;
  const list = Array.isArray(tracks) ? tracks : [];
  mp.similarList.replaceChildren();
  if (!list.length) {
    mp.similarStatus.textContent = statusMessage || "Похожие треки не найдены";
    mp.similarStatus.classList.remove("hidden");
    return;
  }
  mp.similarStatus.classList.add("hidden");
  const frag = document.createDocumentFragment();
  list.forEach((item, index) => {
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
    const cover = createMobileRowCover(playlistCoverUri(playlist), "", "♫");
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
    addBtn.textContent = isAdded ? "✓" : "+";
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
          mobileTrackAddedPlaylists.set(trackId, set);
        }
        set.add(key);
        addBtn.classList.add("is-added");
        addBtn.textContent = "✓";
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
    if (artistId) mobileArtistBriefCache.set(artistId, brief);
    renderMobilePlayerArtist(primaryArtist, brief);
  }

  if (similarRes.status === "fulfilled" && Array.isArray(similarRes.value) && similarRes.value.length) {
    const filtered = similarRes.value.filter((item) => String(item?.id) !== trackId);
    mobileSimilarCache.set(trackId, filtered);
    renderMobilePlayerSimilar(filtered);
  } else if (brief?.popularTracks?.length) {
    const fallback = brief.popularTracks.filter((item) => String(item?.id) !== trackId).slice(0, 12);
    mobileSimilarCache.set(trackId, fallback);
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

function syncMobilePlayerShot() {
  const shot = mp.shot;
  const src = isMobilePlayerOpen() && !document.hidden ? mobileShotUrl(state.currentTrack) : null;
  if (shot.getAttribute("src") !== src) {
    shot.classList.remove("is-visible");
    shot.pause();
    if (src) {
      shot.src = src;
    } else {
      shot.removeAttribute("src");
      shot.load();
    }
  }
  if (!src || !shot.paused || shot.error) return;

  shot.play().catch((error) => {
    if (error.name !== "AbortError" && shot.getAttribute("src") === src) {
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
    if (mp.cover.getAttribute("src") !== src) mp.cover.src = src;
    mp.cover.classList.remove("hidden");
    mp.coverFallback.classList.add("hidden");
  } else {
    mp.cover.removeAttribute("src");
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

  mp.shareBtn.disabled = !track?.id;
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
}

function updateMobileSleepLabel() {
  if (!mp.sleepBtn) return;
  let activeOption = "0";
  let label = "Таймер сна";
  if (mobileSleepMode === "track-end") {
    activeOption = "track-end";
    label = "До конца трека";
  } else if (mobileSleepDeadline) {
    const remainingSec = Math.max(0, Math.ceil((mobileSleepDeadline - Date.now()) / 1000));
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, "0");
    activeOption = String(mobileSleepMode || "");
    label = `${mins}:${secs}`;
  }
  mp.sleepLabel.textContent = label;
  mp.sleepBtn.classList.toggle("is-active", activeOption !== "0");
  for (const btn of mp.sleepOptions) {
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
    removeBtn.textContent = "✕";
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
  if (scrollToCurrent && state.currentIndex !== null) {
    mp.queueList.querySelector(`[data-mobile-queue-idx="${state.currentIndex}"]`)
      ?.scrollIntoView({ block: "center", behavior: "instant" });
  }
}

function openMobileQueueSheet() {
  if (!mp.queueSheet) return;
  closeMobileSleepSheet();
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

function openMobileSleepSheet() {
  if (!mp.sleepSheet) return;
  closeMobileQueueSheet();
  updateMobileSleepLabel();
  mp.sleepSheet.classList.remove("hidden");
  mp.sleepBtn.setAttribute("aria-expanded", "true");
  mp.sleepClose.focus({ preventScroll: true });
}

function closeMobileSleepSheet() {
  if (!mp.sleepSheet || mp.sleepSheet.classList.contains("hidden")) return;
  mp.sleepSheet.classList.add("hidden");
  mp.sleepBtn.setAttribute("aria-expanded", "false");
}

async function shareTrack(track) {
  if (!track?.id) return;
  const artistNames = (track.artists || []).map((a) => a?.name).filter(Boolean).join(", ");
  const label = artistNames ? `${artistNames} — ${track.title || "Трек"}` : (track.title || "Трек");
  const albumId = track.albums?.find((a) => a?.id)?.id;
  const url = albumId
    ? `https://music.yandex.ru/album/${albumId}/track/${track.id}`
    : `https://music.yandex.ru/track/${track.id}`;
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: label, text: label, url });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast("Ссылка на трек скопирована", true);
  } catch {
    showToast(label, true);
  }
}

function startTrackWave(track) {
  if (!track?.id) return;
  const station = normalizePinnedItem({
    kind: "wave",
    seeds: [`track:${track.id}`],
    title: track.title ? `Моя волна по треку «${track.title}»` : "Моя волна",
    filters: { ...DEFAULT_WAVE_FILTERS },
    coverUri: track.coverUri || null,
  });
  state.waveStarting = true;
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS }, station);
  renderWaveView();
  mp.scroll.scrollTo({ top: 0, behavior: "smooth" });
  showToast(track.title ? `Моя волна по треку «${track.title}»` : "Запущена Моя волна", true);
}

function openMobilePlayer() {
  if (!compactViewport.matches || !state.currentTrack || !mp.overlay) return;
  clearTimeout(mobileClosingTimer);
  mobileClosingTimer = null;
  closeProfilePopover(false);
  setPlayerMoreOpen(false);
  hideContextMenu();
  closePlaylistMenu(false);
  closeMobileQueueSheet();
  closeMobileSleepSheet();

  renderMobilePlayer(false);
  renderNowPlayingLike();
  renderMobilePlayerPosition(state.positionMs);
  renderMobilePlayerPlaylists();
  loadMobilePlayerDetails(state.currentTrack);
  if (!state.playlistsReady && state.uid) refreshPlaylistList();
  if (!state.collectionMediaLoaded && state.uid) requestCollectionMedia(false);

  mp.overlay.classList.remove("hidden");
  void mp.overlay.offsetHeight;
  mp.scroll.scrollTop = 0;
  requestAnimationFrame(() => {
    if (!mp.overlay.classList.contains("hidden") && mobileClosingTimer === null) {
      mp.overlay.classList.add("is-open");
      syncMobilePlayerShot();
      renderMobilePlayerPosition(state.positionMs);
    }
  });
  mp.closeBtn.focus({ preventScroll: true });
}

function closeMobilePlayer(immediate = false) {
  if (!mp.overlay || mp.overlay.classList.contains("hidden")) return;
  clearTimeout(mobileClosingTimer);
  mobileClosingTimer = null;
  closeMobileQueueSheet();
  closeMobileSleepSheet();
  mp.overlay.classList.remove("is-open");
  syncMobilePlayerShot();
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (immediate || reducedMotion) {
    mp.overlay.classList.add("hidden");
    return;
  }
  mobileClosingTimer = setTimeout(() => {
    mobileClosingTimer = null;
    if (!mp.overlay.classList.contains("is-open")) {
      mp.overlay.classList.add("hidden");
    }
  }, 300);
}

function showSearchStatus(message) {
  el.searchPanel.innerHTML = "";
  const box = document.createElement("div");
  box.className = "search-empty muted";
  box.textContent = message;
  el.searchPanel.appendChild(box);
}

function createMediaCard({ uri, title, subtitle, badge = "", fallbackText = "♪", pinItem = null, menuTarget = null, onClick }) {
  const normalizedPin = pinItem ? normalizePinnedItem(pinItem) : null;
  const interactiveContainer = Boolean(badge || normalizedPin);
  const card = document.createElement(interactiveContainer ? "div" : "div");
  card.className = "card";
  if (badge) card.classList.add("landing-card");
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
  const resolvedMenu = menuTarget || (normalizedPin ? pinnedItemToTarget(normalizedPin) : null);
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
    fallbackText,
  });
  if (normalizedPin) {
    const pinBtn = createCardPinButton(normalizedPin);
    if (pinBtn) cover.appendChild(pinBtn);
  }
  if (badge) {
    const label = document.createElement("span");
    label.className = "landing-card-badge";
    label.textContent = badge;
    cover.appendChild(label);
  }
  card.appendChild(cover);
  const titleEl = document.createElement("div");
  titleEl.className = "card-title";
  titleEl.textContent = title;
  card.appendChild(titleEl);
  if (subtitle) {
    const subEl = document.createElement("div");
    subEl.className = "card-sub";
    subEl.textContent = subtitle;
    card.appendChild(subEl);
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
if (androidApp) {
  const pins = document.getElementById("android-pins");
  pins.append(el.sidebar.querySelector(".playlist-section-heading"), el.playlistsList);
}

const unboxingBackdrop = document.getElementById("unboxing-backdrop");
const unboxingClose = document.getElementById("btn-close-unboxing");
let unboxingQueue = Promise.resolve();
let unboxingTrigger = null;

function hideUnboxing() {
  const trigger = unboxingTrigger;
  unboxingTrigger = null;
  unboxingBackdrop.hidden = true;
  el.appShell.inert = false;
  trigger?.banner.focus({ preventScroll: true });
}

function closeUnboxing() {
  if (unboxingBackdrop.hidden) return;
  hideUnboxing();
  if (androidApp) {
    void invoke("close_unboxing_overlay").catch(showError);
    return;
  }
  unboxingQueue = unboxingQueue.then(() => invoke("close_unboxing_overlay")).catch(showError);
}

for (const banner of document.querySelectorAll(".year-story-banner")) {
  banner.onclick = () => {
    if (!unboxingBackdrop.hidden) return;
    unboxingBackdrop.hidden = false;
    el.appShell.inert = true;
    const request = { banner };
    unboxingTrigger = request;
    unboxingClose.focus();
    unboxingQueue = unboxingQueue.then(async () => {
      if (unboxingTrigger !== request) return;
      try {
        await invoke("open_unboxing_overlay", { url: "https://music.yandex.ru/slides/special/unboxing2026" });
        if (androidApp && unboxingTrigger === request) hideUnboxing();
      } catch (error) {
        if (unboxingTrigger !== request) return;
        hideUnboxing();
        await invoke("close_unboxing_overlay").catch(() => {});
        showError(error);
      }
    });
  };
}
unboxingClose.onclick = closeUnboxing;
unboxingBackdrop.onclick = (event) => {
  if (event.target === unboxingBackdrop) closeUnboxing();
};
listen("ym://unboxing-closed", () => {
  if (!unboxingBackdrop.hidden) hideUnboxing();
});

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
  if (progress === "new") return { direction: "new", label: "NEW", description: "Новый трек в чарте" };
  if (progress === "up" || progress !== "down" && shift > 0) {
    return { direction: "up", label: `↑${change || ""}`, description: change ? `Подъём на ${change}` : "Подъём в чарте" };
  }
  if (progress === "down" || shift < 0) {
    return { direction: "down", label: `↓${change || ""}`, description: change ? `Снижение на ${change}` : "Снижение в чарте" };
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
        subtitle: cleanLandingText(entry.description),
        badge: album ? "Альбом" : "Плейлист",
        pinItem,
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
  if (reducedMotion.matches || Math.abs(from - to) < 1) return;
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
  el.searchPanel.innerHTML = "";
  state.lastSearchResults = results;
  if (state.currentScreen?.kind === "search") {
    state.currentScreen.results = results;
  }

  let hasAny = false;

  if (results.tracks?.length) {
    hasAny = true;
    const h = document.createElement("h3");
    h.textContent = "Треки";
    el.searchPanel.appendChild(h);
    const list = document.createElement("div");
    list.className = "tracks-list";
    results.tracks.forEach((track, idx) => {
      list.appendChild(renderTrackRow(track, idx, async () => {
        openScreen({ kind: "searchTracks", query: state.lastSearchQuery, tracks: results.tracks });
        await invoke("play_tracks", { tracks: results.tracks, startIndex: idx });
      }, { active: state.currentTrack?.id === track.id }));
    });
    el.searchPanel.appendChild(list);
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
        pinItem: pinFromAlbum(album),
        menuTarget: albumToMenuTarget(album),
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
      grid.appendChild(createMediaCard({
        uri: artist.cover?.uri,
        title: artist.name,
        subtitle: "Исполнитель",
        fallbackText: "♫",
        onClick: () => openArtistPage(artist),
      }));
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
}

// --- Настройки звука, кривая АЧХ и эквалайзер ---
function fmtDb(db) {
  const num = Number(db) || 0;
  const txt = Number.isInteger(num) ? num.toFixed(0) : num.toFixed(1);
  return `${num > 0 ? "+" : ""}${txt} dB`;
}

function renderQualityControls() {
  const selected = state.webFreeMode ? "lq" : state.quality === "lossless" ? "lossless"
    : ["hq", "nq"].includes(state.quality) ? "hq" : "lq";
  el.webQualityHint.classList.toggle("hidden", !state.webFreeMode);
  el.eqQualityGroup.querySelectorAll("input[type=radio]").forEach((input) => {
    input.disabled = state.webFreeMode && input.value !== "lq";
    input.checked = input.value === selected;
    input.closest("label").title = input.disabled ? el.webQualityHint.textContent : "";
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

const eqPresetOptions = ["Свой", ...Object.keys(EQ_PRESETS)].map((name) => {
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
  check.textContent = "✓";
  option.append(label, check);
  option.onclick = () => selectEqPreset(name);
  el.eqPresetsMenu.appendChild(option);
  return option;
});

function setSelectedEqPreset(name) {
  el.eqPresetsValue.textContent = name;
  eqPresetOptions.forEach((option) => {
    option.setAttribute("aria-selected", String(option.dataset.value === name));
  });
}

function isEqPresetMenuOpen() {
  return !el.eqPresetsMenu.classList.contains("hidden");
}

function closeEqPresetMenu(restoreFocus = false) {
  if (!isEqPresetMenuOpen()) return;
  el.eqPresetsMenu.classList.add("hidden");
  el.eqPresets.setAttribute("aria-expanded", "false");
  if (restoreFocus) el.eqPresets.focus();
}

function positionEqPresetMenu() {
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
}

function selectEqPreset(name) {
  state.eq.presetName = name;
  if (Object.hasOwn(EQ_PRESETS, name)) {
    state.eq.bandsDb = [...EQ_PRESETS[name]];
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

function renderEqualizerUi() {
  el.eqEnabled.checked = state.eq.enabled;
  el.eqNormalize.checked = state.eq.normalizeVolume;
  el.eqLevel.value = state.eq.preampDb ?? 0;
  el.eqLevelValue.textContent = fmtDb(el.eqLevel.value);
  el.eqLevel.setAttribute("aria-valuetext", el.eqLevelValue.textContent);
  const preset = state.eq.presetName === "Усиление басов" ? "Бас" : state.eq.presetName;
  setSelectedEqPreset(Object.hasOwn(EQ_PRESETS, preset) ? preset : "Свой");
  eqBandInputs.forEach(({ slider, output }, index) => {
    slider.value = state.eq.bandsDb[index] || 0;
    slider.disabled = !state.eq.enabled;
    output.textContent = fmtDb(slider.value);
    slider.setAttribute("aria-valuetext", output.textContent);
  });
  renderEqCurve();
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
  const equalizer = { ...state.eq, bandsDb: [...state.eq.bandsDb] };
  pendingEq = equalizer;
  invoke("set_equalizer", { equalizer }).catch((error) => {
    if (pendingEq === equalizer) pendingEq = null;
    showError(error);
  });
}

function sameEqualizer(first, second) {
  return first.enabled === second.enabled && first.normalizeVolume === second.normalizeVolume
    && first.presetName === second.presetName && (first.preampDb ?? 0) === second.preampDb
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

el.btnEq.onclick = () => {
  closeProfilePopover(false);
  setPlayerMoreOpen(false);
  renderQualityControls();
  renderEqualizerUi();
  el.eqModal.classList.remove("hidden");
  el.btnCloseEq.focus();
};

function closeSoundSettings() {
  closeEqPresetMenu(false);
  flushEqualizer();
  el.eqModal.classList.add("hidden");
  if (isMobilePlayerOpen() && mp.eqBtn) mp.eqBtn.focus();
  else el.btnPlayerMore.focus();
}

el.eqModal.querySelector(".eq-scroll").addEventListener("scroll", () => closeEqPresetMenu(false));
window.addEventListener("resize", () => {
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  if (isProfilePopoverOpen()) positionProfilePopover();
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
  el.settingCustomTheme.checked = customThemeEnabled;
  el.settingReplacePlayerColors.checked = replacePlayerColors;
  el.settingReplacePlayerColors.disabled = !customThemeEnabled;
  el.settingDisableWaveAnimation.checked = disableWaveAnimation;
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
  uiScale = Number.isFinite(percent) ? Math.min(200, Math.max(1, Math.round(percent))) : uiScale;
  document.documentElement.style.setProperty("--desktop-ui-scale", uiScale / 100);
  saveUiPreference(uiScaleKey, String(uiScale));
  renderDesktopUiScale();
  positionProfilePopover();
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  if (el.wavePills.matches(":popover-open")) positionWaveSettings();
}

function renderInterfacePreferences() {
  renderSidebarSide();
  renderThemePreferences();
  el.settingAdaptiveBackground.checked = adaptiveBackground;
  if (androidApp) {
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

function openSettingsModal(tabName = "discord") {
  if (androidApp && tabName === "discord") tabName = "interface";
  const fromPopover = el.profilePopover.contains(document.activeElement);
  closeProfilePopover(fromPopover);
  renderDiscordPreferences();
  renderInterfacePreferences();
  refreshAutostartSetting();
  selectSettingsTab(tabName);
  if (!el.settingsModal.open) {
    el.settingsModal.showModal();
  }
  el.settingsModal.scrollTop = 0;
  if (tabName === "interface") {
    const heading = document.getElementById("settings-interface-title");
    heading.focus({ preventScroll: true });
    if (!compactViewport.matches) {
      heading.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
    return;
  }
  const activeTab = el.settingsModal.querySelector(`[data-settings-tab="${tabName}"]`);
  activeTab?.focus({ preventScroll: true });
}

el.btnSettingsBack.onclick = () => {
  el.settingsModal.close();
  openProfilePopover(false);
};
el.btnCloseSettings.onclick = () => el.settingsModal.close();
getVersion().then((version) => {
  document.getElementById("settings-version").textContent = `v${version}`;
}).catch(console.warn);
el.settingsModal.addEventListener("click", (event) => {
  if (event.target === el.settingsModal) {
    const bounds = el.settingsModal.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) el.settingsModal.close();
    return;
  }
  const tab = event.target.closest("[data-settings-tab]");
  if (tab) selectSettingsTab(tab.dataset.settingsTab);
  const position = event.target.closest("[data-wave-position]")?.dataset.wavePosition;
  if (position) setWaveSettingsPosition(position);
  const side = event.target.closest("[data-sidebar-side]")?.dataset.sidebarSide;
  if (side) setSidebarSide(side);
});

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
  document.getElementById("window-close-title").focus();
}).catch(console.warn);

async function refreshAutostartSetting() {
  if (!el.settingAutostart) return;
  try {
    if (androidApp) return;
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
  document.getElementById("legal-title").focus();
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
let nativeWindowVisible = true;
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
const isMobileWallpaperMode = () => androidApp || compactViewport.matches;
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
    img.onload = () => {
      try {
        const maxSide = 2160;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.9);
        resolve(compressed.startsWith("data:") ? compressed : raw);
      } catch {
        resolve(raw);
      }
    };
    img.onerror = () => resolve(raw);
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
  const play = wallpaper.video && nativeWindowVisible && !document.hidden && !el.wallpaperLayer.hidden;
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

function showWallpaper(next) {
  wallpaper = next || { path: null, dataUrl: null, video: false };
  const video = el.wallpaperVideo;
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.hidden = true;
  el.wallpaperPreviewVideo.hidden = true;
  for (const image of [el.wallpaperImage, el.wallpaperPreviewImage]) {
    image.removeAttribute("src");
    image.hidden = true;
  }
  const source = wallpaper.path ? convertFileSrc(wallpaper.path) : wallpaper.dataUrl;
  if (!source) {
    setWallpaperLayerVisible(false);
    return;
  }
  if (wallpaper.video && !wallpaper.dataUrl) {
    video.muted = true;
    video.hidden = false;
    video.src = source;
  } else {
    for (const image of [el.wallpaperImage, el.wallpaperPreviewImage]) {
      image.hidden = false;
      image.src = source;
    }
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
  input.onchange = saveWallpaperOptions;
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
let snowfallWidth = 0;
let snowfallHeight = 0;
const flakes = [];
const snowfallObserver = new ResizeObserver(resizeSnowfall);

function snowfallDensity() {
  return androidApp || compactViewport.matches ? Math.ceil(snowfallConfig.density / 4) : snowfallConfig.density;
}

function loadSnowfallConfig() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(snowfallKey));
  } catch {
    // Keep defaults if storage is unavailable or malformed.
  }
  const config = {
    enabled: typeof saved?.enabled === "boolean" ? saved.enabled
      : readUiPreference("ym_snowfall_enabled", ["true", "false"], String(!reducedMotion.matches)) === "true",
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
  const maxScale = androidApp || compactViewport.matches ? 1 : 1.5;
  const scale = Math.min(window.devicePixelRatio || 1, maxScale, Math.sqrt(2500000 / (width * height)));
  const pixelsWide = Math.ceil(width * scale);
  const pixelsHigh = Math.ceil(height * scale);
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide;
    canvas.height = pixelsHigh;
  }
  snowfallContext.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  if (snowfallWidth && snowfallHeight) {
    for (const flake of flakes) {
      flake.x *= width / snowfallWidth;
      flake.y *= height / snowfallHeight;
    }
  }
  snowfallWidth = width;
  snowfallHeight = height;
  if (androidApp || compactViewport.matches) flakes.length = Math.min(flakes.length, snowfallDensity());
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
  snowfallFrame = requestAnimationFrame(drawSnowfall);
  if ((androidApp || compactViewport.matches) && snowfallTime !== null && now - snowfallTime < 1000 / 30 - 1) return;
  const elapsed = snowfallTime === null ? 0 : Math.min((now - snowfallTime) / 1000, 0.05);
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
  const play = snowfallConfig.enabled && nativeWindowVisible && !document.hidden;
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
  syncWallpaperPlayback();
  syncSnowfall();
  syncWaveAnimation();
}

document.addEventListener("visibilitychange", () => {
  document.documentElement.classList.toggle("effects-paused", document.hidden);
  syncWindowEffects();
  syncMobilePlayerShot();
  if (!document.hidden) renderPosition(state.positionMs);
});
listen("ym://wallpaper-visible", ({ payload }) => {
  nativeWindowVisible = payload;
  syncWindowEffects();
}).catch(console.warn);
syncSnowfall();
initWallpaper();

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
  window.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key !== "0") return;
    event.preventDefault();
    event.stopPropagation();
    setDesktopUiScale(100);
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

function renderPlayQueue(scrollToCurrent = false) {
  const scrollTop = el.playQueueBody.scrollTop;
  queueDrag = null;
  const revision = state.queueRevision;
  el.playQueueCount.textContent = `${state.queueTracks.length} треков`;
  el.btnClearPlayQueue.disabled = state.queueTracks.length <= Number(state.currentIndex !== null) && !state.waveActive;
  el.playQueueBody.innerHTML = "";
  if (!state.queueTracks.length) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.style.padding = "12px 4px";
    empty.textContent = "Очередь пуста";
    el.playQueueBody.appendChild(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  state.queueTracks.forEach((track, idx) => {
    const row = renderTrackRow(track, idx, () => {
      invoke("play_at", { index: idx }).catch(showError);
    }, {
      queueMode: true, active: idx === state.currentIndex,
      remove: () => editQueue({ type: "remove", index: idx }, revision),
    });
    row.draggable = state.queueTracks.length > 1;
    row.ondragstart = (event) => {
      if (event.target !== row || revision !== state.queueRevision) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(idx));
      queueDrag = { from: idx, revision, target: null };
      row.classList.add("is-dragging");
    };
    row.ondragend = () => {
      row.classList.remove("is-dragging");
      queueDrag?.target?.classList.remove("drop-before", "drop-after");
      queueDrag = null;
    };
    const isAfter = (event) => {
      const { top, height } = row.getBoundingClientRect();
      return event.clientY > top + height / 2;
    };
    row.ondragover = (event) => {
      if (queueDrag?.revision !== revision) return;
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
      if (queueDrag?.revision !== revision) return;
      event.preventDefault();
      const { from } = queueDrag;
      const boundary = idx + Number(isAfter(event));
      const to = boundary - Number(from < boundary);
      if (to !== from) editQueue({ type: "move", from, to }, revision);
    };
    frag.appendChild(row);
  });
  el.playQueueBody.appendChild(frag);
  el.playQueueBody.scrollTop = scrollTop;
  if (scrollToCurrent && state.currentIndex !== null) {
    const activeRow = el.playQueueBody.querySelector(`[data-queue-idx="${state.currentIndex}"]`);
    activeRow?.scrollIntoView({ block: "center", behavior: "instant" });
  }
}

let queueDrag = null;

function editQueue(edit, revision = state.queueRevision) {
  invoke("edit_queue", { revision, edit }).catch(showError);
}

el.btnClearPlayQueue.onclick = () => editQueue({ type: "clear" });

el.btnLyrics.onclick = () => {
  if (compactViewport.matches) {
    setRightDrawer("none");
    openLyricsOverlay();
  } else {
    setRightDrawer(state.rightDrawer === "lyrics" ? "none" : "lyrics");
  }
};
function syncCompactLayout() {
  document.querySelector(".desktop-ui-scale-settings").hidden = androidApp || compactViewport.matches;
  el.searchInput.placeholder = compactViewport.matches
    ? "Поиск в музыке" : "Поиск треков, альбомов, исполнителей, плейлистов...";
  placePlayerDock();
  positionProfilePopover();
}

compactViewport.addEventListener("change", () => {
  closeWaveSettings(true);
  if (!compactViewport.matches) closeMobilePlayer(true);
  if (isMobileWallpaperMode() !== lastWallpaperMobileMode) initWallpaper();
  syncCompactLayout();
  if (isEqPresetMenuOpen()) positionEqPresetMenu();
  renderWaveView();
  renderMediaIsland(state.currentTrack, state.playbackPhase);
  renderPosition(state.positionMs);
});
syncCompactLayout();

const { playerDock } = el;
new ResizeObserver(() => {
  const clearance = Math.ceil(layoutRect(playerDock).height) + 16;
  playerDock.closest(".main-area").style.setProperty("--mini-player-clearance", clearance + "px");
  if (androidApp && compactViewport.matches) renderMediaIsland(state.currentTrack, state.playbackPhase);
}).observe(playerDock);

el.btnCloseLyrics.onclick = () => setRightDrawer("none");
el.btnPlayQueue.onclick = () => setRightDrawer(state.rightDrawer === "queue" ? "none" : "queue");
el.desktopPlayerLyrics.onclick = () => el.btnLyrics.click();
el.desktopPlayerQueue.onclick = () => el.btnPlayQueue.click();
el.btnClosePlayQueue.onclick = () => setRightDrawer("none");
el.btnExpandLyrics.onclick = openLyricsOverlay;
el.npOpenLyrics.onclick = () => {
  if (compactViewport.matches && state.currentTrack) openMobilePlayer();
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
  if (state.currentScreen?.kind === "liked") renderTracks();
};
el.likedSortSelect.onchange = () => {
  state.likedSortMode = el.likedSortSelect.value;
  if (state.currentScreen?.kind === "liked") renderTracks();
};
document.querySelectorAll("[data-liked-filter]").forEach((btn) => {
  btn.onclick = () => {
    const mode = btn.dataset.likedFilter || "all";
    if (state.likedFilterMode === mode) return;
    state.likedFilterMode = mode;
    syncLikedFilterUi();
    if (state.currentScreen?.kind === "liked") renderTracks();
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
  el.waveSettingsButton.setAttribute("aria-expanded", String(opening));
  if (opening) {
    closeProfilePopover(false);
    renderWaveSettings();
    positionWaveSettings();
    if (compactViewport.matches) return;
    for (const element of [el.mainContent, el.searchInput, el.seekWrap, el.waveSettingsButton, el.wavePills]) {
      waveSettingsObserver.observe(element);
    }
  } else {
    clearTimeout(waveSettingsCloseTimer);
    el.wavePills.classList.remove("is-expanded", "is-sliding");
    el.wavePills.inert = true;
    waveSettingsObserver.disconnect();
  }
});

el.wavePills.addEventListener("toggle", () => {
  if (compactViewport.matches) syncWaveAnimation();
});

el.waveSettingsButton.onclick = (event) => {
  event.preventDefault();
  if (el.wavePills.classList.contains("is-expanded")) closeWaveSettings();
  else openWaveSettings();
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
    el.waveSettingsButton.focus({ preventScroll: true });
    return;
  }
  const { filter, value, wavePosition, waveMode: nextMode } = button.dataset;
  if (wavePosition) {
    setWaveSettingsPosition(wavePosition);
  } else if (nextMode) {
    waveMode = nextMode;
    saveUiPreference("ym.wave.mode", waveMode);
    syncWaveAnimation();
  } else if (filter) {
    const filters = state.pendingWaveSettings?.filters ?? state.waveFilters;
    applyWaveFilters({ ...filters, [filter]: filters[filter] === value ? DEFAULT_WAVE_FILTERS[filter] : value });
    return;
  }
  renderWaveSettings();
});

el.wavePinButton.onclick = () => toggleSidebarPin(currentWavePin());

el.waveSettingsReset.onclick = () => applyWaveFilters({ ...DEFAULT_WAVE_FILTERS });

function applyWaveFilters(filters, station = null) {
  const requestId = ++state.nextRequestId;
  const item = station || displayedWavePin();
  const applied = filters ?? { ...DEFAULT_WAVE_FILTERS };
  state.pendingWaveSettings = { filters: applied, requestId, item };
  refreshWavePalette();
  renderWaveSettings();
  waveSettingsCommand = waveSettingsCommand.then(() => {
    if (state.pendingWaveSettings?.requestId === requestId) {
      return item ? invoke("start_pinned_wave", { station: { seeds: item.seeds, filters }, requestId })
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
  applyWaveFilters({ ...DEFAULT_WAVE_FILTERS });
  el.waveSettingsButton.focus({ preventScroll: true });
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

el.navWave.onclick = () => openScreen({ kind: "wave" });

el.searchInput.oninput = () => {
  clearTimeout(searchTimer);
  state.searchRequestId = null;
  const q = el.searchInput.value.trim();
  if (!q) {
    el.searchPanel.replaceChildren();
    if (state.currentScreen?.kind === "search") {
      openScreen(state.lastNonSearchScreen || { kind: "collection" });
    }
    return;
  }
  searchTimer = setTimeout(() => {
    openScreen({ kind: "search", query: q });
  }, 300);
};

el.searchInput.onkeydown = (event) => {
  if (event.key === "Enter") {
    const q = el.searchInput.value.trim();
    if (q) {
      clearTimeout(searchTimer);
      openScreen({ kind: "search", query: q });
    }
  }
};

function setPlayerMoreOpen(open) {
  if (open) closeProfilePopover(false);
  el.playerMoreMenu.classList.toggle("hidden", !open);
  el.btnPlayerMore.setAttribute("aria-expanded", String(open));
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

document.addEventListener("pointerdown", (event) => {
  if (!el.wavePills.contains(event.target) && !el.waveSettingsControl.contains(event.target) && !el.sidebarToggle.contains(event.target)) {
    closeWaveSettings();
  }
  if (!el.playerMoreBox.contains(event.target)) setPlayerMoreOpen(false);
  if (!el.volumeBox.contains(event.target)) setMainVolumeOpen(false);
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
  el.seekTooltip.style.left = el.playerDock.classList.contains("desktop-player-panel")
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
      invoke("seek_ms", { positionMs: targetMs }).catch(showError);
    }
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

let capsuleGesture = null;
let suppressCapsuleClickUntil = 0;

function applyCapsuleScrub(fraction, duration) {
  const sliderVal = String(Math.round(fraction * 1000));
  if (el.seekSlider.value !== sliderVal) el.seekSlider.value = sliderVal;
  updateMainSeekFill(fraction);
  el.timeElapsed.textContent = fmtTime(duration * fraction);
}

function finishCapsuleGesture(commit) {
  if (!capsuleGesture) return;
  const { swiping, fraction } = capsuleGesture;
  capsuleGesture = null;
  el.seekWrap.classList.remove("is-scrubbing");
  if (!swiping) return;
  suppressCapsuleClickUntil = Date.now() + 450;
  state.isSeeking = false;
  const duration = state.currentTrack?.durationMs || 0;
  if (commit && duration && ["playing", "paused"].includes(state.playbackPhase)) {
    invoke("seek_ms", { positionMs: Math.round(fraction * duration) }).catch(showError);
  } else {
    renderPosition(state.positionMs);
  }
}

el.btnNpLike.addEventListener("click", (event) => {
  event.stopPropagation();
});

el.seekWrap.addEventListener("touchstart", (event) => {
  if (!compactViewport.matches || state.currentView === "wave" || !state.currentTrack || event.touches.length !== 1) return;
  if (event.target.closest("#btn-np-like")) return;
  const touch = event.touches[0];
  capsuleGesture = {
    kind: "touch",
    id: touch.identifier,
    startX: touch.clientX,
    startY: touch.clientY,
    rect: el.seekWrap.getBoundingClientRect(),
    swiping: false,
    fraction: seekFraction(),
  };
}, { passive: true });

el.seekWrap.addEventListener("touchmove", (event) => {
  if (!capsuleGesture || capsuleGesture.kind !== "touch") return;
  const touch = [...event.touches].find((t) => t.identifier === capsuleGesture.id);
  if (!touch) return;
  const dx = touch.clientX - capsuleGesture.startX;
  const dy = touch.clientY - capsuleGesture.startY;
  if (!capsuleGesture.swiping) {
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
      capsuleGesture = null;
      return;
    }
    if (Math.abs(dx) > 10) {
      capsuleGesture.swiping = true;
      el.seekWrap.classList.add("is-scrubbing");
      const duration = state.currentTrack?.durationMs || 0;
      if (duration && ["playing", "paused"].includes(state.playbackPhase)) {
        state.isSeeking = true;
      }
    }
  }
  if (capsuleGesture.swiping) {
    event.preventDefault();
    const duration = state.currentTrack?.durationMs || 0;
    if (!duration || !["playing", "paused"].includes(state.playbackPhase)) return;
    capsuleGesture.fraction = clampFraction(touch.clientX, capsuleGesture.rect);
    applyCapsuleScrub(capsuleGesture.fraction, duration);
  }
}, { passive: false });

el.seekWrap.addEventListener("touchend", (event) => {
  if (!capsuleGesture || capsuleGesture.kind !== "touch") return;
  if (capsuleGesture.swiping) event.preventDefault();
  finishCapsuleGesture(true);
});

el.seekWrap.addEventListener("touchcancel", () => {
  if (capsuleGesture?.kind === "touch") finishCapsuleGesture(false);
});

el.seekWrap.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch" || event.button !== 0) return;
  if (!compactViewport.matches || state.currentView === "wave" || !state.currentTrack) return;
  if (event.target.closest("#btn-np-like")) return;
  capsuleGesture = {
    kind: "pointer",
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    rect: el.seekWrap.getBoundingClientRect(),
    swiping: false,
    fraction: seekFraction(),
  };
  try { el.seekWrap.setPointerCapture(event.pointerId); } catch {}
});

el.seekWrap.addEventListener("pointermove", (event) => {
  if (!capsuleGesture || capsuleGesture.kind !== "pointer" || capsuleGesture.id !== event.pointerId) return;
  const dx = event.clientX - capsuleGesture.startX;
  const dy = event.clientY - capsuleGesture.startY;
  if (!capsuleGesture.swiping && Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy)) {
    capsuleGesture.swiping = true;
    el.seekWrap.classList.add("is-scrubbing");
    const duration = state.currentTrack?.durationMs || 0;
    if (duration && ["playing", "paused"].includes(state.playbackPhase)) {
      state.isSeeking = true;
    }
  }
  if (capsuleGesture.swiping) {
    event.preventDefault();
    const duration = state.currentTrack?.durationMs || 0;
    if (!duration || !["playing", "paused"].includes(state.playbackPhase)) return;
    capsuleGesture.fraction = clampFraction(event.clientX, capsuleGesture.rect);
    applyCapsuleScrub(capsuleGesture.fraction, duration);
  }
});

el.seekWrap.addEventListener("pointerup", (event) => {
  if (!capsuleGesture || capsuleGesture.kind !== "pointer" || capsuleGesture.id !== event.pointerId) return;
  try { el.seekWrap.releasePointerCapture(event.pointerId); } catch {}
  finishCapsuleGesture(true);
});

el.seekWrap.addEventListener("pointercancel", (event) => {
  if (!capsuleGesture || capsuleGesture.kind !== "pointer" || capsuleGesture.id !== event.pointerId) return;
  try { el.seekWrap.releasePointerCapture(event.pointerId); } catch {}
  finishCapsuleGesture(false);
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

if (mobileWaveEl.visual) {
  mobileWaveEl.visual.addEventListener("click", (event) => {
    if (!compactViewport.matches || !state.currentTrack) return;
    if (Date.now() < suppressWaveClickUntil) return;
    event.stopPropagation();
    openMobilePlayer();
  });
}

let suppressWaveClickUntil = 0;

function bindHorizontalTrackSwipe({
  surface,
  getVisualTarget,
  canStart,
  onAfterSwipe = null,
  threshold = 50,
}) {
  if (!surface) return;
  let gesture = null;
  let resetTimer = null;
  let suppressClickUntil = 0;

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
    target.style.transform = `translate3d(${direction * 42}px, 0, 0)`;
    target.style.opacity = "0.25";
    resetTimer = setTimeout(() => {
      resetTimer = null;
      target.style.transform = "";
      target.style.opacity = "";
    }, 130);
  };

  const updateDrag = (dx) => {
    const target = getVisualTarget();
    if (!target) return;
    const clamped = Math.max(-160, Math.min(160, dx * 0.72));
    const opacity = Math.max(0.45, 1 - Math.abs(dx) / 280);
    target.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
    target.style.opacity = opacity.toFixed(3);
  };

  const finish = (commit) => {
    if (!gesture) return;
    const { active, dx } = gesture;
    gesture = null;
    if (!active) return;
    suppressClickUntil = Date.now() + 450;
    if (onAfterSwipe) onAfterSwipe(suppressClickUntil);
    if (commit && state.currentTrack && dx < -threshold) {
      resetVisual(-1);
      invoke("next_track").catch(showError);
      return;
    }
    if (commit && state.currentTrack && dx > threshold) {
      resetVisual(1);
      invoke("prev_track").catch(showError);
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
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    const touch = event.touches[0];
    gesture = { kind: "touch", id: touch.identifier, startX: touch.clientX, startY: touch.clientY, dx: 0, active: false };
  }, { passive: true });

  surface.addEventListener("touchmove", (event) => {
    if (!gesture || gesture.kind !== "touch") return;
    const touch = [...event.touches].find((t) => t.identifier === gesture.id);
    if (!touch) return;
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    if (!gesture.active) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        gesture = null;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy)) {
        gesture.active = true;
        getVisualTarget()?.classList.add("is-swiping");
      }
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
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    gesture = { kind: "pointer", id: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, active: false, captured: false };
  });

  surface.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.kind !== "pointer" || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.active) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        gesture = null;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy)) {
        gesture.active = true;
        getVisualTarget()?.classList.add("is-swiping");
        if (!gesture.captured) {
          gesture.captured = true;
          try { surface.setPointerCapture(event.pointerId); } catch {}
        }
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
      && mp.sleepSheet?.classList.contains("hidden") !== false
      && !target.closest("#mobile-player-seek-wrap, .mobile-player-subsheet, input, select, textarea"),
  });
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
  mp.shot.addEventListener("playing", () => {
    if (!document.hidden && isMobilePlayerOpen() && !mp.shot.paused && mp.shot.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      mp.shot.classList.add("is-visible");
    }
  });
  mp.shot.addEventListener("error", () => mp.shot.classList.remove("is-visible"));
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
    if (state.currentTrack) openLyricsOverlay();
  };
  mp.offlineBtn.onclick = () => el.btnPlayerOffline.click();
  mp.shareBtn.onclick = () => shareTrack(state.currentTrack);
  mp.moreBtn.onclick = (event) => {
    event.stopPropagation();
    if (!state.currentTrack) return;
    const anchor = mp.moreBtn.getBoundingClientRect();
    showTrackMenu(state.currentTrack, anchor.right - 220, anchor.bottom + 8);
  };
  mp.trackWave.onclick = () => startTrackWave(state.currentTrack);
  mp.artistOpen.onclick = () => {
    if (mobileCurrentArtist?.id) openArtistPage(mobileCurrentArtist);
  };
  mp.artistLike.onclick = async () => {
    const artist = mobileCurrentArtist;
    if (!artist?.id) return;
    const artistId = String(artist.id);
    const prevLiked = isArtistLiked(artistId);
    const nextLiked = !prevLiked;
    mp.artistLike.disabled = true;
    mp.artistLike.setAttribute("aria-pressed", String(nextLiked));
    if (nextLiked) {
      if (!state.likedArtists.some((a) => String(a?.id) === artistId)) {
        state.likedArtists = [artist, ...state.likedArtists];
      }
    } else {
      state.likedArtists = state.likedArtists.filter((a) => String(a?.id) !== artistId);
    }
    try {
      await invoke("set_artist_liked", { artistId, liked: nextLiked });
      renderCollectionArtists();
      showToast(nextLiked ? "Исполнитель добавлен в любимые" : "Исполнитель удалён из любимых", true);
    } catch (error) {
      if (prevLiked) {
        if (!state.likedArtists.some((a) => String(a?.id) === artistId)) {
          state.likedArtists = [artist, ...state.likedArtists];
        }
      } else {
        state.likedArtists = state.likedArtists.filter((a) => String(a?.id) !== artistId);
      }
      syncMobilePlayerArtistLike();
      showError(error);
    } finally {
      mp.artistLike.disabled = false;
    }
  };
  mp.eqBtn.onclick = () => el.btnEq.click();
  mp.sleepBtn.onclick = openMobileSleepSheet;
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

function setMainVolumeOpen(open) {
  if (el.playerDock.classList.contains("desktop-player-panel")) {
    el.btnMute.removeAttribute("aria-expanded");
    el.volumePopover.inert = false;
    return;
  }
  if (open) closeProfilePopover(false);
  el.btnMute.setAttribute("aria-expanded", String(open));
  el.volumePopover.inert = !open;
}

el.btnMute.onclick = (event) => {
  if (el.playerDock.classList.contains("desktop-player-panel")) {
    toggleMute();
    return;
  }
  const toggles = event.detail === 0 || event.pointerType === "touch";
  const expanded = el.btnMute.getAttribute("aria-expanded") === "true";
  setPlayerMoreOpen(false);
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
  const delta = event.deltaY < 0 ? 4 : -4;
  applySliderVolume(Number(el.volumeSlider.value) + delta);
}

el.volumeBox.addEventListener("wheel", adjustVolumeWithWheel, { passive: false });
el.lyricsVolumeBox.addEventListener("wheel", adjustVolumeWithWheel, { passive: false });

document.addEventListener("visibilitychange", syncWaveAnimation);
reducedMotion.addEventListener("change", syncWaveAnimation);

function isEditableTarget(target) {
  return Boolean(target?.closest("input, textarea, select, [contenteditable]"));
}

function isInteractiveControl(target) {
  return Boolean(target?.closest("button, a, summary, [role='button'], [role='option'], [role='switch'], [tabindex]"));
}

window.addEventListener("keydown", (event) => {
  if (!unboxingBackdrop.hidden && event.key === "Escape") {
    event.preventDefault();
    closeUnboxing();
    return;
  }
  if (event.isComposing || !unboxingBackdrop.hidden || el.appShell.classList.contains("hidden")) return;
  if (el.settingsModal.open || el.playlistDialog.open || el.logsModal.open || el.legalDialog.open || el.windowCloseDialog.open || !el.eqModal.classList.contains("hidden")) return;

  if (el.wavePills.classList.contains("is-expanded")) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeWaveSettings();
      el.waveSettingsButton.focus({ preventScroll: true });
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
    const durationMs = state.currentTrack?.durationMs || 0;
    if (!durationMs || !["playing", "paused"].includes(state.playbackPhase)) return;
    event.preventDefault();
    const deltaMs = event.code === "ArrowRight" ? 5000 : -5000;
    const targetMs = Math.max(0, Math.min(durationMs, (state.positionMs || 0) + deltaMs));
    invoke("seek_ms", { positionMs: targetMs }).catch(showError);
    return;
  }

  if (event.code === "KeyM") {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    toggleMute();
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
      closeUnboxing();
      state.uid = payload.uid;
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
      openScreen(screen);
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
      closeUnboxing();
      closeMobilePlayer(true);
      clearMobileSleepTimer();
      mobileArtistBriefCache.clear();
      mobileSimilarCache.clear();
      mobileTrackAddedPlaylists.clear();
      mobileCurrentArtist = null;
      state.waveStation = null;
      state.wavePin = null;
      state.uid = null;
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
      const incomingEq = payload.settings.equalizer;
      if (incomingEq && eqTimer === null && (!pendingEq || sameEqualizer(incomingEq, pendingEq))) {
        state.eq = { preampDb: 0, ...incomingEq };
        pendingEq = null;
      }
      state.quality = payload.settings.quality || "lossless";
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
      if (waveMotion.subscribed && nativeWindowVisible && !document.hidden) {
        waveVisual.setSpectrum(payload.spectrum);
      }
      break;
    case "waveState":
      state.waveActive = Boolean(payload.active);
      state.waveStarting = false;
      state.waveFilters = { ...DEFAULT_WAVE_FILTERS, ...payload.filters };
      state.waveStation = payload.station || null;
      if (!state.waveStation) state.wavePin = null;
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
      state.queueRevision = payload.revision;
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
        if (payload.source.startsWith("album:") && state.currentScreen?.kind === "album") {
          const derivedCover = albumCoverUri(state.currentScreen.album);
          if (derivedCover && !state.currentScreen.album.coverUri) {
            state.currentScreen.album.coverUri = derivedCover;
          }
          const albumPin = pinFromAlbum(state.currentScreen.album);
          if (albumPin) syncPinnedMetadataAndApiPins([{ item: albumPin }]);
          syncHeroPinButton();
        }
      }
      break;
    }
    case "playlistsPreview":
      if (payload.requestId !== state.playlistRequestId || state.playlistsReady) break;
      syncPlaylistGroups(payload.playlists || [], state.likedPlaylists);
      updatePlaylistList();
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
      if (state.currentTrack?.id === payload.trackId) {
        renderLyricsContent(payload.lyrics);
      }
      break;
    case "playbackPosition":
      renderPosition(payload.positionMs);
      break;
    case "playbackState":
      renderPlayback(payload.track, payload.positionMs, payload.phase);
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

window.__ymHandleAndroidBack = () => {
  if (!el.contextMenu.classList.contains("hidden")) {
    hideContextMenu();
    return true;
  }
  if (!el.playlistMenu.classList.contains("hidden")) {
    closePlaylistMenu(false);
    return true;
  }
  if (androidApp && !islandPanel.hidden) {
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
  if (!unboxingBackdrop.hidden) {
    closeUnboxing();
    return true;
  }
  if (isMobilePlayerOpen()) {
    if (!mp.queueSheet.classList.contains("hidden")) closeMobileQueueSheet();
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
    if (["artist", "album", "playlist", "liked", "search", "searchTracks"].includes(kind)
        || (kind === "collection" && state.collectionSection !== null)) {
      openScreen({ kind: "collection" });
      return true;
    }
  }
  return false;
};
