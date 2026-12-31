import AVKit
import SwiftUI

@MainActor
final class KinoPlayerSession: ObservableObject {
    @Published private(set) var loading = true
    @Published private(set) var error: String?
    @Published private(set) var hint: String?
    @Published private(set) var current: KinoVariant
    @Published private(set) var automatic = true
    @Published private(set) var preferredHeight: Int?
    @Published private(set) var hlsLevels: [Int] = []
    @Published private(set) var audio: [AVMediaSelectionOption] = []
    @Published private(set) var subtitles: [AVMediaSelectionOption] = []
    @Published private(set) var progressSeconds: Double = 0
    @Published private(set) var duration: Double = 0
    @Published private(set) var countdown: Int?
    let player: AVPlayer
    let playback: KinoPlayback
    private weak var store: KinoStore?
    private var resumeTime: Double
    private var manualSource: String?
    private var requestedPlaying = true
    private var token = UUID()
    private var ready = false
    private var didEnd = false
    private var switching = false
    private var adaptive = KinoQualityPolicy()
    private var attempted = Set<URL>()
    private var rejected = Set<URL>()
    private var watch = KinoWatchMeter()
    private var selection = Selection()
    private var audioGroup: AVMediaSelectionGroup?
    private var subtitleGroup: AVMediaSelectionGroup?
    private var onProgress: ((Double, Double, Bool) -> Void)?
    private var timer: Task<Void, Never>?
    private var opening: Task<Void, Never>?
    private var switchingTask: Task<Void, Never>?
    private var notifications: [NSObjectProtocol] = []
    private var requestAt = 0.0
    private var lastReport: Double?
    private var lastCheck = 0.0
    private var lastExtent: (at: Double, end: Double)?
    private var lastSeek: Double = -.infinity
    private var lastRevision: Int?
    private var roomProgress = KinoRoomProgress()
    private var stalledAt: Double?
    private var reportedStall = false
    private var sentBuffer = false
    private var sendingBuffer = false
    private var lastBufferAttempt = Date.distantPast
    private var goodPlay = 0.0
    private var credited = false
    private var stopRequested = false
    private var sourceObservation = true
    private var isShared: Bool { playback.together != nil }
    private var now: TimeInterval { Date.now.timeIntervalSinceReferenceDate }
    private var expectedDuration: Double? { isShared ? store?.staged?.duration : nil }

    private struct Track {
        let name: String
        let language: String?
        init(_ option: AVMediaSelectionOption) {
            name = option.displayName
            language = option.extendedLanguageTag ?? option.locale?.identifier
        }
        func equivalent(in options: [AVMediaSelectionOption]) -> AVMediaSelectionOption? {
            let same = options.filter { language == ($0.extendedLanguageTag ?? $0.locale?.identifier) }
            return same.first { $0.displayName == name } ?? (language == nil ? nil : same.first)
        }
    }
    private struct Selection {
        var audio: Track?
        var subtitles: Track?
        var disabledSubtitles = false
    }

    init(playback: KinoPlayback, store: KinoStore) {
        self.playback = playback
        self.store = store
        current = playback.variants.first ?? KinoVariant(url: playback.url)
        resumeTime = playback.resumeTime
        if playback.together != nil, store.staged?.playback.id == playback.id, let prepared = store.staged?.player {
            player = prepared
        } else { player = AVPlayer() }
        player.automaticallyWaitsToMinimizeStalling = playback.together == nil
    }

    func start(progress: @escaping (Double, Double, Bool) -> Void) {
        if onProgress != nil { stop() }
        if store?.playback?.id == playback.id { store?.activeSession = self }
        onProgress = progress
        stopRequested = false
        attempted.removeAll()
        rejected.removeAll()
        player.isMuted = false
        if store?.staged?.player === player { store?.staged?.player = nil }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        if automatic, store?.path.expensive == true, !isShared,
           let lower = playback.variants.first(where: { current.sameCut(as: $0) && $0.height <= 720 }) { current = lower }
        open(current, initial: true, observeSource: true)
        timer = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(165)) } catch { return }
                guard let self else { return }
                tick()
            }
        }
    }

    private func clearObservers() {
        for note in notifications { NotificationCenter.default.removeObserver(note) }
        notifications.removeAll()
    }

    private func open(_ variant: KinoVariant, initial: Bool, observeSource: Bool) {
        sourceObservation = observeSource
        opening?.cancel()
        clearObservers()
        audioGroup = nil
        subtitleGroup = nil
        audio = []
        subtitles = []
        hlsLevels = []
        token = UUID()
        let active = token
        ready = false
        didEnd = false
        loading = true
        error = nil
        hint = nil
        lastReport = nil
        lastRevision = nil
        roomProgress = KinoRoomProgress()
        lastExtent = nil
        stalledAt = nil
        reportedStall = false
        requestAt = now
        goodPlay = 0
        credited = false
        current = variant
        attempted.insert(variant.url)
        watch.discontinuity()
        player.pause()
        let item: AVPlayerItem
        if initial, let existing = player.currentItem, existing.status == .readyToPlay,
           (existing.asset as? AVURLAsset)?.url == variant.url {
            item = existing
        } else {
            item = AVPlayerItem(url: variant.url)
            player.replaceCurrentItem(with: item)
        }
        item.preferredForwardBufferDuration = isShared ? 18 : 0
        notifications.append(NotificationCenter.default.addObserver(
            forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in self?.ended(active) }
        })
        notifications.append(NotificationCenter.default.addObserver(
            forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in self?.failure(active) }
        })
        notifications.append(NotificationCenter.default.addObserver(
            forName: AVPlayerItem.timeJumpedNotification, object: item, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in self?.watch.discontinuity() }
        })
        opening = Task { [weak self] in
            guard let self else { return }
            while item.status == .unknown && now - requestAt < 22 {
                do { try await Task.sleep(for: .milliseconds(100)) } catch { return }
            }
            guard active == token, !Task.isCancelled else { return }
            guard item.status == .readyToPlay else { failure(active); return }
            if let expected = expectedDuration, !Self.durationsMatch(expected, item.duration.seconds) {
                failure(active, networkFailure: true)
                return
            }
            if observeSource { log(.ready(now - requestAt, variant.height)) }
            let value = item.duration.seconds
            duration = value.isFinite && value > 0 ? value : 0
            let position = duration > 0 ? min(resumeTime, max(0, duration - 0.25)) : resumeTime
            if !isShared && position > 0.5 {
                let done = await player.seek(to: CMTime(seconds: position, preferredTimescale: 600),
                                             toleranceBefore: .zero, toleranceAfter: .zero)
                guard active == token, !Task.isCancelled else { return }
                guard done else { failure(active, networkFailure: true); return }
            }
            lastReport = player.currentTime().seconds
            ready = true
            switching = false
            loading = false
            adaptive.reset(at: now)
            if isShared { syncRoom() }
            else if requestedPlaying { player.play() }
            await prepareTracks(item, active: active)
        }
    }

    static func durationsMatch(_ first: Double, _ second: Double) -> Bool {
        first > 0 && second > 0 && first.isFinite && second.isFinite && abs(first - second) <= min(2, max(0.5, first * 0.001))
    }

    private func prepareTracks(_ item: AVPlayerItem, active: UUID) async {
        let sound = try? await item.asset.loadMediaSelectionGroup(for: .audible)
        let text = try? await item.asset.loadMediaSelectionGroup(for: .legible)
        guard active == token, !Task.isCancelled else { return }
        audioGroup = sound
        subtitleGroup = text
        audio = sound?.options ?? []
        subtitles = text?.options ?? []
        if let sound {
            let selected = selection.audio?.equivalent(in: audio)
            if let selected { item.select(selected, in: sound) }
            else if selection.audio == nil, let de = audio.first(where: {
                KinoID.language($0.extendedLanguageTag ?? $0.locale?.identifier ?? "") == "de"
            }) { item.select(de, in: sound) }
        }
        if let text {
            if selection.disabledSubtitles { item.select(nil, in: text) }
            else if let selected = selection.subtitles?.equivalent(in: subtitles) { item.select(selected, in: text) }
        }
        var tags = audio.compactMap { $0.extendedLanguageTag ?? $0.locale?.identifier }
        if tags.isEmpty, let tracks = try? await item.asset.loadTracks(withMediaType: .audio) {
            for track in tracks.prefix(16) {
                if let tag = try? await track.load(.languageCode) { tags.append(tag) }
            }
        }
        guard active == token, !Task.isCancelled else { return }
        if let tag = current.language { tags.append(tag) }
        store?.learnPlaybackFacts(playback, duration: duration, languages: tags)
        if current.isAdaptive, let asset = item.asset as? AVURLAsset,
           let variants = try? await asset.load(.variants), active == token, !Task.isCancelled {
            hlsLevels = Array(Set(variants.compactMap { variant in
                guard let size = variant.videoAttributes?.presentationSize, size.height.isFinite, size.height > 0 else { return nil }
                return Int(size.height)
            })).sorted(by: >)
            configureAdaptive()
        }
    }

    func chooseTrack(_ option: AVMediaSelectionOption?, audio: Bool) {
        guard let group = audio ? audioGroup : subtitleGroup else { return }
        player.currentItem?.select(option, in: group)
        if audio { selection.audio = option.map(Track.init) }
        else { selection.subtitles = option.map(Track.init); selection.disabledSubtitles = option == nil }
    }

    private func preserveTracks() {
        guard let item = player.currentItem else { return }
        if let audioGroup, let selected = item.currentMediaSelection.selectedMediaOption(in: audioGroup) {
            selection.audio = Track(selected)
        }
        if let subtitleGroup {
            let option = item.currentMediaSelection.selectedMediaOption(in: subtitleGroup)
            selection.subtitles = option.map(Track.init)
            selection.disabledSubtitles = option == nil
        }
    }

    func chooseAuto() {
        automatic = true
        preferredHeight = nil
        adaptive.reset(at: now)
        configureAdaptive()
    }

    func chooseHLS(_ height: Int) {
        automatic = false
        preferredHeight = height
        configureAdaptive()
    }

    private func configureAdaptive() {
        guard let item = player.currentItem, current.isAdaptive else { return }
        if automatic || preferredHeight == nil {
            item.preferredMaximumResolution = .zero
            item.preferredPeakBitRate = 0
        } else if let level = preferredHeight {
            item.preferredMaximumResolution = CGSize(width: CGFloat(level) * 2.4, height: CGFloat(level))
            item.preferredPeakBitRate = KinoQualityPolicy.estimatedMbps(level) * 1_250_000
        }
    }

    func choose(_ variant: KinoVariant, source: Bool) {
        guard !switching, playback.variants.contains(variant),
              source || current.sameCut(as: variant) else { return }
        if current.url != variant.url {
            transition(to: variant, quality: !source, manual: true)
        } else if source {
            manualSource = variant.source
        } else {
            automatic = false
            preferredHeight = variant.height
        }
    }

    var qualities: [KinoVariant] {
        playback.variants.filter { current.sameCut(as: $0) }
    }

    var sources: [KinoVariant] {
        var seen: Set<Int> = []
        return playback.variants.filter { seen.insert($0.group).inserted }
    }

    private func transition(to variant: KinoVariant, quality: Bool, manual: Bool) {
        guard !switching, variant.url != current.url, !stopRequested else { return }
        if quality && !current.sameCut(as: variant) { return }
        switching = true
        let active = token
        switchingTask?.cancel()
        switchingTask = Task { [weak self] in
            guard let self else { return }
            if duration > 0 {
                let asset = AVURLAsset(url: variant.url)
                let candidate = try? await asset.load(.duration)
                guard active == token, !Task.isCancelled else { return }
                guard let seconds = candidate?.seconds, Self.durationsMatch(duration, seconds) else {
                    switching = false
                    rejected.insert(variant.url)
                    if manual { hint = "Diese Fassung hat eine andere Laufzeit oder ist nicht erreichbar." }
                    if !ready { failure(active, networkFailure: true) }
                    return
                }
            }
            if manual {
                if quality {
                    automatic = false
                    preferredHeight = variant.height
                } else {
                    manualSource = variant.source
                    if !automatic && !variant.isAdaptive { preferredHeight = variant.height }
                }
            }
            let at = player.currentTime().seconds
            if ready, at.isFinite, at >= 0 {
                if !isShared { requestedPlaying = player.timeControlStatus != .paused }
                resumeTime = at
                save()
            }
            preserveTracks()
            open(variant, initial: false, observeSource: !quality)
        }
    }

    private func log(_ event: KinoSourceStats.Observation) {
        guard !current.url.isFileURL && UIApplication.shared.applicationState == .active else { return }
        store?.observe(event, for: current.source, playbackID: playback.id)
    }

    private func failure(_ active: UUID, networkFailure: Bool = false) {
        guard active == token, !stopRequested, error == nil else { return }
        if switching && ready { return }
        let code = (player.currentItem?.error as NSError?)?.code
        let connectivity = networkFailure || store?.path.online == false ||
            [NSURLErrorNotConnectedToInternet, NSURLErrorDataNotAllowed, NSURLErrorNetworkConnectionLost,
             NSURLErrorInternationalRoamingOff, NSURLErrorCancelled].contains(code ?? 0)
        if !connectivity && sourceObservation { log(.failed) }
        save()
        let at = player.currentTime().seconds
        if at.isFinite, at > 0 { resumeTime = at }
        ready = false
        switching = false
        rejected.insert(current.url)
        if !connectivity || networkFailure {
            let eligible = playback.variants.filter { variant in
                !attempted.contains(variant.url) && !rejected.contains(variant.url) &&
                    (manualSource == nil || variant.source == manualSource) &&
                    (automatic || preferredHeight == nil || variant.height == preferredHeight || variant.isAdaptive) &&
                    (current.language == nil || variant.language == current.language) &&
                    (current.edition == nil || variant.edition == current.edition)
            }
            if let next = eligible.first(where: { $0.source != current.source && $0.height == current.height })
                ?? eligible.first(where: { $0.source != current.source }) ?? eligible.first {
                transition(to: next, quality: false, manual: false)
                return
            }
        }
        loading = false
        error = connectivity && !networkFailure ? "Keine Netzwerkverbindung. Prüfe WLAN oder mobile Daten." :
            "Die Datei oder der Videolink ist gerade nicht abspielbar."
        if isShared, let room = store?.room, let state = room.state, state.media == playback.together {
            Task { await room.send(KinoRoomRequest(op: .ready, room: state.room, media: state.media, ready: false)) }
        }
    }

    private func tick() {
        guard !stopRequested, ready, let item = player.currentItem, let store else { return }
        if item.status == .failed { failure(token); return }
        let roomWaiting = isShared && syncRoom()
        let at = now
        let position = player.currentTime().seconds
        let live = player.timeControlStatus == .playing && !didEnd && UIApplication.shared.applicationState == .active
        if store.features.collecting {
            watch.sample(wall: Date.now.timeIntervalSince1970, position: position,
                         rate: Double(player.rate), advancing: live)
            if let segment = watch.take(flush: !live) { store.addWatch(playback, segment: segment) }
        } else { watch = KinoWatchMeter() }
        guard position.isFinite, !didEnd else { return }
        if item.duration.isNumeric && item.duration.seconds.isFinite && duration == 0 { duration = item.duration.seconds }
        if isShared && abs(progressSeconds - position) > 0.18 { progressSeconds = position }
        if !isShared && player.timeControlStatus == .paused && requestedPlaying { save() }
        if !isShared { requestedPlaying = player.timeControlStatus != .paused }
        if abs(position - (lastReport ?? 0)) >= 4 { save() }
        if live, !credited {
            goodPlay += min(0.165, max(0, position))
            if goodPlay > 10 { credited = true; log(.played) }
        }
        let waiting = isShared ? roomWaiting : player.timeControlStatus == .waitingToPlayAtSpecifiedRate
        if waiting {
            if stalledAt == nil { stalledAt = at }
            if let stalledAt, !reportedStall, isShared ? roomProgress.shouldPauseRoom : at - stalledAt > 1.4 {
                reportedStall = true
                adaptive.interrupted(at: at)
            }
            if isShared, reportedStall, !sentBuffer, -lastBufferAttempt.timeIntervalSinceNow > 2 {
                sendBuffer(true)
            }
        } else if let stalledAt {
            if reportedStall, live || isShared { log(.stalled(at - stalledAt)) }
            self.stalledAt = nil
            reportedStall = false
        }
        if at - lastCheck > 1 || sentBuffer {
            lastCheck = at
            let end = item.loadedTimeRanges.compactMap { value -> Double? in
                let range = value.timeRangeValue
                guard range.start.seconds <= position + 0.3, range.end.seconds >= position else { return nil }
                return range.end.seconds
            }.max() ?? position
            let buffer = max(0, end - position)
            if isShared && !waiting && (sentBuffer || store.room.state?.me?.buffering == true) &&
                (buffer >= 3 || buffer > 0.35 && item.isPlaybackLikelyToKeepUp ||
                 duration > 0 && duration - position <= buffer + 0.25) {
                sendBuffer(false)
            }
            autoAdjust(item: item, buffer: buffer, end: end, advancing: live)
        }
    }

    private func autoAdjust(item: AVPlayerItem, buffer: Double, end: Double, advancing: Bool) {
        guard automatic, !current.isAdaptive, !switching, current.height > 0,
              store?.path.online == true, now - lastSeek > 4, duration - player.currentTime().seconds > 10 else { return }
        let available = qualities.filter { !rejected.contains($0.url) }
        guard available.count > 1 else { return }
        let at = now
        var mbps: Double?
        if let rate = item.accessLog()?.events.last?.observedBitrate, rate.isFinite, rate > 0 {
            mbps = rate / 1_000_000
        } else if let lastExtent, end >= lastExtent.end, at - lastExtent.at >= 0.4 {
            // Progressive streams often omit an access log. Estimate delivery from the buffered time gained.
            let delivered = (end - lastExtent.end) / (at - lastExtent.at)
            if delivered > 0 && delivered < 60 { mbps = delivered * KinoQualityPolicy.estimatedMbps(current.height) }
        }
        lastExtent = (at, end)
        let target = adaptive.evaluate(now: at, levels: available.map(\.height), current: current.height,
                                       buffer: buffer, mbps: mbps, advancing: advancing)
        guard target != current.height, let next = available.first(where: { $0.height == target }) else { return }
        transition(to: next, quality: true, manual: false)
    }

    private func sendBuffer(_ buffering: Bool) {
        guard isShared, let room = store?.room, room.fresh, !sendingBuffer, let state = room.state,
              state.media == playback.together, sentBuffer != buffering || state.me?.buffering != buffering else { return }
        // Capture the exact player clock and room revision together, before waiting for a queued command.
        let measured = player.currentTime().seconds
        let position = max(0, min(duration, measured.isFinite ? measured : progressSeconds))
        let request = KinoRoomRequest(op: .buffer, room: state.room, rev: buffering ? state.rev : nil,
                                      position: position, buffering: buffering)
        sendingBuffer = true
        lastBufferAttempt = Date.now
        Task {
            await room.send(request)
            sendingBuffer = false
            sentBuffer = room.state?.me?.buffering == true
            if !buffering && !sentBuffer { lastBufferAttempt = .distantPast }
        }
    }

    func transport(_ op: KinoRoomRequest.Operation, at position: Double? = nil) {
        guard let room = store?.room, room.fresh, room.state?.canControl == true, !room.sending,
              room.state?.media == playback.together else { return }
        let seconds = max(0, min(duration, position ?? player.currentTime().seconds))
        Task { await room.control(op, position: seconds) }
    }

    @discardableResult
    private func syncRoom() -> Bool {
        guard let room = store?.room, let state = room.state, room.fresh,
              state.media == playback.together, state.me?.ready == true else {
            player.pause()
            countdown = nil
            roomProgress = KinoRoomProgress()
            return false
        }
        let serverTime = room.now
        let hold = state.playing && serverTime < state.at
        let counter: Int? = hold ? max(1, Int(ceil((state.at - serverTime) / 1000))) : nil
        if countdown != counter { countdown = counter }
        let current = player.currentTime().seconds
        let target = min(duration, state.target(now: serverTime))
        guard current.isFinite && target.isFinite else { return false }
        let delta = target - current
        if !state.playing || hold || target >= duration {
            if player.timeControlStatus != .paused { player.pause() }
        }
        if didEnd, target < duration - 0.5 { didEnd = false }
        if target >= duration && !didEnd { ended(token); return false }
        let changed = lastRevision != state.rev
        let waiting = roomProgress.waiting(at: now, position: current,
                                           expected: state.playing && !hold && !didEnd, changed: changed,
                                           playerWaiting: player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
                                           bufferEmpty: player.currentItem?.isPlaybackBufferEmpty == true)
        let buffering = sentBuffer || state.me?.buffering == true
        if (abs(delta) > 0.8 || (changed && !state.playing && abs(delta) > 0.12)) &&
            (changed || now - lastSeek > 1.4) && !waiting && !reportedStall && !buffering {
            lastSeek = now
            watch.discontinuity()
            player.seek(to: CMTime(seconds: max(0, target), preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        }
        if changed && !state.playing { save() }
        lastRevision = state.rev
        guard state.playing, !hold, target < duration, !didEnd else { return false }
        let rate = abs(delta) > 0.8 ? 1 : KinoRoomClock.rate(delta: delta)
        if player.timeControlStatus == .paused && (!waiting || player.currentItem?.isPlaybackBufferEmpty == false) {
            player.playImmediately(atRate: rate)
        }
        else if player.timeControlStatus == .playing && player.rate != rate { player.rate = rate }
        return waiting
    }

    private func ended(_ active: UUID) {
        guard active == token, !didEnd, ready else { return }
        didEnd = true
        flushWatch()
        report(finished: true)
    }

    private func flushWatch() {
        watch.discontinuity()
        if let segment = watch.take(flush: true) { store?.addWatch(playback, segment: segment) }
    }

    func save() {
        if !didEnd { report(finished: false) }
    }

    func stop() {
        guard !stopRequested else { return }
        stopRequested = true
        if store?.activeSession === self { store?.activeSession = nil }
        flushWatch()
        save()
        token = UUID()
        ready = false
        timer?.cancel()
        opening?.cancel()
        switchingTask?.cancel()
        player.pause()
        clearObservers()
        onProgress = nil
        player.replaceCurrentItem(with: nil)
    }

    private func report(finished: Bool) {
        guard ready, let item = player.currentItem, item.status == .readyToPlay else { return }
        let duration = item.duration.seconds
        let seconds = finished ? duration : player.currentTime().seconds
        guard duration.isFinite, duration > 0, seconds.isFinite, seconds >= 0 else { return }
        let position = min(seconds, duration)
        if !finished, let lastReport, abs(lastReport - position) < 0.15 { return }
        guard finished || position >= 1 || resumeTime >= 1 else { return }
        lastReport = position
        resumeTime = finished ? 0 : position
        onProgress?(position, duration, finished)
    }
}

struct KinoQualityMenu: View {
    @ObservedObject var session: KinoPlayerSession
    var body: some View {
        Menu {
            Section("Qualität") {
                Button(session.automatic ? "✓ Automatisch" : "Automatisch") { session.chooseAuto() }
                ForEach(session.qualities) { variant in
                    let selected = !session.automatic && variant.url == session.current.url
                    Button((selected ? "✓ " : "") + variant.label) { session.choose(variant, source: false) }
                }
                ForEach(session.hlsLevels, id: \.self) { height in
                    Button((session.preferredHeight == height ? "✓ " : "") + "Bis \(height)p") { session.chooseHLS(height) }
                }
            }
            if session.sources.count > 1 {
                Section("Quelle") {
                    ForEach(session.sources) { variant in
                        let selected = session.current.group == variant.group
                        Button((selected ? "✓ " : "") + "Quelle \(variant.group + 1) · \(variant.label)") {
                            session.choose(variant, source: true)
                        }
                    }
                }
            }
            if session.audio.count > 1 {
                Menu("Tonspur") {
                    ForEach(session.audio.indices, id: \.self) { index in
                        let option = session.audio[index]
                        Button(option.displayName) { session.chooseTrack(option, audio: true) }
                    }
                }
            }
            if !session.subtitles.isEmpty {
                Menu("Untertitel") {
                    Button("Aus") { session.chooseTrack(nil, audio: false) }
                    ForEach(session.subtitles.indices, id: \.self) { index in
                        let option = session.subtitles[index]
                        Button(option.displayName) { session.chooseTrack(option, audio: false) }
                    }
                }
            }
        } label: {
            Image(systemName: "slider.horizontal.3").frame(width: 32, height: 40)
        }.buttonStyle(.bordered)
        .accessibilityLabel("Qualität und Quelle")
        .accessibilityValue(session.error ?? (session.loading ? "Wird geladen" : "Laufzeit \(kinoTime(session.duration))"))
        .accessibilityIdentifier("quality-menu")
    }
}

struct KinoSharedControls: View {
    @ObservedObject var room: KinoTogether
    @ObservedObject var session: KinoPlayerSession
    @State private var dragging = false
    @State private var value = 0.0

    var body: some View {
        VStack(spacing: 5) {
            if let state = room.state {
                HStack(spacing: 7) {
                    Image(systemName: room.fresh ? "person.2.fill" : "wifi.exclamationmark").foregroundStyle(room.fresh ? .mint : .orange)
                    Text(room.fresh ? "\(state.online.count) online" : "Verbinde …")
                    if !state.canControl { Image(systemName: "lock.fill"); Text("Gastgeber steuert") }
                    Spacer()
                    if let countdown = session.countdown { Text("Start in \(countdown)").bold() }
                    else if state.members.contains(where: \.buffering) { Text("Lädt nach …") }
                }.font(.footnote)
                HStack {
                    Text(kinoTime(dragging ? value : session.progressSeconds))
                    Slider(value: Binding(get: { dragging ? value : session.progressSeconds }, set: { value = $0 }),
                           in: 0...max(1, session.duration), onEditingChanged: { editing in
                        if editing { value = session.progressSeconds }
                        else { session.transport(.seek, at: value) }
                        dragging = editing
                    }).disabled(!state.canControl || !room.fresh)
                        .accessibilityLabel("Gemeinsame Position")
                    Text(kinoTime(session.duration))
                }.font(.caption.monospacedDigit())
                HStack(spacing: 34) {
                    Button { session.transport(.seek, at: session.progressSeconds - 10) } label: { Image(systemName: "gobackward.10") }
                    Button { session.transport(state.playing ? .pause : .play) } label: {
                        Image(systemName: state.playing ? "pause.fill" : "play.fill")
                    }.accessibilityIdentifier("room-pause")
                    Button { session.transport(.seek, at: session.progressSeconds + 10) } label: { Image(systemName: "goforward.10") }
                }
                .font(.title2).frame(minHeight: 42)
                .disabled(!state.canControl || !room.fresh || room.sending || session.loading || session.countdown != nil)
            }
            if let note = room.status ?? session.hint { Text(note).font(.footnote).foregroundStyle(KinoColors.muted) }
        }.padding(.horizontal, 18)
    }
}
