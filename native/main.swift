// Rehearsal — native macOS shell.
// Serves the bundled web app from a loopback-only HTTP server (so YouTube / Google embeds
// get a normal http origin) and hosts it in WKWebView windows.

import Cocoa
import WebKit
import Network
import UniformTypeIdentifiers

// MARK: - Local HTTP server

final class LocalServer {
    let token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    var webRoot: URL                     // the app's own web folder, or a downloaded update (see Updater)
    let dataDir: URL
    var filesDir: URL { dataDir.appendingPathComponent("files", isDirectory: true) }
    var dataFile: URL { dataDir.appendingPathComponent("data.json") }
    var backupsDir: URL { dataDir.appendingPathComponent("backups", isDirectory: true) }

    // A dated copy of your data, once per day (plus any you make yourself); the newest 30 are kept.
    private func dailyBackup(force: Bool = false) -> String? {
        let fm = FileManager.default
        guard fm.fileExists(atPath: dataFile.path) else { return nil }
        try? fm.createDirectory(at: backupsDir, withIntermediateDirectories: true)
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = force ? "yyyy-MM-dd-HHmmss" : "yyyy-MM-dd"
        let name = "data-\(f.string(from: Date()))\(force ? "-manual" : "").json"
        let dst = backupsDir.appendingPathComponent(name)
        if !force && fm.fileExists(atPath: dst.path) { return nil }
        try? fm.removeItem(at: dst)
        guard (try? fm.copyItem(at: dataFile, to: dst)) != nil else { return nil }
        let all = ((try? fm.contentsOfDirectory(atPath: backupsDir.path)) ?? []).filter { $0.hasPrefix("data-") && $0.hasSuffix(".json") }.sorted()
        if all.count > 30 { for old in all.prefix(all.count - 30) { try? fm.removeItem(at: backupsDir.appendingPathComponent(old)) } }
        return name
    }
    private func safeBackupName(_ s: String?) -> String? {
        guard let s, s.hasPrefix("data-"), s.hasSuffix(".json"), s.count < 80,
              s.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "." }) else { return nil }
        return s
    }
    private var listener: NWListener?
    private let scanSrvQueue = DispatchQueue(label: "local.rehearsal.dev-scan-server")
    var onSave: ((String) -> Void)?

    init(webRoot: URL, dataDir: URL) {
        self.webRoot = webRoot
        self.dataDir = dataDir
        try? FileManager.default.createDirectory(at: filesDir, withIntermediateDirectories: true)
    }

    func start(preferredPort: UInt16, ready: @escaping (UInt16) -> Void) {
        let params = NWParameters.tcp
        params.requiredInterfaceType = .loopback
        params.allowLocalEndpointReuse = true
        let l: NWListener
        if let p = NWEndpoint.Port(rawValue: preferredPort), let lp = try? NWListener(using: params, on: p) {
            l = lp
        } else {
            l = try! NWListener(using: params)
        }
        listener = l
        l.newConnectionHandler = { [weak self] c in self?.accept(c) }
        l.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                ready(l.port?.rawValue ?? 0)
            case .failed:
                // Port taken: fall back to any free port.
                self?.listener?.cancel()
                self?.start(preferredPort: 0, ready: ready)
            default: break
            }
        }
        l.start(queue: .main)
    }

    private final class Conn {
        let c: NWConnection
        var buf = Data()
        init(_ c: NWConnection) { self.c = c }
    }

    private func accept(_ c: NWConnection) {
        let conn = Conn(c)
        c.start(queue: .main)
        receive(conn)
    }

    private static let maxHeaderBytes = 64 * 1024
    private static let maxBodyBytes = 256 * 1024 * 1024
    private static let isTestApp = Bundle.main.bundleIdentifier == "local.rehearsal.test"
    // ./build.sh --dev-tools adds RehearsalDevTools to this Mac's purple app only; released apps never have the key.
    static let devToolsEnabled = Bundle.main.infoDictionary?["RehearsalDevTools"] as? Bool ?? false
    private static var canUseDevScanServer: Bool { isTestApp || devToolsEnabled }

    private func receive(_ conn: Conn) {
        conn.c.receive(minimumIncompleteLength: 1, maximumLength: 4 << 20) { [weak self] data, _, done, err in
            guard let self else { return }
            if let d = data { conn.buf.append(d) }
            switch Request.parse(conn.buf) {
            case .ok(let req):
                self.route(req, conn.c)
                return
            case .invalid:
                conn.c.cancel()
                return
            case .incomplete:
                if done || err != nil { conn.c.cancel(); return }
                self.receive(conn)
            }
        }
    }

    struct Request {
        var method: String
        var path: String
        var query: [String: String]
        var headers: [String: String]
        var body: Data

        enum ParseResult {
            case incomplete
            case invalid
            case ok(Request)
        }

        static func parse(_ buf: Data) -> ParseResult {
            guard let r = buf.range(of: Data("\r\n\r\n".utf8)) else {
                return buf.count > LocalServer.maxHeaderBytes ? .invalid : .incomplete
            }
            if r.lowerBound - buf.startIndex > LocalServer.maxHeaderBytes { return .invalid }
            guard let head = String(data: buf[buf.startIndex..<r.lowerBound], encoding: .utf8) else { return .invalid }
            var lines = head.components(separatedBy: "\r\n")
            let first = lines.removeFirst().split(separator: " ")
            guard first.count >= 2 else { return .invalid }
            var headers: [String: String] = [:]
            for l in lines {
                if let i = l.firstIndex(of: ":") {
                    headers[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
                }
            }
            let len: Int
            if let cl = headers["content-length"] {
                guard let parsed = Int(cl), parsed >= 0, parsed <= LocalServer.maxBodyBytes else { return .invalid }
                len = parsed
            } else {
                len = 0
            }
            let bodyStart = r.upperBound
            if buf.count > LocalServer.maxHeaderBytes + LocalServer.maxBodyBytes { return .invalid }
            guard buf.count - (bodyStart - buf.startIndex) >= len else { return .incomplete }
            let body = buf.subdata(in: bodyStart..<(bodyStart + len))
            let target = String(first[1])
            var comps = URLComponents(string: "http://x" + target)
            var q: [String: String] = [:]
            for item in comps?.queryItems ?? [] { q[item.name] = item.value ?? "" }
            comps?.query = nil
            let path = comps?.percentEncodedPath.removingPercentEncoding ?? "/"
            return .ok(Request(method: String(first[0]), path: path, query: q, headers: headers, body: body))
        }
    }

    private func send(_ c: NWConnection, _ status: Int, _ type: String, _ body: Data) {
        let text = [200: "OK", 204: "No Content", 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 500: "Internal Server Error"][status] ?? "OK"
        var head = "HTTP/1.1 \(status) \(text)\r\n"
        head += "Content-Type: \(type)\r\nContent-Length: \(body.count)\r\n"
        head += "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
        var out = Data(head.utf8)
        out.append(body)
        c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }

    private func sendJSON(_ c: NWConnection, _ status: Int, _ obj: [String: Any]) {
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        send(c, status, "application/json", data)
    }

    private func scanPrototypePlistURL() -> URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/local.rehearsal.scan-prototype.plist")
    }

    private func scanPrototypePort(plist: URL) -> Int {
        guard let data = try? Data(contentsOf: plist),
              let dict = (try? PropertyListSerialization.propertyList(from: data, options: [], format: nil)) as? [String: Any],
              let env = dict["EnvironmentVariables"] as? [String: Any] else {
            return 8789
        }
        let raw = env["OMR_PORT"]
        let parsed = (raw as? Int) ?? (raw as? String).flatMap { Int($0.trimmingCharacters(in: .whitespaces)) }
        if let port = parsed, (1...65535).contains(port) { return port }
        return 8789
    }

    private func probeScanServer(port: Int) -> [String: Any] {
        let baseURL = "http://127.0.0.1:\(port)"
        let lock = NSLock()
        var out: [String: Any] = [
            "online": false,
            "url": baseURL,
            "engine": "",
            "engineAvailable": false,
            "activeJobs": 0
        ]
        guard let url = URL(string: baseURL + "/health") else { return out }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 1.5)
        req.httpMethod = "GET"
        let sem = DispatchSemaphore(value: 0)
        let task = URLSession.shared.dataTask(with: req) { data, resp, err in
            defer { sem.signal() }
            guard err == nil,
                  let http = resp as? HTTPURLResponse,
                  http.statusCode == 200 else { return }
            var online = true
            var engine: String?
            var engineAvailable: Bool?
            var activeJobs: Int?
            if let data,
               let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                if let ok = json["ok"] as? Bool, !ok {
                    online = false
                }
                if let e = json["engine"] as? String {
                    engine = e
                }
                if let avail = json["engineAvailable"] as? Bool {
                    engineAvailable = avail
                }
                if let active = json["activeJobs"] as? Int {
                    activeJobs = active
                } else if let active = json["activeJobs"] as? NSNumber {
                    activeJobs = active.intValue
                }
            }
            lock.lock()
            defer { lock.unlock() }
            out["online"] = online
            if let engine { out["engine"] = engine }
            if let engineAvailable { out["engineAvailable"] = engineAvailable }
            if let activeJobs { out["activeJobs"] = activeJobs }
        }
        task.resume()
        if sem.wait(timeout: .now() + 2.0) == .timedOut {
            task.cancel()
        }
        lock.lock()
        defer { lock.unlock() }
        return out
    }

    private func runLaunchctl(_ args: [String]) -> (Int32, String) {
        let pr = Process()
        pr.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        pr.arguments = args
        pr.standardOutput = FileHandle.nullDevice
        let errPipe = Pipe()
        pr.standardError = errPipe

        let exitSem = DispatchSemaphore(value: 0)
        pr.terminationHandler = { _ in exitSem.signal() }

        let errLock = NSLock()
        var errData = Data()
        let readGroup = DispatchGroup()
        readGroup.enter()
        DispatchQueue.global(qos: .utility).async {
            let d = errPipe.fileHandleForReading.readDataToEndOfFile()
            errLock.lock()
            errData = d
            errLock.unlock()
            readGroup.leave()
        }

        do {
            try pr.run()
        } catch {
            try? errPipe.fileHandleForWriting.close()
            _ = readGroup.wait(timeout: .now() + 1.0)
            return (127, error.localizedDescription)
        }
        try? errPipe.fileHandleForWriting.close()

        if exitSem.wait(timeout: .now() + 8.0) == .timedOut {
            pr.terminate()
            if exitSem.wait(timeout: .now() + 1.0) == .timedOut {
                if pr.isRunning {
                    kill(pr.processIdentifier, SIGKILL)
                }
                _ = exitSem.wait(timeout: .now() + 1.0)
            }
        }
        _ = readGroup.wait(timeout: .now() + 1.0)
        errLock.lock()
        let rawErr = String(data: errData, encoding: .utf8) ?? ""
        errLock.unlock()
        if pr.isRunning {
            return (124, "Timed out waiting for launchctl.")
        }
        return (pr.terminationStatus, rawErr.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private func mime(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "wasm": return "application/wasm"
        case "onnx": return "application/octet-stream"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        default: return UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        }
    }

    /// The videos on a YouTube results page: the page embeds them as JSON in `var ytInitialData = {…};`.
    static func ytResults(_ page: Data) -> [[String: String]] {
        guard let html = String(data: page, encoding: .utf8),
              let start = html.range(of: "var ytInitialData = ") ?? html.range(of: "ytInitialData = ") else { return [] }
        let rest = html[start.upperBound...]
        guard let end = rest.range(of: ";</script>") else { return [] }
        guard let root = try? JSONSerialization.jsonObject(with: Data(rest[..<end.lowerBound].utf8)) else { return [] }
        var out: [[String: String]] = [], seen = Set<String>()
        func text(_ o: Any?) -> String {
            guard let d = o as? [String: Any] else { return "" }
            if let s = d["simpleText"] as? String { return s }
            return ((d["runs"] as? [[String: Any]]) ?? []).compactMap { $0["text"] as? String }.joined()
        }
        func walk(_ o: Any) {
            if out.count >= 24 { return }
            if let d = o as? [String: Any] {
                if let v = d["videoRenderer"] as? [String: Any], let id = v["videoId"] as? String, !seen.contains(id) {
                    seen.insert(id)
                    out.append(["id": id, "title": text(v["title"]), "len": text(v["lengthText"]), "ch": text(v["ownerText"])])
                    return
                }
                for (_, x) in d { walk(x) }
            } else if let a = o as? [Any] { for x in a { walk(x) } }
        }
        walk(root)
        return out
    }

    private func safeId(_ s: String?) -> String? {
        guard let s, !s.isEmpty, s.count < 64, s.allSatisfy({ $0.isLetter || $0.isNumber }) else { return nil }
        return s
    }

    private func safeFileMime(_ raw: String?) -> String {
        let base = (raw ?? "").replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: "")
            .split(separator: ";", maxSplits: 1).first.map { String($0).trimmingCharacters(in: .whitespaces).lowercased() } ?? ""
        guard !base.isEmpty, base.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "/" || $0 == "." || $0 == "+" || $0 == "-") }) else {
            return "application/octet-stream"
        }
        let allowed: Set<String> = [
            "application/pdf", "application/xml", "text/xml",
            "application/vnd.recordare.musicxml", "application/vnd.recordare.musicxml+xml",
            "application/zip", "application/octet-stream", "text/plain",
            "image/png", "image/jpeg", "image/gif", "image/webp"
        ]
        if allowed.contains(base) || base.hasPrefix("image/") || base.hasPrefix("audio/") || base.hasPrefix("video/") { return base }
        return "application/octet-stream"
    }

    private func route(_ req: Request, _ c: NWConnection) {
        let p = req.path
        if p.hasPrefix("/api/") || p.hasPrefix("/files/") {
            let tok = req.headers["x-token"] ?? req.query["t"] ?? ""
            guard tok == token else { return send(c, 403, "text/plain", Data("forbidden".utf8)) }
        }
        switch (req.method, p) {
        case ("GET", "/api/data"):
            let d = (try? Data(contentsOf: dataFile)) ?? Data()
            return send(c, 200, "application/json", d)
        case ("POST", "/api/data"):
            guard (try? JSONSerialization.jsonObject(with: req.body)) != nil else {
                return send(c, 400, "text/plain", Data("bad json".utf8))
            }
            // keep one rolling backup
            let bak = dataDir.appendingPathComponent("data.backup.json")
            if FileManager.default.fileExists(atPath: dataFile.path) {
                try? FileManager.default.removeItem(at: bak)
                try? FileManager.default.copyItem(at: dataFile, to: bak)
            }
            _ = dailyBackup()                                  // first save of the day keeps yesterday's state
            do {
                try req.body.write(to: dataFile, options: .atomic)
            } catch {
                return send(c, 500, "text/plain", Data("save failed".utf8))
            }
            onSave?(req.headers["x-client"] ?? "")
            return send(c, 204, "text/plain", Data())
        case ("GET", "/api/backups"):
            let fm = FileManager.default
            let names = ((try? fm.contentsOfDirectory(atPath: backupsDir.path)) ?? []).filter { $0.hasPrefix("data-") && $0.hasSuffix(".json") }.sorted().reversed()
            let list: [[String: Any]] = names.map { n in
                let a = (try? fm.attributesOfItem(atPath: backupsDir.appendingPathComponent(n).path)) ?? [:]
                return ["name": n, "size": (a[.size] as? NSNumber)?.intValue ?? 0, "modified": ((a[.modificationDate] as? Date) ?? Date()).timeIntervalSince1970]
            }
            let d = (try? JSONSerialization.data(withJSONObject: list)) ?? Data("[]".utf8)
            return send(c, 200, "application/json", d)
        case ("POST", "/api/backup-now"):
            let n = dailyBackup(force: true) ?? ""
            return send(c, 200, "text/plain", Data(n.utf8))
        case ("POST", "/api/restore"):
            guard let n = safeBackupName(req.query["name"]) else { return send(c, 400, "text/plain", Data()) }
            let src = backupsDir.appendingPathComponent(n)
            guard let d = try? Data(contentsOf: src), (try? JSONSerialization.jsonObject(with: d)) != nil else { return send(c, 404, "text/plain", Data()) }
            _ = dailyBackup(force: true)                          // keep what you had just before restoring
            do {
                try d.write(to: dataFile, options: .atomic)
            } catch {
                return send(c, 500, "text/plain", Data("restore failed".utf8))
            }
            onSave?("restore")                                   // other Rehearsal windows reload it too
            return send(c, 204, "text/plain", Data())
        case ("POST", "/api/file"):
            guard let id = safeId(req.query["id"]) else { return send(c, 400, "text/plain", Data()) }
            do {
                try req.body.write(to: filesDir.appendingPathComponent(id), options: .atomic)
            } catch {
                return send(c, 500, "text/plain", Data("save failed".utf8))
            }
            return send(c, 204, "text/plain", Data())
        case ("GET", "/api/convert"):
            // MuseScore file -> MusicXML, using the MuseScore installed on this Mac (runs once per file)
            guard let id = safeId(req.query["id"]) else { return send(c, 400, "text/plain", Data()) }
            let ext = (req.query["ext"] ?? "mscz").lowercased() == "mscx" ? "mscx" : "mscz"
            let src = filesDir.appendingPathComponent(id)
            DispatchQueue.global(qos: .userInitiated).async {
                let apps = ["/Applications/MuseScore 4.app", "/Applications/MuseScore Studio 4.app", "/Applications/MuseScore 5.app", "/Applications/MuseScore Studio.app"]
                guard let app = apps.first(where: { FileManager.default.fileExists(atPath: $0 + "/Contents/MacOS/mscore") }) else {
                    return self.send(c, 404, "text/plain", Data("MuseScore not found".utf8))
                }
                let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("rehearsal-conv-" + UUID().uuidString)
                try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
                defer { try? FileManager.default.removeItem(at: tmp) }
                let inF = tmp.appendingPathComponent("score." + ext), outF = tmp.appendingPathComponent("score.musicxml")
                guard (try? FileManager.default.copyItem(at: src, to: inF)) != nil else { return self.send(c, 404, "text/plain", Data()) }
                let pr = Process()
                pr.executableURL = URL(fileURLWithPath: app + "/Contents/MacOS/mscore")
                pr.arguments = ["-o", outF.path, inF.path]
                pr.standardOutput = FileHandle.nullDevice; pr.standardError = FileHandle.nullDevice
                do { try pr.run() } catch { return self.send(c, 400, "text/plain", Data("could not run MuseScore".utf8)) }
                let deadline = Date().addingTimeInterval(180)
                while pr.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.2) }
                if pr.isRunning { pr.terminate() }
                guard let d = try? Data(contentsOf: outF) else { return self.send(c, 400, "text/plain", Data("conversion failed".utf8)) }
                self.send(c, 200, "application/xml", d)
            }
            return
        case ("GET", "/api/ytsearch"):
            // YouTube search for the YouTube window: reads the public results page (no account, no API key)
            // and returns the videos on it as [{id, title, len, ch}].
            let q = (req.query["q"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !q.isEmpty, q.count < 200, var comps = URLComponents(string: "https://www.youtube.com/results") else { return send(c, 400, "text/plain", Data()) }
            comps.queryItems = [URLQueryItem(name: "search_query", value: q)]
            guard let url = comps.url else { return send(c, 400, "text/plain", Data()) }
            var r = URLRequest(url: url, timeoutInterval: 15)
            r.setValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", forHTTPHeaderField: "User-Agent")
            r.setValue("en-US,en;q=0.9", forHTTPHeaderField: "Accept-Language")
            r.setValue("CONSENT=YES+1", forHTTPHeaderField: "Cookie")
            URLSession.shared.dataTask(with: r) { data, _, _ in
                let list = Self.ytResults(data ?? Data())
                let d = (try? JSONSerialization.data(withJSONObject: list)) ?? Data("[]".utf8)
                self.send(c, 200, "application/json", d)
            }.resume()
            return
        case ("POST", "/api/purge-grlogs"):
            // grading troubleshooting recordings: keep only the newest `keep` takes (0 = none)
            let keep = max(0, Int(req.query["keep"] ?? "0") ?? 0)
            let fm = FileManager.default
            let names = ((try? fm.contentsOfDirectory(atPath: filesDir.path)) ?? []).filter { $0.hasPrefix("grlog") }
            let takes = Set(names.map { String($0.dropLast()) }).sorted(by: >)        // grlog<date> (each has …w and …j)
            for t in takes.dropFirst(keep) { for sfx in ["w", "j"] { try? fm.removeItem(at: filesDir.appendingPathComponent(t + sfx)) } }
            return send(c, 204, "text/plain", Data())
        case ("GET", "/api/dev/scan-server"):
            guard Self.canUseDevScanServer else { return send(c, 404, "text/plain", Data("not found".utf8)) }
            DispatchQueue.global(qos: .userInitiated).async {
                let plist = self.scanPrototypePlistURL()
                guard FileManager.default.fileExists(atPath: plist.path) else {
                    return self.sendJSON(c, 200, [
                        "ok": true,
                        "available": false,
                        "online": false,
                        "url": "http://127.0.0.1:8789",
                        "engine": "",
                        "engineAvailable": false,
                        "activeJobs": 0,
                        "error": "Scan prototype service is not installed in ~/Library/LaunchAgents."
                    ])
                }
                let port = self.scanPrototypePort(plist: plist)
                var payload = self.probeScanServer(port: port)
                payload["ok"] = true
                payload["available"] = true
                payload["error"] = ""
                self.sendJSON(c, 200, payload)
            }
            return
        case ("POST", "/api/dev/scan-server"):
            guard Self.canUseDevScanServer else { return send(c, 404, "text/plain", Data("not found".utf8)) }
            let action = (req.query["action"] ?? "start").lowercased()
            guard ["start", "restart", "stop"].contains(action) else {
                return send(c, 400, "text/plain", Data("invalid action".utf8))
            }
            self.scanSrvQueue.async {
                let plist = self.scanPrototypePlistURL()
                guard FileManager.default.fileExists(atPath: plist.path) else {
                    return self.sendJSON(c, 200, [
                        "ok": false,
                        "available": false,
                        "online": false,
                        "url": "http://127.0.0.1:8789",
                        "engine": "",
                        "engineAvailable": false,
                        "activeJobs": 0,
                        "error": "Scan prototype service is not installed in ~/Library/LaunchAgents."
                    ])
                }
                let port = self.scanPrototypePort(plist: plist)
                let domain = "gui/\(getuid())"
                let service = "\(domain)/local.rehearsal.scan-prototype"
                var lastErr = ""

                if action == "stop" {
                    let r1 = self.runLaunchctl(["bootout", service])
                    if r1.0 != 0 {
                        let r2 = self.runLaunchctl(["bootout", domain, plist.path])
                        lastErr = r2.1.isEmpty ? r1.1 : r2.1
                    }
                    for _ in 0..<12 {
                        if (self.probeScanServer(port: port)["online"] as? Bool) != true { break }
                        Thread.sleep(forTimeInterval: 0.25)
                    }
                } else if action == "restart" {
                    let r1 = self.runLaunchctl(["kickstart", "-k", service])
                    if r1.0 != 0 {
                        let b = self.runLaunchctl(["bootstrap", domain, plist.path])
                        let k = self.runLaunchctl(["kickstart", "-k", service])
                        lastErr = k.1.isEmpty ? (b.1.isEmpty ? r1.1 : b.1) : k.1
                    }
                    for _ in 0..<24 {
                        if (self.probeScanServer(port: port)["online"] as? Bool) == true { break }
                        Thread.sleep(forTimeInterval: 0.25)
                    }
                } else {
                    if (self.probeScanServer(port: port)["online"] as? Bool) != true {
                        let b = self.runLaunchctl(["bootstrap", domain, plist.path])
                        let k = self.runLaunchctl(["kickstart", service])
                        lastErr = k.1.isEmpty ? b.1 : k.1
                        for _ in 0..<24 {
                            if (self.probeScanServer(port: port)["online"] as? Bool) == true { break }
                            Thread.sleep(forTimeInterval: 0.25)
                        }
                    }
                }

                var status = self.probeScanServer(port: port)
                let online = (status["online"] as? Bool) ?? false
                let ok = action == "stop" ? !online : online
                if !ok && lastErr.isEmpty {
                    lastErr = action == "stop" ? "Could not stop the scan server." : "Scan server did not come online in time."
                }
                status["ok"] = ok
                status["available"] = true
                status["error"] = ok ? "" : lastErr
                self.sendJSON(c, 200, status)
            }
            return
        case ("DELETE", "/api/file"):
            guard let id = safeId(req.query["id"]) else { return send(c, 400, "text/plain", Data()) }
            try? FileManager.default.removeItem(at: filesDir.appendingPathComponent(id))
            return send(c, 204, "text/plain", Data())
        default: break
        }
        if req.method == "GET", p.hasPrefix("/files/") {
            guard let id = safeId(String(p.dropFirst("/files/".count))),
                  let d = try? Data(contentsOf: filesDir.appendingPathComponent(id)) else {
                return send(c, 404, "text/plain", Data())
            }
            return send(c, 200, safeFileMime(req.query["m"]), d)
        }
        guard req.method == "GET" else { return send(c, 405, "text/plain", Data()) }
        var rel = p == "/" ? "index.html" : String(p.dropFirst())
        if rel.isEmpty { rel = "index.html" }
        let url = webRoot.appendingPathComponent(rel).standardizedFileURL
        guard url.path.hasPrefix(webRoot.standardizedFileURL.path + "/"),
              let d = try? Data(contentsOf: url) else {
            return send(c, 404, "text/plain", Data("not found".utf8))
        }
        send(c, 200, mime(for: url.pathExtension), d)
    }
}

// MARK: - Script message proxy (avoids retain cycle)

final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(u, didReceive: m)
    }
}

// MARK: - App

@main
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    var server: LocalServer!
    var port: UInt16 = 0
    var windows: [NSWindow] = []
    var webViews: [WKWebView] = []
    var webWindows: [ObjectIdentifier: WebWindows] = [:]
    lazy var drive = DriveBrowser()
    private var displayActivity: NSObjectProtocol?
    private var screenRefreshWork: DispatchWorkItem?
    private var screenRetryWork: DispatchWorkItem?
    private var screenSig = ""
    private var screenChanged = false

    /// The displays as drawing sees them: which ones, where, how sharp, and the notch.
    /// (Not the menu bar or Dock showing and hiding.)
    private func currentScreenSig() -> String {
        NSScreen.screens.map { s in
            let id = (s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.intValue ?? 0
            var top: CGFloat = 0
            if #available(macOS 12.0, *) { top = s.safeAreaInsets.top }
            return "\(id) \(s.frame) \(s.backingScaleFactor) \(top)"
        }.joined(separator: "|")
    }
    /// True if the displays changed since last time (and remembers that for the settle-down refresh).
    private func noteScreenChange() -> Bool {
        let sig = currentScreenSig()
        guard sig != screenSig else { return false }
        screenSig = sig; screenChanged = true
        return true
    }

    static func main() {
        let app = NSApplication.shared
        let d = AppDelegate()
        app.delegate = d
        app.setActivationPolicy(.regular)
        app.run()
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        relaxThirdPartyCookies()
        watchPresentationOptions()
        // Keep the display awake (like a fullscreen presentation) and timers running smoothly on HDMI screens.
        displayActivity = ProcessInfo.processInfo.beginActivity(
            options: [.userInitiatedAllowingIdleSystemSleep, .idleDisplaySleepDisabled, .latencyCritical],
            reason: "Live classroom display, clock, and timers"
        )
        // macOS also sends this dozens of times a second while a teacher types (nothing about the
        // displays changes), and every refresh re-lays-out the whole page, which froze typing.
        // So refresh only when the displays themselves changed, then once more when they settle.
        screenSig = currentScreenSig()
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            if self.noteScreenChange() { self.refreshAllWindowsForDisplayChange() }
            self.screenRefreshWork?.cancel()
            self.screenRetryWork?.cancel()
            let work = DispatchWorkItem { [weak self] in
                guard let self else { return }
                _ = self.noteScreenChange()
                guard self.screenChanged else { return }
                self.screenChanged = false
                self.refreshAllWindowsForDisplayChange()
                // Some docks and projectors finish mode negotiation well after macOS reports
                // the screen change. Repaint once more after WebKit has a settled backing store.
                let retry = DispatchWorkItem { [weak self] in
                    guard let self else { return }
                    self.screenRetryWork = nil
                    self.refreshAllWindowsForDisplayChange()
                }
                self.screenRetryWork = retry
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: retry)
            }
            self.screenRefreshWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
        }
        let web = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        let up = Updater.shared
        server = LocalServer(webRoot: up.activeWebRoot(bundled: web), dataDir: up.supportDir)
        server.onSave = { [weak self] client in self?.broadcast(client) }
        up.onState = { [weak self] st in self?.sendUpdateState(st) }
        // look for updates a few seconds after opening, then every 4 hours
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { up.check(manual: false) }
        Timer.scheduledTimer(withTimeInterval: 4 * 3600, repeats: true) { _ in up.check(manual: false) }
        server.start(preferredPort: Self.preferredPort) { [weak self] p in
            guard let self, self.port == 0 else { return }
            self.port = p
            if ProcessInfo.processInfo.environment["REHEARSAL_PRINT_URL"] != nil {
                print("http://localhost:\(p)/index.html?t=\(self.server.token)")
                fflush(stdout)
            }
            self.openWindow(view: "", title: "Rehearsal")
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }

    func sendUpdateState(_ st: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: st), let json = String(data: d, encoding: .utf8) else { return }
        for w in webViews { w.evaluateJavaScript("window.__updateState && window.__updateState(\(json))") }
    }
    /// switch to the downloaded web files now (reloads every window)
    func applyWebUpdate() {
        let web = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        server.webRoot = Updater.shared.activeWebRoot(bundled: web)
        for w in webViews { w.reload() }
    }
    @objc func checkForUpdates(_ s: Any?) { Updater.shared.check(manual: true) }

    func broadcast(_ client: String) {
        let safe = client.filter { $0.isLetter || $0.isNumber }
        for w in webViews {
            w.evaluateJavaScript("window.__externalUpdate && window.__externalUpdate('\(safe)')")
        }
    }

    // A test build (./build.sh --test) sets these in Info.plist; the real app has neither key.
    // Its own port keeps it from taking 47821, which would move the real app to another address
    // (and so lose that address's saved browser settings and homework sign-in).
    static let preferredPort: UInt16 = UInt16((Bundle.main.infoDictionary?["RehearsalPort"] as? String) ?? "") ?? 47821
    // Points Online Homework at another server (staging) before any page script runs.
    static let homeworkServerScript: String? = {
        let info = Bundle.main.infoDictionary ?? [:]
        guard let api = info["RehearsalApiBase"] as? String, api.hasPrefix("https://"),
              let site = info["RehearsalSiteBase"] as? String, site.hasPrefix("https://") else { return nil }
        let base = site.hasSuffix("/") ? site : site + "/"
        // Only the Test app sets these keys, so it also signs in to the fake staging teacher by itself.
        let vals: [String: Any] = ["HW_API_BASE": api, "HW_STUDENT_PORTAL_URL": base + "hw.html", "HW_OAUTH_PAGE_URL": base + "hw-oauth.html", "HW_AUTO_SIGNIN": true]
        guard let d = try? JSONSerialization.data(withJSONObject: vals), let json = String(data: d, encoding: .utf8) else { return nil }
        return "Object.assign(window, \(json));"
    }()
    // ./build.sh --dev-tools only (this Mac's purple app): lets web/dev-menu.js show its Scan & Fix server controls there.
    static let devToolsScript: String? = LocalServer.devToolsEnabled ? "window.REHEARSAL_DEV_TOOLS = true;" : nil

    @discardableResult
    func openWindow(view: String, title: String) -> NSWindow {
        let cfg = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.add(WeakHandler(self), name: "native")
        if let js = Self.homeworkServerScript {
            ucc.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if let js = Self.devToolsScript {
            ucc.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        cfg.userContentController = ucc
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.isElementFullscreenEnabled = true
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        let wv = HoleWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 800), configuration: cfg)
        wv.customUserAgent = safariUA
        wv.setTransparent(false)
        wv.autoresizingMask = [.width, .height]
        let container = FlippedView(frame: wv.frame)
        container.addSubview(wv)
        webWindows[ObjectIdentifier(wv)] = WebWindows(owner: wv)
        wv.uiDelegate = self
        wv.navigationDelegate = self
        if #available(macOS 13.3, *) { wv.isInspectable = true }
        let win = RehearsalWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                           backing: .buffered, defer: false)
        win.title = title
        win.titlebarAppearsTransparent = true
        win.titleVisibility = .hidden
        win.contentView = container
        win.backgroundColor = NSColor(red: 0.04, green: 0.22, blue: 0.33, alpha: 1)
        win.minSize = NSSize(width: 720, height: 480)
        win.collectionBehavior = [.fullScreenNone]   // full screen = cover this desktop (see RehearsalWindow)
        win.delegate = self
        win.isReleasedWhenClosed = false
        if windows.isEmpty {
            win.setFrameAutosaveName("RehearsalMain")
            if !win.setFrameUsingName("RehearsalMain") { win.center() }
        } else {
            win.setFrameAutosaveName("RehearsalPresent")
            if !win.setFrameUsingName("RehearsalPresent") { win.cascadeTopLeft(from: windows.last!.frame.origin) }
        }
        windows.append(win)
        webViews.append(wv)
        var s = "http://localhost:\(port)/index.html?t=\(server.token)"
        if !view.isEmpty { s += "&view=\(view)" }
        wv.load(URLRequest(url: URL(string: s)!))
        win.makeKeyAndOrderFront(nil)
        return win
    }

    func windowWillClose(_ n: Notification) {
        guard let w = n.object as? NSWindow, let i = windows.firstIndex(of: w) else { return }
        windows.remove(at: i)
        let wv = webViews.remove(at: i)
        webWindows.removeValue(forKey: ObjectIdentifier(wv))?.removeAll()
        wv.configuration.userContentController.removeScriptMessageHandler(forName: "native")
    }

    func refreshAllWindowsForDisplayChange() {
        for win in windows { refreshWindowForDisplayChange(win, forceLayoutKick: true) }
    }

    func refreshWindowForDisplayChange(_ win: NSWindow, forceLayoutKick: Bool = true) {
        (win as? RehearsalWindow)?.refreshForDisplayChange(forceLayoutKick: forceLayoutKick)
        if let wv = win.contentView?.subviews.first(where: { $0 is HoleWebView }) as? HoleWebView {
            webWindows[ObjectIdentifier(wv)]?.refreshForDisplayChange()
        }
    }

    func windowDidChangeScreen(_ notification: Notification) {
        guard let win = notification.object as? NSWindow else { return }
        refreshWindowForDisplayChange(win, forceLayoutKick: true)
    }

    func windowDidChangeBackingProperties(_ notification: Notification) {
        guard let win = notification.object as? NSWindow else { return }
        refreshWindowForDisplayChange(win, forceLayoutKick: true)
    }

    func windowDidChangeOcclusionState(_ notification: Notification) {
        guard let win = notification.object as? NSWindow, win.occlusionState.contains(.visible) else { return }
        refreshWindowForDisplayChange(win, forceLayoutKick: false)
    }

    // MARK: JS bridge
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let wv = m.webView
        switch cmd {
        case "print":
            guard let wv, let win = wv.window else { return }
            let info = NSPrintInfo.shared.copy() as! NSPrintInfo
            info.horizontalPagination = .fit
            info.verticalPagination = .automatic
            info.topMargin = 36; info.bottomMargin = 36; info.leftMargin = 36; info.rightMargin = 36
            let op = wv.printOperation(with: info)
            op.view?.frame = wv.bounds
            op.showsPrintPanel = true
            op.runModal(for: win, delegate: nil, didRun: nil, contextInfo: nil)
        case "openExternal":
            if let s = body["url"] as? String, let url = URL(string: s), ["http", "https", "mailto"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
        case "openDrive":
            drive.open(url: body["url"] as? String, requester: wv) 
        case "webSync":
            if let wv { webWindows[ObjectIdentifier(wv)]?.sync(body) }
        case "webCmd":
            if let wv { webWindows[ObjectIdentifier(wv)]?.command(body) }
        case "listAppWindows":
            let list = AppCapture.listRunningApps()
            let payload: [String: Any] = ["screen": AppCapture.hasScreenAccess, "input": AppCapture.hasInputAccess, "windows": list]
            if let d = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: d, encoding: .utf8) {
                wv?.evaluateJavaScript("window.__appWindows && window.__appWindows(\(json))")
            }
        case "companionStart":
            let bid = body["bundleId"] as? String
            let pid = (body["pid"] as? NSNumber)?.int32Value
            (wv?.window as? RehearsalWindow)?.enterCompanion(stripHeight: 118, bundleId: bid, pid: pid)
        case "companionExit":
            (wv?.window as? RehearsalWindow)?.exitCompanion()
        case "requestPermission":
            let which = body["which"] as? String
            if which == "screen" {
                AppCapture.requestScreen()
                NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")!)
            } else if which == "input" {
                AppCapture.requestInput()
                NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
            }
        case "launchApp":
            if let b = body["bundleId"] as? String, let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: b) {
                let cfg = NSWorkspace.OpenConfiguration(); cfg.activates = false
                NSWorkspace.shared.openApplication(at: url, configuration: cfg)
            }
        case "chromeBookmarks":
            let payload: [String: Any] = ["profiles": ChromeBookmarks.profiles()]
            if let d = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: d, encoding: .utf8) {
                wv?.evaluateJavaScript("window.__chromeBookmarks && window.__chromeBookmarks(\(json))")
            }
        case "updateStatus":
            sendUpdateState(Updater.shared.status())
        case "updateCheck":
            Updater.shared.check(manual: true)
        case "updateApply":
            applyWebUpdate()
        case "updateInstallApp":
            Updater.shared.installApp()
        case "hello":
            (wv?.window as? RehearsalWindow)?.refreshSafeTop()
        case "fullscreen":
            (wv?.window as? RehearsalWindow)?.toggleCover()
        case "windowDrag":
            (wv?.window as? RehearsalWindow)?.startNativeDrag()
        case "windowZoom":
            (wv?.window as? RehearsalWindow)?.toggleZoomWindow()
        case "captureBugReport":
            guard let wv else { return }
            let cfg = WKSnapshotConfiguration()
            cfg.rect = wv.bounds
            cfg.snapshotWidth = NSNumber(value: min(1400, max(640, Int(wv.bounds.width))))
            wv.takeSnapshot(with: cfg) { image, _ in
                var dataUrl = ""
                if let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                   let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) {
                    dataUrl = "data:image/jpeg;base64," + jpg.base64EncodedString()
                }
                let logURL = Updater.shared.supportDir.appendingPathComponent("debug.log")
                var logTail = ""
                if let raw = try? String(contentsOf: logURL, encoding: .utf8) {
                    logTail = raw.split(separator: "\n").suffix(60).joined(separator: "\n")
                }
                let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? ""
                let payload: [String: Any] = [
                    "screenshot": dataUrl,
                    "os": "macOS " + ProcessInfo.processInfo.operatingSystemVersionString,
                    "version": ver,
                    "logTail": logTail,
                ]
                if let d = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: d, encoding: .utf8) {
                    wv.evaluateJavaScript("window.__bugReportOpen && window.__bugReportOpen(\(json))")
                }
            }
        case "copyImage":
            if let s = body["dataUrl"] as? String, let comma = s.firstIndex(of: ",") {
                let b64 = String(s[s.index(after: comma)...])
                if let data = Data(base64Encoded: b64), let img = NSImage(data: data) {
                    let pb = NSPasteboard.general
                    pb.clearContents()
                    pb.writeObjects([img])
                }
            }
        case "submitBugReport":
            guard let wv else { return }
            let endpointStr = (body["endpoint"] as? String) ?? "https://rehearsal-bugs.logan-shippee.workers.dev"
            let category = (body["category"] as? String) ?? "Bug"
            let desc = (body["description"] as? String) ?? ""
            let replyEmail = (body["replyEmail"] as? String) ?? ""
            let version = (body["version"] as? String) ?? ""
            let osStr = (body["os"] as? String) ?? "macOS"
            let viewStr = (body["view"] as? String) ?? ""
            let logTail = (body["logTail"] as? String) ?? ""
            let shotUrl = (body["screenshot"] as? String) ?? ""

            var shotData: Data? = nil
            if let comma = shotUrl.firstIndex(of: ",") {
                let b64 = String(shotUrl[shotUrl.index(after: comma)...])
                shotData = Data(base64Encoded: b64)
            }

            // Always save a local backup copy in Application Support/Rehearsal/bug-reports/
            var savedPath = ""
            do {
                let dir = Updater.shared.supportDir.appendingPathComponent("bug-reports", isDirectory: true)
                try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
                let file = dir.appendingPathComponent("report-\(stamp).txt")
                let summary = "Category: \(category)\nVersion: \(version)\nOS: \(osStr)\nView: \(viewStr)\nReply: \(replyEmail)\n\n\(desc)\n\n\(logTail)\n"
                if (try? summary.write(to: file, atomically: true, encoding: .utf8)) != nil {
                    savedPath = file.path
                }
            }

            let replyJS: ([String: Any]) -> Void = { res in
                DispatchQueue.main.async {
                    if let d = try? JSONSerialization.data(withJSONObject: res), let json = String(data: d, encoding: .utf8) {
                        wv.evaluateJavaScript("window.__bugReportResult && window.__bugReportResult(\(json))")
                    }
                }
            }
            guard let url = URL(string: endpointStr), url.scheme == "https" else {
                replyJS(["ok": false, "error": "Invalid endpoint", "savedPath": savedPath])
                return
            }

            let boundary = "----RehearsalBug\(UUID().uuidString.replacingOccurrences(of: "-", with: ""))"
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.timeoutInterval = 20
            req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            req.setValue("https://github.com", forHTTPHeaderField: "Origin")
            req.setValue("https://github.com/loganshippee/Rehearsal", forHTTPHeaderField: "Referer")
            req.setValue("application/json", forHTTPHeaderField: "Accept")
            req.setValue("Rehearsal-Desktop/\(version)", forHTTPHeaderField: "User-Agent")

            var data = Data()
            let appendField: (String, String) -> Void = { name, value in
                data.append("--\(boundary)\r\n".data(using: .utf8)!)
                data.append("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n".data(using: .utf8)!)
                data.append("\(value)\r\n".data(using: .utf8)!)
            }
            let firstLine = desc.split(separator: "\n").first.map { String($0.prefix(72)) } ?? "Feedback"
            appendField("_subject", "[Rehearsal \(category)] \(firstLine)")
            appendField("_captcha", "false")
            appendField("_template", "table")
            if !replyEmail.isEmpty { appendField("_replyto", replyEmail) }
            appendField("category", category)
            appendField("message", desc)
            appendField("version", version)
            appendField("os", osStr)
            appendField("view", viewStr)
            if !logTail.isEmpty { appendField("log", logTail) }
            if let jpg = shotData, !jpg.isEmpty {
                data.append("--\(boundary)\r\n".data(using: .utf8)!)
                data.append("Content-Disposition: form-data; name=\"attachment\"; filename=\"screenshot.jpg\"\r\n".data(using: .utf8)!)
                data.append("Content-Type: image/jpeg\r\n\r\n".data(using: .utf8)!)
                data.append(jpg)
                data.append("\r\n".data(using: .utf8)!)
            }
            data.append("--\(boundary)--\r\n".data(using: .utf8)!)
            req.httpBody = data

            // Don't follow 302 redirects after POST (FormSubmit redirects to Referer/thanks after accepting)
            final class NoRedirect: NSObject, URLSessionTaskDelegate {
                func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
                    completionHandler(nil)
                }
            }
            let delegate = NoRedirect()
            let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
            session.dataTask(with: req) { respData, resp, err in
                defer { session.finishTasksAndInvalidate() }
                if let err {
                    replyJS(["ok": false, "error": err.localizedDescription, "savedPath": savedPath])
                    return
                }
                let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
                let ok = (200...399).contains(code)
                var errMsg = ok ? "" : "HTTP \(code)"
                if !ok, let respData,
                   let obj = try? JSONSerialization.jsonObject(with: respData) as? [String: Any],
                   let e = obj["error"] as? String, !e.isEmpty {
                    errMsg = e
                }
                replyJS([
                    "ok": ok,
                    "status": code,
                    "includedScreenshot": shotData != nil,
                    "savedPath": savedPath,
                    "error": errMsg,
                ])
            }.resume()
        case "saveText":
            let name = (body["name"] as? String) ?? "export.json"
            let text = (body["text"] as? String) ?? ""
            let panel = NSSavePanel()
            panel.nameFieldStringValue = name
            panel.canCreateDirectories = true
            let done: (NSApplication.ModalResponse) -> Void = { r in
                if r == .OK, let url = panel.url { try? text.write(to: url, atomically: true, encoding: .utf8) }
            }
            if let win = wv?.window { panel.beginSheetModal(for: win, completionHandler: done) } else { done(panel.runModal()) }
        case "saveFile":
            // save a copy of a stored file (a recording) wherever the teacher picks
            guard let raw = body["id"] as? String, !raw.isEmpty, !raw.contains("/"), !raw.contains("..") else { break }
            let src = server.filesDir.appendingPathComponent(raw)
            let panel = NSSavePanel()
            panel.nameFieldStringValue = (body["name"] as? String) ?? "Recording"
            panel.canCreateDirectories = true
            let done: (NSApplication.ModalResponse) -> Void = { r in
                guard r == .OK, let url = panel.url else { return }
                try? FileManager.default.removeItem(at: url)
                try? FileManager.default.copyItem(at: src, to: url)
            }
            if let win = wv?.window { panel.beginSheetModal(for: win, completionHandler: done) } else { done(panel.runModal()) }
        default: break
        }
    }

    // MARK: WKUIDelegate
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        let url = navigationAction.request.url
        // Google sign-in popups must stay in-app so they can talk back to the opener page.
        let host = url?.host ?? ""
        if url == nil || url?.absoluteString == "about:blank" || host.hasSuffix("accounts.google.com") || host.hasSuffix("google.com") && url!.path.contains("signin") {
            // A blank popup is also how "Open as student" opens its window, so only Google's own
            // pages get the small sign-in size and title; everything else is a normal-sized window.
            let isGoogle = host.hasSuffix("google.com")
            let size = isGoogle ? NSSize(width: 520, height: 680) : NSSize(width: 1100, height: 780)
            let popup = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: configuration)
            popup.customUserAgent = safariUA
            popup.uiDelegate = self
            let win = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                               styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
            win.title = isGoogle ? "Sign in with Google" : "Rehearsal"
            win.contentView = popup
            win.isReleasedWhenClosed = false
            win.center()
            win.makeKeyAndOrderFront(nil)
            popups.append(win)
            return popup
        }
        if let url, ["http", "https"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    var popups: [NSWindow] = []
    func webViewDidClose(_ webView: WKWebView) {
        if let i = popups.firstIndex(where: { $0.contentView === webView }) {
            popups[i].close()
            popups.remove(at: i)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        if let win = webView.window {
            panel.beginSheetModal(for: win) { r in completionHandler(r == .OK ? panel.urls : nil) }
        } else {
            completionHandler(panel.runModal() == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK")
        a.runModal(); completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt
        let f = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24)); f.stringValue = defaultText ?? ""
        a.accessoryView = f
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = f
        completionHandler(a.runModal() == .alertFirstButtonReturn ? f.stringValue : nil)
    }

    @available(macOS 12.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler((origin.host == "localhost" || origin.host == "127.0.0.1") ? .grant : .prompt)
    }

    // MARK: WKNavigationDelegate — keep the app in-app, send top-level external links to the browser
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        let isMain = navigationAction.targetFrame?.isMainFrame ?? true
        let isPopup = popups.contains(where: { $0.contentView === webView })
        if isMain, !isPopup, let url, url.host != "localhost", url.host != "127.0.0.1", ["http", "https"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: Menu
    @objc func toggleCover(_ s: Any?) { (NSApp.keyWindow as? RehearsalWindow ?? windows.first as? RehearsalWindow)?.toggleCover() }
    @objc func newPresentWindow(_ s: Any?) { openWindow(view: "present", title: "Rehearsal — Present") }
    @objc func newEditorWindow(_ s: Any?) { openWindow(view: "edit", title: "Rehearsal") }
    @objc func reloadPage(_ s: Any?) { (NSApp.keyWindow?.contentView?.subviews.first(where: { $0 is HoleWebView }) as? WKWebView)?.reload() }

    func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ build: (NSMenu) -> Void) {
            let item = NSMenuItem(); let m = NSMenu(title: title); build(m); item.submenu = m; main.addItem(item)
        }
        add("Rehearsal") { m in
            m.addItem(withTitle: "About Rehearsal", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            m.addItem(withTitle: "Check for Updates…", action: #selector(checkForUpdates(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Hide Rehearsal", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
            m.addItem(withTitle: "Quit Rehearsal", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        add("File") { m in
            let a = m.addItem(withTitle: "New Present Window", action: #selector(newPresentWindow(_:)), keyEquivalent: "n")
            a.keyEquivalentModifierMask = [.command, .shift]
            m.addItem(withTitle: "New Editor Window", action: #selector(newEditorWindow(_:)), keyEquivalent: "n")
            m.addItem(.separator())
            m.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }
        add("Edit") { m in
            m.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
            let r = m.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
            r.keyEquivalentModifierMask = [.command, .shift]
            m.addItem(.separator())
            m.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            m.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            m.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }
        add("View") { m in
            m.addItem(withTitle: "Reload", action: #selector(reloadPage(_:)), keyEquivalent: "r")
            let f = m.addItem(withTitle: "Full Screen (cover this desktop)", action: #selector(toggleCover(_:)), keyEquivalent: "f")
            f.keyEquivalentModifierMask = [.command, .control]
        }
        add("Window") { m in
            m.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            m.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
            NSApp.windowsMenu = m
        }
        NSApp.mainMenu = main
    }
}
