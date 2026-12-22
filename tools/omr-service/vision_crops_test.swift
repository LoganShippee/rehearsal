import CoreGraphics
import CoreML
import Foundation
import ImageIO
import Vision

let pattern = try NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*"#)

struct Config {
    var mode: String = "bands"       // full | bands | tiles
    var langCorrect: String = "off"  // off | on | both
    var tiles: Int = 3
    var upscale: Int = 1
    var overlapRatio: Double = 0.12
    var files: [String] = []
}

struct Token {
    var text: String
    var box: [Double] // [x, y, w, h] in full-page px
    var hyphen: Bool
    var confidence: Double
    var edgeMargin: Double // min distance to left/right tile edge (px)
    var disagree: Bool = false
    var altText: String? = nil
}

private func parseArgs() -> Config {
    var cfg = Config()
    var i = 1
    let args = CommandLine.arguments
    while i < args.count {
        switch args[i] {
        case "--mode" where i + 1 < args.count:
            cfg.mode = args[i + 1]; i += 2
        case "--lang-correct" where i + 1 < args.count:
            cfg.langCorrect = args[i + 1]; i += 2
        case "--tiles" where i + 1 < args.count:
            cfg.tiles = max(1, Int(args[i + 1]) ?? 3); i += 2
        case "--upscale" where i + 1 < args.count:
            cfg.upscale = max(1, min(3, Int(args[i + 1]) ?? 1)); i += 2
        default:
            cfg.files.append(args[i]); i += 1
        }
    }
    return cfg
}

private func makeRequest(langCorrect: Bool) throws -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = langCorrect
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

private func upscaleImage(_ image: CGImage, factor: Int) -> CGImage {
    guard factor > 1 else { return image }
    let w = image.width * factor
    let h = image.height * factor
    let cs = image.colorSpace ?? CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil, width: w, height: h,
        bitsPerComponent: 8, bytesPerRow: 0,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return image }
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage() ?? image
}

private func recognizeTokens(
    in crop: CGImage,
    xOffset: Int,
    yOffset: Int,
    upscale: Int,
    langCorrect: Bool,
    fileName: String
) -> [Token] {
    let origW = Double(crop.width)
    let origH = Double(crop.height)
    let target = upscaleImage(crop, factor: upscale)

    let request: VNRecognizeTextRequest
    do {
        request = try makeRequest(langCorrect: langCorrect)
        try VNImageRequestHandler(cgImage: target, orientation: .up).perform([request])
    } catch {
        FileHandle.standardError.write(Data("Apple Vision failed on \(fileName): \(error)\n".utf8))
        return []
    }

    var out: [Token] = []
    for observation in request.results ?? [] {
        guard observation.topLeft.x <= observation.topRight.x else { continue }
        guard let candidate = observation.topCandidates(1).first else { continue }
        let text = candidate.string
        let conf = Double(candidate.confidence)
        let matches = pattern.matches(in: text, range: NSRange(text.startIndex..., in: text))
        for match in matches {
            guard let range = Range(match.range, in: text),
                  let rect = try? candidate.boundingBox(for: range)?.boundingBox else { continue }
            let localX = rect.minX * origW
            let localRight = rect.maxX * origW
            let box: [Double] = [
                Double(xOffset) + localX,
                Double(yOffset) + (1.0 - rect.maxY) * origH,
                rect.width * origW,
                rect.height * origH
            ]
            let margin = min(localX, origW - localRight)
            let hasHyphen = range.upperBound < text.endIndex && text[range.upperBound] == "-"
            out.append(Token(
                text: String(text[range]),
                box: box,
                hyphen: hasHyphen,
                confidence: conf,
                edgeMargin: margin
            ))
        }
    }
    return out
}

private func overlapRatio(_ a: [Double], _ b: [Double]) -> Double {
    let x0 = max(a[0], b[0])
    let y0 = max(a[1], b[1])
    let x1 = min(a[0] + a[2], b[0] + b[2])
    let y1 = min(a[1] + a[3], b[1] + b[3])
    let inter = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    if inter <= 0 { return 0 }
    let areaA = max(1.0, a[2] * a[3])
    let areaB = max(1.0, b[2] * b[3])
    return inter / min(areaA, areaB)
}

private func deduplicateTokens(_ tokens: [Token]) -> [Token] {
    var kept: [Token] = []
    for tok in tokens {
        if let idx = kept.firstIndex(where: { existing in
            let ov = overlapRatio(existing.box, tok.box)
            if ov >= 0.45 { return true }
            let cyA = existing.box[1] + existing.box[3] * 0.5
            let cyB = tok.box[1] + tok.box[3] * 0.5
            let cxA = existing.box[0] + existing.box[2] * 0.5
            let cxB = tok.box[0] + tok.box[2] * 0.5
            return abs(cyA - cyB) < max(existing.box[3], tok.box[3]) * 0.5 && abs(cxA - cxB) < 8.0
        }) {
            // Prefer the token farther from a tile edge (less chance of being clipped),
            // breaking ties by confidence then length.
            let cur = kept[idx]
            let tokBetter = (tok.edgeMargin > cur.edgeMargin + 4.0)
                || (abs(tok.edgeMargin - cur.edgeMargin) <= 4.0 && tok.confidence > cur.confidence + 0.05)
                || (abs(tok.edgeMargin - cur.edgeMargin) <= 4.0 && abs(tok.confidence - cur.confidence) <= 0.05 && tok.text.count > cur.text.count)
            if tokBetter {
                kept[idx] = tok
            }
        } else {
            kept.append(tok)
        }
    }
    return kept
}

private func crossCheck(literal: [Token], corrected: [Token]) -> [Token] {
    var merged: [Token] = []
    var usedCorrected = Set<Int>()

    for lit in literal {
        var bestIdx: Int? = nil
        var bestOv = 0.0
        for (i, cor) in corrected.enumerated() where !usedCorrected.contains(i) {
            let ov = overlapRatio(lit.box, cor.box)
            if ov > bestOv {
                bestOv = ov
                bestIdx = i
            }
        }
        if let idx = bestIdx, bestOv >= 0.4 {
            usedCorrected.insert(idx)
            let cor = corrected[idx]
            if lit.text.lowercased() == cor.text.lowercased() {
                merged.append(lit)
            } else {
                // Keep literal for short hyphenated syllables, prefer corrected when it
                // has higher confidence on full words or fixes non-letter noise.
                let preferCor = !lit.hyphen && cor.confidence >= lit.confidence && cor.text.count >= 3
                var chosen = preferCor ? cor : lit
                chosen.hyphen = lit.hyphen || cor.hyphen
                chosen.disagree = true
                chosen.altText = preferCor ? lit.text : cor.text
                merged.append(chosen)
            }
        } else {
            merged.append(lit)
        }
    }

    // Add any tokens only found by the corrected pass (high confidence).
    for (i, cor) in corrected.enumerated() where !usedCorrected.contains(i) {
        if cor.confidence >= 0.5 {
            var extra = cor
            extra.disagree = true
            extra.altText = ""
            merged.append(extra)
        }
    }
    return merged
}

let cfg = parseArgs()

for file in cfg.files {
    let url = URL(fileURLWithPath: file)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }

    let start = DispatchTime.now()
    let staffURL = url.deletingPathExtension().appendingPathExtension("txt")
    var crops: [(rect: CGRect, x: Int, y: Int)] = []

    if cfg.mode == "full" {
        crops.append((CGRect(x: 0, y: 0, width: image.width, height: image.height), 0, 0))
    } else if let bands = staffBands(from: staffURL, imageHeight: image.height) {
        for band in bands {
            let bh = band.y1 - band.y0
            if cfg.mode == "tiles" && cfg.tiles > 1 {
                let step = Double(image.width) / Double(cfg.tiles)
                let pad = Int(ceil(step * cfg.overlapRatio))
                for t in 0..<cfg.tiles {
                    let x0 = max(0, Int(floor(Double(t) * step)) - (t > 0 ? pad : 0))
                    let x1 = min(image.width, Int(ceil(Double(t + 1) * step)) + (t + 1 < cfg.tiles ? pad : 0))
                    if x1 - x0 >= 32 {
                        crops.append((CGRect(x: x0, y: band.y0, width: x1 - x0, height: bh), x0, band.y0))
                    }
                }
            } else {
                crops.append((CGRect(x: 0, y: band.y0, width: image.width, height: bh), 0, band.y0))
            }
        }
    } else {
        crops.append((CGRect(x: 0, y: 0, width: image.width, height: image.height), 0, 0))
    }

    var literalTokens: [Token] = []
    var correctedTokens: [Token] = []

    for c in crops {
        guard let cg = image.cropping(to: c.rect) else { continue }
        if cfg.langCorrect == "off" || cfg.langCorrect == "both" {
            literalTokens.append(contentsOf: recognizeTokens(
                in: cg, xOffset: c.x, yOffset: c.y,
                upscale: cfg.upscale, langCorrect: false, fileName: url.lastPathComponent
            ))
        }
        if cfg.langCorrect == "on" || cfg.langCorrect == "both" {
            correctedTokens.append(contentsOf: recognizeTokens(
                in: cg, xOffset: c.x, yOffset: c.y,
                upscale: cfg.upscale, langCorrect: true, fileName: url.lastPathComponent
            ))
        }
    }

    let finalTokens: [Token]
    if cfg.langCorrect == "both" {
        finalTokens = crossCheck(
            literal: deduplicateTokens(literalTokens),
            corrected: deduplicateTokens(correctedTokens)
        )
    } else if cfg.langCorrect == "on" {
        finalTokens = deduplicateTokens(correctedTokens)
    } else {
        finalTokens = deduplicateTokens(literalTokens)
    }

    let elapsedMs = Double(DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1_000_000.0
    let serialized: [[String: Any]] = finalTokens.map { tok in
        var d: [String: Any] = [
            "text": tok.text,
            "box": tok.box,
            "hyphen": tok.hyphen,
            "confidence": tok.confidence,
            "disagree": tok.disagree
        ]
        if let alt = tok.altText { d["altText"] = alt }
        return d
    }

    let payload: [String: Any] = [
        "width": image.width,
        "height": image.height,
        "elapsedMs": elapsedMs,
        "cropCount": crops.count,
        "tokens": serialized
    ]
    let outURL = url.deletingPathExtension().appendingPathExtension("test-ocr.json")
    let data = try JSONSerialization.data(withJSONObject: payload)
    try data.write(to: outURL)
}
