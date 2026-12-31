import AVFoundation
import CoreImage
import Foundation
import QuartzCore
import CoreText

public struct MediaTimeline: Decodable, Sendable {
  public struct Visual: Decodable, Sendable {
    public let uri: URL
    public let kind: Kind
    public let startMs: Int64
    public let endMs: Int64
    public let originalGain: Float
    public let speed: Double?
    public enum Kind: String, Decodable, Sendable { case video, image }
  }
  public struct Sound: Decodable, Sendable {
    public let uri: URL
    public let startMs: Int64
    public let endMs: Int64
    public let atMs: Int64
    public let gain: Float
  }
  public let version: Int
  public let durationMs: Int64
  public let visuals: [Visual]
  public let sounds: [Sound]
  public let aspect: String?
  public struct Caption: Decodable, Sendable {
    let text: String
    let startMs: Int64
    let endMs: Int64
  }
  public let captions: [Caption]?
  public let enhance: Bool?

  func outputSize() throws -> CGSize {
    switch aspect ?? "9:16" {
    case "9:16": return CGSize(width: 1080, height: 1920)
    case "4:5": return CGSize(width: 1080, height: 1350)
    case "1:1": return CGSize(width: 1080, height: 1080)
    case "16:9": return CGSize(width: 1920, height: 1080)
    default: throw ClipExportError.invalidRange
    }
  }

  func validate() throws {
    guard version == 1, (1...32).contains(visuals.count), sounds.count <= 8, (1...600_000).contains(durationMs) else {
      throw ClipExportError.invalidRange
    }
    var total: Int64 = 0
    for clip in visuals {
      try Self.range(clip.startMs, clip.endMs, gain: clip.originalGain)
      guard clip.kind == .video || clip.startMs == 0 else { throw ClipExportError.invalidRange }
      let rate = clip.speed ?? 1
      guard [0.5, 1, 2].contains(rate), clip.kind == .video || rate == 1 else { throw ClipExportError.invalidRange }
      let length = Int64(Double(clip.endMs - clip.startMs) / rate)
      guard length > 0 else { throw ClipExportError.invalidRange }
      guard length <= durationMs - total else { throw ClipExportError.invalidRange }
      total += length
      try Self.requireFile(clip.uri)
    }
    guard total > 0, total <= durationMs else { throw ClipExportError.invalidRange }
    let cues = captions ?? []
    guard cues.count <= 100 else { throw ClipExportError.invalidRange }
    var previousEnd: Int64 = 0
    for cue in cues {
      guard cue.startMs >= previousEnd, cue.endMs > cue.startMs, cue.endMs <= durationMs,
            !cue.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, cue.text.utf16.count <= 160 else {
        throw ClipExportError.invalidRange
      }
      previousEnd = cue.endMs
    }
    for sound in sounds {
      try Self.range(sound.startMs, sound.endMs, gain: sound.gain)
      guard sound.atMs >= 0, sound.atMs < durationMs, sound.endMs - sound.startMs <= durationMs - sound.atMs else {
        throw ClipExportError.invalidRange
      }
      try Self.requireFile(sound.uri)
    }
  }

  private static func range(_ start: Int64, _ end: Int64, gain: Float) throws {
    guard start >= 0, end > start, gain.isFinite, (0...1).contains(gain) else { throw ClipExportError.invalidRange }
  }

  private static func requireFile(_ url: URL) throws {
    guard url.isFileURL, (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else {
      throw ClipExportError.invalidSource
    }
  }
}

public enum MediaTimelineExporter {
  public static func export(_ timeline: MediaTimeline, to destination: URL) async throws -> ExportedClip {
    try timeline.validate()
    let canvas = try timeline.outputSize()
    let sources = timeline.visuals.map(\.uri) + timeline.sounds.map(\.uri)
    guard destination.isFileURL, destination.pathExtension.lowercased() == "mp4",
          !FileManager.default.fileExists(atPath: destination.path),
          !sources.contains(where: { $0.resolvingSymlinksInPath() == destination.resolvingSymlinksInPath() }) else {
      throw ClipExportError.invalidDestination
    }
    let work = destination.deletingLastPathComponent().appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: work, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: work) }
    let (composition, videoComposition, audioMix) = try await assemble(timeline, canvas: canvas, work: work)
    guard let session = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality),
          session.supportedFileTypes.contains(.mp4) else { throw ClipExportError.unavailable }
    if let captions = timeline.captions, !captions.isEmpty {
      videoComposition.animationTool = captionTool(captions, canvas: canvas, durationMs: timeline.durationMs)
      session.videoComposition = videoComposition
    } else if (timeline.enhance ?? true), timeline.visuals.count == 1, timeline.visuals[0].kind == .video {
      session.videoComposition = enhancedSingleVideoComposition(for: composition, canvas: canvas)
    } else {
      session.videoComposition = videoComposition
    }
    session.audioMix = audioMix
    return try await ClipExporter.finish(session: session, to: destination)
  }

  private static func enhancedSingleVideoComposition(for composition: AVAsset, canvas: CGSize) -> AVVideoComposition {
    let videoComp = AVMutableVideoComposition(asset: composition) { request in
      let source = request.sourceImage.clampedToExtent()
      let sourceSize = request.sourceImage.extent.size
      let scale = min(canvas.width / max(sourceSize.width, 1), canvas.height / max(sourceSize.height, 1))
      let dx = (canvas.width - sourceSize.width * scale) / 2
      let dy = (canvas.height - sourceSize.height * scale) / 2
      let fitted = source
        .transformed(by: CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: dx / max(scale, 0.001), y: dy / max(scale, 0.001)))
        .cropped(to: CGRect(origin: .zero, size: canvas))
      var output = fitted
      if let colorControls = CIFilter(name: "CIColorControls") {
        colorControls.setValue(output, forKey: kCIInputImageKey)
        colorControls.setValue(0.025, forKey: kCIInputBrightnessKey)
        colorControls.setValue(1.06, forKey: kCIInputContrastKey)
        colorControls.setValue(1.08, forKey: kCIInputSaturationKey)
        if let result = colorControls.outputImage { output = result }
      }
      if let sharpen = CIFilter(name: "CIUnsharpMask") {
        sharpen.setValue(output, forKey: kCIInputImageKey)
        sharpen.setValue(1.2, forKey: kCIInputRadiusKey)
        sharpen.setValue(0.22, forKey: kCIInputIntensityKey)
        if let result = sharpen.outputImage { output = result }
      }
      request.finish(with: output.cropped(to: CGRect(origin: .zero, size: canvas)), context: nil)
    }
    videoComp.renderSize = canvas
    videoComp.frameDuration = CMTime(value: 1, timescale: 30)
    return videoComp
  }

  /// Build a playable edit from local assets without writing any preview MP4.
  public static func previewItem(_ timeline: MediaTimeline) async throws -> AVPlayerItem {
    try timeline.validate()
    if timeline.visuals.allSatisfy({ $0.kind == .image }) {
      let composition = AVMutableComposition()
      var mixer: [AVAudioMixInputParameters] = []
      try await insertSounds(timeline, into: composition, mixer: &mixer)
      // Keep the audio clock running through silent gaps and the last photo.
      let end = CMTime(value: timeline.durationMs, timescale: 1000)
      if CMTimeCompare(composition.duration, end) < 0 {
        let start = composition.duration
        let silence = AVURLAsset(url: try await PhotoPreviewSilence.file())
        guard let track = try await silence.loadTracks(withMediaType: .audio).first else { throw ClipExportError.unavailable }
        try await insert(track, source: CMTimeRange(start: .zero, duration: CMTimeSubtract(end, start)),
                         at: start, gain: 0, into: composition, mixer: &mixer, requiresAudio: true)
      }
      let audio = AVMutableAudioMix()
      audio.inputParameters = mixer
      return await MainActor.run {
        let item = AVPlayerItem(asset: composition)
        item.audioMix = audio
        return item
      }
    }
    let (composition, video, audio) = try await assemble(timeline, canvas: timeline.outputSize(), work: nil)
    return await MainActor.run {
      let item = AVPlayerItem(asset: composition)
      // A single source uses its track orientation and the player's aspect fit.
      if timeline.visuals.count > 1 { item.videoComposition = video }
      item.audioMix = audio
      return item
    }
  }

  /// Reuse a tiny 8 kHz mono PCM asset. An empty composition range alone
  /// does not extend AVPlayer's playable duration after the last sample.
  private actor PhotoPreviewSilence {
    private static let shared = PhotoPreviewSilence()
    private var url: URL?

    static func file() async throws -> URL { try await shared.prepare() }

    private func prepare() throws -> URL {
      if let url, FileManager.default.fileExists(atPath: url.path) { return url }
      let target = FileManager.default.temporaryDirectory.appendingPathComponent("studio-silence-\(UUID().uuidString).caf")
      guard let format = AVAudioFormat(standardFormatWithSampleRate: 8000, channels: 1),
            let samples = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8000),
            let buffer = samples.floatChannelData?[0] else { throw ClipExportError.unavailable }
      samples.frameLength = 8000
      for index in 0..<8000 { buffer[index] = 0 }
      do {
        let file = try AVAudioFile(forWriting: target, settings: [
          AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 8000,
          AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
        ])
        for _ in 0..<300 { try file.write(from: samples) }
      } catch {
        try? FileManager.default.removeItem(at: target)
        throw error
      }
      url = target
      return target
    }
  }

  private static func assemble(_ timeline: MediaTimeline, canvas: CGSize, work: URL?) async throws
      -> (AVMutableComposition, AVMutableVideoComposition, AVMutableAudioMix) {
    let composition = AVMutableComposition()
    guard let video = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else {
      throw ClipExportError.unavailable
    }
    var instructions: [AVVideoCompositionInstructionProtocol] = []
    var mixer: [AVAudioMixInputParameters] = []
    var cursor = CMTime.zero

    for (index, clip) in timeline.visuals.enumerated() {
      try Task.checkCancellation()
      let source: URL
      if clip.kind == .image {
        guard let work else { throw ClipExportError.unavailable }
        source = work.appendingPathComponent("photo-\(index).mp4")
        try await StillClipWriter.write(image: clip.uri, durationMs: clip.endMs, canvas: canvas, to: source)
      } else { source = clip.uri }
      let asset = AVURLAsset(url: source)
      guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ClipExportError.missingVideo }
      let range = try ClipRange(startMs: clip.startMs, endMs: clip.endMs).mediaRange(in: await asset.load(.duration))
      try video.insertTimeRange(range, of: track, at: cursor)
      if work == nil, timeline.visuals.count == 1 {
        video.preferredTransform = try await track.load(.preferredTransform)
      }
      let rate = clip.speed ?? 1
      let outputDuration = CMTime(value: Int64(Double(clip.endMs - clip.startMs) / rate), timescale: 1000)
      if rate != 1 {
        video.scaleTimeRange(CMTimeRange(start: cursor, duration: range.duration), toDuration: outputDuration)
      }
      let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: video)
      layer.setTransform(try await fit(track, canvas: canvas), at: cursor)
      let instruction = AVMutableVideoCompositionInstruction()
      instruction.timeRange = CMTimeRange(start: cursor, duration: outputDuration)
      instruction.layerInstructions = [layer]
      instructions.append(instruction)
      if clip.originalGain > 0, let audio = try await asset.loadTracks(withMediaType: .audio).first {
        try await insert(audio, source: range, at: cursor, gain: clip.originalGain, into: composition,
                         mixer: &mixer, speed: rate)
      }
      cursor = CMTimeAdd(cursor, outputDuration)
    }

    try await insertSounds(timeline, into: composition, mixer: &mixer)
    let videoComposition = AVMutableVideoComposition()
    videoComposition.renderSize = canvas
    videoComposition.frameDuration = CMTime(value: 1, timescale: 30)
    videoComposition.instructions = instructions
    let audioMix = AVMutableAudioMix()
    audioMix.inputParameters = mixer
    return (composition, videoComposition, audioMix)
  }

  private static func insertSounds(_ timeline: MediaTimeline, into composition: AVMutableComposition,
                                   mixer: inout [AVAudioMixInputParameters]) async throws {
    for sound in timeline.sounds where sound.gain > 0 {
      let asset = AVURLAsset(url: sound.uri)
      guard let audio = try await asset.loadTracks(withMediaType: .audio).first else { throw ClipExportError.invalidSource }
      // Recorder clocks and codec end times can differ. Clamp old drafts
      // to the playable file while keeping their timeline offset.
      let duration = try await asset.load(.duration)
      guard duration.isNumeric, duration.seconds > 0 else { throw ClipExportError.invalidRange }
      let end = min(sound.endMs, CMTimeConvertScale(duration, timescale: 1000, method: .roundTowardZero).value)
      let range = try ClipRange(startMs: sound.startMs, endMs: end).mediaRange(in: duration)
      try await insert(audio, source: range, at: CMTime(value: sound.atMs, timescale: 1000), gain: sound.gain,
                       into: composition, mixer: &mixer, requiresAudio: true)
    }
  }

  private static func captionTool(_ captions: [MediaTimeline.Caption], canvas: CGSize, durationMs: Int64) -> AVVideoCompositionCoreAnimationTool {
    let frame = CGRect(origin: .zero, size: canvas)
    let root = CALayer()
    let picture = CALayer()
    root.frame = frame
    picture.frame = frame
    root.addSublayer(picture)
    let fontSize = min(canvas.width, canvas.height) * 0.052
    for cue in captions {
      let box = CALayer()
      box.frame = CGRect(x: canvas.width * 0.08, y: canvas.height * 0.12, width: canvas.width * 0.84, height: fontSize * 3.55)
      box.backgroundColor = CGColor(gray: 0.04, alpha: 0.82)
      box.cornerRadius = fontSize * 0.28
      box.opacity = 0
      let text = CALayer()
      text.frame = box.bounds.insetBy(dx: fontSize * 0.35, dy: fontSize * 0.22)
      text.contents = captionImage(cue.text, size: text.bounds.size, fontSize: fontSize)
      box.addSublayer(text)
      root.addSublayer(box)

      let visibility = CAKeyframeAnimation(keyPath: "opacity")
      var times: [NSNumber] = [0]
      var values = [cue.startMs == 0 ? 1 : 0]
      if cue.startMs > 0 {
        times.append(NSNumber(value: Double(cue.startMs) / Double(durationMs)))
        values.append(1)
      }
      if cue.endMs < durationMs {
        times.append(NSNumber(value: Double(cue.endMs) / Double(durationMs)))
        values.append(0)
      }
      times.append(1)
      values.append(values.last ?? 0)
      visibility.beginTime = AVCoreAnimationBeginTimeAtZero
      visibility.duration = Double(durationMs) / 1000
      visibility.values = values
      visibility.keyTimes = times
      visibility.calculationMode = .discrete
      visibility.isRemovedOnCompletion = false
      visibility.fillMode = .both
      box.add(visibility, forKey: "caption-time")
    }
    return AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer: picture, in: root)
  }

  // Pre-rasterize each cue once. Export reads the image without laying out
  // text per frame or depending on an active UI render server.
  private static func captionImage(_ text: String, size: CGSize, fontSize: CGFloat) -> CGImage? {
    guard let bitmap = CGContext(data: nil, width: Int(ceil(size.width)), height: Int(ceil(size.height)),
                                 bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                 bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    let font = CTFontCreateWithName("HelveticaNeue-Bold" as CFString, fontSize, nil)
    let attributes: [NSAttributedString.Key: Any] = [
      NSAttributedString.Key(kCTFontAttributeName as String): font,
      NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 1, alpha: 1),
    ]
    let source = NSAttributedString(string: text, attributes: attributes)
    let typesetter = CTTypesetterCreateWithAttributedString(source)
    var lines: [CTLine] = []
    var offset = 0
    while offset < source.length && lines.count < 2 {
      let count = CTTypesetterSuggestLineBreak(typesetter, offset, Double(size.width))
      guard count > 0 else { break }
      if lines.count == 1 && offset + count < source.length {
        let rest = source.attributedSubstring(from: NSRange(location: offset, length: source.length - offset))
        let line = CTLineCreateWithAttributedString(rest)
        let ellipsis = CTLineCreateWithAttributedString(NSAttributedString(string: "…", attributes: attributes))
        lines.append(CTLineCreateTruncatedLine(line, Double(size.width), .end, ellipsis) ?? ellipsis)
      } else {
        lines.append(CTTypesetterCreateLine(typesetter, CFRange(location: offset, length: count)))
      }
      offset += count
    }
    let step = fontSize * 1.13
    let firstBaseline = (size.height + CGFloat(max(0, lines.count - 1)) * step) / 2 - fontSize * 0.33
    for (index, line) in lines.enumerated() {
      let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
      bitmap.textPosition = CGPoint(x: max(0, (size.width - width) / 2), y: firstBaseline - CGFloat(index) * step)
      CTLineDraw(line, bitmap)
    }
    return bitmap.makeImage()
  }

  private static func fit(_ track: AVAssetTrack, canvas: CGSize) async throws -> CGAffineTransform {
    let size = try await track.load(.naturalSize)
    let transform = try await track.load(.preferredTransform)
    let oriented = CGRect(origin: .zero, size: size).applying(transform).standardized
    guard oriented.width > 0, oriented.height > 0 else { throw ClipExportError.invalidSource }
    let scale = min(canvas.width / oriented.width, canvas.height / oriented.height)
    return transform
      .concatenating(CGAffineTransform(translationX: -oriented.minX, y: -oriented.minY))
      .concatenating(CGAffineTransform(scaleX: scale, y: scale))
      .concatenating(CGAffineTransform(translationX: (canvas.width - oriented.width * scale) / 2, y: (canvas.height - oriented.height * scale) / 2))
  }

  private static func insert(_ audio: AVAssetTrack, source: CMTimeRange, at cursor: CMTime, gain: Float,
                             into composition: AVMutableComposition, mixer: inout [AVAudioMixInputParameters],
                             requiresAudio: Bool = false, speed: Double = 1) async throws {
    let range = CMTimeRangeGetIntersection(source, otherRange: try await audio.load(.timeRange))
    guard range.duration.seconds > 0 else {
      if requiresAudio { throw ClipExportError.invalidRange }
      return
    }
    guard let target = composition.addMutableTrack(withMediaType: .audio,
                                                   preferredTrackID: kCMPersistentTrackID_Invalid) else { throw ClipExportError.unavailable }
    let start = CMTimeAdd(cursor, CMTimeMultiplyByFloat64(CMTimeSubtract(range.start, source.start), multiplier: 1 / speed))
    try target.insertTimeRange(range, of: audio, at: start)
    if speed != 1 {
      target.scaleTimeRange(CMTimeRange(start: start, duration: range.duration),
                            toDuration: CMTimeMultiplyByFloat64(range.duration, multiplier: 1 / speed))
    }
    let parameter = AVMutableAudioMixInputParameters(track: target)
    parameter.setVolume(gain, at: start)
    mixer.append(parameter)
  }
}
