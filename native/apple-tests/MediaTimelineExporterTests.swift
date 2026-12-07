import AVFoundation
import Foundation
import XCTest
@testable import PlaceVybesVideoEngine

final class MediaTimelineExporterTests: XCTestCase {
  private var fixtures: URL {
    URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("android/src/androidTest/assets")
  }

  func testComposesPhotoAndVideoWithMixedFileAndVideoAudio() async throws {
    let video = fixtures.appendingPathComponent("audio-in-video.mp4")
    let sourceBefore = try Data(contentsOf: video)
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let result = try await MediaTimelineExporter.export(makeTimeline(), to: folder.appendingPathComponent("finished.mp4"))
    let asset = AVURLAsset(url: result.url)
    let audio = try await asset.loadTracks(withMediaType: .audio)
    XCTAssertFalse(audio.isEmpty)
    XCTAssertGreaterThan(result.size, 0)
    XCTAssertEqual(Double(result.durationMs), 2000, accuracy: 67)
    let generator = AVAssetImageGenerator(asset: asset)
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    let first = try await generator.image(at: CMTime(value: 15, timescale: 30)).image
    let second = try await generator.image(at: CMTime(value: 45, timescale: 30)).image
    XCTAssertEqual(first.width, 720)
    XCTAssertEqual(first.height, 1280)
    XCTAssertNotEqual(first.dataProvider?.data, second.dataProvider?.data)
    XCTAssertEqual(try Data(contentsOf: video), sourceBefore)
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), ["finished.mp4"])
  }

  func testRejectsAudioExtendingPastTheVisualTrack() throws {
    XCTAssertThrowsError(try makeTimeline(soundEnd: 2000).validate())
  }

  private func makeTimeline(soundEnd: Int = 1000) throws -> MediaTimeline {
    let video = fixtures.appendingPathComponent("audio-in-video.mp4").absoluteString
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let music = fixtures.appendingPathComponent("device-audio.m4a").absoluteString
    let encoded = """
      {"version":1,"durationMs":2000,"visuals":[
        {"uri":"\(photo)","kind":"image","startMs":0,"endMs":1000,"originalGain":0},
        {"uri":"\(video)","kind":"video","startMs":250,"endMs":1250,"originalGain":0.4}
      ],"sounds":[
        {"uri":"\(music)","startMs":0,"endMs":\(soundEnd),"atMs":250,"gain":0.7},
        {"uri":"\(video)","startMs":250,"endMs":750,"atMs":1250,"gain":0.5}
      ]}
      """
    return try JSONDecoder().decode(MediaTimeline.self, from: Data(encoded.utf8))
  }
}
