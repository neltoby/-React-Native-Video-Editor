import AVFoundation
import ExpoModulesCore
import Foundation

public final class PlaceVybesVideoEngineModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PlaceVybesVideoEngine")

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
      let directory = FileManager.default.temporaryDirectory.appendingPathComponent("placevybes-video-editor", isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let destination = directory.appendingPathComponent("\(UUID().uuidString).mp4")
      let clip = try await ClipExporter.export(source: source, range: .init(startMs: start, endMs: end), to: destination)
      return ["uri": clip.url.absoluteString, "size": Double(clip.size), "durationMs": Double(clip.durationMs), "mimeType": "video/mp4"]
    }
  }

  private static func localFile(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL,
          (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else {
      throw ClipExportError.invalidSource
    }
    return url
  }
}
