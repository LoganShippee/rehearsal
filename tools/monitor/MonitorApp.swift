import Cocoa
import Darwin
import WebKit

final class WeakMonitorHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(u, didReceive: m)
    }
}

@main
final class MonitorAppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var repoRoot = ""
    private var port: UInt16 = 8790
    private var serverProc: Process?
    private var loginProc: Process?
    private var isQuitting = false

    static func main() {
        let app = NSApplication.shared
        let delegate = MonitorAppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        guard let root = findRepoRoot() else {
            let alert = NSAlert()
            alert.messageText = "Rehearsal Monitor couldn’t find the Rehearsal folder."
            alert.informativeText = "Rebuild the app from your Rehearsal checkout with tools/monitor/build-app.sh --install."
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        repoRoot = root
        port = pickPort(preferred: 8790)
        setupWindow()
        startServer()
        waitForServerAndLoad(attemptsLeft: 60)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        isQuitting = true
        stopProcess(loginProc)
        stopProcess(serverProc)
    }

    // MARK: - Window & WebView

    private func setupWindow() {
        let cfg = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.add(WeakMonitorHandler(self), name: "monitor")
        cfg.userContentController = ucc

        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1160, height: 820), configuration: cfg)
        webView.navigationDelegate = self
        webView.autoresizingMask = [.width, .height]
        if #available(macOS 13.3, *) { webView.isInspectable = true }

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1160, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Rehearsal Monitor"
        window.minSize = NSSize(width: 680, height: 520)
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.setFrameAutosaveName("RehearsalMonitorMain")
        if !window.setFrameUsingName("RehearsalMonitorMain") { window.center() }

        let loadingHTML = """
        <!doctype html><html><head><meta charset="utf-8"><style>
        :root{color-scheme:light dark;font-family:-apple-system,system-ui,sans-serif}
        body{margin:0;height:100vh;display:grid;place-items:center;background:#f4f6f9;color:#5b6474}
        @media(prefers-color-scheme:dark){body{background:#13161c;color:#a2aaba}}
        </style></head><body><div>Starting Rehearsal Monitor…</div></body></html>
        """
        webView.loadHTMLString(loadingHTML, baseURL: nil)
        window.makeKeyAndOrderFront(nil)
    }

    // MARK: - Repo, Port & Child Server

    private func findRepoRoot() -> String? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let configured = Bundle.main.infoDictionary?["RehearsalMonitorRepo"] as? String, !configured.isEmpty {
            candidates.append(configured)
        }
        var dir = URL(fileURLWithPath: fm.currentDirectoryPath)
        for _ in 0..<5 {
            candidates.append(dir.path)
            dir.deleteLastPathComponent()
        }
        var bundleDir = Bundle.main.bundleURL
        for _ in 0..<5 {
            candidates.append(bundleDir.path)
            bundleDir.deleteLastPathComponent()
        }
        for c in candidates {
            let server = (c as NSString).appendingPathComponent("tools/monitor/server.py")
            if fm.fileExists(atPath: server) { return c }
        }
        return nil
    }

    private func pickPort(preferred: UInt16) -> UInt16 {
        if canBindLoopback(port: preferred) { return preferred }
        if let free = findFreeLoopbackPort() { return free }
        return preferred
    }

    private func canBindLoopback(port: UInt16) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return false }
        defer { close(fd) }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let res = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return res == 0
    }

    private func findFreeLoopbackPort() -> UInt16? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0 else { return nil }
        var outAddr = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &outAddr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &len)
            }
        }
        guard ok == 0 else { return nil }
        return UInt16(bigEndian: outAddr.sin_port)
    }

    private func enrichedEnv(includeCI: Bool) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let extra = ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        let current = env["PATH"] ?? ""
        env["PATH"] = (extra + (current.isEmpty ? [] : [current])).joined(separator: ":")
        if !includeCI { env.removeValue(forKey: "CI") }
        return env
    }

    private func startServer() {
        let serverPath = (repoRoot as NSString).appendingPathComponent("tools/monitor/server.py")
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        p.arguments = [serverPath, "--port", String(port)]
        p.currentDirectoryURL = URL(fileURLWithPath: (repoRoot as NSString).appendingPathComponent("tools/monitor"))
        p.environment = enrichedEnv(includeCI: true)
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do {
            try p.run()
            serverProc = p
        } catch {
            showErrorHTML("Could not start server.py: \(error.localizedDescription)")
        }
    }

    private func waitForServerAndLoad(attemptsLeft: Int) {
        if isQuitting { return }
        if let proc = serverProc, !proc.isRunning {
            showErrorHTML("Rehearsal Monitor server stopped unexpectedly (exit \(proc.terminationStatus)).")
            return
        }
        let url = URL(string: "http://127.0.0.1:\(port)/")!
        var req = URLRequest(url: url, timeoutInterval: 0.4)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { [weak self] _, resp, _ in
            DispatchQueue.main.async {
                guard let self, !self.isQuitting else { return }
                if (resp as? HTTPURLResponse)?.statusCode == 200 {
                    self.webView.load(URLRequest(url: url))
                } else if attemptsLeft > 1 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        self.waitForServerAndLoad(attemptsLeft: attemptsLeft - 1)
                    }
                } else {
                    self.showErrorHTML("Timed out waiting for Rehearsal Monitor on 127.0.0.1:\(self.port).")
                }
            }
        }.resume()
    }

    private func showErrorHTML(_ message: String) {
        let escaped = message
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let html = """
        <!doctype html><html><head><meta charset="utf-8"><style>
        :root{color-scheme:light dark;font-family:-apple-system,system-ui,sans-serif}
        body{margin:0;height:100vh;display:grid;place-items:center;padding:24px;background:#f4f6f9;color:#8a2a22}
        @media(prefers-color-scheme:dark){body{background:#13161c;color:#ffb4ab}}
        </style></head><body><div>\(escaped)</div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func stopProcess(_ proc: Process?) {
        guard let proc, proc.isRunning else { return }
        proc.terminate()
        let deadline = Date().addingTimeInterval(1.0)
        while proc.isRunning && Date() < deadline {
            Thread.sleep(forTimeInterval: 0.05)
        }
        if proc.isRunning {
            kill(proc.processIdentifier, SIGKILL)
        }
    }

    // MARK: - Wrangler OAuth Login

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], (body["cmd"] as? String) == "wranglerLogin" else { return }
        startWranglerLogin()
    }

    @objc private func startWranglerLoginMenu(_ sender: Any?) {
        startWranglerLogin()
    }

    private func findExecutable(_ name: String) -> String? {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        for dir in ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            let path = "\(dir)/\(name)"
            if FileManager.default.isExecutableFile(atPath: path) { return path }
        }
        return nil
    }

    private func startWranglerLogin() {
        if let cur = loginProc, cur.isRunning { return }
        let hwDir = (repoRoot as NSString).appendingPathComponent("tools/hw-worker")
        let wranglerJS = (hwDir as NSString).appendingPathComponent("node_modules/wrangler/bin/wrangler.js")
        let p = Process()
        if FileManager.default.fileExists(atPath: wranglerJS), let node = findExecutable("node") {
            p.executableURL = URL(fileURLWithPath: node)
            p.arguments = [wranglerJS, "login"]
        } else if let npx = findExecutable("npx") {
            p.executableURL = URL(fileURLWithPath: npx)
            p.arguments = ["wrangler", "login"]
        } else {
            notifyLoginDone(ok: false, message: "Could not find node or npx to sign in to Cloudflare.")
            return
        }
        p.currentDirectoryURL = URL(fileURLWithPath: hwDir)
        p.environment = enrichedEnv(includeCI: false)
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = pipe
        p.terminationHandler = { [weak self] proc in
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            let text = String(data: data, encoding: .utf8) ?? ""
            let lastLine = text.split(separator: "\n").last.map(String.init) ?? ""
            let ok = proc.terminationStatus == 0
            DispatchQueue.main.async {
                guard let self, !self.isQuitting else { return }
                self.loginProc = nil
                self.notifyLoginDone(ok: ok, message: ok ? "" : (lastLine.isEmpty ? "Cloudflare sign-in did not complete." : lastLine))
            }
        }
        do {
            try p.run()
            loginProc = p
        } catch {
            notifyLoginDone(ok: false, message: "Could not start Cloudflare sign-in: \(error.localizedDescription)")
        }
    }

    private func notifyLoginDone(ok: Bool, message: String) {
        let msgData = (try? JSONSerialization.data(withJSONObject: [message])) ?? Data("[\"\"]".utf8)
        let msgArr = String(data: msgData, encoding: .utf8) ?? "[\"\"]"
        let js = "window.__monitorLoginDone && window.__monitorLoginDone(\(ok ? "true" : "false"), (\(msgArr))[0]);"
        webView.evaluateJavaScript(js)
    }

    // MARK: - Navigation & Menus

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           ["http", "https"].contains(scheme),
           url.host != "127.0.0.1" && url.host != "localhost" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    @objc private func refreshPage(_ sender: Any?) {
        webView.evaluateJavaScript("window.__monitorRefresh ? window.__monitorRefresh() : location.reload()")
    }

    @objc private func openInBrowser(_ sender: Any?) {
        if let url = URL(string: "http://127.0.0.1:\(port)/") {
            NSWorkspace.shared.open(url)
        }
    }

    private func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ build: (NSMenu) -> Void) {
            let item = NSMenuItem()
            let m = NSMenu(title: title)
            build(m)
            item.submenu = m
            main.addItem(item)
        }
        add("Rehearsal Monitor") { m in
            m.addItem(withTitle: "About Rehearsal Monitor", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Quit Rehearsal Monitor", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        add("Edit") { m in
            m.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }
        add("View") { m in
            m.addItem(withTitle: "Refresh", action: #selector(refreshPage(_:)), keyEquivalent: "r")
            let ob = m.addItem(withTitle: "Open in Browser", action: #selector(openInBrowser(_:)), keyEquivalent: "o")
            ob.keyEquivalentModifierMask = [.command, .shift]
        }
        add("Account") { m in
            m.addItem(withTitle: "Sign in to Cloudflare…", action: #selector(startWranglerLoginMenu(_:)), keyEquivalent: "")
        }
        add("Window") { m in
            m.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            m.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
            NSApp.windowsMenu = m
        }
        NSApp.mainMenu = main
    }
}
