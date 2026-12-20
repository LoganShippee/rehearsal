import CoreML
import Foundation
import ImageIO
import Vision

let pattern = try NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*"#)

private func makeRequest() throws -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US", "es-ES", "fr-FR", "de-DE", "it-IT"]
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
    return request
}

private func staffBands(from staffURL: URL, imageHeight: Int) -> [(y0: Int, y1: Int)]? {
    guard let text = try? String(contentsOf: staffURL, encoding: .utf8) else { return nil }
    let height = Double(imageHeight)
    var staves: [(cy: Double, sh: Double)] = []
    for rawLine in text.split(whereSeparator: \.isNewline) {
        let parts = rawLine.split(whereSeparator: \.isWhitespace)
        guard parts.count >= 5,
              let cyNorm = Double(parts[2]),
              let hNorm = Double(parts[4]),
              cyNorm.isFinite, hNorm.isFinite, hNorm > 0 else { continue }
        staves.append((cy: cyNorm * height, sh: hNorm * height))
    }
    guard !staves.isEmpty else { return nil }
    staves.sort { $0.cy < $1.cy }

    var bands: [(y0: Int, y1: Int)] = []
    let topEnd = min(imageHeight, Int(floor(staves[0].cy - 0.5 * staves[0].sh)))
    if topEnd >= 28 {
        bands.append((y0: 0, y1: topEnd))
    }
    for i in staves.indices {
        let y0 = max(0, Int(floor(staves[i].cy + 0.38 * staves[i].sh)))
        let rawY1 = i + 1 < staves.count
            ? Int(ceil(staves[i + 1].cy - 0.45 * staves[i + 1].sh))
            : Int(ceil(staves[i].cy + 4.2 * staves[i].sh))
        let y1 = min(imageHeight, rawY1)
        if y1 - y0 >= 22 {
            bands.append((y0: y0, y1: y1))
        }
    }
    return bands.isEmpty ? nil : bands
}

private func recognizeLines(in target: CGImage, yOffset: Int, fileName: String) -> [[String: Any]] {
    let request: VNRecognizeTextRequest
    do {
        request = try makeRequest()
        try VNImageRequestHandler(cgImage: target, orientation: .up).perform([request])
    } catch {
        FileHandle.standardError.write(Data("Apple Vision could not read \(fileName): \(error)\n".utf8))
        return []
    }

    let cropWidth = Double(target.width)
    let cropHeight = Double(target.height)
    let offset = Double(yOffset)
    func box(_ rect: CGRect) -> [Double] {
        [rect.minX * cropWidth, offset + (1 - rect.maxY) * cropHeight,
         rect.width * cropWidth, rect.height * cropHeight]
    }

    var lines: [[String: Any]] = []
    for observation in request.results ?? [] {
        guard observation.topLeft.x <= observation.topRight.x else { continue }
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
    return lines
}

for file in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: file)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }

    let staffURL = url.deletingPathExtension().appendingPathExtension("txt")
    var lines: [[String: Any]] = []
    if let bands = staffBands(from: staffURL, imageHeight: image.height) {
        for band in bands {
            let rect = CGRect(x: 0, y: band.y0, width: image.width, height: band.y1 - band.y0)
            guard let crop = image.cropping(to: rect) else { continue }
            lines.append(contentsOf: recognizeLines(in: crop, yOffset: band.y0, fileName: url.lastPathComponent))
        }
    } else {
        lines = recognizeLines(in: image, yOffset: 0, fileName: url.lastPathComponent)
    }

    let data = try JSONSerialization.data(withJSONObject: ["width": image.width, "height": image.height, "lines": lines])
    try data.write(to: url.deletingPathExtension().appendingPathExtension("ocr.json"))
}
