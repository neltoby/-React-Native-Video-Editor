import AVFoundation
import Foundation

public struct MediaTimeline: Decodable, Sendable {
  public struct Visual: Decodable, Sendable {
    public let uri: URL
    public let kind: Kind
    public let startMs: Int64
    public let endMs: Int64
    public let originalGain: Float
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

  func validate() throws {
    guard version == 1, (1...32).contains(visuals.count), sounds.count <= 8, (1...300_000).contains(durationMs) else {
      throw ClipExportError.invalidRange
    }
    var total: Int64 = 0
    for clip in visuals {
      try Self.range(clip.startMs, clip.endMs, gain: clip.originalGain)
      guard clip.kind == .video || clip.startMs == 0 else { throw ClipExportError.invalidRange }
      let length = clip.endMs - clip.startMs
      guard length <= durationMs - total else { throw ClipExportError.invalidRange }
      total += length
      try Self.requireFile(clip.uri)
    }
    guard total == durationMs else { throw ClipExportError.invalidRange }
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
  static let canvas = CGSize(width: 720, height: 1280)

  public static func export(_ timeline: MediaTimeline, to destination: URL) async throws -> ExportedClip {
    try timeline.validate()
    let sources = timeline.visuals.map(\.uri) + timeline.sounds.map(\.uri)
    guard destination.isFileURL, destination.pathExtension.lowercased() == "mp4",
          !FileManager.default.fileExists(atPath: destination.path),
          !sources.contains(where: { $0.resolvingSymlinksInPath() == destination.resolvingSymlinksInPath() }) else {
      throw ClipExportError.invalidDestination
    }
    let work = destination.deletingLastPathComponent().appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: work, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: work) }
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
        source = work.appendingPathComponent("photo-\(index).mp4")
        try await StillClipWriter.write(image: clip.uri, durationMs: clip.endMs, canvas: canvas, to: source)
      } else { source = clip.uri }
      let asset = AVURLAsset(url: source)
      guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ClipExportError.missingVideo }
      let range = try ClipRange(startMs: clip.startMs, endMs: clip.endMs).mediaRange(in: await asset.load(.duration))
      try video.insertTimeRange(range, of: track, at: cursor)
      let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: video)
      layer.setTransform(try await fit(track), at: cursor)
      let instruction = AVMutableVideoCompositionInstruction()
      instruction.timeRange = CMTimeRange(start: cursor, duration: range.duration)
      instruction.layerInstructions = [layer]
      instructions.append(instruction)
      if clip.originalGain > 0, let audio = try await asset.loadTracks(withMediaType: .audio).first {
        try await insert(audio, source: range, at: cursor, gain: clip.originalGain, into: composition, mixer: &mixer)
      }
      cursor = CMTimeAdd(cursor, range.duration)
    }

    for sound in timeline.sounds where sound.gain > 0 {
      let asset = AVURLAsset(url: sound.uri)
      guard let audio = try await asset.loadTracks(withMediaType: .audio).first else { throw ClipExportError.invalidSource }
      let range = try ClipRange(startMs: sound.startMs, endMs: sound.endMs).mediaRange(in: await asset.load(.duration))
      try await insert(audio, source: range, at: CMTime(value: sound.atMs, timescale: 1000), gain: sound.gain,
                       into: composition, mixer: &mixer, requiresAudio: true)
    }
    guard let session = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality),
          session.supportedFileTypes.contains(.mp4) else { throw ClipExportError.unavailable }
    let videoComposition = AVMutableVideoComposition()
    videoComposition.renderSize = canvas
    videoComposition.frameDuration = CMTime(value: 1, timescale: 30)
    videoComposition.instructions = instructions
    session.videoComposition = videoComposition
    let audioMix = AVMutableAudioMix()
    audioMix.inputParameters = mixer
    session.audioMix = audioMix
    return try await ClipExporter.finish(session: session, to: destination)
  }

  private static func fit(_ track: AVAssetTrack) async throws -> CGAffineTransform {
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
                             requiresAudio: Bool = false) async throws {
    let range = CMTimeRangeGetIntersection(source, otherRange: try await audio.load(.timeRange))
    guard range.duration.seconds > 0 else {
      if requiresAudio { throw ClipExportError.invalidRange }
      return
    }
    guard let target = composition.addMutableTrack(withMediaType: .audio,
                                                   preferredTrackID: kCMPersistentTrackID_Invalid) else { throw ClipExportError.unavailable }
    let start = CMTimeAdd(cursor, CMTimeSubtract(range.start, source.start))
    try target.insertTimeRange(range, of: audio, at: start)
    let parameter = AVMutableAudioMixInputParameters(track: target)
    parameter.setVolume(gain, at: start)
    mixer.append(parameter)
  }
}
