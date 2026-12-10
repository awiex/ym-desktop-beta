package ru.awiex.yandexmusic.beta

import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class OverlayRequest {
    lateinit var url: String
    var oauth: Boolean = false
    var navigationScript: String? = null
}

@TauriPlugin
class MusicOverlayPlugin(private val activity: Activity) : Plugin(activity) {
    private var overlay: Dialog? = null

    private fun allowed(uri: Uri): Boolean {
        if (uri.scheme != "https" || uri.userInfo != null || uri.port !in setOf(-1, 443)) return false
        val host = uri.host ?: return false
        if (host == "ya.ru") return true
        val services = host.split(".yandex.", limit = 2)
        return services.size == 2 && services[0] in setOf("music", "passport", "sso.passport", "id", "oauth") &&
            services[1] in setOf("ru", "com", "com.tr", "by", "kz", "uz", "kg", "az", "am", "ge", "md", "tj", "tm")
    }

    @Command
    fun showOverlay(invoke: Invoke) {
        val args = invoke.parseArgs(OverlayRequest::class.java)
        val initial = Uri.parse(args.url)
        if (!allowed(initial)) {
            invoke.reject("Недопустимый адрес Яндекса")
            return
        }
        activity.runOnUiThread {
            if (overlay != null || activity.isFinishing || activity.isDestroyed) {
                invoke.reject("Окно Яндекса сейчас недоступно")
                return@runOnUiThread
            }
            val dialog = Dialog(activity, android.R.style.Theme_Material_NoActionBar)
            val panel = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(Color.BLACK)
            }
            val storyTopPadding = if (args.oauth) 0 else (16 * activity.resources.displayMetrics.density).toInt()
            panel.setPadding(0, storyTopPadding, 0, 0)
            ViewCompat.setOnApplyWindowInsetsListener(panel) { view, windowInsets ->
                val insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                view.setPadding(insets.left, insets.top + storyTopPadding, insets.right, insets.bottom)
                windowInsets
            }
            if (args.oauth) panel.addView(Button(activity).apply {
                text = "Закрыть"
                setOnClickListener { dialog.dismiss() }
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).also {
                    it.gravity = Gravity.END
                }
            })
            val browser = WebView(activity).apply {
                setBackgroundColor(Color.BLACK)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.setSupportMultipleWindows(false)
            }
            args.navigationScript?.let { script ->
                if (!args.oauth && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                    WebViewCompat.addDocumentStartJavaScript(browser, script, setOf("https://music.yandex.ru"))
                }
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(browser, true)
            var callback: String? = null
            fun finishOAuth(uri: Uri): Boolean {
                if (!args.oauth || !allowed(uri) || uri.host != "music.yandex.ru" || uri.path != "/oauth") return false
                if (callback == null) {
                    callback = uri.toString()
                    dialog.dismiss()
                }
                return true
            }
            fun finishRecap(uri: Uri): Boolean {
                if (args.oauth || !allowed(uri) || uri.host != "music.yandex.ru" ||
                    uri.path !in listOf("", "/", "/home", "/home/")) return false
                browser.post { if (dialog.isShowing) dialog.dismiss() }
                return true
            }
            browser.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (finishRecap(uri)) return true
                    return request.isForMainFrame && (finishOAuth(uri) || !allowed(uri))
                }

                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    if (finishRecap(Uri.parse(url))) view.stopLoading()
                }

                override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
                    val uri = Uri.parse(url)
                    if (!finishRecap(uri)) finishOAuth(uri)
                }
            }
            panel.addView(browser, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            dialog.setContentView(panel)
            dialog.setOnDismissListener {
                overlay = null
                browser.stopLoading()
                panel.removeView(browser)
                browser.destroy()
                invoke.resolve(JSObject().apply { put("callback", callback) })
            }
            overlay = dialog
            dialog.show()
            dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            ViewCompat.requestApplyInsets(panel)
            browser.loadUrl(args.url)
        }
    }

    @Command
    fun closeOverlay(invoke: Invoke) {
        activity.runOnUiThread {
            overlay?.dismiss()
            invoke.resolve(JSObject())
        }
    }
}
