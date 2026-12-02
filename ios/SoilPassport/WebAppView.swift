import SwiftUI
@preconcurrency import WebKit

/// Shows the app from `public/`, which is bundled inside the iOS app so it runs with no internet.
struct WebAppView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        guard let webRoot = Bundle.main.url(forResource: "public", withExtension: nil) else {
            preconditionFailure("The public folder is missing from the app bundle")
        }

        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(
            BundledFileSchemeHandler(rootDirectory: webRoot),
            forURLScheme: BundledFileSchemeHandler.scheme
        )
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.uiDelegate = context.coordinator
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = Self.loamColor
        webView.scrollView.backgroundColor = Self.loamColor
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.load(URLRequest(url: BundledFileSchemeHandler.startURL))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    /// Matches the page background, so opening the app shows no white flash.
    private static let loamColor = UIColor(red: 0.078, green: 0.051, blue: 0.031, alpha: 1)

    final class Coordinator: NSObject, WKUIDelegate, WKNavigationDelegate {
        /// Lets the app's own page use the camera. iOS still asks the user the first time.
        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            let isOwnPage = origin.protocol == BundledFileSchemeHandler.scheme
            decisionHandler(isOwnPage && type == .camera ? .grant : .deny)
        }

        /// The app never leaves its own bundled pages.
        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            let isOwnPage = navigationAction.request.url?.scheme == BundledFileSchemeHandler.scheme
            decisionHandler(isOwnPage ? .allow : .cancel)
        }

        /// iOS can stop a background web page to free memory; bring it back instead of showing a blank screen.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }
    }
}
