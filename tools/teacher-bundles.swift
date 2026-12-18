// Run from the repository root with swift tools/teacher-bundles.swift.
import Foundation
import PDFKit

let folder = URL(fileURLWithPath: "site/downloads", isDirectory: true)
let packs = [
    "beginning-band": ["flute-fingering-chart", "clarinet-fingering-chart", "alto-sax-fingering-chart",
                       "trumpet-fingering-chart", "concert-bb-clarinet-stand-strip", "beginner-rhythm-sight-reading"],
    "choir-starter": ["curwen-hand-signs-poster", "beginner-choir-sight-singing", "choir-finding-do-worksheet",
                      "choir-solfege-worksheet", "choir-score-reading-worksheet"],
    "music-theory": ["treble-clef-notes-worksheet", "bass-clef-notes-worksheet", "note-rest-values-worksheet",
                     "time-signatures-worksheet", "major-key-signatures-worksheet", "theory-review-worksheet"]
]
for (name, sources) in packs {
    let pack = PDFDocument()
    for source in sources {
        guard let pdf = PDFDocument(url: folder.appendingPathComponent(source + ".pdf")), pdf.pageCount > 0 else {
            fatalError("Missing or empty PDF: " + source)
        }
        for i in 0..<pdf.pageCount {
            pack.insert(pdf.page(at: i)!, at: pack.pageCount)
        }
    }
    let url = folder.appendingPathComponent(name + "-pack.pdf")
    guard pack.write(to: url), let saved = PDFDocument(url: url), saved.pageCount == pack.pageCount else {
        fatalError("Could not verify " + name)
    }
    print(name, saved.pageCount, "pages")
}
