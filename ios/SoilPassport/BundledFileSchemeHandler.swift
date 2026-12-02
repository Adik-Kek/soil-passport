import Foundation
import WebKit

/// Serves the bundled web files at `soilpassport://localhost/`.
/// The page uses JavaScript modules, which browsers refuse to load from plain file URLs.
final class BundledFileSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "soilpassport"
    static let startURL = URL(string: "\(scheme)://localhost/index.html")!

    private static let contentTypes = [
        "html": "text/html; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "png": "image/png",
        "webmanifest": "application/manifest+json"
    ]

    private let rootDirectory: URL

    init(rootDirectory: URL) {
        self.rootDirectory = rootDirectory.standardizedFileURL
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        if let file = fileURL(forPath: url.path), let data = try? Data(contentsOf: file) {
            let contentType = Self.contentTypes[file.pathExtension] ?? "application/octet-stream"
            respond(to: urlSchemeTask, url: url, status: 200, contentType: contentType, body: data)
        } else {
            // Includes /api/analyze-online: the app then analyzes on the phone.
            respond(to: urlSchemeTask, url: url, status: 404, contentType: "text/plain", body: Data())
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        // Each response is sent in one go, so there is nothing to cancel.
    }

    /// Returns the bundled file for a request path, refusing anything outside the web folder.
    private func fileURL(forPath path: String) -> URL? {
        let relativePath = path == "/" ? "index.html" : String(path.drop(while: { $0 == "/" }))
        let candidate = rootDirectory.appendingPathComponent(relativePath).standardizedFileURL
        return candidate.path.hasPrefix(rootDirectory.path + "/") ? candidate : nil
    }

    private func respond(
        to task: any WKURLSchemeTask,
        url: URL,
        status: Int,
        contentType: String,
        body: Data
    ) {
        let headers = [
            "Content-Type": contentType,
            "Content-Length": String(body.count),
            "Cache-Control": "no-cache"
        ]
        guard let response = HTTPURLResponse(
            url: url,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            task.didFailWithError(URLError(.cannotParseResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }
}
