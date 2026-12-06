import AVFoundation
import Foundation
import XCTest
@testable import PlaceVybesVideoEngine

final class ClipExporterTests: XCTestCase {
  func testRangeUsesMillisecondPrecisionAndRejectsInvalidSelections() throws {
    let duration = CMTime(seconds: 4, preferredTimescale: 1000)
    let range = try ClipRange(startMs: 125, endMs: 1875).mediaRange(in: duration)
    XCTAssertEqual(range.start.value, 125)
    XCTAssertEqual(range.duration.seconds, 1.75, accuracy: 0.0001)
    for bad in [ClipRange(startMs: -1, endMs: 100), ClipRange(startMs: 100, endMs: 100), ClipRange(startMs: 0, endMs: 4001)] {
      XCTAssertThrowsError(try bad.mediaRange(in: duration))
    }
  }

  func testExportsRealTrimWithReadableVideoAndPreservesOriginal() async throws {
    let folder = try makeFolder()
    defer { try? FileManager.default.removeItem(at: folder) }
    let source = folder.appendingPathComponent("source.mp4")
    try await makeFixture(at: source)
    let original = try Data(contentsOf: source)
    let destination = folder.appendingPathComponent("result.mp4")
    let output = try await ClipExporter.export(source: source, range: .init(startMs: 500, endMs: 2000), to: destination)
    XCTAssertEqual(output.url, destination)
    XCTAssertEqual(Double(output.durationMs), 1500, accuracy: 100)
    XCTAssertGreaterThan(output.size, 0)
    XCTAssertEqual(try Data(contentsOf: source), original)
    let asset = AVURLAsset(url: destination)
    let image = try await AVAssetImageGenerator(asset: asset).image(at: CMTime(seconds: 0.5, preferredTimescale: 600))
    XCTAssertEqual(image.image.width, 64)
    XCTAssertEqual(image.image.height, 64)
    XCTAssertEqual(Set(try FileManager.default.contentsOfDirectory(atPath: folder.path)), ["source.mp4", "result.mp4"])
    do {
      _ = try await ClipExporter.export(source: source, range: .init(startMs: 0, endMs: 1000), to: destination)
      XCTFail("Must not overwrite an existing export")
    } catch ClipExportError.invalidDestination {}
  }

  func testRejectsNonVideoWithoutLeavingOutput() async throws {
    let folder = try makeFolder()
    defer { try? FileManager.default.removeItem(at: folder) }
    let bogus = folder.appendingPathComponent("broken.mp4")
    try Data("not a video".utf8).write(to: bogus)
    let destination = folder.appendingPathComponent("result.mp4")
    do {
      _ = try await ClipExporter.export(source: bogus, range: .init(startMs: 0, endMs: 1000), to: destination)
      XCTFail("Must reject invalid source")
    } catch {
      XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
      XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), ["broken.mp4"])
    }
  }

  private func makeFolder() throws -> URL {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    return folder
  }

  private func makeFixture(at url: URL) async throws {
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 64, AVVideoHeightKey: 64,
    ])
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: 64, kCVPixelBufferHeightKey as String: 64,
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? ClipExportError.unavailable }
    writer.startSession(atSourceTime: .zero)
    guard let pool = adaptor.pixelBufferPool else { throw ClipExportError.unavailable }
    for frame in 0..<72 {
      while !input.isReadyForMoreMediaData {
        guard writer.status == .writing else { throw writer.error ?? ClipExportError.unavailable }
        try await Task.sleep(nanoseconds: 1_000_000)
      }
      var buffer: CVPixelBuffer?
      guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess,
            let buffer else { throw ClipExportError.unavailable }
      CVPixelBufferLockBaseAddress(buffer, [])
      if let bytes = CVPixelBufferGetBaseAddress(buffer) {
        memset(bytes, Int32(frame * 3), CVPixelBufferGetDataSize(buffer))
      }
      CVPixelBufferUnlockBaseAddress(buffer, [])
      guard adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(frame), timescale: 24)) else {
        throw writer.error ?? ClipExportError.unavailable
      }
    }
    input.markAsFinished()
    await writer.finishWriting()
    guard writer.status == .completed else { throw writer.error ?? ClipExportError.unavailable }
  }
}
