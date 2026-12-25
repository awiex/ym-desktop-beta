package ru.awiex.yandexmusic.beta

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.util.LruCache
import androidx.annotation.Keep
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.Future
import javax.net.ssl.HttpsURLConnection

@Keep
@InvokeArg
class PlaybackConnection {
    lateinit var transport: Channel
}

@Keep
@InvokeArg
class PlaybackSnapshot {
    var trackId: String? = null
    var title: String? = null
    var artist: String? = null
    var coverUrl: String? = null
    var durationMs = 0L
    var positionMs = 0L
    var phase = "idle"

    var playWhenReady = false

    val ongoing get() = phase == "playing" || playWhenReady && (phase == "loading" || phase == "waitingForWave")
    val resumable get() = phase == "paused" && trackId != null
}

@Keep
@InvokeArg
class PlaybackPosition {
    var positionMs = 0L
}

@Keep
@TauriPlugin
class PlaybackPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun connect(invoke: Invoke) {
        val transport = invoke.parseArgs(PlaybackConnection::class.java).transport
        activity.runOnUiThread {
            PlaybackService.transport = transport
            invoke.resolve()
        }
    }

    @Command
    fun publish(invoke: Invoke) {
        val state = invoke.parseArgs(PlaybackSnapshot::class.java)
        activity.runOnUiThread {
            PlaybackService.publish(activity.applicationContext, state)
            invoke.resolve()
        }
    }

    @Command
    fun updatePosition(invoke: Invoke) {
        val position = invoke.parseArgs(PlaybackPosition::class.java).positionMs
        activity.runOnUiThread {
            PlaybackService.updatePosition(position)
            invoke.resolve()
        }
    }

    @Command
    fun liveUpdatesSettings(invoke: Invoke) {
        activity.runOnUiThread {
            if (Build.VERSION.SDK_INT >= 36) {
                val manager = activity.getSystemService(NotificationManager::class.java)
                PlaybackService.enableLiveUpdates(activity)
                if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED &&
                    !PlaybackService.notificationPermissionRequested(activity)
                ) {
                    ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 714)
                } else {
                    val topic = if (manager.areNotificationsEnabled()) {
                        Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS
                    } else {
                        Settings.ACTION_APP_NOTIFICATION_SETTINGS
                    }
                    val intent = Intent(topic).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                    try {
                        activity.startActivity(intent)
                    } catch (_: android.content.ActivityNotFoundException) {
                        activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
                    }
                }
            }
            invoke.resolve()
        }
    }
}

class PlaybackService : Service() {
    companion object {
        private const val TAG = "YmPlayback"
        private const val MEDIA_CHANNEL = "music_playback"
        private const val LIVE_CHANNEL = "music_live_update"
        private const val MEDIA_NOTIFICATION = 241
        private const val LIVE_NOTIFICATION = 242
        private const val DISMISS_LIVE = "dismissLive"
        private const val USER_PREFERENCES = "android_playback"
        private const val LIVE_UPDATES_ENABLED = "liveUpdatesEnabled"
        private const val PERMISSION_REQUESTED = "notificationPermissionRequested"

        // These are accessed on Android's main thread, including all plugin commands.
        var transport: Channel? = null
        var onToggleLike: (() -> Unit)? = null
        private var currentLiked = false
        private var currentLikedTrackId: String? = null
        private var current = PlaybackSnapshot()
        private var running: PlaybackService? = null
        private var startPending = false

        fun setTrackLiked(trackId: String?, liked: Boolean) {
            currentLikedTrackId = trackId
            currentLiked = liked
            running?.refreshNotification()
        }

        fun publish(context: Context, state: PlaybackSnapshot) {
            current = state
            val service = running
            if (service != null) {
                service.applySnapshot(state)
            } else if (state.ongoing && !startPending) {
                try {
                    ContextCompat.startForegroundService(context, Intent(context, PlaybackService::class.java))
                    startPending = true
                } catch (error: IllegalStateException) {
                    Log.w(TAG, "Foreground start deferred until playback is visible", error)
                } catch (error: SecurityException) {
                    Log.e(TAG, "Media foreground service permission unavailable", error)
                }
            }
        }

        fun onPlayerVisible(context: Context) {
            val service = running
            if (service != null) service.refreshNotification()
            else if (current.ongoing) publish(context, current)
        }

        fun updatePosition(position: Long) {
            current.positionMs = position
            running?.applyPosition()
        }

        fun enableLiveUpdates(context: Context) {
            context.getSharedPreferences(USER_PREFERENCES, MODE_PRIVATE).edit()
                .putBoolean(LIVE_UPDATES_ENABLED, true).apply()
            running?.let { it.refreshNotification() }
        }

        fun notificationPermissionRequested(context: Context): Boolean {
            val preferences = context.getSharedPreferences(USER_PREFERENCES, MODE_PRIVATE)
            val requested = preferences.getBoolean(PERMISSION_REQUESTED, false)
            if (!requested) preferences.edit().putBoolean(PERMISSION_REQUESTED, true).apply()
            return requested
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private val artworkWorker = Executors.newSingleThreadExecutor()
    private val artworkCache = LruCache<String, Bitmap>(8)
    private lateinit var manager: NotificationManager
    private lateinit var session: MediaSession
    private lateinit var launchApp: PendingIntent
    private lateinit var wakeLock: PowerManager.WakeLock
    private lateinit var audioManager: AudioManager
    private lateinit var focusRequest: AudioFocusRequest
    private var hasFocus = false
    private var pausedByFocusLoss = false
    private var foreground = false
    private var mediaPublished = false
    private var livePublished = false
    private var liveDismissed = false
    private var artworkJob: Future<*>? = null
    private var artwork: Bitmap? = null
    private var artworkUrl: String? = null
    private var state = PlaybackSnapshot()
    private val expirePaused = Runnable { if (!state.ongoing) stopSelf() }
    private val expireBuffering = Runnable { if (state.phase != "playing") stopSelf() }

    private val unplugReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (state.ongoing && intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) dispatch("pause")
        }
    }

    override fun onCreate() {
        super.onCreate()
        manager = getSystemService(NotificationManager::class.java)
        audioManager = getSystemService(AudioManager::class.java)
        val power = getSystemService(PowerManager::class.java)
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "$packageName:playback").apply {
            setReferenceCounted(false)
        }
        focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener({ change ->
                when (change) {
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                        if (state.ongoing) {
                            pausedByFocusLoss = true
                            dispatch("pause")
                        }
                    }
                    AudioManager.AUDIOFOCUS_LOSS -> {
                        pausedByFocusLoss = false
                        hasFocus = false
                        if (state.ongoing) dispatch("pause")
                    }
                    AudioManager.AUDIOFOCUS_GAIN -> {
                        hasFocus = true
                        if (pausedByFocusLoss && state.resumable) {
                            pausedByFocusLoss = false
                            dispatch("play")
                        }
                    }
                }
            }, handler).build()
        ContextCompat.registerReceiver(this, unplugReceiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)

        manager.createNotificationChannel(NotificationChannel(
            MEDIA_CHANNEL, "Воспроизведение музыки", NotificationManager.IMPORTANCE_LOW))
        if (Build.VERSION.SDK_INT >= 36) {
            manager.createNotificationChannel(NotificationChannel(
                LIVE_CHANNEL, "Капсула текущего трека", NotificationManager.IMPORTANCE_LOW))
        }
        launchApp = PendingIntent.getActivity(this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        session = MediaSession(this, TAG).apply {
            setSessionActivity(launchApp)
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = dispatch("play")
                override fun onPause() = dispatch("pause")
                override fun onStop() = dispatch("pause")
                override fun onSkipToNext() = dispatch("next")
                override fun onSkipToPrevious() = dispatch("previous")
                override fun onSeekTo(pos: Long) {
                    transport?.send(JSObject().apply {
                        put("action", "seek")
                        put("positionMs", pos.coerceAtLeast(0))
                    })
                }
            }, handler)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        running = this
        val mustPromote = startPending
        startPending = false
        if (mustPromote && !current.ongoing) promote(mediaNotification())
        when (val action = intent?.action) {
            DISMISS_LIVE -> {
                liveDismissed = true
                livePublished = false
            }
            "toggleLike" -> {
                onToggleLike?.invoke()
            }
            "play", "pause", "previous", "next" -> {
                if (action == "pause") pausedByFocusLoss = false
                dispatch(action)
            }
            else -> applySnapshot(current)
        }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun dispatch(action: String) {
        if (!foreground && (action == "play" || action == "next" || action == "previous")) {
            promote(mediaNotification())
            handler.removeCallbacks(expirePaused)
            handler.postDelayed(expireBuffering, 30_000)
        }
        transport?.send(JSObject().put("action", action))
    }

    private fun applySnapshot(snapshot: PlaybackSnapshot) {
        val metadataChanged = state.trackId != snapshot.trackId || state.title != snapshot.title ||
            state.artist != snapshot.artist || state.coverUrl != snapshot.coverUrl ||
            state.durationMs != snapshot.durationMs
        if (!state.ongoing && snapshot.ongoing) liveDismissed = false
        state = snapshot
        handler.removeCallbacks(expirePaused)
        handler.removeCallbacks(expireBuffering)
        applyPosition()
        if (metadataChanged) {
            if (currentLikedTrackId != snapshot.trackId) {
                currentLikedTrackId = snapshot.trackId
                currentLiked = false
            }
            loadArtwork(snapshot.coverUrl)
            applyMetadata()
        }

        if (state.ongoing) {
            session.isActive = true
            refreshNotification()
            if (!hasFocus) {
                hasFocus = audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
                if (!hasFocus && state.phase == "playing") dispatch("pause")
            }
            if (state.phase == "playing") {
                if (foreground && !wakeLock.isHeld) wakeLock.acquire()
            } else {
                handler.postDelayed(expireBuffering, 30_000)
            }
        } else {
            releaseAudioResources()
            if (state.resumable && mediaPublished) {
                if (foreground) {
                    stopForeground(STOP_FOREGROUND_DETACH)
                    foreground = false
                }
                refreshNotification()
                handler.postDelayed(expirePaused, 5 * 60_000L)
            } else {
                clearLiveUpdate()
                stopSelf()
            }
        }
    }

    private fun applyPosition() {
        val phase = when (state.phase) {
            "playing" -> PlaybackState.STATE_PLAYING
            "paused" -> PlaybackState.STATE_PAUSED
            "loading", "waitingForWave" -> PlaybackState.STATE_BUFFERING
            "error" -> PlaybackState.STATE_ERROR
            else -> PlaybackState.STATE_NONE
        }
        var actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_PREVIOUS or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_STOP
        if (state.durationMs > 0) actions = actions or PlaybackState.ACTION_SEEK_TO
        session.setPlaybackState(PlaybackState.Builder().setActions(actions)
            .setState(phase, state.positionMs, if (phase == PlaybackState.STATE_PLAYING) 1f else 0f,
                SystemClock.elapsedRealtime()).build())
    }

    private fun applyMetadata() {
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, state.trackId)
            .putString(MediaMetadata.METADATA_KEY_TITLE, state.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, state.artist)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, state.durationMs)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork)
            .build())
    }

    private fun loadArtwork(url: String?) {
        val hiResUrl = url?.replace(Regex("/\\d+x\\d+$"), "/600x600")
        if (artworkUrl == hiResUrl) return
        artworkJob?.cancel(true)
        artworkUrl = hiResUrl
        artwork = hiResUrl?.let(artworkCache::get)
        if (hiResUrl == null || artwork != null) return
        artworkJob = artworkWorker.submit {
            val image = runCatching {
                val connection = URL(hiResUrl).openConnection() as HttpsURLConnection
                try {
                    connection.connectTimeout = 4000
                    connection.readTimeout = 4000
                    connection.inputStream.use { BitmapFactory.decodeStream(it) }
                } finally {
                    connection.disconnect()
                }
            }.getOrNull() ?: return@submit
            handler.post {
                if (running === this && hiResUrl == artworkUrl) {
                    artworkCache.put(hiResUrl, image)
                    artwork = image
                    applyMetadata()
                    refreshNotification()
                }
            }
        }
    }

    private fun actionIntent(action: String): PendingIntent = PendingIntent.getService(this, action.hashCode(),
        Intent(this, PlaybackService::class.java).setAction(action),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun Notification.Builder.addTransport(includeLike: Boolean = false) = apply {
        val playing = state.ongoing
        addAction(Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this@PlaybackService, android.R.drawable.ic_media_previous),
            "Предыдущий", actionIntent("previous")).build())
        addAction(Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(
            this@PlaybackService, if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play),
            if (playing) "Пауза" else "Воспроизвести", actionIntent(if (playing) "pause" else "play")).build())
        addAction(Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this@PlaybackService, android.R.drawable.ic_media_next),
            "Следующий", actionIntent("next")).build())
        if (includeLike && state.trackId != null) {
            val liked = currentLiked && currentLikedTrackId == state.trackId
            addAction(Notification.Action.Builder(
                android.graphics.drawable.Icon.createWithResource(
                    this@PlaybackService,
                    if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart_outline
                ),
                if (liked) "Убрать лайк" else "Нравится",
                actionIntent("toggleLike")
            ).build())
        }
    }

    private fun notification(channel: String) = Notification.Builder(this, channel)
        .setSmallIcon(R.drawable.ic_playback_status)
        .setContentTitle(state.title?.takeIf { it.isNotBlank() } ?: getString(R.string.app_name))
        .setContentText(state.artist)
        .setLargeIcon(artwork)
        .setContentIntent(launchApp)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setOngoing(state.ongoing)

    private fun mediaNotification(): Notification {
        val builder = notification(MEDIA_CHANNEL)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken)
                .setShowActionsInCompactView(0, 1, 2))
            .addTransport(includeLike = true)
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        if (Build.VERSION.SDK_INT >= 36 && state.phase == "playing") builder.requestPromotion()
        return builder.build()
    }

    private fun Notification.Builder.requestPromotion() = apply {
        if (Build.VERSION.SDK_INT >= 36) {
            setRequestPromotedOngoing(true)
            state.title?.let { title -> setShortCriticalText(title.take(12)) }
        }
    }

    private fun refreshNotification() {
        if (!state.ongoing && !state.resumable) return
        val media = mediaNotification()
        if (state.ongoing && !foreground) promote(media)
        else if (mediaPublished) manager.notify(MEDIA_NOTIFICATION, media)
        refreshLiveUpdate(media)
    }

    private fun promote(media: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(MEDIA_NOTIFICATION, media, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
            } else {
                startForeground(MEDIA_NOTIFICATION, media)
            }
            foreground = true
            mediaPublished = true
        } catch (error: IllegalStateException) {
            Log.w(TAG, "Android rejected foreground playback promotion", error)
        } catch (error: SecurityException) {
            Log.e(TAG, "Cannot promote Android playback service", error)
        }
    }

    private fun refreshLiveUpdate(media: Notification) {
        val enabled = getSharedPreferences(USER_PREFERENCES, MODE_PRIVATE)
            .getBoolean(LIVE_UPDATES_ENABLED, false)
        if (Build.VERSION.SDK_INT < 36 || !enabled || !foreground || liveDismissed ||
            state.phase != "playing" || media.hasPromotableCharacteristics() ||
            !manager.areNotificationsEnabled() || !manager.canPostPromotedNotifications()
        ) {
            clearLiveUpdate()
            return
        }
        // AOSP MediaStyle is not eligible. Keep the system media session and, on opt-in,
        // publish a standard companion card that the OS can display as a status chip.
        val live = notification(LIVE_CHANNEL).requestPromotion().addTransport()
            .setDeleteIntent(actionIntent(DISMISS_LIVE))
            .build()
        if (live.hasPromotableCharacteristics()) {
            manager.notify(LIVE_NOTIFICATION, live)
            livePublished = true
        }
    }

    private fun clearLiveUpdate() {
        if (livePublished) manager.cancel(LIVE_NOTIFICATION)
        livePublished = false
    }

    private fun releaseAudioResources() {
        if (hasFocus) audioManager.abandonAudioFocusRequest(focusRequest)
        hasFocus = false
        if (wakeLock.isHeld) wakeLock.release()
    }

    override fun onDestroy() {
        if (running === this) running = null
        handler.removeCallbacksAndMessages(null)
        artworkWorker.shutdownNow()
        unregisterReceiver(unplugReceiver)
        releaseAudioResources()
        session.release()
        clearLiveUpdate()
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE)
        manager.cancel(MEDIA_NOTIFICATION)
        super.onDestroy()
    }
}
