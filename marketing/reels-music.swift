// Put a music track under a finished reel (and keep any app sound it has), as a new MP4.
// Used to make versions to compare; on Instagram you can also add music there instead.
//   swiftc -O marketing/reels-music.swift -o marketing/reels/music-mix
//   marketing/reels/music-mix <reel.mp4> <music.mp3> <out.mp4> [music start (s)] [music volume 0-1]
// The music fades in briefly, fades out over the last 2.5 s, and sits lower when the reel has app sound.
import AVFoundation

let a = CommandLine.arguments
guard a.count >= 4 else { print("usage: music-mix reel.mp4 music.mp3 out.mp4 [start] [volume]"); exit(1) }
let reel = AVURLAsset(url: URL(fileURLWithPath: a[1])), music = AVURLAsset(url: URL(fileURLWithPath: a[2]))
let out = URL(fileURLWithPath: a[3]), start = a.count > 4 ? Double(a[4])! : 0
let sem = DispatchSemaphore(value: 0)

// How loud the reel's own sound is in each `step`-second slice (RMS, 0-1).
func loudness(_ asset: AVAsset, _ track: AVAssetTrack, step: Double, count: Int) throws -> [Float] {
  let sr = 44100.0
  let r = try AVAssetReader(asset: asset)
  let o = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16,
    AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVNumberOfChannelsKey: 1, AVSampleRateKey: sr])
  r.add(o); r.startReading()
  var sum = [Double](repeating: 0, count: count), cnt = [Double](repeating: 0, count: count), i = 0
  while let b = o.copyNextSampleBuffer(), let block = CMSampleBufferGetDataBuffer(b) {
    var len = 0, ptr: UnsafeMutablePointer<CChar>?
    CMBlockBufferGetDataPointer(block, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr)
    ptr!.withMemoryRebound(to: Int16.self, capacity: len / 2) { s in
      for k in 0..<(len / 2) { let slot = min(count - 1, Int(Double(i) / sr / step)); let v = Double(s[k]) / 32768; sum[slot] += v * v; cnt[slot] += 1; i += 1 }
    }
  }
  return zip(sum, cnt).map { $1 > 0 ? Float(($0 / $1).squareRoot()) : 0 }
}

Task {
  do {
    let dur = try await reel.load(.duration)
    let comp = AVMutableComposition()
    let v = try await reel.loadTracks(withMediaType: .video)[0]
    let cv = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try cv.insertTimeRange(CMTimeRange(start: .zero, duration: dur), of: v, at: .zero)
    cv.preferredTransform = try await v.load(.preferredTransform)

    var params: [AVMutableAudioMixInputParameters] = []
    let appSound = try await reel.loadTracks(withMediaType: .audio).first
    if let s = appSound {
      let ca = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
      try ca.insertTimeRange(CMTimeRange(start: .zero, duration: dur), of: s, at: .zero)
      params.append(AVMutableAudioMixInputParameters(track: ca))
    }
    let vol = Float(a.count > 5 ? Double(a[5])! : (appSound == nil ? 0.9 : 0.3))
    let m = try await music.loadTracks(withMediaType: .audio)[0]
    let cm = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try cm.insertTimeRange(CMTimeRange(start: CMTime(seconds: start, preferredTimescale: 600), duration: dur), of: m, at: .zero)
    let p = AVMutableAudioMixInputParameters(track: cm)
    let sec = { (s: Double) in CMTime(seconds: s, preferredTimescale: 600) }
    // The music's level over time: full (0.9) while the app is quiet, `vol` under the app's sound,
    // easing between the two over about half a second; faded in at the start and out at the end.
    let step = 0.25, n = Int(dur.seconds / step)
    var level = [Float](repeating: appSound == nil ? vol : 0.9, count: n + 1)
    if let s = appSound {
      let loud = try loudness(reel, s, step: step, count: n + 1)
      for i in 0...n {   // look a little ahead, so the music dips before the app starts
        let near = loud[max(0, i - 2)...min(n, i + 2)].max() ?? 0
        level[i] = near > 0.01 ? vol : 0.9
      }
    }
    var cur: Float = 0
    for i in 0..<n {
      let t = Double(i) * step
      var target = level[i]
      if t < 0.3 { target *= Float(t / 0.3) }
      if t > dur.seconds - 2.5 { target *= Float(max(0, (dur.seconds - t) / 2.5)) }
      let next = cur + (target - cur) * 0.5
      p.setVolumeRamp(fromStartVolume: cur, toEndVolume: next, timeRange: CMTimeRange(start: sec(t), duration: sec(step)))
      cur = next
    }
    params.append(p)
    let mix = AVMutableAudioMix(); mix.inputParameters = params

    try? FileManager.default.removeItem(at: out)
    // Passthrough can't apply an audio mix, so re-encode at high quality.
    let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality)!
    ex.audioMix = mix
    try await ex.export(to: out, as: .mp4)
    print(out.path, String(format: "%.1fs", dur.seconds))
  } catch { print("error:", error); exit(1) }
  sem.signal()
}
sem.wait()
