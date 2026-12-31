import AVFoundation
import Foundation
import Network

struct KinoVariant: Hashable, Identifiable, Sendable {
    let url: URL
    let height: Int
    let source: String
    let group: Int
    let language: String?
    let edition: String?
    var id: String { "\(group)/\(height)/" + KinoID.sha(url.absoluteString) }
    var isAdaptive: Bool { url.pathExtension.lowercased() == "m3u8" }
    var label: String { isAdaptive ? "HLS" : height > 0 ? "\(height)p" : "Original" }

    init(url: URL, height: Int = 0, source: String = "", group: Int = 0, language: String? = nil, edition: String? = nil) {
        self.url = url
        self.height = (144...4320).contains(height) ? height : 0
        self.source = source
        self.group = group
        self.language = language
        self.edition = edition
    }

    static func sourceKey(catalog: String, host: String, group: Int) -> String {
        // Never persist signed query parameters, media addresses or filenames.
        KinoID.sha("\(catalog)|\(host.lowercased())|\(group)")
    }

    func sameCut(as candidate: Self) -> Bool {
        source == candidate.source && group == candidate.group && !isAdaptive && !candidate.isAdaptive &&
            language == candidate.language && edition == candidate.edition && height > 0 && candidate.height > 0
    }
}

struct KinoQualityPolicy {
    private(set) var lastChange: TimeInterval = -.infinity
    private(set) var stableSince: TimeInterval?
    private(set) var interruptions: [TimeInterval] = []
    private(set) var throughput: Double?

    mutating func reset(at now: TimeInterval) {
        lastChange = now
        stableSince = nil
        interruptions = []
    }

    mutating func interrupted(at now: TimeInterval) {
        interruptions.append(now)
        stableSince = nil
    }

    static func estimatedMbps(_ height: Int) -> Double {
        let levels: [(Int, Double)] = [(360,0.85),(480,1.4),(540,2),(720,3.3),(1080,6),(1440,12),(2160,22)]
        return levels.first(where: { $0.0 >= height })?.1 ?? 38
    }

    /// HLS is handled by AVPlayer. The progressive policy stays inside one resolved rendition group.
    mutating func evaluate(now: TimeInterval, levels raw: [Int], current: Int,
                           buffer: Double, mbps: Double?, advancing: Bool) -> Int {
        let levels = Array(Set(raw.filter { $0 > 0 })).sorted()
        guard let index = levels.firstIndex(of: current), levels.count > 1, buffer.isFinite else { return current }
        if let mbps, mbps.isFinite, mbps > 0 {
            throughput = min(500, (throughput ?? mbps) * 0.65 + mbps * 0.35)
        }
        interruptions.removeAll { now - $0 > 22 }
        let weakNetwork = throughput.map { $0 < Self.estimatedMbps(current) * 1.08 } ?? false
        if buffer < 5 || !interruptions.isEmpty || !advancing { stableSince = nil }
        if now - lastChange >= 12, index > 0, (buffer < 3.5 && weakNetwork || !interruptions.isEmpty && buffer < 6) {
            let target = levels[index - 1]
            reset(at: now)
            return target
        }
        guard advancing, index + 1 < levels.count, buffer >= 15, interruptions.isEmpty,
              let throughput, throughput > Self.estimatedMbps(levels[index + 1]) * 1.55 else {
            stableSince = nil
            return current
        }
        if stableSince == nil { stableSince = now }
        if now - (stableSince ?? now) >= 28, now - lastChange >= 45 {
            reset(at: now)
            return levels[index + 1]
        }
        return current
    }
}

struct KinoSourceStats: Codable, Equatable {
    var starts = 0.0
    var latency = 0.0
    var failures = 0.0
    var successes = 0.0
    var stalls = 0.0
    var waiting = 0.0
    var best = 0
    var updated = 0.0

    enum Observation {
        case ready(Double, Int), failed, stalled(Double), played
    }

    mutating func observe(_ event: Observation, at now: Double, offline: Bool) {
        guard !offline else { return }
        let decay = pow(0.5, max(0, now - updated) / (7 * 86400))
        starts *= decay
        failures *= decay
        successes *= decay
        stalls *= decay
        waiting *= decay
        if decay < 0.05 { best = 0 }
        switch event {
        case .ready(let seconds, let height):
            let duration = min(30, max(0, seconds))
            latency = (latency * min(starts, 6) + duration) / (min(starts, 6) + 1)
            starts += 1
            best = max(best, height)
        case .failed: failures += 1
        case .stalled(let seconds): stalls += 1; waiting += min(30, max(0, seconds))
        case .played: successes += 1
        }
        updated = now
    }

    func rank(at now: Double) -> Double {
        let decay = pow(0.5, max(0, now - updated) / (7 * 86400))
        let denominator = max(1, starts + failures)
        let reliability = (successes * 1.2 - failures * 3 - stalls * 0.8 - waiting / 8) / denominator
        return (reliability + min(0.35, Double(best) / 6000) - min(2, latency / 6)) * decay
    }

    static func ranked(_ variants: [KinoVariant], stats: [String: KinoSourceStats], now: Double,
                       preferred: String?, explore: Bool) -> [KinoVariant] {
        let groups = Dictionary(grouping: variants, by: \.group)
        let ranking: [(key: Int, score: Double)] = groups.compactMap { key, group in
            guard let sample = group.first else { return nil }
            let preference = preferred == sample.source ? 100.0 : 0
            let known = stats[sample.source]
            let probe = explore && (known == nil || now - (known?.updated ?? 0) > 86_400)
            let score = (known?.rank(at: now) ?? 0) + Double(group.map(\.height).max() ?? 0) / 12_000
            return (key, preference + (probe ? 3.0 : 0) + score)
        }
        return ranking.sorted {
            $0.score == $1.score ? $0.key < $1.key : $0.score > $1.score
        }.flatMap { pair in
            (groups[pair.key] ?? []).sorted {
                if $0.isAdaptive != $1.isAdaptive { return $0.isAdaptive }
                return $0.height > $1.height
            }
        }
    }
}

/// A disconnected local path or a suspended app is not evidence against a source.
@MainActor
final class KinoPathMonitor {
    private let monitor = NWPathMonitor()
    private(set) var online = true
    private(set) var expensive = false

    init() {
        monitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor [weak self] in
                self?.online = path.status == .satisfied
                self?.expensive = path.isExpensive || path.isConstrained
            }
        }
        monitor.start(queue: DispatchQueue(label: "de.kinotix.path"))
    }

    deinit { monitor.cancel() }
}
