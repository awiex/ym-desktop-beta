import AVFoundation
import Foundation
import MediaPlayer
import SwiftRs
import Tauri
import UIKit
import WebKit

private struct ConnectArgs: Decodable {
  let transport: Channel
}

private struct PublishArgs: Decodable {
  let trackId: String?
  let title: String?
  let artist: String?
  let coverUrl: String?
  let durationMs: UInt64
  let positionMs: UInt64
  let phase: String
}

private struct PositionArgs: Decodable {
  let positionMs: UInt64
}

private struct OAuthRequestArgs: Decodable {
  let url: String
}

private struct OAuthResponse: Encodable {
  let callback: String?
}

private struct TransportPayload: Encodable {
  let action: String
  let positionMs: UInt64?

  init(action: String, positionMs: UInt64? = nil) {
    self.action = action
    self.positionMs = positionMs
  }
}

private final class YandexOAuthViewController: UIViewController, WKNavigationDelegate, UIAdaptivePresentationControllerDelegate {
  private let authUrl: URL
  private let onComplete: (String?) -> Void
  private var finished = false
  private var webView: WKWebView!

  init(authUrl: URL, onComplete: @escaping (String?) -> Void) {
    self.authUrl = authUrl
    self.onComplete = onComplete
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    title = "Вход в Яндекс ID"
    view.backgroundColor = .systemBackground
    navigationItem.leftBarButtonItem = UIBarButtonItem(
      barButtonSystemItem: .cancel,
      target: self,
      action: #selector(handleCancel)
    )

    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.defaultWebpagePreferences.allowsContentJavaScript = true

    webView = WKWebView(frame: .zero, configuration: config)
    webView.navigationDelegate = self
    webView.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(webView)
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: view.topAnchor),
      webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])

    webView.load(URLRequest(url: authUrl))
  }

  @objc private func handleCancel() {
    finish(with: nil, dismissModal: true)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish(with: nil, dismissModal: false)
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if let url = navigationAction.request.url,
       url.scheme == "https",
       url.host == "music.yandex.ru",
       url.path == "/oauth" {
      decisionHandler(.cancel)
      finish(with: url.absoluteString, dismissModal: true)
      return
    }
    decisionHandler(.allow)
  }

  private func finish(with callback: String?, dismissModal: Bool) {
    guard !finished else { return }
    finished = true
    let complete = { [onComplete] in
      onComplete(callback)
    }
    if dismissModal {
      dismiss(animated: true, completion: complete)
    } else {
      complete()
    }
  }
}

class YmIosPlugin: Plugin {
  private var transportChannel: Channel?
  private var commandsConfigured = false
  private var sessionConfigured = false
  private var cachedArtworkUrl: String?
  private var cachedArtwork: MPMediaItemArtwork?
  private var artworkTask: URLSessionDataTask?
  private var lastTrackId: String?

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc override public func load(webview: WKWebView) {
    DispatchQueue.main.async {
      webview.scrollView.bounces = false
      webview.scrollView.alwaysBounceVertical = false
      webview.scrollView.alwaysBounceHorizontal = false
    }
    ensureAudioSession()
  }

  private func ensureAudioSession() {
    let session = AVAudioSession.sharedInstance()
    if !sessionConfigured {
      sessionConfigured = true
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(handleAudioInterruption(_:)),
        name: AVAudioSession.interruptionNotification,
        object: session
      )
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(handleRouteChange(_:)),
        name: AVAudioSession.routeChangeNotification,
        object: session
      )
    }
    do {
      try session.setCategory(.playback, mode: .default, options: [])
      try session.setActive(true)
    } catch {
      NSLog("[YmIosPlugin] AVAudioSession setup failed: \(error.localizedDescription)")
    }
  }

  @objc private func handleAudioInterruption(_ notification: Notification) {
    guard let info = notification.userInfo,
          let rawType = info[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
      return
    }
    switch type {
    case .began:
      sendTransport(action: "pause")
    case .ended:
      let rawOptions = info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
      if options.contains(.shouldResume) {
        ensureAudioSession()
        sendTransport(action: "play")
      }
    @unknown default:
      break
    }
  }

  @objc private func handleRouteChange(_ notification: Notification) {
    guard let info = notification.userInfo,
          let rawReason = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
          let reason = AVAudioSession.RouteChangeReason(rawValue: rawReason),
          reason == .oldDeviceUnavailable else {
      return
    }
    sendTransport(action: "pause")
  }

  private func sendTransport(action: String, positionMs: UInt64? = nil) {
    guard let channel = transportChannel else { return }
    try? channel.send(TransportPayload(action: action, positionMs: positionMs))
  }

  private func configureRemoteCommandsIfNeeded() {
    guard !commandsConfigured else { return }
    commandsConfigured = true

    DispatchQueue.main.async {
      UIApplication.shared.beginReceivingRemoteControlEvents()
      let center = MPRemoteCommandCenter.shared()

      center.playCommand.isEnabled = true
      center.playCommand.addTarget { [weak self] _ in
        self?.ensureAudioSession()
        self?.sendTransport(action: "play")
        return .success
      }

      center.pauseCommand.isEnabled = true
      center.pauseCommand.addTarget { [weak self] _ in
        self?.sendTransport(action: "pause")
        return .success
      }

      center.togglePlayPauseCommand.isEnabled = true
      center.togglePlayPauseCommand.addTarget { [weak self] _ in
        self?.sendTransport(action: "toggle")
        return .success
      }

      center.nextTrackCommand.isEnabled = true
      center.nextTrackCommand.addTarget { [weak self] _ in
        self?.sendTransport(action: "next")
        return .success
      }

      center.previousTrackCommand.isEnabled = true
      center.previousTrackCommand.addTarget { [weak self] _ in
        self?.sendTransport(action: "previous")
        return .success
      }

      center.changePlaybackPositionCommand.isEnabled = true
      center.changePlaybackPositionCommand.addTarget { [weak self] event in
        guard let seekEvent = event as? MPChangePlaybackPositionCommandEvent else {
          return .commandFailed
        }
        let ms = UInt64(max(0.0, seekEvent.positionTime) * 1000.0)
        self?.sendTransport(action: "seek", positionMs: ms)
        return .success
      }
    }
  }

  @objc public func connect(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ConnectArgs.self)
    transportChannel = args.transport
    ensureAudioSession()
    configureRemoteCommandsIfNeeded()
    invoke.resolve()
  }

  @objc public func publish(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PublishArgs.self)
    if args.phase == "playing" || args.phase == "loading" {
      ensureAudioSession()
    }

    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      let infoCenter = MPNowPlayingInfoCenter.default()

      guard let trackId = args.trackId, !trackId.isEmpty else {
        self.lastTrackId = nil
        self.cachedArtworkUrl = nil
        self.cachedArtwork = nil
        self.artworkTask?.cancel()
        self.artworkTask = nil
        infoCenter.nowPlayingInfo = nil
        infoCenter.playbackState = .stopped
        return
      }

      let trackChanged = self.lastTrackId != trackId
      self.lastTrackId = trackId

      var info: [String: Any] = [:]
      info[MPMediaItemPropertyTitle] = args.title ?? ""
      info[MPMediaItemPropertyArtist] = args.artist ?? ""
      info[MPMediaItemPropertyPlaybackDuration] = Double(args.durationMs) / 1000.0
      info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = Double(args.positionMs) / 1000.0
      info[MPNowPlayingInfoPropertyPlaybackRate] = args.phase == "playing" ? 1.0 : 0.0

      if let coverUrl = args.coverUrl, let url = URL(string: coverUrl) {
        if coverUrl == self.cachedArtworkUrl, let artwork = self.cachedArtwork {
          info[MPMediaItemPropertyArtwork] = artwork
        } else if coverUrl != self.cachedArtworkUrl {
          self.cachedArtworkUrl = coverUrl
          self.cachedArtwork = nil
          self.artworkTask?.cancel()
          self.artworkTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let self = self,
                  let data = data,
                  let image = UIImage(data: data) else {
              return
            }
            let artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            DispatchQueue.main.async {
              guard self.cachedArtworkUrl == coverUrl, self.lastTrackId == trackId else { return }
              self.cachedArtwork = artwork
              var current = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
              current[MPMediaItemPropertyArtwork] = artwork
              MPNowPlayingInfoCenter.default().nowPlayingInfo = current
            }
          }
          self.artworkTask?.resume()
        }
      } else if trackChanged {
        self.cachedArtworkUrl = nil
        self.cachedArtwork = nil
        self.artworkTask?.cancel()
        self.artworkTask = nil
      }

      infoCenter.nowPlayingInfo = info
      switch args.phase {
      case "playing":
        infoCenter.playbackState = .playing
      case "paused":
        infoCenter.playbackState = .paused
      default:
        infoCenter.playbackState = .stopped
      }
    }

    invoke.resolve()
  }

  @objc public func updatePosition(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PositionArgs.self)
    DispatchQueue.main.async {
      let center = MPNowPlayingInfoCenter.default()
      guard var info = center.nowPlayingInfo else { return }
      info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = Double(args.positionMs) / 1000.0
      center.nowPlayingInfo = info
    }
    invoke.resolve()
  }

  @objc public func showOAuth(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(OAuthRequestArgs.self)
    guard let url = URL(string: args.url) else {
      invoke.reject("Некорректная ссылка авторизации")
      return
    }
    DispatchQueue.main.async {
      guard let presenter = invoke.presentingViewController() ?? self.manager.viewController else {
        invoke.reject("Окно приложения недоступно для авторизации")
        return
      }
      let authVc = YandexOAuthViewController(authUrl: url) { callback in
        invoke.resolve(OAuthResponse(callback: callback))
      }
      let nav = UINavigationController(rootViewController: authVc)
      nav.modalPresentationStyle = .pageSheet
      nav.presentationController?.delegate = authVc
      presenter.present(nav, animated: true)
    }
  }
}

@_cdecl("init_plugin_ym_ios")
public func initPlugin() -> Plugin {
  return YmIosPlugin()
}
