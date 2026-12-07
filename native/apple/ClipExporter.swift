import AVFoundation
import Foundation

public enum ClipExportError: LocalizedError {
  case invalidSource, invalidRange, invalidDestination, missingVideo, unavailable, invalidOutput

  public var errorDescription: String? {
    switch self {
    case .invalidSource: return "Open a local video file."
    case .invalidRange: return "Select a time range within the video."
    case .invalidDestination: return "A new local MP4 destination is required."
    case .missingVideo: return "This file does not contain a video track."
    case .unavailable: return "Video export is unavailable for this clip."
    case .invalidOutput: return "The editor did not produce a playable video."
    }
  }
}

public struct ClipRange: Sendable {
  public let startMs: Int64
  public let endMs: Int64

  public init(startMs: Int64, endMs: Int64) {
    self.startMs = startMs
    self.endMs = endMs
  }

  func mediaRange(in duration: CMTime) throws -> CMTimeRange {
    guard startMs >= 0, endMs > startMs, duration.isNumeric else { throw ClipExportError.invalidRange }
    let start = CMTime(value: startMs, timescale: 1000)
    let end = CMTime(value: endMs, timescale: 1000)
    guard CMTimeCompare(end, duration) <= 0 else { throw ClipExportError.invalidRange }
    return CMTimeRange(start: start, end: end)
  }
}

public struct ExportedClip: Sendable {
  public let url: URL
  public let size: Int
  public let durationMs: Int64
}

/// A platform-native single-clip exporter. It never returns the source as a
/// successful trim and never writes to, or deletes, a caller's existing file.
public enum ClipExporter {
  public static func export(source: URL, range: ClipRange, to destination: URL) async throws -> ExportedClip {
    let fs = FileManager.default
    guard source.isFileURL,
          (try? source.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else {
      throw ClipExportError.invalidSource
    }
    guard destination.isFileURL, destination.pathExtension.lowercased() == "mp4",
          source.resolvingSymlinksInPath() != destination.resolvingSymlinksInPath(),
          !fs.fileExists(atPath: destination.path) else { throw ClipExportError.invalidDestination }

    let asset = AVURLAsset(url: source)
    guard !(try await asset.loadTracks(withMediaType: .video)).isEmpty else { throw ClipExportError.missingVideo }
    let timeRange = try range.mediaRange(in: await asset.load(.duration))
    guard let session = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality),
          session.supportedFileTypes.contains(.mp4) else { throw ClipExportError.unavailable }

    session.timeRange = timeRange
    return try await finish(session: session, to: destination)
  }

  static func finish(session: AVAssetExportSession, to destination: URL) async throws -> ExportedClip {
    let fs = FileManager.default
    guard destination.isFileURL, destination.pathExtension.lowercased() == "mp4",
          !fs.fileExists(atPath: destination.path) else { throw ClipExportError.invalidDestination }
    // An atomic move keeps incomplete output away from the draft and protects
    // even a destination created by another export after the initial check.
    let workFolder = destination.deletingLastPathComponent().appendingPathComponent(UUID().uuidString, isDirectory: true)
    try fs.createDirectory(at: workFolder, withIntermediateDirectories: false)
    defer { try? fs.removeItem(at: workFolder) }
    let scratch = workFolder.appendingPathComponent("clip.mp4")
    session.outputURL = scratch
    session.outputFileType = .mp4
    session.shouldOptimizeForNetworkUse = true

    try await SessionRun(session).export()
    try Task.checkCancellation()

    let rendered = AVURLAsset(url: scratch)
    let duration = try await rendered.load(.duration)
    let tracks = try await rendered.loadTracks(withMediaType: .video)
    guard let size = try scratch.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0,
          duration.isNumeric, duration.seconds > 0, !tracks.isEmpty else { throw ClipExportError.invalidOutput }
    try fs.moveItem(at: scratch, to: destination)
    return ExportedClip(url: destination, size: size, durationMs: CMTimeConvertScale(duration, timescale: 1000, method: .roundTowardZero).value)
  }

  // Configuration is immutable by this point. The wrapper publishes the
  // session only to its completion callback and the cancellation handler.
  private final class SessionRun: @unchecked Sendable {
    private let session: AVAssetExportSession
    private let lock = NSLock()
    private var cancelled = false

    init(_ session: AVAssetExportSession) { self.session = session }

    func export() async throws {
      try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
          lock.lock()
          defer { lock.unlock() }
          guard !cancelled else { continuation.resume(throwing: CancellationError()); return }
          session.exportAsynchronously { [self] in
            switch session.status {
            case .completed: continuation.resume()
            case .cancelled: continuation.resume(throwing: CancellationError())
            default: continuation.resume(throwing: session.error ?? ClipExportError.invalidOutput)
            }
          }
        }
      } onCancel: {
        self.lock.lock()
        self.cancelled = true
        self.lock.unlock()
        self.session.cancelExport()
      }
    }
  }
}
