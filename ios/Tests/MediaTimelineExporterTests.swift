import AVFoundation
import Foundation
import XCTest
@testable import PlaceVybesVideoEngine

final class MediaTimelineExporterTests: XCTestCase {
  private var fixtures: URL {
    URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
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
    XCTAssertEqual(first.width, 1080)
    XCTAssertEqual(first.height, 1920)
    XCTAssertNotEqual(first.dataProvider?.data, second.dataProvider?.data)
    XCTAssertEqual(try Data(contentsOf: video), sourceBefore)
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), ["finished.mp4"])
  }

  func testRejectsAudioExtendingPastTheVisualTrack() throws {
    XCTAssertThrowsError(try makeTimeline(soundEnd: 2000).validate())
  }

  func testExportsPhotoOnlyWithUnalignedHoldDurations() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let json = """
      {"version":1,"durationMs":3031,"visuals":[
       {"uri":"\(photo)","kind":"image","startMs":0,"endMs":2001,"originalGain":0},
       {"uri":"\(photo)","kind":"image","startMs":0,"endMs":1030,"originalGain":0}],"sounds":[]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let clip = try await MediaTimelineExporter.export(plan, to: folder.appendingPathComponent("photos.mp4"))
    let frame = try await AVAssetImageGenerator(asset: AVURLAsset(url: clip.url))
      .image(at: CMTime(value: 2500, timescale: 1000)).image
    XCTAssertEqual(frame.height, 1280)
    XCTAssertEqual(Double(clip.durationMs), 3031, accuracy: 34)
  }

  @MainActor
  func testPhotoAudioPreviewKeepsVoiceOffsetAndSilentTailWithoutVideoTrack() async throws {
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let voice = fixtures.appendingPathComponent("device-audio.m4a").absoluteString
    let json = """
      {"version":1,"durationMs":3000,"visuals":[
       {"uri":"\(photo)","kind":"image","startMs":0,"endMs":3000,"originalGain":0}
      ],"sounds":[{"uri":"\(voice)","startMs":0,"endMs":500,"atMs":1000,"gain":0.85}]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let item = try await MediaTimelineExporter.previewItem(plan)
    let asset = item.asset
    let video = try await asset.loadTracks(withMediaType: .video)
    let audio = try await asset.loadTracks(withMediaType: .audio)
    let duration = try await asset.load(.duration)
    XCTAssertTrue(video.isEmpty)
    XCTAssertEqual(item.audioMix?.inputParameters.count, 2) // voice + silent clock tail
    XCTAssertEqual(duration.seconds, 3, accuracy: 0.001)
    let track = try XCTUnwrap(audio.first as? AVCompositionTrack)
    let segment = try XCTUnwrap(track.segments.first(where: { !$0.isEmpty }))
    XCTAssertEqual(segment.timeMapping.target.start.seconds, 1, accuracy: 0.001)
  }

  func testPlaysMixedPreviewWhenRecordedDurationExceedsSavedAudio() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let audio = fixtures.appendingPathComponent("device-audio.m4a")
    let duration = try await AVURLAsset(url: audio).load(.duration)
    let recordedEnd = Int(ceil(duration.seconds * 1000)) + 180
    let projectEnd = recordedEnd + 500
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let json = """
      {"version":1,"durationMs":\(projectEnd),
       "visuals":[{"uri":"\(photo)","kind":"image","startMs":0,"endMs":\(projectEnd),"originalGain":0}],
       "sounds":[{"uri":"\(audio.absoluteString)","startMs":0,"endMs":\(recordedEnd),"atMs":250,"gain":0.85}]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let result = try await MediaTimelineExporter.export(plan, to: folder.appendingPathComponent("voiceover-preview.mp4"))
    let output = AVURLAsset(url: result.url)
    let audioTracks = try await output.loadTracks(withMediaType: .audio)
    XCTAssertFalse(audioTracks.isEmpty)
    let frame = try await AVAssetImageGenerator(asset: output).image(at: CMTime(value: 500, timescale: 1000)).image
    XCTAssertGreaterThan(frame.width, 0)
  }

  func testDirectPreviewBuildsSeekableCompositionWithVoiceover() async throws {
    let video = fixtures.appendingPathComponent("audio-in-video.mp4").absoluteString
    let voice = fixtures.appendingPathComponent("device-audio.m4a").absoluteString
    let json = """
      {"version":1,"durationMs":1800,"visuals":[
        {"uri":"\(video)","kind":"video","startMs":100,"endMs":1000,"originalGain":1},
        {"uri":"\(video)","kind":"video","startMs":300,"endMs":1200,"originalGain":1}
      ],"sounds":[{"uri":"\(voice)","startMs":0,"endMs":450,"atMs":900,"gain":0.85}]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let item = try await MediaTimelineExporter.previewItem(plan)
    let composition = try XCTUnwrap(item.asset as? AVComposition)
    let duration = try await composition.load(.duration)
    let tracks = try await composition.loadTracks(withMediaType: .audio)
    XCTAssertEqual(duration.seconds, 1.8, accuracy: 0.034)
    XCTAssertEqual(tracks.count, 3)
    XCTAssertEqual(item.audioMix?.inputParameters.count, 3)
    XCTAssertEqual(item.videoComposition?.instructions.count, 2)
    let voiceTrack = try XCTUnwrap(tracks.last as? AVCompositionTrack)
    let voiceSegment = try XCTUnwrap(voiceTrack.segments.first(where: { !$0.isEmpty }))
    XCTAssertEqual(voiceSegment.timeMapping.target.start.seconds, 0.9, accuracy: 0.001)
  }

  func testSingleVideoVoiceoverPreviewUsesNoEffectsCompositor() async throws {
    let video = fixtures.appendingPathComponent("audio-in-video.mp4")
    let voice = fixtures.appendingPathComponent("device-audio.m4a")
    let json = """
      {"version":1,"durationMs":1000,"visuals":[
        {"uri":"\(video.absoluteString)","kind":"video","startMs":0,"endMs":1000,"originalGain":1}
      ],"sounds":[{"uri":"\(voice.absoluteString)","startMs":0,"endMs":450,"atMs":450,"gain":0.85}]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let item = try await MediaTimelineExporter.previewItem(plan)
    XCTAssertNil(item.videoComposition)
    XCTAssertEqual(item.audioMix?.inputParameters.count, 2)
    let videoTracks = try await item.asset.loadTracks(withMediaType: .video)
    XCTAssertEqual(videoTracks.count, 1)
  }

  func testBurnsCaptionPixelsOnlyDuringItsCue() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let json = """
      {"version":1,"durationMs":2000,"aspect":"1:1",
       "visuals":[{"uri":"\(photo)","kind":"image","startMs":0,"endMs":2000,"originalGain":0}],
       "sounds":[],"captions":[{"startMs":500,"endMs":1500,"text":"PlaceVybes caption"}]}
      """
    let plan = try JSONDecoder().decode(MediaTimeline.self, from: Data(json.utf8))
    let output = try await MediaTimelineExporter.export(plan, to: folder.appendingPathComponent("caption.mp4"))
    let generator = AVAssetImageGenerator(asset: AVURLAsset(url: output.url))
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    func whiteCaptionPixels(_ timestamp: Int64) async throws -> Int {
      let frame = try await generator.image(at: CMTime(value: timestamp, timescale: 1000)).image
      let region = frame
      var bytes = [UInt8](repeating: 0, count: region.width * region.height * 4)
      return bytes.withUnsafeMutableBytes { buffer in
        let context = CGContext(data: buffer.baseAddress, width: region.width, height: region.height, bitsPerComponent: 8,
                                bytesPerRow: region.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.draw(region, in: CGRect(x: 0, y: 0, width: region.width, height: region.height))
        return stride(from: 0, to: buffer.count, by: 4).filter { buffer[$0] > 225 && buffer[$0+1] > 225 && buffer[$0+2] > 225 }.count
      }
    }
    let before = try await whiteCaptionPixels(300)
    let during = try await whiteCaptionPixels(1000)
    let after = try await whiteCaptionPixels(1700)
    XCTAssertGreaterThan(during, before + 100)
    XCTAssertLessThan(after, during - 100)
  }

  func testEncodesSelectableFrameDimensions() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    for (index, frame) in [("1:1", 1080, 1080), ("4:5", 1080, 1350), ("16:9", 1920, 1080)].enumerated() {
      let url = folder.appendingPathComponent("\(index).mp4")
      let result = try await MediaTimelineExporter.export(makeTimeline(aspect: frame.0), to: url)
      let generator = AVAssetImageGenerator(asset: AVURLAsset(url: result.url))
      let image = try await generator.image(at: CMTime(value: 15, timescale: 30)).image
      XCTAssertEqual(image.width, frame.1)
      XCTAssertEqual(image.height, frame.2)
    }
  }

  func testChangesVideoDurationAndKeepsAudio() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let video = fixtures.appendingPathComponent("audio-in-video.mp4").absoluteString
    for (index, speed) in [0.5, 2.0].enumerated() {
      let duration = Int(1000 / speed)
      let plan = """
        {"version":1,"durationMs":\(duration),"visuals":[{"uri":"\(video)","kind":"video","startMs":0,"endMs":1000,"originalGain":1,"speed":\(speed)}],"sounds":[]}
        """
      let timeline = try JSONDecoder().decode(MediaTimeline.self, from: Data(plan.utf8))
      let result = try await MediaTimelineExporter.export(timeline, to: folder.appendingPathComponent("\(index).mp4"))
      let audio = try await AVURLAsset(url: result.url).loadTracks(withMediaType: .audio)
      XCTAssertFalse(audio.isEmpty)
      XCTAssertEqual(Double(result.durationMs), Double(duration), accuracy: 67)
    }
  }

  private func makeTimeline(soundEnd: Int = 1000, aspect: String = "9:16") throws -> MediaTimeline {
    let video = fixtures.appendingPathComponent("audio-in-video.mp4").absoluteString
    let photo = fixtures.appendingPathComponent("red-photo.png").absoluteString
    let music = fixtures.appendingPathComponent("device-audio.m4a").absoluteString
    let encoded = """
      {"version":1,"aspect":"\(aspect)","durationMs":2000,"visuals":[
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
