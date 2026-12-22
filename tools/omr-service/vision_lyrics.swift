import CoreGraphics
import CoreML
import Foundation
import ImageIO
import Vision

let pattern = try NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*"#)

// "1." or "2)" in front of a verse. Keep in step with VERSE_NUMBER_RE in ocr_tiers.py.
let versePattern = try NSRegularExpression(pattern: #"(?<![\p{L}\d.,:/])(\d{1,2})(?:\s*[,&]\s*\d{1,2})*[.)](?!\d)"#)
var verseNumbers: [(number: Int, box: [Double])] = []

private struct Token {
    var text: String
    var box: [Double] // [x, y, w, h] in full-page pixels
    var hyphen: Bool
    var confidence: Double
    var edgeMargin: Double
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
        FileHandle.standardError.write(Data("Apple Vision could not read \(fileName): \(error)\n".utf8))
        return []
    }

    var out: [Token] = []
    for observation in request.results ?? [] {
        guard observation.topLeft.x <= observation.topRight.x else { continue }
        guard let candidate = observation.topCandidates(1).first else { continue }
        let text = candidate.string
        let conf = Double(candidate.confidence)
        for match in versePattern.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let range = Range(match.range(at: 1), in: text), let number = Int(text[range]), (1...12).contains(number),
                  let rect = try? candidate.boundingBox(for: range)?.boundingBox else { continue }
            let box = [Double(xOffset) + rect.minX * origW, Double(yOffset) + (1.0 - rect.maxY) * origH,
                       rect.width * origW, rect.height * origH]
            if !verseNumbers.contains(where: { $0.number == number && overlapRatio($0.box, box) > 0.3 }) {
                verseNumbers.append((number, box))
            }
        }
        let matches = pattern.matches(in: text, range: NSRange(text.startIndex..., in: text))
        let rects = matches.map { match in
            Range(match.range, in: text).flatMap { try? candidate.boundingBox(for: $0)?.boundingBox }
        }
        for (i, match) in matches.enumerated() {
            guard let range = Range(match.range, in: text), var rect = rects[i] else { continue }
            // Vision gives every syllable of "con-trol" the whole word's box. Share the box out by
            // letters, or the tile merge below mistakes the syllables for duplicates and drops one.
            var first = i, last = i
            while first > 0, rects[first - 1] == rect { first -= 1 }
            while last + 1 < matches.count, rects[last + 1] == rect { last += 1 }
            if first < last {
                let start = matches[first].range.location
                let perLetter = rect.width / CGFloat(NSMaxRange(matches[last].range) - start)
                rect = CGRect(x: rect.minX + CGFloat(match.range.location - start) * perLetter, y: rect.minY,
                              width: CGFloat(match.range.length) * perLetter, height: rect.height)
            }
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
            if overlapRatio(existing.box, tok.box) >= 0.45 { return true }
            let cyA = existing.box[1] + existing.box[3] * 0.5
            let cyB = tok.box[1] + tok.box[3] * 0.5
            let cxA = existing.box[0] + existing.box[2] * 0.5
            let cxB = tok.box[0] + tok.box[2] * 0.5
            return abs(cyA - cyB) < max(existing.box[3], tok.box[3]) * 0.5 && abs(cxA - cxB) < 8.0
        }) {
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
                let preferCor = !lit.hyphen && cor.confidence >= lit.confidence && cor.text.count >= 3
                var chosen = preferCor ? cor : lit
                chosen.hyphen = lit.hyphen || cor.hyphen
                merged.append(chosen)
            }
        } else {
            merged.append(lit)
        }
    }

    for (i, cor) in corrected.enumerated() where !usedCorrected.contains(i) {
        if cor.confidence >= 0.55 {
            merged.append(cor)
        }
    }
    return merged
}

/// Overlapping tiles often cut right beside the narrow word "I": one tile reads "Iwill" or
/// "I will" and its neighbor only "will", and the merge can keep the shorter reading. Put the
/// "I" back whenever any tile saw it. homr_vision.py splits "Iwill" with its dictionary.
/// Keep in step with _restore_word_i in ocr_tiers.py.
private func restoreWordI(_ merged: [Token], raw: [Token]) -> [Token] {
    var out = merged
    for tok in raw where tok.text.hasPrefix("I") {
        guard let i = out.firstIndex(where: { overlapRatio($0.box, tok.box) >= 0.45 }) else { continue }
        let cur = out[i]
        if tok.text == "I" {
            let center = tok.box[0] + tok.box[2] / 2
            let end = tok.box[0] + tok.box[2]
            guard !cur.text.lowercased().hasPrefix("i"), cur.box[2] > tok.box[2] * 1.6,
                  center < cur.box[0] + cur.box[2] * 0.3 else { continue }
            out[i].box[2] = cur.box[0] + cur.box[2] - end
            out[i].box[0] = end
            out.append(tok)
        } else if cur.text.count >= 2, tok.text.dropFirst() == cur.text {
            out[i] = tok
            out[i].hyphen = tok.hyphen || cur.hyphen
        }
    }
    return out
}

private func groupIntoLines(_ tokens: [Token]) -> [[String: Any]] {
    let sorted = tokens.sorted { a, b in
        let cyA = a.box[1] + a.box[3] * 0.5
        let cyB = b.box[1] + b.box[3] * 0.5
        if abs(cyA - cyB) > max(a.box[3], b.box[3]) * 0.65 {
            return cyA < cyB
        }
        return a.box[0] < b.box[0]
    }
    var groups: [[Token]] = []
    for tok in sorted {
        let cy = tok.box[1] + tok.box[3] * 0.5
        if let idx = groups.lastIndex(where: { group in
            let ref = group[0]
            let refCy = ref.box[1] + ref.box[3] * 0.5
            let tol = max(12.0, max(ref.box[3], tok.box[3]) * 0.7)
            return abs(cy - refCy) <= tol
        }) {
            groups[idx].append(tok)
        } else {
            groups.append([tok])
        }
    }
    return groups.compactMap { group in
        let row = group.sorted { $0.box[0] < $1.box[0] }
        guard !row.isEmpty else { return nil }
        let lineText = row.map { $0.hyphen ? "\($0.text)-" : $0.text }.joined(separator: " ")
        let serializedTokens: [[String: Any]] = row.map { tok in
            ["text": tok.text, "box": tok.box, "hyphen": tok.hyphen]
        }
        return ["text": lineText, "tokens": serializedTokens]
    }
}

let tileCount = 3
let overlapRatioConst = 0.12
let upscaleFactor = 2

for file in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: file)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { continue }

    let staffURL = url.deletingPathExtension().appendingPathExtension("txt")
    var crops: [(rect: CGRect, x: Int, y: Int, up: Int)] = []

    if let bands = staffBands(from: staffURL, imageHeight: image.height) {
        for band in bands {
            let bh = band.y1 - band.y0
            let step = Double(image.width) / Double(tileCount)
            let pad = Int(ceil(step * overlapRatioConst))
            for t in 0..<tileCount {
                let x0 = max(0, Int(floor(Double(t) * step)) - (t > 0 ? pad : 0))
                let x1 = min(image.width, Int(ceil(Double(t + 1) * step)) + (t + 1 < tileCount ? pad : 0))
                if x1 - x0 >= 32 {
                    crops.append((CGRect(x: x0, y: band.y0, width: x1 - x0, height: bh), x0, band.y0, upscaleFactor))
                }
            }
        }
    } else {
        crops.append((CGRect(x: 0, y: 0, width: image.width, height: image.height), 0, 0, 1))
    }

    verseNumbers = []
    var literalTokens: [Token] = []
    var correctedTokens: [Token] = []
    for c in crops {
        guard let cg = image.cropping(to: c.rect) else { continue }
        literalTokens.append(contentsOf: recognizeTokens(
            in: cg, xOffset: c.x, yOffset: c.y,
            upscale: c.up, langCorrect: false, fileName: url.lastPathComponent
        ))
        correctedTokens.append(contentsOf: recognizeTokens(
            in: cg, xOffset: c.x, yOffset: c.y,
            upscale: c.up, langCorrect: true, fileName: url.lastPathComponent
        ))
    }

    let merged = crossCheck(
        literal: deduplicateTokens(literalTokens),
        corrected: deduplicateTokens(correctedTokens)
    )
    let lines = groupIntoLines(restoreWordI(merged, raw: literalTokens + correctedTokens))

    let data = try JSONSerialization.data(withJSONObject: ["width": image.width, "height": image.height, "lines": lines,
        "verseNumbers": verseNumbers.map { ["number": $0.number, "box": $0.box] as [String: Any] }])
    try data.write(to: url.deletingPathExtension().appendingPathExtension("ocr.json"))
}
