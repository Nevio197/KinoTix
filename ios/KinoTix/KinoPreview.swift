import AVKit
import ImageIO
import SwiftSoup
import SwiftUI

private final class KinoNoRedirect: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? { nil }
}

/// Preview lookup is deliberately independent of the player, resume positions and source selection.
enum KinoTrailerResolver {
    static func extract(_ html: String, page: KinoIndex.Film.Page) throws -> URL? {
        let document = try SwiftSoup.parse(html)
        func content(_ key: String) throws -> String {
            let entries = try document.select("meta[property=\(key)]").array()
            guard entries.count == 1 else { return "" }
            return try entries[0].attr("content")
        }
        guard try content("og:title") == page.title, try content("og:video:type") == "video/mp4" else { return nil }
        let raw = try content("og:video:secure_url")
        guard raw.range(of: #"^https://vod-cache-[0-9]+\.cdnflix\.de/clips/[A-Za-z0-9_-]+/public/[A-Za-z0-9/_-]+\.mp4$"#,
                        options: .regularExpression) != nil else { return nil }
        return KinoAddress.https(raw)
    }

    static func resolve(_ page: KinoIndex.Film.Page) async throws -> URL? {
        guard page.url.range(of: #"^https://www\.videobuster\.de/trailer/[0-9]+/[a-z0-9-]+$"#, options: .regularExpression) != nil,
              let url = KinoAddress.https(page.url) else { return nil }
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.timeoutIntervalForResource = 12
        let session = URLSession(configuration: config, delegate: KinoNoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (bytes, response) = try await session.bytes(from: url)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, response.url == url,
              response.mimeType == "text/html", http.expectedContentLength <= 1_500_000 else { return nil }
        var file = Data()
        for try await byte in bytes {
            if file.count > 1_500_000 { return nil }
            file.append(byte)
        }
        return try extract(String(decoding: file, as: UTF8.self), page: page)
    }

    static func verifiedURL(for title: KinoTitle, excluding links: Set<URL>) async throws -> URL? {
        guard !title.identityConflict else { return nil }
        let explicit = title.facts?.trailer
        var result: URL?
        if let page = KinoIndex.shared.trailerPage(for: title) { result = try? await resolve(page) }
        guard let url = result ?? explicit, KinoAddress.https(url.absoluteString) == url,
              !links.contains(url), url != title.url, !Task.isCancelled else { return nil }
        return url
    }
}

@MainActor
final class KinoPreview: ObservableObject {
    @Published private(set) var player: AVPlayer?
    @Published private(set) var key: String?
    @Published private(set) var unavailable: String?
    private(set) var failureReason: String?
    private var task: Task<Void, Never>?
    private var generation = UUID()

    func show(_ detail: KinoDetail) {
        stop()
        let title = detail.title
        key = title.id
        unavailable = nil
        failureReason = nil
        let token = generation
        task = Task { [weak self] in
            let denied = Set(detail.episodes.flatMap(\.links))
            guard let url = try? await KinoTrailerResolver.verifiedURL(for: title, excluding: denied) else {
                self?.fail(token, title: title)
                return
            }
            guard let self, generation == token, !Task.isCancelled else { return }
            let candidate = AVPlayer(url: url)
            candidate.isMuted = true
            candidate.volume = 0
            candidate.allowsExternalPlayback = false
            candidate.actionAtItemEnd = .pause
            guard let item = candidate.currentItem else { fail(token, title: title); return }
            for _ in 0..<175 {
                guard !Task.isCancelled, generation == token else { return }
                if item.status == .failed { break }
                if item.status == .readyToPlay, item.duration.isNumeric, item.duration.seconds.isFinite { break }
                do { try await Task.sleep(for: .milliseconds(95)) } catch { return }
            }
            let duration = item.duration.seconds
            guard generation == token, !Task.isCancelled, item.status == .readyToPlay,
                  (3...360).contains(duration), duration < Double((title.facts?.minutes ?? 1440) * 60),
                  let tracks = try? await item.asset.loadTracks(withMediaType: .video), !tracks.isEmpty else {
                let code = (item.error as NSError?)?.code
                fail(token, title: title, reason: "Playerstatus \(item.status.rawValue), Dauer \(duration), Code \(code ?? 0)")
                return
            }
            guard generation == token, !Task.isCancelled else { return }
            player = candidate
            candidate.play()
            var last = 0.0
            var unchanged = 0
            while generation == token && !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
                if item.status == .failed || unchanged > 35 { fail(token, title: title, reason: "Keine Wiedergabe"); return }
                let played = candidate.currentTime().seconds
                if played >= duration - 0.08 { stop(); return }
                unchanged = played <= last ? unchanged + 1 : 0
                last = played
            }
        }
    }

    private func fail(_ token: UUID, title: KinoTitle, reason: String = "Keine verifizierte Adresse") {
        guard generation == token else { return }
        failureReason = reason
        unavailable = title.id
        stop()
    }

    func stop(only id: String? = nil) {
        guard id == nil || key == id else { return }
        generation = UUID()
        task?.cancel()
        task = nil
        player?.pause()
        player?.replaceCurrentItem(with: nil)
        player = nil
        key = nil
    }
}

private struct KinoPreviewVideo: UIViewControllerRepresentable {
    let player: AVPlayer
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.showsPlaybackControls = false
        controller.allowsPictureInPicturePlayback = false
        controller.player = player
        return controller
    }
    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
        if controller.player !== player { controller.player = player }
    }
}

struct KinoPreviewButton: View {
    @ObservedObject var preview: KinoPreview
    let detail: KinoDetail
    @Environment(\.scenePhase) private var phase

    var body: some View {
        let active = preview.key == detail.title.id
        if !detail.title.identityConflict,
           detail.title.facts?.trailer != nil || KinoIndex.shared.trailerPage(for: detail.title) != nil {
            VStack(spacing: 8) {
                if active, let player = preview.player {
                    KinoPreviewVideo(player: player)
                        .aspectRatio(16.0 / 9, contentMode: .fit)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                        .allowsHitTesting(false)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("Stummer Trailer")
                        .accessibilityIdentifier("trailer-active")
                        .onGeometryChange(for: Bool.self) { proxy in
                            let frame = proxy.frame(in: .named("KinoTitleScroll"))
                            let height = proxy.bounds(of: .scrollView)?.height ?? 890
                            return frame.maxY > 0 && frame.minY < height
                        } action: { visible in
                            if !visible { preview.stop(only: detail.title.id) }
                        }
                }
                Button {
                    if active { preview.stop() }
                    else { preview.show(detail) }
                } label: {
                    HStack {
                        if active && preview.player == nil { ProgressView().controlSize(.small) }
                        Label(active ? "Trailer stoppen" : "Trailer ansehen", systemImage: active ? "stop.fill" : "film")
                        if active { Image(systemName: "speaker.slash.fill").accessibilityLabel("Stumm") }
                    }.frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("trailer-toggle")
                if preview.unavailable == detail.title.id {
                    Text("Der Trailer ist gerade nicht abspielbar.").font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            .onGeometryChange(for: Bool.self) { proxy in
                let frame = proxy.frame(in: .named("KinoTitleScroll"))
                let height = proxy.bounds(of: .scrollView)?.height ?? 890
                return frame.maxY > 0 && frame.minY < height
            } action: { visible in
                if !visible { preview.stop(only: detail.title.id) }
            }
            .onDisappear { preview.stop(only: detail.title.id) }
            .onChange(of: phase) { _, next in if next != .active { preview.stop(only: detail.title.id) } }
        }
    }
}

struct KinoTheme: Sendable, Equatable {
    let red: Double
    let green: Double
    let blue: Double

    var accent: Color { Color(red: 0.67 + red * 0.33, green: 0.69 + green * 0.31, blue: 0.74 + blue * 0.26) }
    var header: Color { Color(red: 0.08 + red * 0.24, green: 0.09 + green * 0.22, blue: 0.13 + blue * 0.24) }
    var glow: Color { Color(red: 0.04 + red * 0.14, green: 0.05 + green * 0.13, blue: 0.08 + blue * 0.16) }
}

actor KinoPalette {
    static let shared = KinoPalette()
    private var cache: [URL: KinoTheme] = [:]
    private var recent: [URL] = []

    func theme(_ url: URL?) async -> KinoTheme? {
        guard let url, KinoAddress.https(url.absoluteString) == url else { return nil }
        if let cached = cache[url] { return cached }
        do {
            let (bytes, response) = try await URLSession.shared.bytes(from: url, delegate: KinoNoRedirect())
            guard (response as? HTTPURLResponse)?.statusCode == 200, response.expectedContentLength < 6_000_000 else { return nil }
            var data = Data()
            for try await byte in bytes {
                if data.count >= 6_000_000 || Task.isCancelled { bytes.task.cancel(); return nil }
                data.append(byte)
            }
            guard !Task.isCancelled, let theme = Self.sample(data) else { return nil }
            cache[url] = theme
            recent.append(url)
            if recent.count > 80 { cache.removeValue(forKey: recent.removeFirst()) }
            return theme
        } catch { return nil }
    }

    static func sample(_ data: Data) -> KinoTheme? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetCount(source) > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceThumbnailMaxPixelSize: 40,
                kCGImageSourceCreateThumbnailWithTransform: true
              ] as CFDictionary) else { return nil }
        let count = image.width * image.height
        var rgba = [UInt8](repeating: 0, count: count * 4)
        let rendered = rgba.withUnsafeMutableBytes { raw -> Bool in
            guard let context = CGContext(data: raw.baseAddress, width: image.width, height: image.height,
                                          bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return true
        }
        guard rendered else { return nil }
        var red = 0.0, green = 0.0, blue = 0.0, total = 0.0
        for n in stride(from: 0, to: count * 4, by: 4) where rgba[n+3] > 170 {
            let r = Double(rgba[n]) / 255, g = Double(rgba[n+1]) / 255, b = Double(rgba[n+2]) / 255
            let high = max(r,g,b), low = min(r,g,b)
            guard high > 0.14 && low < 0.85 else { continue }
            let weight = (high - low) * 2.4 + 0.1
            red += r * weight
            green += g * weight
            blue += b * weight
            total += weight
        }
        guard total > 0 else { return nil }
        return KinoTheme(red: red / total, green: green / total, blue: blue / total)
    }
}
