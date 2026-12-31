import AVFoundation
import Foundation
import SwiftUI

struct KinoEnvelope<P: Encodable>: Encodable {
    let p: P
}

/// This is the entire wire format for a shared room. In particular it cannot carry a KinoTitle or a URL.
struct KinoRoomRequest: Encodable, Sendable {
    enum Operation: String, Encodable {
        case create, join, state, ready, leave, start, pause, play, seek, lock, change, buffer, vote, watch, items
    }
    let op: Operation
    var mode: String?
    var room: String?
    var code: String?
    var rejoin: Bool?
    var rev: Int?
    var items: [String]?
    var media: KinoRoomMedia?
    var ready: Bool?
    var duration: Double?
    var edition: String?
    var position: Double?
    var locked: Bool?
    var buffering: Bool?
    var id: String?
    var vote: String?

    static func invitation(_ raw: String) -> String? {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.lowercased().hasPrefix("kinotix://join/") {
            value = String(value.dropFirst("kinotix://join/".count))
        }
        value = value.uppercased().replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "-", with: "")
        return value.range(of: #"^[A-F0-9]{12}$"#, options: .regularExpression) == nil ? nil : value
    }

    var valid: Bool {
        guard room.map({ UUID(uuidString: $0) != nil }) ?? (op == .create || op == .join),
              rejoin == nil || op == .state,
              media?.valid ?? true, items.map({ $0.count <= 200 && $0.allSatisfy(KinoID.valid) }) ?? true,
              id.map(KinoID.valid) ?? true, vote.map({ ["yes", "no", "later"].contains($0) }) ?? true,
              code.map({ Self.invitation($0) == $0 }) ?? true,
              edition.map({ $0.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil }) ?? true,
              duration.map({ $0.isFinite && (1...86_400).contains($0) }) ?? true,
              position.map({ $0.isFinite && (0...86_400).contains($0) }) ?? true else { return false }
        return true
    }
}

struct KinoMember: Decodable, Equatable, Identifiable, Sendable {
    let seat: Int
    let me: Bool
    let host: Bool
    let ready: Bool
    let online: Bool
    let buffering: Bool
    let reason: String?
    var id: Int { seat }

    var label: String {
        let name = me ? "Du" : "Gast \(seat)"
        return name + (host ? " · Gastgeber" : "")
    }

    var availability: String {
        if !online { return "Offline" }
        if buffering { return "Lädt nach" }
        if ready { return "Bereit" }
        switch reason {
        case "missing": return "Quelle fehlt"
        case "version": return "Andere Fassung"
        case "recheck": return "Prüft die Fassung"
        default: return "Wartet"
        }
    }
}

struct KinoRoomState: Decodable, Equatable, Sendable {
    let room: String
    let code: String?
    let mode: String
    let now: Double
    let expires: Double
    let host: Bool
    let locked: Bool
    let rev: Int
    let media: KinoRoomMedia?
    let position: Double
    let playing: Bool
    let started: Bool?
    let at: Double
    let members: [KinoMember]
    let items: [String]
    let votes: [String: String]
    let matches: [String]
    var me: KinoMember? { members.first(where: \.me) }
    var canControl: Bool { host || !locked }
    var online: [KinoMember] { members.filter(\.online) }
    var canStart: Bool { host && online.count >= 2 && online.allSatisfy { $0.ready && !$0.buffering } }
    var invitation: URL? {
        guard host, let code, KinoRoomRequest.invitation(code) == code else { return nil }
        return URL(string: "kinotix://join/" + code)
    }
    var valid: Bool {
        UUID(uuidString: room) != nil && rev >= 0 && ["match", "watch"].contains(mode) &&
        (mode == "match" || media?.valid == true) && position.isFinite && (0...86_400).contains(position) &&
        now.isFinite && at.isFinite && expires.isFinite && members.count <= 100 && me != nil &&
        items.count <= 200 && matches.count <= 200 && items.allSatisfy(KinoID.valid) && matches.allSatisfy(KinoID.valid)
    }

    func target(now: Double) -> Double {
        position + (playing ? max(0, now - at) / 1000 : 0)
    }
}

struct KinoRoomClock {
    private(set) var offset: Double = 0
    private(set) var bestRTT: Double = .infinity

    mutating func update(sent: Double, received: Double, server: Double) {
        let rtt = received - sent
        guard rtt >= 0, rtt < 15_000 else { return }
        let estimate = server - (sent + rtt / 2)
        if !bestRTT.isFinite || abs(estimate - offset) > 10_000 {
            offset = estimate
            bestRTT = rtt
        } else {
            bestRTT = min(bestRTT * 1.025 + 0.5, rtt)
            if rtt <= max(100, bestRTT * 1.8) {
                offset = offset * 0.75 + estimate * 0.25
            }
        }
    }

    static func rate(delta: Double) -> Float {
        delta > 0.2 ? 1.04 : delta < -0.2 ? 0.96 : 1
    }
}

/// AVPlayer may report .paused while playImmediately waits for HLS. Track actual time movement
/// before considering a drift seek, which would otherwise mask a stalled segment.
struct KinoRoomProgress {
    private var anchor: (wall: Double, position: Double)?
    private var started = 0.0
    private var advanced = false
    private(set) var shouldPauseRoom = false

    mutating func waiting(at wall: Double, position: Double, expected: Bool, changed: Bool,
                          playerWaiting: Bool, bufferEmpty: Bool = false) -> Bool {
        shouldPauseRoom = false
        guard expected, wall.isFinite, position.isFinite else { self = Self(); return false }
        guard !changed, let previous = anchor, wall >= previous.wall else {
            started = wall
            advanced = false
            anchor = (wall, position)
            return false
        }
        let elapsed = wall - previous.wall
        let movement = position - previous.position
        if abs(movement) >= 0.035 {
            // A seek is not proof of sustained playback.
            advanced = movement > 0 && movement <= elapsed * 1.1 + 0.12
            if !advanced { started = wall }
            anchor = (wall, position)
            return false
        }
        // Require two stationary samples and an empty buffer, or three without that evidence.
        // Allow extra time for the first frame after a countdown, resume or seek.
        let running = advanced && wall - started >= 0.65
        let threshold = running ? (playerWaiting || bufferEmpty ? 0.30 : 0.48) : 1.2
        shouldPauseRoom = elapsed >= threshold
        return playerWaiting || bufferEmpty || elapsed >= 0.32
    }
}

struct KinoRoomFailure: LocalizedError {
    let code: String
    var errorDescription: String? {
        switch code {
        case "denied": "Kein Zugang. Prüfe den Code oder bitte um eine neue Einladung."
        case "expired": "Der Raum oder die Einladung ist abgelaufen."
        case "full": "Dieser Raum ist schon voll."
        case "invalid": "Die Daten des Raums passen nicht zur aktuellen App."
        case "conflict": "Ein anderer Befehl war schneller. Der aktuelle Stand wurde übernommen."
        case "waiting": "Mindestens zwei Geräte müssen online und bereit sein."
        case "forbidden": "Diese Aktion ist nur für den Gastgeber verfügbar."
        case "limit": "Zu viele Anfragen. Warte einen Moment."
        case "login": "Melde dich unter Einstellungen mit deinem Google-Konto an."
        case "version": "Die Fassungen passen zeitlich nicht zusammen. Wähle eine andere Quelle."
        case "missing": "In deiner Mediathek fehlt eine abspielbare Fassung."
        case "ambiguous": "Mehrere Quellen passen. Wähle deinen Titel unten aus."
        case "empty": "Für eine Runde brauchst du mindestens einen Film in deiner Mediathek."
        default: "Keine Verbindung zum Raum. KinoTix versucht es erneut."
        }
    }
}

/// One serialized request stream per client. Only UI gestures enqueue transport commands.
@MainActor
final class KinoTogether: ObservableObject {
    typealias Transport = @Sendable (Data, String) async throws -> Data
    private struct Result: Decodable { let ok: Bool; let error: String? }
    @Published private(set) var state: KinoRoomState?
    @Published private(set) var status: String?
    @Published private(set) var connected = false
    @Published private(set) var sending = false
    @Published private(set) var lastRoom: String?
    @Published var invite = ""
    private var ownerID: String?
    private var generation = UUID()
    private var tail: Task<Void, Never>?
    private var reading: (id: UUID, task: Task<Void, Never>)?
    private var poll: Task<Void, Never>?
    private var clock = KinoRoomClock()
    private var lastServerResponse = Date.distantPast
    private let transport: Transport
    private var failures = 0
    private var queued = 0
    private var foreground = true
    private(set) var lastIssue: String?
    private(set) var lastRTT = 0.0
    var didChange: ((KinoRoomState?, KinoRoomState?) -> Void)?

    init(transport: @escaping Transport) { self.transport = transport }

    func configure(owner: String?, lastRoom: String?) {
        // A deep link may arrive before login. Never let an authenticated user's invite follow a sign-out.
        if let ownerID, ownerID != owner { invite = "" }
        poll?.cancel()
        reading?.task.cancel()
        reading = nil
        tail?.cancel()
        poll = nil
        tail = nil
        generation = UUID()
        let previous = state
        state = nil
        connected = false
        queued = 0
        failures = 0
        lastRTT = 0
        sending = false
        clock = KinoRoomClock()
        status = nil
        lastIssue = nil
        self.ownerID = owner
        self.lastRoom = owner != nil ? lastRoom : nil
        if previous != nil { didChange?(previous, nil) }
    }

    func scene(active: Bool) {
        foreground = active
        if !active {
            poll?.cancel()
            reading?.task.cancel()
            poll = nil
            connected = false
        } else if state != nil && poll == nil {
            beginPolling(immediate: true)
        }
    }

    var available: Bool { ownerID != nil }
    var fresh: Bool { connected && -lastServerResponse.timeIntervalSinceNow < 6 }
    var now: Double { Date.now.timeIntervalSince1970 * 1000 + clock.offset }

    func notice(_ message: String?) { status = message }

    func refresh() async {
        guard let id = state?.room ?? lastRoom else { return }
        if let reading, !reading.task.isCancelled {
            await reading.task.value
            return
        }
        // Only opening a saved room resets its lobby readiness. Polls must leave readiness intact.
        await send(KinoRoomRequest(op: .state, room: id, rejoin: state == nil ? true : nil))
    }

    func leave() async {
        guard let id = state?.room ?? lastRoom else { return }
        await send(KinoRoomRequest(op: .leave, room: id))
    }

    func forget() {
        let previous = state
        configure(owner: ownerID, lastRoom: nil)
        if previous == nil { didChange?(nil, nil) }
    }

    func control(_ op: KinoRoomRequest.Operation, position: Double? = nil, media: KinoRoomMedia? = nil,
                 locked: Bool? = nil, buffering: Bool? = nil) async {
        guard let state else { return }
        let ordered = op != .buffer || buffering == true
        await send(KinoRoomRequest(op: op, room: state.room, rev: ordered ? state.rev : nil,
                                   media: media, position: position, locked: locked, buffering: buffering))
    }

    func send(_ request: KinoRoomRequest) async {
        guard let owner = ownerID else { status = KinoRoomFailure(code: "login").localizedDescription; return }
        guard request.valid else { status = KinoRoomFailure(code: "invalid").localizedDescription; return }
        let original = generation
        let prior = tail
        let sequence = UUID()
        if request.op != .state {
            // A read-only poll can be cancelled. A mutation must finish before the next one is sent.
            reading?.task.cancel()
            queued += 1
            sending = true
        }
        let task = Task { [weak self] in
            if let prior { await prior.value }
            guard let self, original == generation, !Task.isCancelled else { return }
            defer {
                if original == generation, request.op != .state {
                    queued = max(0, queued - 1)
                    sending = queued > 0
                }
            }
            if let requested = request.room, requested != (state?.room ?? lastRoom) { return }
            if request.op == .create || request.op == .join, state != nil { return }
            let sent = Date.now.timeIntervalSince1970 * 1000
            do {
                let encoded = try JSONEncoder().encode(KinoEnvelope(p: request))
                let data = try await transport(encoded, owner)
                let received = Date.now.timeIntervalSince1970 * 1000
                guard generation == original, !Task.isCancelled else { return }
                lastRTT = max(0, received - sent)
                let outcome = try JSONDecoder().decode(Result.self, from: data)
                if !outcome.ok && outcome.error != "conflict" {
                    let issue = outcome.error ?? "invalid"
                    lastIssue = issue
                    if request.room != nil && ["expired","denied"].contains(issue) { forget() }
                    status = KinoRoomFailure(code: issue).localizedDescription
                    return
                }
                if request.op == .leave { forget(); return }
                if request.op != .state { lastIssue = nil }
                let next = try JSONDecoder().decode(KinoRoomState.self, from: data)
                guard next.valid, request.room == nil || request.room == next.room else { throw KinoRoomFailure(code: "invalid") }
                let priorState = state
                if let priorState, priorState.room == next.room, priorState.rev > next.rev { return }
                clock.update(sent: sent, received: received, server: next.now)
                if failures > 0 || request.op != .state { status = outcome.ok ? nil : KinoRoomFailure(code: "conflict").localizedDescription }
                lastServerResponse = Date.now
                failures = 0
                connected = foreground
                lastRoom = next.room
                state = next
                didChange?(priorState, next)
                if foreground, poll == nil { beginPolling() }
            } catch {
                guard generation == original, !Task.isCancelled else { return }
                failures = min(6, failures + 1)
                connected = false
                status = error is DecodingError ? KinoRoomFailure(code: "invalid").localizedDescription :
                    state == nil ? "Der KinoTix-Dienst ist gerade nicht erreichbar. Versuche es erneut." :
                    KinoRoomFailure(code: "network").localizedDescription
            }
        }
        if request.op == .state { reading = (sequence, task) }
        tail = task
        await task.value
        if reading?.id == sequence { reading = nil }
    }

    private func beginPolling(immediate: Bool = false) {
        let token = generation
        poll = Task { [weak self] in
            if immediate, !Task.isCancelled, self?.generation == token, self?.foreground == true {
                await self?.refresh()
            }
            var elapsed = 0
            while !Task.isCancelled {
                guard let self, generation == token, foreground, let current = state else { return }
                let active = current.playing || current.started == true || current.members.contains(where: \.buffering)
                let normal = active ? 780 : current.mode == "watch" ? 1_100 : 1_340
                let delay = failures > 0 ? min(8_000, 850 * (1 << failures)) : max(100, normal - elapsed)
                elapsed = 0
                do { try await Task.sleep(for: .milliseconds(delay)) } catch { return }
                guard !Task.isCancelled, generation == token, !sending else { continue }
                let started = Date.now
                await refresh()
                elapsed = Int(min(5_000, max(0, -started.timeIntervalSinceNow * 1000)))
            }
        }
    }
}
