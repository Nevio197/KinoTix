import AVFoundation
import Foundation
import SwiftUI

extension AVPlayerItem {
    /// HLS can expose a real video track on the playing item while the URL asset has no track list.
    /// Duration, playlist extension and a nonempty audio track are insufficient evidence of video.
    @MainActor
    func kinoHasVideoTrack() async -> Bool {
        guard status == .readyToPlay, !Task.isCancelled else { return false }
        func activeVideo() -> Bool {
            tracks.contains { $0.isEnabled && $0.assetTrack?.mediaType == .video }
        }
        if activeVideo() { return true }
        if let video = try? await asset.loadTracks(withMediaType: .video), !video.isEmpty {
            return status == .readyToPlay && !Task.isCancelled
        }
        // Track selection may finish just after readyToPlay. Keep this grace period bounded
        // so an audio-only source cannot hold up the next candidate indefinitely.
        for _ in 0..<12 {
            do { try await Task.sleep(for: .milliseconds(85)) } catch { return false }
            guard status == .readyToPlay, !Task.isCancelled else { return false }
            if activeVideo() { return true }
        }
        return false
    }
}

@MainActor
final class KinoStagedPlayer {
    let playback: KinoPlayback
    let duration: Double
    var player: AVPlayer?
    var otherSources: [KinoVariant] {
        var seen = Set(playback.variants.prefix(1).map(\.group))
        return playback.variants.dropFirst().filter { seen.insert($0.group).inserted }
    }

    private init(playback: KinoPlayback, player: AVPlayer, duration: Double) {
        self.playback = playback
        self.player = player
        self.duration = duration
    }

    static func prepare(title: KinoTitle, episode: KinoEpisode, media: KinoRoomMedia,
                        candidates: [KinoVariant]) async throws -> KinoStagedPlayer {
        for candidate in candidates.prefix(8) {
            try Task.checkCancellation()
            let item = AVPlayerItem(url: candidate.url)
            let player = AVPlayer(playerItem: item)
            player.isMuted = true
            item.preferredForwardBufferDuration = 6
            // Do not signal readiness from metadata or a saved position alone.
            for _ in 0..<135 {
                try await Task.sleep(for: .milliseconds(85))
                if item.status == .failed { break }
                guard item.status == .readyToPlay, item.duration.isNumeric,
                      item.duration.seconds.isFinite, (1...86400).contains(item.duration.seconds) else { continue }
                guard await item.kinoHasVideoTrack() else { break }
                let remaining = [candidate] + candidates.filter { $0.url != candidate.url }
                let playback = KinoPlayback(title: title, episode: episode, url: candidate.url, resumeTime: 0,
                                            variants: remaining, together: media)
                return KinoStagedPlayer(playback: playback, player: player, duration: item.duration.seconds)
            }
            player.replaceCurrentItem(with: nil)
        }
        throw KinoRoomFailure(code: "missing")
    }
}

extension KinoStore {
    func variants(for detail: KinoDetail, episode: KinoEpisode) async throws -> [KinoVariant] {
        guard !isBlocked(detail.title) else { throw KinoCatalogConflict() }
        guard let catalogID = detail.title.catalogID else {
            guard let url = episode.links.first else { return [] }
            return [KinoVariant(url: url)]
        }
        guard let catalog = catalogs.first(where: { $0.id == catalogID }) else { return [] }
        let snapshot = coverScope
        let candidates = try await client.variants(episode, in: catalog).filter { variant in
            if let language = variant.language, detail.title.facts?.excludedAudio?.contains(language) == true { return false }
            if let language = variant.language, let languages = detail.title.facts?.languages,
               !languages.isEmpty, !languages.contains(language) { return false }
            if let edition = variant.edition, let expected = detail.title.facts?.edition,
               KinoID.normalize(edition) != KinoID.normalize(expected) { return false }
            return variant.url != detail.title.facts?.trailer
        }
        guard snapshot == coverScope, catalogs.contains(catalog) else { throw CancellationError() }
        guard !isBlocked(detail.title) else { throw KinoCatalogConflict() }
        launches += 1
        return KinoSourceStats.ranked(candidates, stats: features.sources, now: Date.now.timeIntervalSince1970,
                                      preferred: nil, explore: launches.isMultiple(of: 12))
    }

    func observe(_ event: KinoSourceStats.Observation, for source: String, playbackID: UUID) {
        guard playback?.id == playbackID, source.count == 64, path.online else { return }
        var stats = features.sources[source] ?? KinoSourceStats()
        stats.observe(event, at: Date.now.timeIntervalSince1970, offline: false)
        features.sources[source] = stats
        saveFeatures()
    }

    func startRoom(_ title: KinoTitle, episode: KinoEpisode) async {
        selectedTab = 3
        guard canSync else { room.notice(KinoRoomFailure(code: "login").localizedDescription); return }
        guard room.state == nil else { room.notice("Verlasse erst den aktuellen Raum."); return }
        guard !isBlocked(title), let media = KinoRoomMedia(title, episode) else {
            room.notice("Diesem Titel fehlt eine eindeutige Kennung.")
            return
        }
        candidate = title
        await room.send(KinoRoomRequest(op: .create, mode: "watch", media: media))
        if room.state == nil { candidate = nil }
    }

    func acceptInvitation(_ url: URL) {
        guard let code = KinoRoomRequest.invitation(url.absoluteString) else { return }
        room.invite = code
        selectedTab = 3
        // Explicit confirmation is still required before joining a room or sharing candidate IDs.
        if room.state != nil { room.notice("Verlasse den aktuellen Raum, um der Einladung zu folgen.") }
    }

    var movieChoices: [(key: String, value: KinoTitle)] {
        var seen: Set<String> = []
        var films: [(key: String, value: KinoTitle)] = []
        let available = allAvailable.filter { !$0.isSeries }
        let verifiedAliases = Set(available.compactMap { title in
            KinoID.imdb(title.facts?.imdb) == nil ? nil : title.alias
        })
        for title in available {
            guard let id = title.identity, !verifiedAliases.contains(id), seen.insert(id).inserted else { continue }
            films.append((id, title))
            if films.count == 200 { break }
        }
        return films
    }

    func startMatching() async {
        let ids = movieChoices.map(\.key)
        guard !ids.isEmpty else { room.notice(KinoRoomFailure(code: "empty").localizedDescription); return }
        await room.send(KinoRoomRequest(op: .create, mode: "match", items: ids))
    }

    /// Validate only the selected source. Never crawl the whole catalog to populate a room.
    func confirmedMovie(_ title: KinoTitle, key: String) async -> KinoTitle? {
        guard !isBlocked(title), !title.isSeries, title.identity == key,
              let resolved = try? await detail(title), !resolved.title.isSeries,
              resolved.episodes.count == 1, !isBlocked(resolved.title), resolved.title.identity == key else { return nil }
        return resolved.title
    }

    func respondToMatch(_ title: KinoTitle, key: String, in id: String, vote: String? = nil) async {
        let scope = coverScope
        func current() -> Bool {
            !Task.isCancelled && scope == coverScope && room.state?.room == id && room.state?.mode == "match"
        }
        guard current() else { return }
        if vote == "yes" || vote == nil {
            let checked = await confirmedMovie(title, key: key)
            guard current() else { return }
            guard let checked else {
                let keys = movieChoices.map(\.key)
                if !keys.contains(key) { await room.send(KinoRoomRequest(op: .items, room: id, items: keys)) }
                if current() { room.notice("Der Film konnte nicht bestätigt werden. Aktualisiere deine Auswahl.") }
                return
            }
            if vote == nil {
                guard room.state?.matches.contains(key) == true else { return }
                candidate = checked
                await room.send(KinoRoomRequest(op: .watch, room: id, id: key))
                if current() { candidate = nil }
                return
            }
        }
        if room.state?.items.contains(key) == true {
            await room.send(KinoRoomRequest(op: .vote, room: id, id: key, vote: vote))
        }
    }

    func joinRoom() async {
        guard let code = KinoRoomRequest.invitation(room.invite) else {
            room.notice("Gib den zwölfstelligen Code ein oder füge einen KinoTix-Link ein.")
            return
        }
        await room.send(KinoRoomRequest(op: .join, code: code, items: movieChoices.map(\.key)))
        if room.state != nil { room.invite = "" }
    }

    func roomChanged(from previous: KinoRoomState?, to current: KinoRoomState?) {
        let changed = previous?.room != current?.room || previous?.media != current?.media
        if features.room != current?.room {
            features.room = current?.room
            saveFeatures()
        }
        if changed || current == nil {
            if playback?.together != nil { presentRoomPlayback(nil) }
            readinessTask?.cancel()
            readinessTask = nil
            roomHidden = false
            preparingRoom = false
            staged = nil
            pendingReady = false
            roomError = nil
            roomTitle = nil
            roomChoices = []
        }
        guard let state = current, state.mode == "watch", let media = state.media else { return }
        if changed {
            selectedTab = 3
            let selected = candidate
            candidate = nil
            let choices = allAvailable.filter(media.matches)
            roomChoices = choices
            if let selected, !isBlocked(selected), media.matches(selected) {
                checkRoomSource(selected)
            } else if choices.count == 1, let title = choices.first {
                checkRoomSource(title)
            } else if choices.isEmpty, let known = KinoIndex.shared.name(for: media.id) {
                let scope = coverScope
                readinessTask = Task {
                    let results = await search(known)
                    guard !Task.isCancelled, room.state?.media == media, scope == coverScope else { return }
                    let verified = results.filter(media.matches)
                    roomChoices = verified
                    if verified.count == 1, let title = verified.first { checkRoomSource(title) }
                    else { await reportMissing(ambiguous: verified.count > 1, state: state) }
                }
            } else {
                readinessTask = Task { await reportMissing(ambiguous: choices.count > 1, state: state) }
            }
        } else if state.me?.reason == "recheck", state.started != true, !state.playing, !pendingReady,
                  !preparingRoom, let staged {
            // After a long gap or a host cut change, verify the local source again before opting in.
            checkRoomSource(staged.playback.title, preferredSource: staged.playback.variants.first?.group)
        } else if pendingReady, !preparingRoom, let staged, state.host || state.members.contains(where: { $0.host && $0.ready }) {
            pendingReady = false
            preparingRoom = true
            readinessTask = Task {
                defer { if !Task.isCancelled, self.staged === staged { preparingRoom = false } }
                await signalReady(staged, state: state)
            }
        }
        if let staged, staged.playback.together == media, state.me?.ready == true,
           !roomHidden && (state.started == true || state.playing) {
            presentRoomPlayback(staged.playback)
        }
    }

    func checkRoomSource(_ title: KinoTitle, preferredSource: Int? = nil) {
        guard let state = room.state, let media = state.media, state.mode == "watch" else { return }
        readinessTask?.cancel()
        roomError = nil
        roomTitle = title
        staged = nil
        preparingRoom = true
        pendingReady = false
        roomHidden = false
        let scope = coverScope
        readinessTask = Task {
            defer { if !Task.isCancelled && coverScope == scope { preparingRoom = false } }
            do {
                let detail = try await detail(title)
                guard let episode = media.episode(in: detail) else { throw KinoRoomFailure(code: "version") }
                var candidates = try await variants(for: detail, episode: episode)
                if let source = preferredSource {
                    let preferred = candidates.filter { $0.group == source }
                    guard !preferred.isEmpty else { throw KinoRoomFailure(code: "missing") }
                    candidates = preferred + candidates.filter { $0.group != source }
                }
                let result = try await KinoStagedPlayer.prepare(title: detail.title, episode: episode, media: media,
                                                               candidates: candidates)
                try Task.checkCancellation()
                guard scope == coverScope, room.state?.room == state.room, room.state?.media == media else { return }
                guard !isBlocked(result.playback.title) else { throw KinoCatalogConflict() }
                roomTitle = detail.title
                staged = result
                await signalReady(result, state: state)
            } catch {
                guard !Task.isCancelled, scope == coverScope else { return }
                await reportMissing(ambiguous: false, state: state)
                if let known = error as? KinoRoomFailure { roomError = known.localizedDescription }
            }
        }
    }

    private func signalReady(_ staged: KinoStagedPlayer, state: KinoRoomState) async {
        guard !Task.isCancelled, let media = state.media, room.state?.room == state.room, room.state?.media == media,
              self.staged === staged else { return }
        let edition = staged.playback.variants.first?.edition.map { KinoID.sha(KinoID.normalize($0)) } ?? staged.playback.title.editionHash
        await room.send(KinoRoomRequest(op: .ready, room: state.room, media: media, ready: true,
                                        duration: staged.duration, edition: edition))
        guard !Task.isCancelled, self.staged === staged else { return }
        pendingReady = room.lastIssue == "waiting" || !room.connected
        if room.state?.me?.reason == "version" { roomError = KinoRoomFailure(code: "version").localizedDescription }
        if room.state?.me?.ready == true { roomError = nil }
    }

    func reportMissing(ambiguous: Bool, state: KinoRoomState) async {
        guard !Task.isCancelled, room.state?.room == state.room, room.state?.media == state.media else { return }
        roomError = KinoRoomFailure(code: ambiguous ? "ambiguous" : "missing").localizedDescription
        await room.send(KinoRoomRequest(op: .ready, room: state.room, media: state.media, ready: false))
    }

    func setHome(_ prefs: KinoHomePreferences) {
        guard prefs.valid else { return }
        var updated = prefs
        updated.updated = max(features.home.updated + 1, now())
        features.home = updated
        saveFeatures()
        queueFeatures()
    }

    func queueFeatures() {
        guard canSync, profilePending == nil else { return }
        profilePending = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
            self?.profilePending = nil
            await self?.syncFeatures()
        }
    }

    func syncFeatures() async {
        guard let accountID = owner?.id, canSync, !profileSyncing else { return }
        profileSyncing = true
        defer { profileSyncing = false }
        let scope = coverScope
        do {
            repeat {
                let pending = features.pending()
                let body = try JSONEncoder().encode(KinoEnvelope(p: pending))
                let data = try await account.feature(.profile, body: body, ownerID: accountID)
                guard scope == coverScope, owner?.id == accountID else { return }
                let next = try JSONDecoder().decode(KinoFeatures.Download.self, from: data)
                guard next.ok else { throw KinoRoomFailure(code: "invalid") }
                let cursor = features.cursor, pendingCount = features.outbox.count
                features.merge(next, sent: pending)
                saveFeatures()
                let more = next.more == true && features.cursor > cursor
                let pendingEvents = features.collecting && !features.outbox.isEmpty && features.outbox.count < pendingCount
                if !more && !pendingEvents { break }
            } while !Task.isCancelled
        } catch {
            guard scope == coverScope else { return }
            feedback("Der Profilabgleich wartet auf eine Verbindung. Die Änderungen bleiben auf dem iPhone.")
        }
    }
}
