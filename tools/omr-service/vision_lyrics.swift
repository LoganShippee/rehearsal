import CoreML
import Foundation
import ImageIO
import Vision

let pattern = try NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*"#)

for file in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: file)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US"]
    do {
        if #available(macOS 14.0, *) {
            for (stage, devices) in try request.supportedComputeStageDevices {
                if let cpu = devices.first(where: { device in
                    if case .cpu = device { return true }
                    return false
                }) {
                    request.setComputeDevice(cpu, for: stage)
                }
            }
        } else {
            request.usesCPUOnly = true
        }
        try VNImageRequestHandler(cgImage: image).perform([request])
    } catch {
        FileHandle.standardError.write(Data("Apple Vision could not read \(url.lastPathComponent): \(error)\n".utf8))
        continue
    }

    func box(_ rect: CGRect) -> [Double] {
        [rect.minX * Double(image.width), (1 - rect.maxY) * Double(image.height),
         rect.width * Double(image.width), rect.height * Double(image.height)]
    }

    var lines: [[String: Any]] = []
    for observation in request.results ?? [] {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let text = candidate.string
        let matches = pattern.matches(in: text, range: NSRange(text.startIndex..., in: text))
        let tokens: [[String: Any]] = matches.compactMap { match in
            guard let range = Range(match.range, in: text),
                  let rect = try? candidate.boundingBox(for: range)?.boundingBox else { return nil }
            return ["text": String(text[range]), "box": box(rect),
                    "hyphen": range.upperBound < text.endIndex && text[range.upperBound] == "-"]
        }
        if !tokens.isEmpty {
            lines.append(["text": text, "tokens": tokens])
        }
    }
    let data = try JSONSerialization.data(withJSONObject: ["width": image.width, "height": image.height, "lines": lines])
    try data.write(to: url.deletingPathExtension().appendingPathExtension("ocr.json"))
}
