// Prints the website's free worksheet PDFs (site/downloads) and their preview pictures (site/img/resources)
// from tools/site-pdfs/page.html, with the Mac's own web engine and the same print settings as the Mac app
// (native/main.swift, case "print"). Each page gets one line in its bottom margin pointing to the free editor.
// Run it through make.sh, which serves the repo and compiles this.
// Usage: make <page url> <pdf folder> <picture folder>
import AppKit
import PDFKit
import WebKit

let args = CommandLine.arguments
if args.count != 4 || URL(string: args[1]) == nil {
  FileHandle.standardError.write("usage: make <page url> <pdf folder> <picture folder>\n".data(using: .utf8)!); exit(2)
}
let pageURL = URL(string: args[1])!
let pdfDir = URL(fileURLWithPath: args[2]), imgDir = URL(fileURLWithPath: args[3])
// Where a click on the footer goes: the website's "edit it in Rehearsal" section.
let editLink = URL(string: "https://rehearsalmusic.com/music-theory-worksheets#edit")!
let thumbWidth: CGFloat = 1100

func fail(_ s: String) -> Never { FileHandle.standardError.write((s + "\n").data(using: .utf8)!); exit(1) }

// One line of small grey text in the bottom margin (the page's content ends half an inch up).
func footer(_ ctx: CGContext, page n: Int, of total: Int, width: CGFloat) {
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
  let grey = NSColor(calibratedWhite: 0.36, alpha: 1)
  let plain: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 8.5), .foregroundColor: grey]
  let bold: [NSAttributedString.Key: Any] = [.font: NSFont.boldSystemFont(ofSize: 8.5), .foregroundColor: grey]
  let left = NSAttributedString(string: "Page \(n) of \(total)", attributes: plain)
  let right = NSMutableAttributedString(string: "Want to change the questions or the wording? Edit this worksheet free at ", attributes: plain)
  right.append(NSAttributedString(string: "rehearsalmusic.com", attributes: bold))
  let y: CGFloat = 18, margin: CGFloat = 36
  left.draw(at: NSPoint(x: margin, y: y))
  let rw = right.size().width, rx = width - margin - rw
  right.draw(at: NSPoint(x: rx, y: y))
  ctx.setURL(editLink as CFURL, for: CGRect(x: rx, y: y - 3, width: rw, height: 14))
  NSGraphicsContext.restoreGraphicsState()
}

// The printed PDF, with the footer on every page and the worksheet's title as the PDF's title. Returns the page count.
func finish(raw: URL, out: URL, title: String) -> Int {
  guard let doc = PDFDocument(url: raw), doc.pageCount > 0 else { fail("No pages printed for \(title)") }
  var box = doc.page(at: 0)!.bounds(for: .mediaBox)
  let info = [kCGPDFContextTitle: title, kCGPDFContextAuthor: "Rehearsal", kCGPDFContextCreator: "Rehearsal (rehearsalmusic.com)"] as CFDictionary
  guard let ctx = CGContext(out as CFURL, mediaBox: &box, info) else { fail("Can't write \(out.path)") }
  for i in 0..<doc.pageCount {
    let page = doc.page(at: i)!
    ctx.beginPDFPage(nil)
    page.draw(with: .mediaBox, to: ctx)
    footer(ctx, page: i + 1, of: doc.pageCount, width: box.width)
    ctx.endPDFPage()
  }
  ctx.closePDF()
  return doc.pageCount
}

// Page 1 as a PNG for the website's card.
func thumbnail(pdf: URL, out: URL) {
  guard let doc = PDFDocument(url: pdf), let page = doc.page(at: 0) else { fail("Can't read \(pdf.path)") }
  defer { withExtendedLifetime(doc) {} }   // a page draws only while its document is still open
  let b = page.bounds(for: .mediaBox), size = NSSize(width: thumbWidth, height: (thumbWidth * b.height / b.width).rounded())
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8,
                             samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  let g = NSGraphicsContext(bitmapImageRep: rep)!
  NSGraphicsContext.current = g
  NSColor.white.setFill(); NSRect(origin: .zero, size: size).fill()
  g.cgContext.scaleBy(x: size.width / b.width, y: size.height / b.height)
  page.draw(with: .mediaBox, to: g.cgContext)
  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { fail("Can't make \(out.path)") }
  try! png.write(to: out)
}

final class Maker: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 1100), styleMask: [.titled], backing: .buffered, defer: false)
  var wv: WKWebView!
  var items: [[String: Any]] = []
  var done: [[String: Any]] = []
  var i = -1
  var measured: [String: Any] = [:]   // the page's own count of question pages and how full the last one is
  let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("rehearsal-site-pdfs-\(getpid())")

  func start() {
    try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .nonPersistent()   // no cache kept between runs, so a changed app file is always the one printed
    cfg.userContentController.add(self, name: "native")
    wv = WKWebView(frame: win.contentView!.bounds, configuration: cfg)
    wv.navigationDelegate = self
    win.contentView!.addSubview(wv)
    wv.load(URLRequest(url: pageURL))
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    wv.evaluateJavaScript("SITE_PDFS.list()") { r, e in
      guard let list = r as? [[String: Any]], !list.isEmpty else { fail("The page didn't list any worksheets: \(String(describing: e))") }
      self.items = list
      self.next()
    }
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail("Page failed: \(error)") }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail("Page failed to load: \(error)") }

  func next() {
    i += 1
    if i >= items.count { wrapUp(); return }
    let k = items[i]["k"] as! String
    guard !(items[i]["file"] as? String ?? "").isEmpty else { fail("No file name for starter \(k) in page.html") }
    wv.evaluateJavaScript("SITE_PDFS.render(\(String(reflecting: k)))") { _, e in if let e { fail("render \(k): \(e)") } }
  }

  func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
    if cmd == "error" { fail("Page error: \(body["message"] ?? "")") }
    if cmd == "print" { measured = body; printNow() }
  }

  // The Mac app's print settings (native/main.swift), saved to a file instead of shown in a print window.
  func printNow() {
    let info = NSPrintInfo.shared.copy() as! NSPrintInfo
    info.paperSize = NSSize(width: 612, height: 792)
    info.horizontalPagination = .fit
    info.verticalPagination = .automatic
    info.topMargin = 36; info.bottomMargin = 36; info.leftMargin = 36; info.rightMargin = 36
    info.jobDisposition = .save
    info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = tmp.appendingPathComponent("raw-\(i).pdf")
    let op = wv.printOperation(with: info)
    op.view?.frame = wv.bounds
    op.showsPrintPanel = false
    op.showsProgressPanel = false
    op.runModal(for: win, delegate: self, didRun: #selector(printed(_:success:contextInfo:)), contextInfo: nil)
  }

  @objc func printed(_ op: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
    let it = items[i], title = it["title"] as! String, file = it["file"] as! String
    if !success { fail("Printing \(title) failed") }
    let pdf = pdfDir.appendingPathComponent(file + ".pdf")
    let pages = finish(raw: tmp.appendingPathComponent("raw-\(i).pdf"), out: pdf, title: title)
    thumbnail(pdf: pdf, out: imgDir.appendingPathComponent(file + ".png"))
    let qpages = measured["qpages"] as? Int ?? 0, fill = measured["fill"] as? Int ?? 0
    var row = it; row["pages"] = pages; row["questionPages"] = qpages; row["lastPageFull"] = fill
    done.append(row)
    print("\(pages) pages (\(qpages) of questions, last \(fill)% full)  \(file).pdf  (\(title))")
    // After this returns: until the print job has fully ended, the page doesn't answer.
    DispatchQueue.main.async { self.wv.evaluateJavaScript("SITE_PDFS.done()") { _, _ in self.next() } }
  }

  // A list for writing the website's cards: key, title, group, blurb, file, questions, pages.
  func wrapUp() {
    try? FileManager.default.removeItem(at: tmp)
    let json = try! JSONSerialization.data(withJSONObject: done, options: [.prettyPrinted, .sortedKeys])
    try! json.write(to: URL(fileURLWithPath: CommandLine.arguments[0] + ".json"))
    print("Made \(done.count) worksheets.")
    exit(0)
  }
}

setvbuf(stdout, nil, _IOLBF, 0)   // show each worksheet as it's made, even through a pipe
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let maker = Maker()
maker.start()
app.run()
