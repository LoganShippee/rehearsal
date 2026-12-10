// Turns a reel timeline (made by reels-record.mjs) into a vertical 1080×1920 H.264 MP4.
// Each frame: the background, the caption, the app screenshot for that moment (cropped and
// zoomed by the "camera"), a cursor with click ripples, and the end card.
// With "audio" in the timeline, the app's own sound goes in too.
// Plain AVFoundation + Core Graphics, so it needs no ffmpeg.
// Build: swiftc -O marketing/reels-compose.swift -o marketing/reels/compose
// Run:   marketing/reels/compose <timeline.json> <out.mp4>
import Foundation
import AVFoundation
import CoreGraphics
import ImageIO

let W = 1080, H = 1920
// Where the app footage goes: by default 600px from the top, at most 1000×1080. A timeline can set
// its own layout (the live-video reels give the app most of the screen).
var boxTop = 600.0, boxMaxW = 1000.0, boxMaxH = 1080.0, captionTop = 210.0

struct Seg: Decodable {
  let img: String?
  let off: [Double]?   // where the screenshot's top-left sits on the page (clipped shots)
  let dur: Double
  let cam0: [Double]; let cam1: [Double]
  let cur0: [Double]?; let cur1: [Double]?
  let cap: String?
  let card: String?
  let fade: Bool?   // false: no cross-fade from the picture before (live video frames)
  let under: String?, underCam: [Double]?, underA: Double?   // live video: the clip before, dissolving out on top
}
struct Layout: Decodable { let boxTop: Double; let boxMaxW: Double; let boxMaxH: Double; let captionTop: Double }
struct Click: Decodable { let t: Double; let x: Double; let y: Double }
struct Timeline: Decodable {
  let fps: Int; let scale: Double; let dir: String
  let bg: String; let captions: [String: String]
  let segs: [Seg]; let clicks: [Click]
  let audio: String?   // the app's own sound, already lined up with the video (an .m4a in dir)
  let layout: Layout?
}

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: compose timeline.json out.mp4"); exit(2) }
let tl = try JSONDecoder().decode(Timeline.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
if let l = tl.layout { boxTop = l.boxTop; boxMaxW = l.boxMaxW; boxMaxH = l.boxMaxH; captionTop = l.captionTop }
let outURL = URL(fileURLWithPath: args[2])
try? FileManager.default.removeItem(at: outURL)
// With sound, the picture is written first and the sound added after (see the end).
let videoURL = tl.audio == nil ? outURL : outURL.deletingPathExtension().appendingPathExtension("video.mp4")
try? FileManager.default.removeItem(at: videoURL)

// Small image cache: screenshots are 2560×1600, so keep only the last few.
var cache: [String: CGImage] = [:], order: [String] = []
func image(_ name: String) -> CGImage {
  if let i = cache[name] { return i }
  let url = URL(fileURLWithPath: tl.dir).appendingPathComponent(name)
  guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
        let img = CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
  else { fatalError("can't read \(url.path)") }
  cache[name] = img; order.append(name)
  if order.count > 8 { cache.removeValue(forKey: order.removeFirst()) }
  return img
}

func ease(_ x: Double) -> Double { let t = max(0, min(1, x)); return t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2 }
func mix(_ a: [Double], _ b: [Double], _ t: Double) -> [Double] { zip(a, b).map { $0 + ($1 - $0) * t } }

// Core Graphics puts y=0 at the bottom; everything below is written top-down and flipped here.
func flip(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: Double(H) - r.maxY, width: r.width, height: r.height) }

func footageBox(_ cam: [Double]) -> CGRect {
  let s = min(boxMaxW / cam[2], boxMaxH / cam[3])
  let w = cam[2] * s, h = cam[3] * s
  return CGRect(x: (Double(W) - w) / 2, y: boxTop, width: w, height: h)
}

// Page point (CSS px) → frame point, for the cursor and ripples.
func toFrame(_ p: [Double], cam: [Double], box: CGRect) -> CGPoint {
  CGPoint(x: box.minX + (p[0] - cam[0]) / cam[2] * box.width, y: box.minY + (p[1] - cam[1]) / cam[3] * box.height)
}

func drawFootage(_ ctx: CGContext, _ name: String, off: [Double]?, cam: [Double], box: CGRect, alpha: Double) {
  let img = image(name)
  let o = off ?? [0, 0]
  let s = box.width / cam[2] / tl.scale       // frame px per screenshot px
  let full = CGRect(x: box.minX + (o[0] - cam[0]) * tl.scale * s, y: box.minY + (o[1] - cam[1]) * tl.scale * s,
                    width: Double(img.width) * s, height: Double(img.height) * s)
  ctx.saveGState()
  ctx.setAlpha(alpha)
  ctx.addPath(CGPath(roundedRect: flip(box), cornerWidth: 26, cornerHeight: 26, transform: nil))
  ctx.clip()
  ctx.interpolationQuality = .high
  ctx.draw(img, in: flip(full))
  ctx.restoreGState()
}

func drawShadow(_ ctx: CGContext, box: CGRect) {
  ctx.saveGState()
  ctx.setShadow(offset: CGSize(width: 0, height: -24), blur: 60, color: CGColor(gray: 0, alpha: 0.5))
  ctx.setFillColor(CGColor(gray: 1, alpha: 1))
  ctx.addPath(CGPath(roundedRect: flip(box), cornerWidth: 26, cornerHeight: 26, transform: nil))
  ctx.fillPath()
  ctx.restoreGState()
  ctx.saveGState()
  ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.18)); ctx.setLineWidth(2)
  ctx.addPath(CGPath(roundedRect: flip(box.insetBy(dx: -1, dy: -1)), cornerWidth: 27, cornerHeight: 27, transform: nil))
  ctx.strokePath()
  ctx.restoreGState()
}

// A macOS-style arrow: white with a dark outline, tip at p.
func drawCursor(_ ctx: CGContext, at p: CGPoint, size: Double) {
  let pts: [(Double, Double)] = [(0, 0), (0, 17), (4.2, 13.2), (7, 19.6), (9.8, 18.4), (7.1, 12.2), (12.6, 12.2)]
  let path = CGMutablePath()
  for (i, q) in pts.enumerated() {
    let fp = CGPoint(x: p.x + q.0 / 19.6 * size, y: Double(H) - (p.y + q.1 / 19.6 * size))
    if i == 0 { path.move(to: fp) } else { path.addLine(to: fp) }
  }
  path.closeSubpath()
  ctx.saveGState()
  ctx.setShadow(offset: CGSize(width: 0, height: -3), blur: 8, color: CGColor(gray: 0, alpha: 0.45))
  ctx.setFillColor(CGColor(gray: 1, alpha: 1)); ctx.addPath(path); ctx.fillPath()
  ctx.restoreGState()
  ctx.setStrokeColor(CGColor(gray: 0.05, alpha: 1)); ctx.setLineWidth(max(2, size / 14)); ctx.setLineJoin(.round)
  ctx.addPath(path); ctx.strokePath()
}

func drawRipple(_ ctx: CGContext, at p: CGPoint, age: Double) {
  let k = age / 0.5
  guard k >= 0 && k < 1 else { return }
  let r = 14 + 46 * ease(k)
  ctx.setStrokeColor(CGColor(red: 1, green: 0.82, blue: 0.4, alpha: 0.95 * (1 - k)))
  ctx.setLineWidth(7 * (1 - k) + 2)
  ctx.strokeEllipse(in: flip(CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)))
}

func drawFull(_ ctx: CGContext, _ name: String, alpha: Double) {
  ctx.saveGState(); ctx.setAlpha(alpha)
  ctx.draw(image(name), in: CGRect(x: 0, y: 0, width: W, height: H))
  ctx.restoreGState()
}

func drawCaption(_ ctx: CGContext, _ key: String, alpha: Double, rise: Double) {
  guard let file = tl.captions[key] else { return }
  let img = image(file)
  let w = Double(img.width) / 2, h = Double(img.height) / 2   // rendered at 2×
  ctx.saveGState(); ctx.setAlpha(alpha)
  ctx.draw(img, in: flip(CGRect(x: (Double(W) - w) / 2, y: captionTop + rise, width: w, height: h)))
  ctx.restoreGState()
}

// Segment start times.
var starts: [Double] = []; var acc = 0.0
for s in tl.segs { starts.append(acc); acc += s.dur }
let total = acc
let frames = Int((total * Double(tl.fps)).rounded())

let writer = try AVAssetWriter(outputURL: videoURL, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 14_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                                    AVVideoMaxKeyFrameIntervalKey: tl.fps * 2],
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H,
])
writer.add(input)
writer.startWriting(); writer.startSession(atSourceTime: .zero)

var si = 0
for f in 0..<frames {
  let t = Double(f) / Double(tl.fps)
  while si + 1 < tl.segs.count && t >= starts[si + 1] { si += 1 }
  let seg = tl.segs[si], lt = t - starts[si]
  let k = ease(seg.dur > 0 ? lt / seg.dur : 1)

  while !input.isReadyForMoreMediaData { usleep(2000) }
  var pbOut: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pbOut)
  let pb = pbOut!
  CVPixelBufferLockBaseAddress(pb, [])
  let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb), width: W, height: H, bitsPerComponent: 8,
                      bytesPerRow: CVPixelBufferGetBytesPerRow(pb), space: CGColorSpaceCreateDeviceRGB(),
                      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!

  // Pixel buffers are reused, so start each frame from a solid color.
  ctx.setFillColor(CGColor(red: 0.043, green: 0.224, blue: 0.329, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
  drawFull(ctx, tl.bg, alpha: 1)

  // The footage: this segment's screenshot, or (under an end card) the last one shown.
  var fi = si
  while fi > 0 && tl.segs[fi].img == nil { fi -= 1 }
  let fseg = tl.segs[fi]
  let cam = fi == si ? mix(seg.cam0, seg.cam1, k) : fseg.cam1
  let box = footageBox(cam)
  if let img = fseg.img {
    drawShadow(ctx, box: box)
    drawFootage(ctx, img, off: fseg.off, cam: cam, box: box, alpha: 1)
    // A short cross-fade when the screen changes.
    if fi == si && si > 0 && seg.fade != false, let prev = tl.segs[si - 1].img, prev != img, lt < 0.12 {
      drawFootage(ctx, prev, off: tl.segs[si - 1].off, cam: cam, box: box, alpha: 1 - lt / 0.12)
    }
    if fi == si, let u = seg.under, let ua = seg.underA, ua > 0 {
      drawFootage(ctx, u, off: [0, 0], cam: seg.underCam ?? cam, box: footageBox(seg.underCam ?? cam), alpha: ua)
    }
  }

  // Caption: slides up and fades in when it changes.
  let capSeg = tl.segs[fi]
  if let c = capSeg.cap {
    var cs = fi; while cs > 0 && tl.segs[cs - 1].cap == c { cs -= 1 }
    let age = t - starts[cs]
    // Hand over from the caption before: it fades out first, then this one rises in.
    if cs > 0, let old = tl.segs[cs - 1].cap, age < 0.22 {
      drawCaption(ctx, old, alpha: 1 - age / 0.22, rise: -10 * ease(age / 0.22))
    }
    let a = max(0, age - 0.12)
    drawCaption(ctx, c, alpha: min(1, a / 0.3), rise: 24 * (1 - ease(min(1, a / 0.35))))
  }

  if fi == si {
    for c in tl.clicks where t >= c.t && t < c.t + 0.5 {
      drawRipple(ctx, at: toFrame([c.x, c.y], cam: cam, box: box), age: t - c.t)
    }
    if let a = seg.cur0, let b = seg.cur1 {
      let p = toFrame(mix(a, b, k), cam: cam, box: box)
      drawCursor(ctx, at: p, size: max(34, min(64, 22 * box.width / cam[2])))
    }
  }

  if let card = seg.card { drawFull(ctx, card, alpha: ease(min(1, lt / 0.6))) }

  // PREVIEW=1.5,6,12 also saves those moments as PNGs next to the video, for checking.
  if let p = ProcessInfo.processInfo.environment["PREVIEW"],
     p.split(separator: ",").compactMap({ Double($0) }).contains(where: { Int(($0 * Double(tl.fps)).rounded()) == f }),
     let still = ctx.makeImage(),
     let dest = CGImageDestinationCreateWithURL(outURL.deletingPathExtension().appendingPathExtension("\(String(format: "%05.2f", t))s.png") as CFURL, "public.png" as CFString, 1, nil) {
    CGImageDestinationAddImage(dest, still, nil); CGImageDestinationFinalize(dest)
  }

  CVPixelBufferUnlockBaseAddress(pb, [])
  adaptor.append(pb, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: CMTimeScale(tl.fps)))
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status != .completed { print("failed: \(String(describing: writer.error))"); exit(1) }

// Add the sound: copy the H.264 picture and the AAC sound into one MP4 without re-encoding either.
if let a = tl.audio {
  let comp = AVMutableComposition()
  let v = AVURLAsset(url: videoURL), s = AVURLAsset(url: URL(fileURLWithPath: tl.dir).appendingPathComponent(a))
  let range = CMTimeRange(start: .zero, duration: v.duration)
  if let src = v.tracks(withMediaType: .video).first, let dst = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) {
    try dst.insertTimeRange(range, of: src, at: .zero)
  }
  if let src = s.tracks(withMediaType: .audio).first, let dst = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
    try dst.insertTimeRange(CMTimeRange(start: .zero, duration: min(s.duration, v.duration)), of: src, at: .zero)
  }
  guard let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { print("failed: no export session"); exit(1) }
  ex.outputURL = outURL; ex.outputFileType = .mp4
  let muxed = DispatchSemaphore(value: 0)
  ex.exportAsynchronously { muxed.signal() }
  muxed.wait()
  if ex.status != .completed { print("failed adding sound: \(String(describing: ex.error))"); exit(1) }
  try? FileManager.default.removeItem(at: videoURL)
}
print("\(outURL.path)  \(String(format: "%.1f", total))s, \(frames) frames\(tl.audio == nil ? "" : ", with sound")")
