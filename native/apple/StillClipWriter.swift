import AVFoundation
import Foundation
import ImageIO

enum StillClipWriter {
  static func write(image: URL, durationMs: Int64, canvas: CGSize, to url: URL) async throws {
    guard let source = CGImageSourceCreateWithURL(image as CFURL, nil),
          let photo = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(canvas.width, canvas.height),
          ] as CFDictionary) else { throw ClipExportError.invalidSource }
    let w = Int(canvas.width), h = Int(canvas.height)
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
    ])
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
      kCVPixelBufferCGImageCompatibilityKey as String: true,
      kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? ClipExportError.unavailable }
    defer { if writer.status == .writing { writer.cancelWriting() } }
    writer.startSession(atSourceTime: .zero)
    guard let pool = adaptor.pixelBufferPool else { throw ClipExportError.unavailable }
    var pixel: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixel) == kCVReturnSuccess, let pixel else { throw ClipExportError.unavailable }
    CVPixelBufferLockBaseAddress(pixel, [])
    let drawn = draw(photo, into: pixel, canvas: canvas)
    CVPixelBufferUnlockBaseAddress(pixel, [])
    guard drawn else { throw ClipExportError.invalidSource }
    // Repeat one retained buffer; never hold a video worth of decoded frames.
    // Leave one complete frame beyond the edit boundary. Some encoders
    // report a shorter track when the end falls between two frame ticks.
    // The timeline mixer trims this padded source back to the exact hold.
    let frames = max(2, (durationMs * 30 + 999) / 1000 + 1)
    for index in 0..<frames {
      while !input.isReadyForMoreMediaData {
        guard writer.status == .writing else { throw writer.error ?? ClipExportError.invalidOutput }
        try await Task.sleep(nanoseconds: 2_000_000)
      }
      try Task.checkCancellation()
      guard adaptor.append(pixel, withPresentationTime: CMTime(value: index, timescale: 30)) else {
        throw writer.error ?? ClipExportError.invalidOutput
      }
    }
    writer.endSession(atSourceTime: CMTime(value: frames, timescale: 30))
    input.markAsFinished()
    await writer.finishWriting()
    guard writer.status == .completed else { throw writer.error ?? ClipExportError.invalidOutput }
  }

  private static func draw(_ photo: CGImage, into pixel: CVPixelBuffer, canvas: CGSize) -> Bool {
    guard let context = CGContext(data: CVPixelBufferGetBaseAddress(pixel), width: Int(canvas.width), height: Int(canvas.height),
      bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pixel), space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue) else { return false }
    let scale = min(canvas.width / CGFloat(photo.width), canvas.height / CGFloat(photo.height))
    let size = CGSize(width: CGFloat(photo.width) * scale, height: CGFloat(photo.height) * scale)
    context.setFillColor(gray: 0, alpha: 1)
    context.fill(CGRect(origin: .zero, size: canvas))
    context.draw(photo, in: CGRect(x: (canvas.width - size.width) / 2, y: (canvas.height - size.height) / 2,
                                   width: size.width, height: size.height))
    return true
  }
}
