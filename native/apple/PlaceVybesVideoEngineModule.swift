import AVFoundation
import ExpoModulesCore
import Foundation
import Speech
import UIKit
import os

final class StudioTimelinePlayerView: ExpoView {
  private static let logger = Logger(subsystem: "com.neltoby.placevybes", category: "studio-preview")
  let onProgress = EventDispatcher()
  let onFailure = EventDispatcher()
  private let player = AVPlayer()
  private let playerLayer = AVPlayerLayer()
  private var observer: Any?
  private var status: NSKeyValueObservation?
  private var preparation: Task<Void, Never>?
  private var activePlan: String?
  private var lastCommand: Int?
  private var generation = 0

  private struct Transport: Decodable {
    let id: Int
    let playing: Bool
    let positionMs: Double?
  }
  private var transport: Transport?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    playerLayer.player = player
    layer.addSublayer(playerLayer)
    observer = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] time in
      guard let self, time.seconds.isFinite else { return }
      self.onProgress(["positionMs": time.seconds * 1000, "playing": self.player.rate != 0])
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    playerLayer.frame = bounds
  }

  deinit {
    preparation?.cancel()
    player.pause()
    if let observer { player.removeTimeObserver(observer) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { player.pause() }
  }

  func prepare(_ plan: String) {
    guard activePlan != plan else { return }
    activePlan = plan
    preparation?.cancel()
    status?.invalidate()
    lastCommand = nil
    generation += 1
    player.pause()
    player.replaceCurrentItem(with: nil)
    preparation = Task { @MainActor [weak self] in
      do {
        guard plan.utf8.count <= 65_536 else { throw ClipExportError.invalidRange }
        let timeline = try JSONDecoder().decode(MediaTimeline.self, from: Data(plan.utf8))
        let item = try await MediaTimelineExporter.previewItem(timeline)
        try Task.checkCancellation()
        guard let self else { return }
        self.player.replaceCurrentItem(with: item)
        self.status = item.observe(\.status, options: [.initial, .new]) { [weak self, weak item] _, _ in
          DispatchQueue.main.async {
            guard let self, let item, self.player.currentItem === item else { return }
            if item.status == .failed { self.reportFailure(item.error) }
            if item.status == .readyToPlay { self.applyTransport() }
          }
        }
      } catch {
        if !Task.isCancelled { self?.reportFailure(error) }
      }
    }
  }

  private func reportFailure(_ error: Error?) {
    let failure = error as NSError?
    Self.logger.error("Direct preview failed: \(failure?.domain ?? "unknown", privacy: .public) \(failure?.code ?? 0, privacy: .public)")
    onFailure([:])
  }

  func setTransport(_ encoded: String) {
    transport = try? JSONDecoder().decode(Transport.self, from: Data(encoded.utf8))
    applyTransport()
  }

  private func applyTransport() {
    guard player.currentItem?.status == .readyToPlay, let command = transport, lastCommand != command.id else { return }
    lastCommand = command.id
    generation += 1
    let current = generation
    if let ms = command.positionMs {
      player.pause()
      player.seek(to: CMTime(seconds: max(0, ms) / 1000, preferredTimescale: 600),
                  toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] finished in
        DispatchQueue.main.async {
          guard let self, finished, self.generation == current else { return }
          if command.playing, self.window != nil { self.player.play() }
        }
      }
    } else if command.playing, window != nil { player.play() }
    else { player.pause() }
  }
}

public final class PlaceVybesVideoEngineModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PlaceVybesVideoEngine")
    Function("supportsTimelineAspectRatio") { true }
    Function("supportsTimelineSpeed") { true }
    Function("supportsTimelineCaptions") { true }
    Function("supportsTimelineTranscription") { Self.canTranscribe }
    Function("supportsDirectTimelinePreview") { true }
    Function("supportsPhotoAudioPreview") { true }
    View(StudioTimelinePlayerView.self) {
      Events("onProgress", "onFailure")
      Prop("plan") { (view: StudioTimelinePlayerView, plan: String) in view.prepare(plan) }
      Prop("transport") { (view: StudioTimelinePlayerView, transport: String) in view.setTransport(transport) }
    }

    AsyncFunction("inspectClipAsync") { (uri: String) async throws -> [String: Double] in
      let source = try Self.localFile(uri)
      let asset = AVURLAsset(url: source)
      guard !(try await asset.loadTracks(withMediaType: .video)).isEmpty else { throw ClipExportError.missingVideo }
      let duration = try await asset.load(.duration)
      guard duration.isNumeric, duration.seconds > 0 else { throw ClipExportError.invalidSource }
      return ["durationMs": Double(CMTimeConvertScale(duration, timescale: 1000, method: .roundTowardZero).value)]
    }

    AsyncFunction("exportTrimAsync") { (uri: String, startMs: Double, endMs: Double) async throws -> [String: Any] in
      guard let start = Int64(exactly: startMs), let end = Int64(exactly: endMs) else { throw ClipExportError.invalidRange }
      let source = try Self.localFile(uri)
      let clip = try await ClipExporter.export(source: source, range: .init(startMs: start, endMs: end), to: Self.destination())
      return Self.result(clip)
    }

    AsyncFunction("exportTimelineAsync") { (encoded: String) async throws -> [String: Any] in
      guard encoded.utf8.count <= 65_536 else { throw ClipExportError.invalidRange }
      let timeline = try JSONDecoder().decode(MediaTimeline.self, from: Data(encoded.utf8))
      return Self.result(try await MediaTimelineExporter.export(timeline, to: Self.destination()))
    }

    AsyncFunction("transcribeTimelineAudioAsync") { (uri: String, startMs: Double, endMs: Double) async throws -> [[String: Any]] in
      let source = try Self.localFile(uri)
      guard let start = Int64(exactly: startMs), let end = Int64(exactly: endMs),
            start >= 0, end > start, end - start <= 60_000 else { throw StudioSpeechError.range }
      let words = try await Self.transcribe(source, start: start, end: end)
      return words.map { ["text": $0.text, "startMs": $0.startMs, "endMs": $0.endMs] }
    }
  }

  private struct SpeechWord: Sendable {
    let text: String
    let startMs: Double
    let endMs: Double
  }

  // Simulator speech assets are not available. Manual CC editing/export is independent.
  private static var canTranscribe: Bool {
    #if targetEnvironment(simulator)
    return false
    #else
    if #available(iOS 26.0, *), SpeechTranscriber.isAvailable { return true }
    return SFSpeechRecognizer()?.supportsOnDeviceRecognition == true
    #endif
  }

  private enum StudioSpeechError: String, Error, LocalizedError {
    case range = "Select up to 60 seconds of audio at a time."
    case unavailable = "On-device speech recognition is unavailable for this device or language. Add captions manually instead."
    case permissions = "Allow Speech Recognition in Settings to generate captions."
    case noAudio = "There is no readable audio in this selection."
    case timeout = "Caption generation timed out. Try a shorter selection."
    case initialization = "Could not start on-device speech recognition. Check your speech language in Settings, or add captions manually."
    var errorDescription: String? { rawValue }
  }

  private static func transcribe(_ source: URL, start: Int64, end: Int64) async throws -> [SpeechWord] {
    guard canTranscribe, Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription") != nil else {
      throw StudioSpeechError.unavailable
    }
    let consent = await withCheckedContinuation { continuation in
      SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
    }
    guard consent == .authorized else { throw StudioSpeechError.permissions }

    let asset = AVURLAsset(url: source)
    guard !(try await asset.loadTracks(withMediaType: .audio)).isEmpty,
          let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else {
      throw StudioSpeechError.noAudio
    }
    let range = try ClipRange(startMs: start, endMs: end).mediaRange(in: await asset.load(.duration))
    let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".m4a")
    defer { try? FileManager.default.removeItem(at: file) }
    exporter.timeRange = range
    exporter.outputURL = file
    exporter.outputFileType = .m4a
    await exporter.export()
    guard exporter.status == .completed else { throw StudioSpeechError.noAudio }

    // Prefer the current on-device engine where its model supports the active locale.
    if #available(iOS 26.0, *), SpeechTranscriber.isAvailable,
       let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current) {
      do {
        return try await analyze(file, locale: locale)
      } catch is CancellationError {
        throw CancellationError()
      } catch {
        // Older on-device dictation can still be available while modern assets install or fail.
      }
    }
    guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
      throw StudioSpeechError.unavailable
    }
    return try await recognize(file, with: recognizer)
  }

  @available(iOS 26.0, *)
  private static func analyze(_ file: URL, locale: Locale) async throws -> [SpeechWord] {
    let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [],
                                        attributeOptions: [.audioTimeRange])
    if let installation = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
      try await installation.downloadAndInstall()
    }
    let input = try AVAudioFile(forReading: file)
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    return try await withThrowingTaskGroup(of: [SpeechWord].self) { group in
      group.addTask {
        var words: [SpeechWord] = []
        for try await result in transcriber.results where result.isFinal {
          for run in result.text.runs {
            guard let time = run.audioTimeRange else { continue }
            words.append(SpeechWord(text: String(result.text[run.range].characters),
                                    startMs: time.start.seconds * 1000, endMs: time.end.seconds * 1000))
          }
        }
        return words
      }
      do {
        if let end = try await analyzer.analyzeSequence(from: input) {
          try await analyzer.finalizeAndFinish(through: end)
        } else {
          await analyzer.cancelAndFinishNow()
        }
        return try await group.next() ?? []
      } catch {
        await analyzer.cancelAndFinishNow()
        group.cancelAll()
        throw error
      }
    }
  }

  private static func recognize(_ file: URL, with recognizer: SFSpeechRecognizer) async throws -> [SpeechWord] {
    let request = SFSpeechURLRecognitionRequest(url: file)
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false
    let words = AsyncThrowingStream<[SpeechWord], Error> { continuation in
      let task = recognizer.recognitionTask(with: request) { result, error in
        if let result, result.isFinal {
          continuation.yield(result.bestTranscription.segments.map {
            SpeechWord(text: $0.substring, startMs: $0.timestamp * 1000, endMs: ($0.timestamp + $0.duration) * 1000)
          })
          continuation.finish()
        } else if error != nil { continuation.finish(throwing: StudioSpeechError.initialization) }
      }
      continuation.onTermination = { _ in task.cancel() }
    }
    return try await withThrowingTaskGroup(of: [SpeechWord].self) { group in
      group.addTask {
        for try await result in words { return result }
        return []
      }
      group.addTask {
        try await Task.sleep(nanoseconds: 45_000_000_000)
        throw StudioSpeechError.timeout
      }
      defer { group.cancelAll() }
      return try await group.next() ?? []
    }
  }

  private static func destination() throws -> URL {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("placevybes-video-editor", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return directory.appendingPathComponent("\(UUID().uuidString).mp4")
  }

  private static func result(_ clip: ExportedClip) -> [String: Any] {
    ["uri": clip.url.absoluteString, "size": Double(clip.size), "durationMs": Double(clip.durationMs), "mimeType": "video/mp4"]
  }

  private static func localFile(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL,
          (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else {
      throw ClipExportError.invalidSource
    }
    return url
  }
}
