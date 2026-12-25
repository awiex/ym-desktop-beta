package ru.awiex.yandexmusic.beta

import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null
  private var lastImeVisible: Boolean? = null
  private var uiReady = false
  private var pendingShortcut: String? = null
  private var pendingDeepLink: String? = null

  private inner class YmAndroidBridge {
    @JavascriptInterface
    fun setTrackLiked(trackId: String?, liked: Boolean) {
      runOnUiThread {
        PlaybackService.setTrackLiked(trackId, liked)
      }
    }

    @JavascriptInterface
    fun onUiReady() {
      runOnUiThread {
        uiReady = true
        flushPendingIntents()
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.addJavascriptInterface(YmAndroidBridge(), "YmAndroidBridge")
    PlaybackService.onToggleLike = {
      webView.post {
        webView.evaluateJavascript(
          "window.__ymToggleCurrentLike && window.__ymToggleCurrentLike();",
          null
        )
      }
    }
    flushPendingIntents()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleAppIntent(intent)
  }

  private fun handleAppIntent(intent: Intent?) {
    val data = intent?.data ?: return
    if (data.scheme == "ymbeta" && data.host == "shortcut") {
      val id = data.lastPathSegment?.takeIf { it.isNotBlank() } ?: return
      pendingShortcut = id
      flushPendingIntents()
    } else if (data.scheme == "https" || data.scheme == "http") {
      val host = data.host?.lowercase() ?: return
      if (host.startsWith("music.yandex.")) {
        pendingDeepLink = data.toString()
        flushPendingIntents()
      }
    }
  }

  private fun flushPendingIntents() {
    val webView = appWebView ?: return
    if (!uiReady) return
    pendingShortcut?.let { shortcut ->
      pendingShortcut = null
      val quoted = JSONObject.quote(shortcut)
      webView.post {
        webView.evaluateJavascript("window.__ymOpenShortcut && window.__ymOpenShortcut($quoted);", null)
      }
    }
    pendingDeepLink?.let { url ->
      pendingDeepLink = null
      val quoted = JSONObject.quote(url)
      webView.post {
        webView.evaluateJavascript("window.__ymOpenDeepLink && window.__ymOpenDeepLink($quoted);", null)
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    handleAppIntent(intent)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { view, insets ->
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
      if (lastImeVisible != imeVisible) {
        lastImeVisible = imeVisible
        appWebView?.post {
          appWebView?.evaluateJavascript(
            "window.__ymSetKeyboardOpen && window.__ymSetKeyboardOpen($imeVisible);",
            null
          )
        }
      }
      insets
    }
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = appWebView
        if (webView == null) {
          moveTaskToBack(true)
          return
        }
        webView.evaluateJavascript(
          "(function(){return Boolean(window.__ymHandleAndroidBack && window.__ymHandleAndroidBack());})()"
        ) { result ->
          if (result != "true") {
            moveTaskToBack(true)
          }
        }
      }
    })
  }

  override fun onDestroy() {
    PlaybackService.onToggleLike = null
    super.onDestroy()
  }

  override fun onResume() {
    super.onResume()
    PlaybackService.onPlayerVisible(applicationContext)
  }
}
