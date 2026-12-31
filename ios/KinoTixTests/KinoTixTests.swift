import AVFoundation
import Foundation
import UIKit
import XCTest
@testable import KinoTix

final class KinoTixTests: XCTestCase {
    func testInvitationParser() {
        XCTAssertEqual(KinoRoomRequest.invitation("Kinotix://join/012345ABCDEF"), "012345ABCDEF")
        XCTAssertEqual(KinoRoomRequest.invitation("0123-45ab-cdef"), "012345ABCDEF")
        XCTAssertNil(KinoRoomRequest.invitation("https://invalid.example/join/012345ABCDEF"))
        XCTAssertNil(KinoRoomRequest.invitation("kinotix://join/012345ABCDEF?extra=1"))
        XCTAssertNil(KinoRoomRequest.invitation("kinotix://join/012345ABCDE"))
        XCTAssertNil(KinoRoomRequest.invitation("kinotix://join/012345ABCDEG"))
    }

    func testIdentityAndPrivateRoomPayload() throws {
        let url = try XCTUnwrap(URL(string: "https://media.invalid.example/private.mp4?token=private"))
        let film = KinoTitle(id: "not-public", name: "Die Straße (2025)", poster: nil, provider: "privat",
                             isSeries: false, catalogID: nil, url: url, facts: KinoFacts(imdb: "tt1234567"))
        let episode = KinoEpisode(id: "not-public", season: 1, number: 1, links: [url])
        let media = try XCTUnwrap(KinoRoomMedia(film, episode))
        XCTAssertEqual(media.id, "tt1234567")
        XCTAssertEqual(media.alias, "n" + KinoID.sha("diestrasse|2025"))
        XCTAssertEqual(media.episode, 0)
        XCTAssertEqual(media.season, 0)
        var other = film
        other.facts?.imdb = "tt1234568"
        XCTAssertFalse(media.matches(other))
        let request = KinoRoomRequest(op: .create, mode: "watch", media: media)
        XCTAssertTrue(request.valid)
        let payload = String(decoding: try JSONEncoder().encode(KinoEnvelope(p: request)), as: UTF8.self)
        for value in ["privat", "Die Straße", "not-public", "token", "http", "url"] {
            XCTAssertFalse(payload.contains(value))
        }
    }

    func testMeterNoPausedOrSkippedTime() {
        var meter = KinoWatchMeter()
        for step in 0...20 {
            meter.sample(wall: 2000 + Double(step) / 2, position: Double(step) / 2, rate: 1, advancing: true)
        }
        meter.sample(wall: 2011, position: 3600, rate: 1, advancing: true)
        meter.sample(wall: 2012, position: 3600, rate: 0, advancing: false)
        meter.sample(wall: 2100, position: 3600, rate: 1, advancing: true)
        meter.sample(wall: 2101, position: 3601, rate: 1, advancing: true)
        XCTAssertEqual(meter.take(flush: true)?.seconds, 11)
        XCTAssertNil(meter.take(flush: true))
    }

    func testClockIgnoresHighRTT() {
        var clock = KinoRoomClock()
        clock.update(sent: 1000, received: 1080, server: 1130)
        clock.update(sent: 1100, received: 2900, server: 1300)
        XCTAssertEqual(clock.offset, 90, accuracy: 0.001)
        XCTAssertEqual(KinoRoomClock.rate(delta: 0.7), 1.04)
        XCTAssertEqual(KinoRoomClock.rate(delta: -0.7), 0.96)
        XCTAssertEqual(KinoRoomClock.rate(delta: 0.19), 1)
    }

    func testExplicitTrailerRejectsAmbiguousOrPrivateSources() throws {
        let page = KinoIndex.Film.Page(url: "https://www.videobuster.de/trailer/1/test-trailer", title: "Test & Beispiel", language: "de")
        let clip = "https://vod-cache-1.cdnflix.de/clips/Example/public/Test/movie.mp4"
        func content(_ raw: String, title: String = "Test &amp; Beispiel") -> String {
            """
            <meta property="og:title" content="\(title)">
            <meta property="og:video:type" content="video/mp4">
            <meta property="og:video:secure_url" content="\(raw)">
            """
        }
        XCTAssertEqual(try KinoTrailerResolver.extract(content(clip), page: page)?.absoluteString, clip)
        XCTAssertNil(try KinoTrailerResolver.extract(content(clip, title: "Anderer Titel"), page: page))
        XCTAssertNil(try KinoTrailerResolver.extract(content(clip + "?token=secret"), page: page))
        XCTAssertNil(try KinoTrailerResolver.extract(content(clip.replacingOccurrences(of: "/clips/", with: "/movie/")), page: page))
        XCTAssertNil(try KinoTrailerResolver.extract(content(clip) + content(clip), page: page))
    }

    func testHLSTrailerCannotReuseAnEpisodeOrBypassIdentityAndHTTPSChecks() async throws {
        var title = film("Vorspann", 2026)
        let playlist = try XCTUnwrap(URL(string: "https://media.example.invalid/preview.m3u8"))
        title.facts?.trailer = playlist
        let trailer = try await KinoTrailerResolver.verifiedURL(for: title, excluding: [])
        XCTAssertEqual(trailer, playlist)
        let episode = try await KinoTrailerResolver.verifiedURL(for: title, excluding: [playlist])
        XCTAssertNil(episode)
        title.facts?.identityConflict = true
        let conflict = try await KinoTrailerResolver.verifiedURL(for: title, excluding: [])
        XCTAssertNil(conflict)
        title.facts?.identityConflict = false
        title.facts?.trailer = URL(string: "http://media.example.invalid/preview.m3u8")
        let insecure = try await KinoTrailerResolver.verifiedURL(for: title, excluding: [])
        XCTAssertNil(insecure)
    }

    #if targetEnvironment(simulator)
    @MainActor
    func testLiveTrailerPreview() async throws {
        let optIn = URL.cachesDirectory.appending(path: "KinoTix-QA/preview.opt-in")
        guard FileManager.default.fileExists(atPath: optIn.path) else { throw XCTSkip("Live-Vorschau nicht angefordert.") }
        try? FileManager.default.removeItem(at: optIn)
        let preview = KinoPreview()
        for (name, id) in [("Harry Potter und der Gefangene von Askaban (2004)", "tt0304141"),
                            ("Sintel (2010)", "tt1727587")] {
            let title = KinoTitle(id: id, name: name, poster: nil, provider: "", isSeries: false, catalogID: nil, url: nil).enriched()
            XCTAssertEqual(title.identity, id)
            preview.show(KinoDetail(title: title, description: "", episodes: []))
            try await waitFor("Stumme Vorschau", seconds: 42) { (preview.player?.currentTime().seconds ?? 0) > 0.4 || preview.unavailable != nil }
            let player = try XCTUnwrap(preview.player, "\(name), \(preview.failureReason ?? "")")
            XCTAssertTrue(player.isMuted)
            XCTAssertEqual(player.volume, 0)
            XCTAssertGreaterThan(player.currentTime().seconds, 0.4)
            preview.stop()
            XCTAssertNil(preview.player)
            XCTAssertNil(player.currentItem)
        }
    }

    private struct TestAccess: Decodable, Sendable {
        let id: String
        let access: String
        let role: String
    }
    private struct Server: Decodable, Sendable {
        let url: String
        let publishableKey: String
    }
    private struct Invitation: Codable { let code: String; let room: String }
    private final class LocalOnly: NSObject, URLSessionTaskDelegate, Sendable {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest) async -> URLRequest? { nil }
    }
    private struct Sample: Encodable {
        let t: Double
        let local: Double
        let target: Double
        let playing: Bool
        let connected: Bool
        let rev: Int
        let locked: Bool
        let rtt: Double
    }
    private enum PairError: Error { case timedOut(String), service, failed }
    @MainActor
    private func waitFor(_ label: String, seconds: Double = 22, condition: () -> Bool) async throws {
        let until = Date.now.addingTimeInterval(seconds)
        while !condition() {
            guard Date.now < until else { throw PairError.timedOut(label) }
            try await Task.sleep(for: .milliseconds(150))
        }
    }

    /// Opt-in integration test on two isolated simulators. Credentials are injected in their sandbox at runtime.
    /// The production target does not link this file. No credentials or personal fixture are checked in.
    @MainActor
    func testLiveSimulatorPair() async throws {
        let directory = URL.cachesDirectory.appending(path: "KinoTix-QA")
        let privateURL = directory.appending(path: "access.json")
        guard let bytes = try? Data(contentsOf: privateURL) else { throw XCTSkip("Kein temporäres Kontenpaar eingerichtet.") }
        try FileManager.default.removeItem(at: privateURL)
        let access = try JSONDecoder().decode(TestAccess.self, from: bytes)
        let host = access.role == "host"
        let configURL = try XCTUnwrap(Bundle.main.url(forResource: "Supabase", withExtension: "json"))
        let server = try JSONDecoder().decode(Server.self, from: Data(contentsOf: configURL))
        let url = try XCTUnwrap(URL(string: server.url + "/rest/v1/rpc/kinotix_room"))
        guard url.scheme == "https", url.host()?.hasSuffix(".supabase.co") == true else { throw PairError.service }
        let network = URLSessionConfiguration.ephemeral
        network.timeoutIntervalForRequest = 8
        network.timeoutIntervalForResource = 12
        let client = URLSession(configuration: network, delegate: LocalOnly(), delegateQueue: nil)
        defer { client.invalidateAndCancel() }
        let store = KinoStore(root: directory.appending(path: UUID().uuidString)) { body, owner in
            guard owner == access.id else { throw PairError.service }
            var request = URLRequest(url: url)
            request.httpBody = body
            request.httpMethod = "POST"
            request.setValue("Bearer " + access.access, forHTTPHeaderField: "Authorization")
            request.setValue(server.publishableKey, forHTTPHeaderField: "apikey")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            let started = Date.now
            let operation = (try? JSONSerialization.jsonObject(with: body) as? [String: [String: Any]])?["p"]?["op"] as? String
            let safe = operation.flatMap(KinoRoomRequest.Operation.init(rawValue:))?.rawValue ?? "unknown"
            defer { print("KinoTix RPC \(safe) \(Int(-started.timeIntervalSinceNow * 1000)) ms") }
            let (response, status) = try await client.data(for: request)
            guard (status as? HTTPURLResponse)?.statusCode == 200 else { throw PairError.service }
            return response
        }
        let room = store.room
        room.configure(owner: access.id, lastRoom: nil)
        // The image and sound are synthetic. Only the test filename exercises a verified IMDb lookup.
        let movie = directory.appending(path: "Harry Potter und der Gefangene von Askaban (2004).mp4")
        try FileManager.default.copyItem(at: directory.appending(path: "Simulatorfilm.mp4"), to: movie)
        defer { try? FileManager.default.removeItem(at: movie) }
        await store.importFile(movie)
        let film = try XCTUnwrap(store.movieChoices.first?.key)
        XCTAssertEqual(film, "tt0304141")
        let second = try XCTUnwrap(KinoID.alias("Zweiter Testfilm"))
        let serverClock = Int64(Date.now.timeIntervalSince1970 * 1000)
        let profileURL = try XCTUnwrap(URL(string: server.url + "/rest/v1/rpc/kinotix_profile"))
        let ownEvent = KinoWatchEvent(id: UUID(), start: serverClock - 60_000, seconds: 6, media: film, season: 0, episode: 0, genres: ["Drama"])
        let layout = KinoHomePreferences(hidden: [host ? "catalog" : "new"], updated: serverClock)
        let trip = KinoTripProposal(updated: serverClock, minutes: host ? 360 : 90, bytes: 15_000_000_000,
                                    items: [.init(id: film, alias: film, season: 0, episode: 0, quality: 720)])
        for stats in [true, true, false] {
            var request = URLRequest(url: profileURL)
            let preferences = KinoFeatures.Upload(home: layout, events: stats ? [ownEvent] : nil, trip: trip, stats: stats, since: 0)
            request.httpBody = try JSONEncoder().encode(KinoEnvelope(p: preferences))
            request.httpMethod = "POST"
            request.setValue("Bearer " + access.access, forHTTPHeaderField: "Authorization")
            request.setValue(server.publishableKey, forHTTPHeaderField: "apikey")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            let (data, http) = try await client.data(for: request)
            guard (http as? HTTPURLResponse)?.statusCode == 200 else { throw PairError.service }
            let result = try JSONDecoder().decode(KinoFeatures.Download.self, from: data)
            XCTAssertTrue(result.ok)
            XCTAssertEqual(result.home, layout)
            XCTAssertEqual(result.trip, trip)
            XCTAssertEqual(result.events?.filter { $0.id == ownEvent.id }.count, stats ? 1 : 0)
        }
        let bridge = directory.appending(path: "invitation.tmp")
        defer { try? FileManager.default.removeItem(at: bridge) }
        if host {
            await room.send(KinoRoomRequest(op: .create, mode: "match", items: [film, second]))
            let invite = try XCTUnwrap(room.state?.code, room.status ?? "Kein Raum")
            let pending = Invitation(code: invite, room: try XCTUnwrap(room.state?.room))
            try JSONEncoder().encode(pending).write(to: bridge, options: .atomic)
        } else {
            try await waitFor("Einladung", seconds: 55) { FileManager.default.fileExists(atPath: bridge.path) }
            let invite = try JSONDecoder().decode(Invitation.self, from: Data(contentsOf: bridge))
            room.configure(owner: access.id, lastRoom: invite.room)
            await room.refresh()
            XCTAssertNil(room.state)
            XCTAssertNil(room.lastRoom)
            XCTAssertTrue(room.status?.contains("Kein Zugang") == true)
            await room.send(KinoRoomRequest(op: .join, code: invite.code, items: [film, second]))
        }
        do {
            try await waitFor("Schnittmenge") { room.state?.items.count == 2 }
            let roomID = try XCTUnwrap(room.state?.room)
            await room.send(KinoRoomRequest(op: .vote, room: roomID, id: second, vote: host ? "no" : "later"))
            XCTAssertEqual(room.state?.votes[second], host ? "no" : "later")
            room.configure(owner: access.id, lastRoom: roomID)
            await room.refresh()
            XCTAssertEqual(room.state?.votes[second], host ? "no" : "later")
            await room.send(KinoRoomRequest(op: .vote, room: roomID, id: film, vote: "yes"))
            try await waitFor("Film-Match") { room.state?.matches == [film] || room.state?.mode == "watch" }
            if host {
                try await Task.sleep(for: .seconds(2))
                await room.send(KinoRoomRequest(op: .watch, room: roomID, id: film))
            }
            try await waitFor("Zwei AVPlayer bereit", seconds: 70) {
                room.state?.members.filter { $0.ready && $0.online }.count == 2
            }
            XCTAssertEqual(room.state?.media?.id, film)
            XCTAssertEqual(store.staged?.playback.title.facts?.imdb, film)
            if host {
                await room.control(.lock, locked: true)
                try await Task.sleep(for: .seconds(4))
                try await waitFor("Erneute Bereitschaft") { room.state?.canStart == true }
                await room.control(.lock, locked: false)
                await room.control(.start, position: 0)
            } else {
                try await waitFor("Prüfung anfordern", seconds: 70) { room.state?.locked == true }
                let media = try XCTUnwrap(room.state?.media)
                let seconds = try XCTUnwrap(store.staged?.duration)
                await room.send(KinoRoomRequest(op: .ready, room: roomID, media: media, ready: false))
                XCTAssertEqual(room.state?.me?.reason, "missing")
                await room.send(KinoRoomRequest(op: .ready, room: roomID, media: media, ready: true, duration: seconds + 10))
                XCTAssertEqual(room.state?.me?.reason, "version")
                await room.send(KinoRoomRequest(op: .ready, room: roomID, media: media, ready: true, duration: seconds,
                                                edition: KinoID.sha("alternative")))
                XCTAssertEqual(room.state?.me?.reason, "version")
                await room.send(KinoRoomRequest(op: .ready, room: roomID, media: media, ready: true, duration: seconds))
                XCTAssertTrue(room.state?.me?.ready == true)
            }
            try await waitFor("Gemeinsamer Start") { store.playback != nil }
            let anchor = try XCTUnwrap(room.state?.at)
            let playback = try XCTUnwrap(store.playback)
            let session = KinoPlayerSession(playback: playback, store: store)
            session.start { elapsed, duration, finished in
                store.record(playback, seconds: elapsed, duration: duration, finished: finished)
            }
            var samples: [Sample] = []
            var actions: Set<String> = []
            while room.now - anchor < 24_000 {
                let time = (room.now - anchor) / 1000
                guard let state = room.state else { throw PairError.failed }
                let position = session.player.currentTime().seconds
                if position.isFinite {
                    samples.append(Sample(t: time, local: position, target: state.target(now: room.now),
                                          playing: state.playing, connected: room.fresh, rev: state.rev, locked: state.locked,
                                          rtt: room.lastRTT))
                }
                if time >= 3 && !host && actions.insert("pause").inserted { session.transport(.pause) }
                if time >= 6 && host && actions.insert("seek").inserted { session.transport(.seek, at: 23) }
                if time >= 9 && !host && actions.insert("play").inserted { session.transport(.play) }
                if time >= 12 && host && actions.insert("lock").inserted { await room.control(.lock, locked: true) }
                if time >= 13.2 && !host && state.locked && actions.insert("forbidden").inserted {
                    await room.control(.seek, position: 66)
                    XCTAssertEqual(room.lastIssue, "forbidden")
                }
                if time >= 15 && host && actions.insert("release").inserted { await room.control(.lock, locked: false) }
                if time >= 16 && !host && actions.insert("disconnect").inserted { room.scene(active: false) }
                if time >= 19 && !host && actions.insert("rejoin").inserted { room.scene(active: true); await room.refresh() }
                try await Task.sleep(for: .milliseconds(110))
            }
            session.stop()
            try JSONEncoder().encode(samples).write(to: directory.appending(path: "samples.json"), options: .atomic)
            if !host { XCTAssertTrue(actions.contains("forbidden")) }
            XCTAssertTrue(samples.contains { $0.t < -0.4 && $0.local < 0.05 })
            XCTAssertTrue(samples.contains { (4.8...5.8).contains($0.t) && !$0.playing && $0.local > 1 })
            XCTAssertTrue(samples.contains { (7.6...8.8).contains($0.t) && !$0.playing && abs($0.local - 23) < 0.5 })
            XCTAssertTrue(samples.contains { (10.8...11.9).contains($0.t) && $0.playing && $0.local > 23 })
            XCTAssertTrue(samples.contains { $0.t > 21 && $0.connected && abs($0.target - $0.local) < 1 })
            XCTAssertFalse(store.features.events.isEmpty)
            if host {
                await room.control(.buffer, position: session.progressSeconds, buffering: true)
                XCTAssertFalse(room.state?.playing == true)
                await room.control(.buffer, position: session.progressSeconds, buffering: false)
                XCTAssertTrue(room.state?.playing == true)
                let other = KinoRoomMedia(id: second, alias: second, season: 1, episode: 2)
                await room.control(.change, media: other)
                try await waitFor("Fehlende Folge gemeldet") {
                    room.state?.members.filter { $0.reason == "missing" }.count == 2
                }
                await room.leave()
            }
            else {
                try await waitFor("Empfang des Folgenwechsels", seconds: 40) { room.state?.media?.episode == 2 }
                try await waitFor("Gastgeberwechsel", seconds: 40) { room.state?.host == true }
                XCTAssertEqual(room.state?.media?.episode, 2)
                XCTAssertFalse(room.state?.playing == true)
                XCTAssertEqual(room.state?.me?.reason, "missing")
                await room.leave()
            }
            XCTAssertNil(room.state)
        } catch {
            await room.leave()
            throw error
        }
    }
    #endif
}

extension KinoTixTests {
    private func film(_ name: String, _ year: Int? = nil, languages: [String] = []) -> KinoTitle {
        KinoTitle(id: UUID().uuidString, name: name, poster: nil, provider: "", isSeries: false, catalogID: nil,
                  url: nil, facts: KinoFacts(year: year, languages: languages)).enriched()
    }

    func testCompleteHarryPotterCatalogAndStandalone() throws {
        let rows = KinoIndex.shared.films.filter { $0.collection == "Harry Potter" }
        let hp = rows.map { film($0.title, $0.year) }
        let prisoner = try XCTUnwrap(hp.first { $0.identity == "tt0304141" })
        let other = film("Gravity", 2013)
        let spinOff = film("Phantastische Tierwesen und wo sie zu finden sind", 2016)
        let unverified = film("Harry Potter und der Stein der Weisen")
        XCTAssertNil(unverified.facts?.imdb)
        let available = hp + hp + [spinOff, other]
        let related = KinoDiscovery.details(prisoner, available: available)
        XCTAssertEqual(related.parts.compactMap { $0.facts?.part }, [1,2,4,5,6,7,8])
        XCTAssertFalse(related.suggestions.isEmpty)
        XCTAssertFalse(related.suggestions.contains { $0.facts?.collection == "Harry Potter" })
        XCTAssertEqual(KinoDiscovery.details(other, available: available).parts.count, 0)
        XCTAssertFalse(KinoDiscovery.details(other, available: available).suggestions.isEmpty)
        XCTAssertNil(film("Gravity", 2009).facts?.trailer)
        XCTAssertNil(KinoIndex.shared.lookup(name: "Gravity", imdb: "tt0816692", year: 2013, series: false))
    }

    func testSemanticSearchUsesVectorsAndStrictFilters() throws {
        let gravity = film("Gravity", 2013, languages: ["de"])
        let interstellar = film("Interstellar", 2014, languages: ["de"])
        let withoutLanguage = film("Gravity", 2013)
        let withoutRuntime = film("Astronautin im Weltall", languages: ["de"])
        let arrival = film("Arrival", 2016, languages: ["de"])
        let question = "Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden"
        let available = [interstellar, gravity, withoutRuntime, arrival]
        let intent = KinoIntent(question, available: available)
        XCTAssertEqual(intent.maxMinutes, 120)
        XCTAssertEqual(intent.language, "de")
        XCTAssertTrue(intent.simpler)
        XCTAssertEqual(intent.reference?.identity, interstellar.identity)
        XCTAssertFalse(intent.accepts(withoutLanguage))
        XCTAssertFalse(intent.accepts(withoutRuntime))
        XCTAssertFalse(intent.accepts(interstellar))
        XCTAssertTrue(intent.accepts(gravity))
        let answers = try XCTUnwrap(KinoDiscovery.search(question, available: available))
        XCTAssertEqual(answers.first?.title.identity, gravity.identity)
        XCTAssertFalse(answers.contains { $0.title.identity == arrival.identity })
        XCTAssertTrue(answers.first?.reason.contains("Deutsch") == true)
        XCTAssertTrue(try XCTUnwrap(KinoDiscovery.search(question, available: [withoutLanguage, withoutRuntime])).isEmpty)
        let duplicates = try XCTUnwrap(KinoDiscovery.search(question, available: [withoutLanguage, gravity]))
        XCTAssertEqual(duplicates.count, 1)
        XCTAssertEqual(duplicates.first?.title.facts?.languages, ["de"])
        XCTAssertEqual(KinoIntent("unter 90 Minuten", available: []).maxMinutes, 89)
        XCTAssertEqual(KinoIntent("maximal 1 Stunde und 20 Minuten", available: []).maxMinutes, 80)
        XCTAssertEqual(KinoIntent("länger als zwei Stunden", available: []).minMinutes, 121)
        let model = try XCTUnwrap(KinoSemantics.model)
        let subject = model.embedding("Weltraum")
        XCTAssertEqual(subject.count, 64)
        XCTAssertGreaterThan(model.similarity(subject, model.embedding("Raumfahrt")), model.similarity(subject, model.embedding("romantisch")))
        XCTAssertTrue(try XCTUnwrap(KinoDiscovery.search("etwas mit Astronauten", available: [gravity])).first?.title.id == gravity.id)
    }

    func testQualityRespectsHysteresisAndRenditionBoundaries() throws {
        var policy = KinoQualityPolicy()
        let levels = [360,720,1080]
        policy.reset(at: 0)
        policy.interrupted(at: 11)
        XCTAssertEqual(policy.evaluate(now: 11, levels: levels, current: 1080, buffer: 1.5, mbps: 1.5, advancing: false), 1080)
        XCTAssertEqual(policy.evaluate(now: 13, levels: levels, current: 1080, buffer: 1.5, mbps: 1.5, advancing: false), 720)
        XCTAssertEqual(policy.evaluate(now: 14, levels: levels, current: 720, buffer: 2, mbps: 0.5, advancing: true), 720)
        XCTAssertEqual(policy.evaluate(now: 20, levels: levels, current: 720, buffer: 24, mbps: 60, advancing: true), 720)
        XCTAssertEqual(policy.evaluate(now: 50, levels: levels, current: 720, buffer: 24, mbps: 60, advancing: true), 720)
        XCTAssertEqual(policy.evaluate(now: 59, levels: levels, current: 720, buffer: 24, mbps: 60, advancing: true), 1080)
        let a = URL(fileURLWithPath: "/a.mp4"), b = URL(fileURLWithPath: "/b.mp4")
        let variant = KinoVariant(url: a, height: 1080, source: "one", language: "de", edition: "Kurz")
        XCTAssertTrue(variant.sameCut(as: KinoVariant(url: b, height: 720, source: "one", language: "de", edition: "Kurz")))
        XCTAssertFalse(variant.sameCut(as: KinoVariant(url: b, height: 720, source: "two", language: "de", edition: "Kurz")))
        XCTAssertFalse(variant.sameCut(as: KinoVariant(url: b, height: 720, source: "one", language: "en", edition: "Kurz")))
        XCTAssertFalse(variant.sameCut(as: KinoVariant(url: b, height: 720, source: "one", language: "de", edition: "Lang")))
        XCTAssertFalse(variant.sameCut(as: KinoVariant(url: URL(fileURLWithPath: "/b.m3u8"), height: 720, source: "one", language: "de", edition: "Kurz")))
    }

    func testSourceRecoveryManualChoiceAndOfflineIsolation() throws {
        let now = 2_000_000.0
        var stats = KinoSourceStats()
        stats.observe(.failed, at: now, offline: true)
        XCTAssertEqual(stats.failures, 0)
        stats.observe(.failed, at: now, offline: false)
        XCTAssertLessThan(stats.rank(at: now), stats.rank(at: now + 7 * 86400))
        let key = KinoVariant.sourceKey(catalog: "sample", host: "example.invalid", group: 0)
        XCTAssertEqual(key.count, 64)
        let a = KinoVariant(url: URL(fileURLWithPath: "/a.mp4"), height: 720, source: key, group: 0)
        let b = KinoVariant(url: URL(fileURLWithPath: "/b.mp4"), height: 720, source: "other", group: 1)
        XCTAssertEqual(KinoSourceStats.ranked([a,b], stats: [key: stats], now: now, preferred: nil, explore: false).first, b)
        XCTAssertEqual(KinoSourceStats.ranked([a,b], stats: [key: stats], now: now, preferred: key, explore: false).first, a)
        let json = String(decoding: try JSONEncoder().encode([key: stats]), as: UTF8.self)
        XCTAssertFalse(json.contains("example.invalid"))
        XCTAssertFalse(json.contains("mp4"))
    }

    func testTravelPackageStorageGapsAndReplacement() {
        let series = KinoTitle(id: "s", name: "Serie", poster: nil, provider: "", isSeries: true, catalogID: nil, url: nil)
        func row(_ title: KinoTitle, number: Int, watched: Bool = false, gap: Bool = false) -> KinoTravelItem {
            let episode = KinoEpisode(id: "\(title.id)-\(number)", season: 1, number: number, links: [])
            return KinoTravelItem(title: title, episode: episode, seconds: 3600, exactTime: false, bytes: 3_000_000_000,
                                  exactSize: false, quality: 720, local: false, watched: watched, gap: gap)
        }
        let movies = [row(film("Film Eins"), number: 1), row(film("Film Zwei"), number: 1), row(film("Film Drei"), number: 1)]
        let episodes = [row(series, number: 1, watched: true), row(series, number: 2), row(series, number: 3),
                        row(series, number: 5, gap: true), row(series, number: 6)]
        let rows = movies + episodes
        let first = KinoTravelPlan.pick(candidates: rows, capacity: 15_000_000_000, minutes: 360, omitted: [], unavailable: 1)
        XCTAssertEqual(first.entries.map(\.id), ["s-2","s-3"] + movies.map(\.id))
        XCTAssertEqual(first.remaining, 0)
        XCTAssertEqual(first.seconds, 18000)
        XCTAssertEqual(first.entries.compactMap(\.transfer).count, 5)
        XCTAssertTrue(first.estimated)
        let other = KinoTravelPlan.pick(candidates: rows, capacity: 15_000_000_000, minutes: 360, omitted: ["s-2"], unavailable: 1)
        XCTAssertFalse(other.entries.contains { $0.title.id == series.id })
        XCTAssertLessThanOrEqual(other.spent, other.capacity)
    }

    func testWrappedDeduplicationOfflineSyncAndFirebreakAtYearBoundary() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        let date = calendar.date(from: .init(year: 2025, month: 12, day: 31, hour: 23, minute: 59, second: 45))!
        let start = Int64(date.timeIntervalSince1970 * 1000)
        func fixture(_ delta: Int64, _ n: Int) -> KinoWatchEvent {
            KinoWatchEvent(id: UUID(), start: start + delta * 1000, seconds: 30, media: "tt1234567",
                           season: n == 0 ? 0 : 1, episode: n, genres: ["Drama"])
        }
        let one = fixture(0,1), two = fixture(38,2), other = fixture(8800,3), movie = fixture(9200,0)
        let samples = [one,one,two,other,movie]
        let previous = KinoYearSummary(events: samples, year: 2025, calendar: calendar)
        let year = KinoYearSummary(events: samples, year: 2026, calendar: calendar)
        XCTAssertEqual(previous.seconds, 15)
        XCTAssertEqual(year.seconds, 105)
        XCTAssertEqual(year.marathon, 2)
        XCTAssertEqual(year.episodes, 3)
        XCTAssertEqual(year.movies, 1)
        XCTAssertEqual(year.favoriteGenres, ["Drama"])
        var profile = KinoFeatures()
        profile.events[one.id.uuidString] = one
        profile.outbox = [one.id]
        profile.collecting = false
        XCTAssertNil(profile.pending().events)
        profile.collecting = true
        let payload = profile.pending()
        XCTAssertEqual(payload.events?.count, 1)
        profile.merge(.init(ok: true, events: samples, cursor: 10), sent: payload)
        XCTAssertEqual(profile.events.count, 4)
        XCTAssertTrue(profile.outbox.isEmpty)
        XCTAssertEqual(profile.cursor, 10)
    }

    @MainActor
    func testProfileBoundLibraryAndLocalLayout() async throws {
        let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let account = KinoAccountClient(keychainNamespace: UUID().uuidString)
        let store = KinoStore(root: directory, account: account)
        await store.start()
        await store.add("https://video.example.org/test.mp4", name: "Testfilm")
        let title = try XCTUnwrap(store.titles.first)
        store.toggleFavorite(title)
        var prefs = KinoHomePreferences()
        prefs.hidden = ["lists"]
        prefs.order.reverse()
        store.setHome(prefs)
        store.createProfile("Zweites Profil")
        let other = try XCTUnwrap(store.localProfile)
        XCTAssertTrue(store.favorites.isEmpty)
        XCTAssertTrue(store.features.home.hidden.isEmpty)
        XCTAssertFalse(store.canSync)
        store.setCollecting(false)
        store.switchProfile(nil)
        XCTAssertTrue(store.features.collecting)
        XCTAssertTrue(store.favorites.contains(title.id))
        XCTAssertEqual(store.features.home.hidden, ["lists"])
        let restored = KinoStore(root: directory, account: account)
        await restored.start()
        XCTAssertEqual(restored.features.home.order, prefs.order)
        restored.switchProfile(other)
        XCTAssertFalse(restored.features.collecting)
        XCTAssertTrue(restored.favorites.isEmpty)
    }
}

/// A private URLSession and a random Keychain namespace keep all sign-in test data local.
private final class KinoAuthFixture: URLProtocol, @unchecked Sendable {
    static let identity = UUID().uuidString.lowercased()
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        guard let url = request.url, let host = url.host else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL))
            return
        }
        let value: Any
        switch url.path {
        case "/functions/v1/kinotix-tv-auth/start":
            let id = String(repeating: "T", count: 22)
            value = ["id": id, "expiresIn": 120,
                     "url": "https://\(host)/functions/v1/kinotix-tv-auth/login/\(id)/" + String(repeating: "t", count: 43)]
        case "/functions/v1/kinotix-tv-auth/poll":
            value = ["status": "ready", "code": UUID().uuidString]
        case "/auth/v1/token":
            value = ["access_token": UUID().uuidString, "refresh_token": UUID().uuidString, "expires_in": 3600]
        case "/auth/v1/user":
            value = ["id": Self.identity, "email": "qa@example.invalid"]
        case "/auth/v1/logout", "/rest/v1/rpc/kinotix_profile":
            value = ["ok": true]
        case "/rest/v1/kinotix_sync":
            value = []
        default:
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        if url.path.hasPrefix("/rest/v1") || url.path == "/auth/v1/user" {
            guard request.value(forHTTPHeaderField: "Authorization")?.hasPrefix("Bearer ") == true else {
                client?.urlProtocol(self, didFailWithError: URLError(.userAuthenticationRequired))
                return
            }
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: value)
            guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: [:]) else {
                throw URLError(.badServerResponse)
            }
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
}

extension KinoTixTests {
    @MainActor
    func testRepeatedSignInCancelKeychainRestoreAndRefresh() async throws {
        let namespace = UUID().uuidString
        func isolated() -> KinoAccountClient {
            let session = URLSessionConfiguration.ephemeral
            session.protocolClasses = [KinoAuthFixture.self]
            return KinoAccountClient(configuration: session, keychainNamespace: namespace)
        }
        let first = isolated()
        guard first.configured else { throw XCTSkip("Die öffentliche Konto-Konfiguration ist in diesem Build optional.") }
        _ = try await first.beginSignIn()
        await first.cancelSignIn()
        let cancelled = try await first.pollSignIn()
        XCTAssertNil(cancelled)
        for _ in 1...2 {
            let client = isolated()
            let unused = try await client.restore()
            XCTAssertNil(unused)
            _ = try await client.beginSignIn()
            let email = try await client.pollSignIn()
            XCTAssertEqual(email, "qa@example.invalid")
            let emailAgain = try await client.pollSignIn()
            XCTAssertEqual(email, emailAgain)
            let identity = try await client.confirmSignIn()
            XCTAssertEqual(identity.id, KinoAuthFixture.identity)
            let afterRestart = isolated()
            let returned = try await afterRestart.restore()
            XCTAssertEqual(identity.id, returned?.id)
            async let old = afterRestart.readRows(for: identity.id)
            async let recent = afterRestart.feature(.profile, body: Data(), ownerID: identity.id)
            let (rows, profile) = try await (old, recent)
            XCTAssertTrue(rows.isEmpty)
            XCTAssertFalse(profile.isEmpty)
            do {
                _ = try await afterRestart.feature(.profile, body: Data(), ownerID: UUID().uuidString)
                XCTFail("Nach einem Profilwechsel darf die alte Sitzung keinen Zugriff bekommen.")
            } catch { XCTAssertFalse(error.localizedDescription.isEmpty) }
            try await afterRestart.signOut()
            let removed = try await isolated().restore()
            XCTAssertNil(removed)
        }
    }

    @MainActor
    func testImportedMovieSurvivesSandboxMoveAndResumes() async throws {
        let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
        let moved = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            try? FileManager.default.removeItem(at: directory)
            try? FileManager.default.removeItem(at: moved)
        }
        let source = try XCTUnwrap(Bundle.main.url(forResource: "startup-intro", withExtension: "mp4"))
        let account = KinoAccountClient(keychainNamespace: UUID().uuidString)
        let original = KinoStore(root: directory, account: account)
        await original.start()
        let originalData = try Data(contentsOf: source)
        await original.importFile(source)
        let title = try XCTUnwrap(original.titles.first)
        original.toggleFavorite(title)
        let detail = try await original.detail(title)
        let episode = try XCTUnwrap(detail.episodes.first)
        await original.play(detail, episode: episode)
        let playing = try XCTUnwrap(original.playback)
        original.record(playing, seconds: 7.5, duration: 30, finished: false)
        original.closePlayback()
        try FileManager.default.moveItem(at: directory, to: moved)
        let restored = KinoStore(root: moved, account: account)
        await restored.start()
        let entry = try XCTUnwrap(restored.continueWatching.first)
        XCTAssertEqual(entry.id, episode.id)
        XCTAssertEqual(entry.seconds, 7.5)
        XCTAssertEqual(restored.favoriteTitles.first?.url, entry.title.url)
        XCTAssertEqual(restored.allAvailable.first?.url, entry.title.url)
        let rebased = try XCTUnwrap(entry.title.url)
        XCTAssertTrue(FileManager.default.fileExists(atPath: rebased.path))
        XCTAssertEqual(try Data(contentsOf: source), originalData)
        XCTAssertEqual(try Data(contentsOf: rebased), originalData)
        await restored.resume(entry)
        let playback = try XCTUnwrap(restored.playback)
        let session = KinoPlayerSession(playback: playback, store: restored)
        session.player.isMuted = true
        defer { session.stop() }
        session.start { seconds, duration, finished in
            restored.record(playback, seconds: seconds, duration: duration, finished: finished)
        }
        session.player.isMuted = true
        try await waitForPlayback { !session.loading && session.player.currentTime().seconds > 8.8 }
        session.stop()
        XCTAssertNil(session.error)
        XCTAssertGreaterThan(restored.position(episode.id)?.time ?? 0, 8.5)
        XCTAssertTrue(restored.features.events.values.allSatisfy { $0.seconds < 5 })
        XCTAssertEqual(restored.features.events.count, 1)
        XCTAssertTrue(restored.features.outbox.isEmpty)
    }

    @MainActor
    private func waitForPlayback(_ predicate: () -> Bool) async throws {
        for _ in 0..<100 {
            if predicate() { return }
            try await Task.sleep(for: .milliseconds(80))
        }
        throw URLError(.timedOut)
    }
}

extension KinoTixTests {
    @MainActor
    func testRealPlayerFallbackPauseAndProgressiveSwitch() async throws {
        let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let source = try XCTUnwrap(Bundle.main.url(forResource: "startup-intro", withExtension: "mp4"))
        let copy = directory.appending(path: "copy.mp4")
        try FileManager.default.copyItem(at: source, to: copy)
        let missing = directory.appending(path: "missing.mp4")
        let missingSource = KinoVariant(url: missing, height: 720, source: "first", group: 0)
        let first = KinoVariant(url: source, height: 720, source: "second", group: 1)
        let second = KinoVariant(url: copy, height: 360, source: "second", group: 1)
        let different = KinoVariant(url: directory.appending(path: "short.mp4"), height: 480, source: "second", group: 1)
        if #available(iOS 18, *) {
            let job = try XCTUnwrap(AVAssetExportSession(asset: AVURLAsset(url: source), presetName: AVAssetExportPresetPassthrough))
            job.timeRange = CMTimeRange(start: .zero, end: CMTime(seconds: 2, preferredTimescale: 600))
            try await job.export(to: different.url, as: .mp4)
        }
        let store = KinoStore(root: directory, account: KinoAccountClient(keychainNamespace: UUID().uuidString))
        let title = film("Vorspann", 2026)
        let episode = KinoEpisode(id: title.id, season: 1, number: 1, links: [missing, source, copy])
        let playback = KinoPlayback(title: title, episode: episode, url: missing, resumeTime: 3.5,
                                    variants: [missingSource, first, second, different])
        let session = KinoPlayerSession(playback: playback, store: store)
        defer { session.stop() }
        session.start { _, _, _ in }
        session.player.isMuted = true
        try await waitForPlayback { !session.loading && session.player.currentTime().seconds > 4 }
        XCTAssertEqual(session.current, first)
        XCTAssertNil(session.error)
        session.player.pause()
        let paused = session.player.currentTime().seconds
        session.choose(second, source: false)
        try await waitForPlayback { !session.loading && session.current == second }
        XCTAssertEqual(session.preferredHeight, 360)
        XCTAssertFalse(session.automatic)
        XCTAssertEqual(session.player.timeControlStatus, .paused)
        XCTAssertEqual(session.player.currentTime().seconds, paused, accuracy: 0.1)
        session.choose(different, source: false)
        try await waitForPlayback { session.hint != nil }
        XCTAssertEqual(session.current, second)
        XCTAssertEqual(session.preferredHeight, 360)
        XCTAssertEqual(session.player.timeControlStatus, .paused)
        XCTAssertEqual(session.player.currentTime().seconds, paused, accuracy: 0.1)
        session.chooseAuto()
        XCTAssertTrue(session.automatic)
        XCTAssertNil(session.preferredHeight)
        session.player.play()
        session.choose(first, source: false)
        try await waitForPlayback {
            session.current == first && !session.loading && session.player.currentTime().seconds > paused + 0.5
        }
        XCTAssertEqual(session.player.timeControlStatus, .playing)
        XCTAssertEqual(session.preferredHeight, 720)
        XCTAssertNil(session.error)
    }
}

extension KinoTixTests {
    @MainActor
    func testTogetherRejectsAudioOnlySource() async throws {
        let url = URL.temporaryDirectory.appending(path: UUID().uuidString + ".wav")
        defer { try? FileManager.default.removeItem(at: url) }
        do {
            let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1))
            let file = try AVAudioFile(forWriting: url, settings: format.settings)
            let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 132_300))
            buffer.frameLength = buffer.frameCapacity
            let samples = try XCTUnwrap(buffer.floatChannelData)
            samples[0].update(repeating: 0, count: Int(buffer.frameLength))
            try file.write(from: buffer)
        }
        let asset = AVURLAsset(url: url)
        let playable = try await asset.load(.isPlayable)
        let sound = try await asset.loadTracks(withMediaType: .audio)
        XCTAssertTrue(playable)
        XCTAssertEqual(sound.count, 1)
        let title = film("Vorspann", 2026)
        let episode = KinoEpisode(id: title.id, season: 1, number: 1, links: [url])
        let media = try XCTUnwrap(KinoRoomMedia(title, episode))
        do {
            _ = try await KinoStagedPlayer.prepare(title: title, episode: episode, media: media,
                                                   candidates: [KinoVariant(url: url)])
            XCTFail("Eine reine Tonspur darf keine Bereitschaft für einen Film auslösen.")
        } catch let error as KinoRoomFailure {
            XCTAssertEqual(error.code, "missing")
        }
    }
}

#if targetEnvironment(simulator)
extension KinoTixTests {
    /// Opt in by running ios/tests/verify-media.py with an isolated simulator.
    @MainActor
    func testLocalRenditionsTracksAndHLS() async throws {
        let directory = URL.cachesDirectory.appending(path: "KinoTix-QA/adaptive")
        let marker = directory.appending(path: "port")
        guard let data = try? Data(contentsOf: marker), let port = UInt16(String(decoding: data, as: UTF8.self)), port > 1023 else {
            throw XCTSkip("Lokale Medienprüfung nicht angefordert.")
        }
        try FileManager.default.removeItem(at: marker)
        let store = KinoStore(root: directory, account: KinoAccountClient(keychainNamespace: UUID().uuidString))
        let title = film("Vorspann", 2026)
        let variants = [720,360].map { KinoVariant(url: directory.appending(path: "\($0).mp4"), height: $0, source: "local") }
        let episode = KinoEpisode(id: title.id, season: 1, number: 1, links: variants.map(\.url))
        let movie = KinoPlayback(title: title, episode: episode, url: variants[0].url, resumeTime: 3, variants: variants)
        let local = KinoPlayerSession(playback: movie, store: store)
        defer { local.stop() }
        local.start { _,_,_ in }
        local.player.isMuted = true
        try await waitForPlayback { !local.loading && local.audio.count > 1 && !local.subtitles.isEmpty }
        let english = try XCTUnwrap(local.audio.first {
            KinoID.language($0.extendedLanguageTag ?? $0.locale?.identifier ?? "") == "en"
        })
        let german = try XCTUnwrap(local.subtitles.first {
            KinoID.language($0.extendedLanguageTag ?? $0.locale?.identifier ?? "") == "de"
        })
        local.chooseTrack(english, audio: true)
        local.chooseTrack(german, audio: false)
        local.player.pause()
        let position = local.player.currentTime().seconds
        local.choose(variants[1], source: false)
        try await waitForPlayback {
            local.current == variants[1] && !local.loading && local.audio.count > 1 && !local.subtitles.isEmpty
        }
        let item = try XCTUnwrap(local.player.currentItem)
        let audio = try await item.asset.loadMediaSelectionGroup(for: .audible)
        let text = try await item.asset.loadMediaSelectionGroup(for: .legible)
        let soundGroup = try XCTUnwrap(audio)
        let textGroup = try XCTUnwrap(text)
        // AVPlayer commits the current selection asynchronously, after reporting the available groups.
        try await waitForPlayback {
            let chosen = item.currentMediaSelection
            return chosen.selectedMediaOption(in: soundGroup)?.displayName == english.displayName &&
                chosen.selectedMediaOption(in: textGroup)?.displayName == german.displayName
        }
        let chosen = item.currentMediaSelection
        let actualAudio = try XCTUnwrap(chosen.selectedMediaOption(in: soundGroup))
        let actualText = try XCTUnwrap(chosen.selectedMediaOption(in: textGroup))
        XCTAssertEqual(actualAudio.displayName, english.displayName)
        XCTAssertEqual(actualText.displayName, german.displayName)
        XCTAssertEqual(local.player.timeControlStatus, .paused)
        XCTAssertEqual(local.player.currentTime().seconds, position, accuracy: 0.1)
        XCTAssertGreaterThan(position, 2.9)
        local.stop()

        let playlist = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/main.m3u8"))
        let hls = KinoPlayback(title: title, episode: episode, url: playlist, resumeTime: 0, variants: [KinoVariant(url: playlist)])
        let adaptive = KinoPlayerSession(playback: hls, store: store)
        defer { adaptive.stop() }
        adaptive.start { _,_,_ in }
        adaptive.player.isMuted = true
        try await waitForPlayback { adaptive.hlsLevels == [720,360] && adaptive.player.currentTime().seconds > 0.4 }
        XCTAssertNil(adaptive.error)
        adaptive.chooseHLS(360)
        let stream = try XCTUnwrap(adaptive.player.currentItem)
        XCTAssertEqual(stream.preferredMaximumResolution.height, 360)
        XCTAssertGreaterThan(stream.preferredPeakBitRate, 0)
        adaptive.chooseAuto()
        XCTAssertEqual(stream.preferredMaximumResolution, .zero)
        XCTAssertEqual(stream.preferredPeakBitRate, 0)
        XCTAssertTrue(adaptive.automatic)
        adaptive.stop()
        try await checkSharedBuffer(directory, port: port)
    }
}

private actor KinoBufferFixture {
    let room = UUID().uuidString
    let media: KinoRoomMedia
    private var at = 0.0
    private var position = 0.0
    private var playing = false
    private var buffering = false
    private var revision = 1
    private(set) var changes: [Bool] = []
    private(set) var pausePosition: Double?
    private(set) var pauseRevisionMatches = false

    init(media: KinoRoomMedia) { self.media = media }

    func send(_ body: Data) throws -> Data {
        guard let data = try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]],
              let request = data["p"], let op = request["op"] as? String else { throw URLError(.badURL) }
        let now = Date.now.timeIntervalSince1970 * 1000
        if op == "play" {
            playing = true
            at = now + 250
            revision += 1
        } else if op == "buffer", let value = request["buffering"] as? Bool {
            if value {
                pausePosition = request["position"] as? Double
                pauseRevisionMatches = (request["rev"] as? Int) == revision
            }
            changes.append(value)
            if value && playing { position += max(0, now - at) / 1000 }
            buffering = value
            playing = !value
            at = now + (value ? 0 : 700)
            revision += 1
        }
        let answer: [String: Any] = [
            "ok": true, "room": room, "mode": "watch", "now": now, "at": at,
            "expires": now + 60_000, "host": true, "locked": false, "rev": revision,
            "media": try JSONSerialization.jsonObject(with: JSONEncoder().encode(media)),
            "position": position, "playing": playing, "started": true,
            "members": [["seat": 1, "me": true, "host": true, "online": true, "ready": true, "buffering": buffering]],
            "items": [], "votes": [String: String](), "matches": []
        ]
        return try JSONSerialization.data(withJSONObject: answer)
    }
}

extension KinoTixTests {
    @MainActor
    private func checkSharedBuffer(_ directory: URL, port: UInt16) async throws {
        let title = film("Vorspann", 2026)
        let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/delayed/list.m3u8"))
        let release = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/resume"))
        let episode = KinoEpisode(id: title.id, season: 1, number: 1, links: [url])
        let media = try XCTUnwrap(KinoRoomMedia(title, episode))
        let wire = KinoBufferFixture(media: media)
        let store = KinoStore(root: directory, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              transport: { body, _ in try await wire.send(body) })
        let room = store.room
        room.didChange = nil  // Test an already prepared source without a second player.
        room.configure(owner: UUID().uuidString, lastRoom: wire.room)
        defer { room.forget() }
        await room.refresh()
        // Exercise the same lobby check and AVPlayer hand-off as a real match before testing the stall.
        let prepared = try await KinoStagedPlayer.prepare(title: title, episode: episode, media: media,
                                                         candidates: [KinoVariant(url: url)])
        XCTAssertEqual(prepared.duration, 20, accuracy: 0.2)
        store.staged = prepared
        let session = KinoPlayerSession(playback: prepared.playback, store: store)
        XCTAssertTrue(session.player === prepared.player)
        defer { session.stop() }
        session.start { _,_,_ in }
        session.player.isMuted = true
        try await waitForPlayback { !session.loading && session.duration > 15 }
        await room.control(.play, position: 0)
        let start = ProcessInfo.processInfo.systemUptime
        func sample(_ phase: String) {
            let elapsed = ProcessInfo.processInfo.systemUptime - start
            let position = session.player.currentTime().seconds
            guard position.isFinite else { return }
            // Only relative milliseconds, room flags and the synthetic fixture phase.
            print("KT_BUFFER", Int((elapsed * 1000).rounded()), Int((position * 1000).rounded()),
                  room.state?.playing == true ? 1 : 0, room.state?.me?.buffering == true ? 1 : 0, phase)
        }
        var peak = 0.0
        for _ in 0..<170 {
            if room.state?.me?.buffering == true { break }
            let position = session.player.currentTime().seconds
            if position.isFinite { peak = max(peak, position) }
            sample("gesperrt")
            try await Task.sleep(for: .milliseconds(90))
        }
        sample("Pufferpause")
        XCTAssertEqual(room.state?.me?.buffering, true)
        XCTAssertEqual(room.state?.playing, false)
        XCTAssertGreaterThan(peak, 5)
        XCTAssertLessThan(peak, 6.45, "Eine Driftkorrektur hat das noch fehlende HLS-Segment übersprungen.")
        let (_, reply) = try await URLSession.shared.data(from: release)
        XCTAssertEqual((reply as? HTTPURLResponse)?.statusCode, 204)
        sample("Freigabe")
        try await waitForPlayback {
            sample("freigegeben")
            return room.state?.playing == true && room.state?.me?.buffering == false &&
                session.player.timeControlStatus == .playing && session.player.currentTime().seconds > 8.5
        }
        sample("Fortsetzung")
        let changes = await wire.changes
        XCTAssertEqual(changes, [true, false])
        let reported = await wire.pausePosition
        let currentRevision = await wire.pauseRevisionMatches
        XCTAssertTrue(currentRevision)
        XCTAssertEqual(try XCTUnwrap(reported), peak, accuracy: 0.06)
        XCTAssertNil(session.error)
    }
}
#endif

private actor KinoDelayedRoom {
    let room = UUID().uuidString
    var startedReading = false
    var cancelledRead = false

    func send(_ body: Data) async throws -> Data {
        guard let request = try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]],
              let op = request["p"]?["op"] as? String else { throw URLError(.badURL) }
        if op == "state" {
            startedReading = true
            do { try await Task.sleep(for: .seconds(4)) }
            catch { cancelledRead = true; throw error }
        }
        let now = Int64(Date.now.timeIntervalSince1970 * 1000)
        let answer: [String: Any] = [
            "ok": true, "room": room, "mode": "watch", "now": now, "at": now,
            "expires": now + 60_000, "host": true, "locked": false, "rev": op == "pause" ? 9 : 8,
            "media": ["id": "tt0304141", "alias": "tt0304141", "season": 0, "episode": 0],
            "position": 54.5, "playing": op != "pause", "started": true,
            "members": [["seat": 1, "me": true, "host": true, "online": true, "ready": true, "buffering": false]],
            "items": [], "votes": [String: String](), "matches": []
        ]
        return try JSONSerialization.data(withJSONObject: answer)
    }
}

extension KinoTixTests {
    @MainActor
    func testControlPreemptsSlowReadAndKeepsServerRevision() async throws {
        let wire = KinoDelayedRoom()
        let room = KinoTogether { body, _ in try await wire.send(body) }
        room.configure(owner: UUID().uuidString, lastRoom: nil)
        defer { room.forget() }
        let media = KinoRoomMedia(id: "tt0304141", alias: "tt0304141", season: 0, episode: 0)
        await room.send(KinoRoomRequest(op: .create, mode: "watch", media: media))
        XCTAssertEqual(room.state?.rev, 8)
        let poll = Task { await room.refresh() }
        for _ in 0..<50 {
            if await wire.startedReading { break }
            try await Task.sleep(for: .milliseconds(16))
        }
        let before = Date.now
        await room.control(.pause, position: 54.5)
        await poll.value
        let cancelled = await wire.cancelledRead
        XCTAssertTrue(cancelled)
        XCTAssertLessThan(-before.timeIntervalSinceNow, 1)
        XCTAssertTrue(room.connected)
        XCTAssertFalse(room.sending)
        XCTAssertEqual(room.state?.rev, 9)
        XCTAssertFalse(room.state?.playing == true)
        XCTAssertNil(room.status)
    }

    @MainActor
    func testPaletteSamplesColorAndRejectsUnreadableCover() throws {
        func sample(_ color: UIColor) -> KinoTheme? {
            let image = UIGraphicsImageRenderer(size: CGSize(width: 80, height: 100)).pngData { drawing in
                color.setFill()
                drawing.fill(CGRect(x: 0, y: 0, width: 80, height: 100))
            }
            return KinoPalette.sample(image)
        }
        let warm = try XCTUnwrap(sample(.red))
        let cool = try XCTUnwrap(sample(.blue))
        XCTAssertGreaterThan(warm.red, warm.blue + 0.8)
        XCTAssertGreaterThan(cool.blue, cool.red + 0.8)
        XCTAssertNil(sample(.clear))
        XCTAssertNil(sample(.black))
        XCTAssertNil(KinoPalette.sample(Data([1, 2, 3])))
    }

    @MainActor
    func testMatchingUsesIMDbThenTitleAndYearAlias() async throws {
        let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = KinoStore(root: directory, account: KinoAccountClient(keychainNamespace: UUID().uuidString))
        await store.start()
        await store.add("https://media.example.org/1.mp4", name: "Harry Potter und der Gefangene von Askaban (2004)")
        await store.add("https://media.example.org/2.mp4", name: "Harry Potter und der Gefangene von Askaban (2004)")
        await store.add("https://media.example.org/3.mp4", name: "Eigener Testfilm (2026)")
        let choices = Dictionary(uniqueKeysWithValues: store.movieChoices)
        XCTAssertEqual(choices.count, 2)
        let matched = try XCTUnwrap(choices["tt0304141"])
        let alias = try XCTUnwrap(KinoID.alias("Eigener Testfilm", year: 2026))
        XCTAssertNotNil(choices[alias])
        let target = KinoRoomMedia(id: "tt0304141", alias: "tt0304141", season: 0, episode: 0)
        XCTAssertTrue(target.matches(matched))
        let resolved = try await store.detail(matched)
        XCTAssertNotNil(target.episode(in: resolved))
    }
}

extension KinoTixTests {
    func testConflictingCatalogAndRoomIdentitiesStayLocal() throws {
        let local = film("Shrek 2", 2004)
        let prisoner = film("Harry Potter und der Gefangene von Askaban", 2004)
        let foreign = try XCTUnwrap(prisoner.facts?.imdb)
        let alias = try XCTUnwrap(local.alias)
        let episode = KinoEpisode(id: "test", season: 1, number: 1, links: [])
        XCTAssertEqual(local.identity, "tt0298148")
        XCTAssertEqual(foreign, "tt0304141")
        XCTAssertNil(KinoIndex.shared.lookup(name: "Shrek 2", imdb: foreign, year: 2004, series: false))
        var bad = local
        bad.facts = KinoFacts(imdb: foreign, year: 2004)
        XCTAssertEqual(local.enriched(from: bad).identity, local.identity)
        for item in [bad, bad.enriched(), bad.enriched().enriched()] {
            XCTAssertNil(item.identity)
            XCTAssertNil(item.alias)
            XCTAssertNil(KinoIndex.shared.trailerPage(for: item))
            XCTAssertNil(KinoRoomMedia(item, episode))
            XCTAssertFalse(try XCTUnwrap(KinoRoomMedia(prisoner, episode)).matches(item))
            XCTAssertFalse(try XCTUnwrap(KinoRoomMedia(local, episode)).matches(item))
        }
        let wrong = KinoRoomMedia(id: foreign, alias: alias, season: 0, episode: 0)
        XCTAssertFalse(wrong.valid)
        XCTAssertFalse(wrong.matches(local))
        XCTAssertFalse(wrong.matches(prisoner))
        XCTAssertFalse(KinoRoomMedia(id: foreign, alias: "tt0298148", season: 0, episode: 0).valid)
        XCTAssertTrue(KinoRoomMedia(id: foreign, alias: foreign, season: 0, episode: 0).matches(prisoner))
        XCTAssertTrue(KinoRoomMedia(id: "tt0298148", alias: alias, season: 0, episode: 0).matches(local))
        var translated = film("Übersetzter Titel", 2004)
        translated.facts?.imdb = foreign
        XCTAssertEqual(translated.enriched().identity, foreign)
        var wrongYear = film("Gravity", 2013)
        wrongYear.facts?.imdb = "tt0816692"
        XCTAssertNil(wrongYear.identity)
    }

    func testSearchUsesExactRuntimeBoundsAndDoesNotRankFilterWords() throws {
        func timed(_ minutes: Int?) -> KinoTitle {
            var title = film("Testfilm \(minutes ?? 0)")
            title.facts?.minutes = minutes
            return title
        }
        let candidates = [timed(89), timed(90), timed(91), timed(120), timed(121), timed(nil)]
        for query in ["höchstens 1h30min", "maximal 1 Stunde 30 Minuten", "höchstens 1h 30", "1,5 Stunden", "bis 90 Min."] {
            let intent = KinoIntent(query, available: candidates)
            XCTAssertEqual(intent.maxMinutes, 90, query)
            XCTAssertNil(intent.minMinutes, query)
            let found = try XCTUnwrap(KinoDiscovery.search(query, available: candidates))
            XCTAssertEqual(found.compactMap { $0.title.facts?.minutes }.sorted(), [89,90], query)
        }
        for query in ["über 120 Minuten", "mehr als 120 Minuten", "länger als 2h", "ab 121 min"] {
            let intent = KinoIntent(query, available: candidates)
            XCTAssertEqual(intent.minMinutes, 121, query)
            XCTAssertNil(intent.maxMinutes, query)
            let found = try XCTUnwrap(KinoDiscovery.search(query, available: candidates))
            XCTAssertEqual(found.compactMap { $0.title.facts?.minutes }, [121], query)
        }
        let capped = KinoIntent("nicht mehr als 120 Minuten", available: [])
        XCTAssertEqual(capped.maxMinutes, 120)
        XCTAssertNil(capped.minMinutes)
        XCTAssertEqual(KinoIntent("mindestens 90 Minuten und unter 2 Stunden", available: []).maxMinutes, 119)
        XCTAssertEqual(KinoIntent("mindestens 90 Minuten und unter 2 Stunden", available: []).minMinutes, 90)
    }

    func testSearchOnlyUsesConfirmedAudioAndHonorsNegation() throws {
        XCTAssertEqual(KinoID.language("English (Deutsch Untertitel)"), "en")
        XCTAssertNil(KinoID.language("Deutsch Untertitel"))
        XCTAssertNil(KinoID.language("kein Deutsch"))
        let en = film("Erster", languages: ["English (Deutsch Untertitel)"])
        let de = film("Zweiter", languages: ["Deutsch"])
        let mixed = film("Dritter", languages: ["de-DE","en"])
        let missing = film("Vierter", languages: ["kein Deutsch"])
        let unknown = film("Fünfter")
        let available = [en,de,mixed,missing,unknown]
        for query in ["auf Deutsch", "mit deutscher Tonspur", "deutsche Tonspur", "mit deutschem Ton"] {
            let intent = KinoIntent(query, available: available)
            XCTAssertEqual(intent.language, "de", query)
            let result = try XCTUnwrap(KinoDiscovery.search(query, available: available))
            XCTAssertEqual(Set(result.map(\.id)), Set([de.id,mixed.id]), query)
        }
        let negative = try XCTUnwrap(KinoDiscovery.search("kein Deutsch", available: available))
        XCTAssertEqual(negative.map(\.id), [en.id])
        let combined = try XCTUnwrap(KinoDiscovery.search("auf Englisch, aber ohne deutsche Tonspur", available: available))
        XCTAssertEqual(combined.map(\.id), [en.id])
        let english = try XCTUnwrap(KinoDiscovery.search("auf Englisch", available: available))
        XCTAssertEqual(Set(english.map(\.id)), Set([en.id,mixed.id]))
    }

    @MainActor
    func testPendingInvitationDoesNotCrossSignedInOwners() {
        let room = KinoTogether { _,_ in throw CancellationError() }
        room.invite = "012345ABCDEF"
        room.configure(owner: "A", lastRoom: nil)
        XCTAssertEqual(room.invite, "012345ABCDEF")
        room.configure(owner: nil, lastRoom: nil)
        XCTAssertTrue(room.invite.isEmpty)
        room.configure(owner: "A", lastRoom: nil)
        room.invite = "012345ABCDEF"
        room.configure(owner: "B", lastRoom: nil)
        XCTAssertTrue(room.invite.isEmpty)
    }
}

private actor KinoLobbyFixture {
    let room = UUID().uuidString
    let media: String
    private var ready = true
    private(set) var reads: [Bool?] = []
    private(set) var confirmations = 0

    init(media: String) { self.media = media }
    func simulateIdleGap() { ready = false }

    func send(_ body: Data) throws -> Data {
        guard let request = try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]],
              let fields = request["p"], let op = fields["op"] as? String else { throw URLError(.badURL) }
        if op == "state" {
            let rejoin = fields["rejoin"] as? Bool
            reads.append(rejoin)
            if rejoin == true { ready = false }
        } else if op == "ready" {
            ready = fields["ready"] as? Bool == true && (fields["duration"] as? Double ?? 0) > 1
            if ready { confirmations += 1 }
        }
        let now = Int64(Date.now.timeIntervalSince1970 * 1000)
        let answer: [String: Any] = [
            "ok": true, "room": room, "mode": "watch", "now": now, "at": now,
            "expires": now + 60_000, "host": true, "locked": false, "rev": 1,
            "media": ["id": media, "alias": media, "season": 0, "episode": 0],
            "position": 0, "playing": false, "started": false,
            "members": [["seat": 1, "me": true, "host": true, "online": true, "ready": ready,
                         "buffering": false, "reason": ready ? "" : "recheck"]],
            "items": [], "votes": [String: String](), "matches": []
        ]
        return try JSONSerialization.data(withJSONObject: answer)
    }
}

private final class KinoListingFixture: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let contents = """
        <a href="/contradiction" data-imdb="tt0304141" data-year="2004">Shrek 2</a>
        <a href="/duplicate" data-imdb="tt0304141" data-imdb-id="tt0298148">Fehler im Katalog</a>
        <a href="/english" data-audio-language="English (Deutsch Untertitel)" data-runtime="90">Tonspur A</a>
        <a href="/missing" data-audio-language="kein Deutsch" data-runtime="83">Tonspur B</a>
        <a href="/german" data-audio-language="de-DE, English" data-runtime="91">Tonspur C</a>
        """
        guard let url = request.url, let reply = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                                                                 headerFields: ["Content-Type": "text/html"]) else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL))
            return
        }
        client?.urlProtocol(self, didReceive: reply, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(contents.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

extension KinoTixTests {
    @MainActor
    func testRejoinOnlyOnceAndFreshAVPlayerAfterStaleLobby() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let media = try XCTUnwrap(KinoID.alias("startup-intro"))
        let wire = KinoLobbyFixture(media: media)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              transport: { body, _ in try await wire.send(body) })
        await store.start()
        let source = try XCTUnwrap(Bundle.main.url(forResource: "startup-intro", withExtension: "mp4"))
        await store.importFile(source)
        let room = store.room
        room.configure(owner: UUID().uuidString, lastRoom: wire.room)
        defer { room.forget() }
        await room.refresh()
        try await waitForPlayback { room.state?.me?.ready == true && store.staged != nil && !store.preparingRoom }
        let first = try XCTUnwrap(store.staged)
        await room.refresh()
        XCTAssertTrue(first === store.staged)
        await wire.simulateIdleGap()
        await room.refresh()
        try await waitForPlayback { room.state?.me?.ready == true && store.staged != nil && !store.preparingRoom }
        XCTAssertFalse(first === store.staged)
        let reads = await wire.reads
        XCTAssertEqual(reads.first, true)
        XCTAssertTrue(reads.dropFirst().allSatisfy { $0 == nil })
        let confirmations = await wire.confirmations
        XCTAssertEqual(confirmations, 2)
    }

    func testRealCatalogParsingPreservesAudioEvidenceAndIsolatesContradictoryIDs() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [KinoListingFixture.self]
        let client = KinoCatalogClient(configuration: configuration)
        let origin = try XCTUnwrap(URL(string: "https://catalog.example.org"))
        let catalog = KinoCatalog(id: "fixture", name: "Test", origin: origin, mediaHosts: ["media.example.org"],
                                  listing: ["items": "a"], detail: ["title": "h1", "groups": "section"])
        let rows = try await client.listing(catalog)
        XCTAssertEqual(rows.count, 5)
        for row in rows.prefix(2) {
            XCTAssertTrue(row.identityConflict)
            XCTAssertNil(row.enriched().identity)
            XCTAssertNil(row.facts?.collection)
            XCTAssertNil(KinoIndex.shared.trailerPage(for: row))
        }
        func results(_ query: String) throws -> [String] {
            try XCTUnwrap(KinoDiscovery.search(query, available: rows)).map { $0.title.name }
        }
        XCTAssertEqual(try results("mit deutscher Tonspur"), ["Tonspur C"])
        XCTAssertTrue(try results("mit deutscher Tonspur, höchstens 1h30min").isEmpty)
        XCTAssertEqual(try results("auf Englisch, maximal 1 Stunde 30 Minuten"), ["Tonspur A"])
        XCTAssertEqual(try results("kein Deutsch"), ["Tonspur A"])
    }
}

/// Every request is intercepted, including the detail page and the manually refreshed shelf.
private final class KinoCatalogScenario: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var responses: [String: (String, String)] = [:]

    static func set(_ catalog: KinoCatalog, list: String, detail: String) {
        lock.withLock { responses[catalog.origin.host()!] = (list, detail) }
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        guard let url = request.url, let host = url.host(),
              let pair = Self.lock.withLock({ Self.responses[host] }),
              let reply = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                                          headerFields: ["Content-Type": "text/html"]) else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL))
            return
        }
        let html: String
        switch url.path {
        case "/index.xml": html = "<urlset><url><loc>https://\(host)/same</loc></url></urlset>"
        case "/same": html = pair.1
        default: html = pair.0
        }
        client?.urlProtocol(self, didReceive: reply, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(html.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

private actor KinoMatchCatalogFixture {
    let room = UUID().uuidString
    private(set) var operations: [String] = []
    private(set) var latest: [String] = ["tt0298148"]

    func send(_ body: Data) throws -> Data {
        guard let data = try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]],
              let fields = data["p"], let op = fields["op"] as? String else { throw URLError(.badURL) }
        operations.append(op)
        if let keys = fields["items"] as? [String] { latest = keys }
        let now = Int64(Date.now.timeIntervalSince1970 * 1000)
        let answer: [String: Any] = [
            "ok": true, "room": room, "mode": "match", "now": now, "at": now,
            "expires": now + 60_000, "host": true, "locked": false, "rev": operations.count,
            "position": 0, "playing": false, "started": false,
            "members": [["seat": 1, "me": true, "host": true, "online": true, "ready": false, "buffering": false]],
            "items": latest, "votes": [String: String](), "matches": latest
        ]
        return try JSONSerialization.data(withJSONObject: answer)
    }
}

extension KinoTixTests {
    private var shrekList: String { #"<a href="/same" data-year="2004" data-audio-language="Deutsch">Shrek 2</a>"# }
    private var shrekBare: String { #"<a href="/same" data-audio-language="Deutsch">Shrek 2 2004</a>"# }
    private var prisonerList: String { #"<a href="/same" data-year="2004">Harry Potter und der Gefangene von Askaban</a>"# }
    private var playable: String { #"<section><video src="https://media.example.org/fixture.mp4"></video></section>"# }
    private var prisonerPage: String {
        #"<h1 data-year="2004" data-imdb="tt0304141">Harry Potter und der Gefangene von Askaban</h1>"# + playable
    }
    private func shrekPage(_ audio: String) -> String {
        "<h1 data-year=\"2004\" data-imdb=\"tt0298148\" data-audio-language=\"\(audio)\">Shrek 2</h1>" + playable
    }

    private func scenario() throws -> (KinoCatalog, KinoCatalogClient) {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [KinoCatalogScenario.self]
        let origin = try XCTUnwrap(URL(string: "https://\(UUID().uuidString.lowercased()).example.org"))
        return (KinoCatalog(id: "fixture", name: "Test", origin: origin, mediaHosts: ["media.example.org"],
                            listing: ["items": "a"], detail: ["title": "h1", "groups": "section", "poster": "img"]),
                KinoCatalogClient(configuration: config))
    }

    private func seedLegacyCatalog(_ catalog: KinoCatalog, in root: URL, known: KinoTitle? = nil) throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let row = KinoSyncRow(kind: "catalog", itemID: catalog.id, updatedAt: 1, value: KinoSyncValue(source: catalog))
        func object<T: Encodable>(_ value: T) throws -> Any {
            try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
        }
        var rows = [row.key: try object(row)]
        var observed: [String: Any] = [:]
        if let known {
            observed[known.id] = try object(known)
            let reference = KinoCatalogReference(url: known.id, title: known.name, season: 1, episode: 1, isSeries: false)
            let progress = KinoSyncRow(kind: "progress", itemID: KinoAddress.episodeID(known.id, 1, 1), updatedAt: 2,
                                       value: KinoSyncValue(time: 27, duration: 85, finished: false, catalog: reference))
            rows[progress.key] = try object(progress)
        }
        let old: [String: Any] = ["rows": rows, "outbox": [:], "localItems": [:], "favorites": observed,
                                  "observedTitles": observed]
        try JSONSerialization.data(withJSONObject: old).write(to: root.appending(path: "guest.json"))
    }

    func testBareYearsNeedAnIndependentMatchAndKeepNumberedTitles() throws {
        XCTAssertEqual(KinoID.titleAndYear("Shrek 2 2004").year, 2004)
        XCTAssertEqual(KinoID.titleAndYear("Shrek 2 2004").name, "Shrek 2")
        XCTAssertEqual(KinoID.alias("Shrek 2 2004"), KinoID.alias("Shrek 2", year: 2004))
        for name in ["Blade Runner 2049", "2012", "1984", "Unbekannt 2004"] {
            XCTAssertNil(KinoID.titleAndYear(name).year)
            XCTAssertEqual(KinoID.titleAndYear(name).name, name)
        }
        XCTAssertEqual(KinoID.titleAndYear("Blade Runner 2049", year: 2017).name, "Blade Runner 2049")
        XCTAssertFalse(film("Harry Potter and the Prisoner of Azkaban", 2004)
            .conflicts(with: film("Harry Potter und der Gefangene von Askaban", 2004)))
        XCTAssertTrue(film("Shrek 2 2004").conflicts(with: film("Harry Potter und der Gefangene von Askaban", 2004)))
    }

    func testOneCatalogAddressCannotSupplyTwoWorksOrBorrowADifferentTrailer() async throws {
        let (catalog, client) = try scenario()
        let wrongYear = #"<script type="application/ld+json">{"@type":"Movie","name":"Shrek 2 (2008)"}</script>"#
        let wrongIDs = #"<script type="application/ld+json">[{"@type":"Movie","name":"Shrek 2","sameAs":"https://www.imdb.com/title/tt0304141/"},{"@type":"Movie","name":"Shrek 2","sameAs":"https://www.imdb.com/title/tt0298148/"}]</script>"#
        for list in [shrekList, shrekBare, #"<a href="/same">Shrek 2</a>"#] {
            for page in [prisonerPage, prisonerPage.replacingOccurrences(of: playable, with: ""),
                         "<h1>Harry Potter und der Gefangene von Askaban (2004)</h1>" + playable,
                         "<h1>Anderer Film</h1>" + playable, shrekPage("Deutsch") + wrongYear,
                         shrekPage("Deutsch") + wrongIDs] {
                KinoCatalogScenario.set(catalog, list: list, detail: page)
                let rows = try await client.listing(catalog, refresh: true)
                let selected = try XCTUnwrap(rows.first)
                do {
                    _ = try await client.detail(selected, in: catalog)
                    XCTFail("Eine abweichende Detailseite wurde übernommen.")
                } catch is KinoCatalogConflict {}
                do {
                    _ = try await client.cover(selected, in: catalog)
                    XCTFail("Das Cover der falschen Detailseite wurde übernommen.")
                } catch is KinoCatalogConflict {}
            }
        }
        KinoCatalogScenario.set(catalog, list: shrekList + prisonerList, detail: shrekPage("Deutsch"))
        let duplicates = try await client.listing(catalog, refresh: true)
        XCTAssertEqual(duplicates.count, 1)
        XCTAssertTrue(try XCTUnwrap(duplicates.first).identityConflict)
        XCTAssertNil(duplicates.first?.identity)
    }

    @MainActor
    func testCoverFetchMarksAConflictingCatalogBeforeAVote() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, client) = try scenario()
        try seedLegacyCatalog(catalog, in: root)
        KinoCatalogScenario.set(catalog, list: shrekList, detail: prisonerPage + #"<img src="/incorrect.jpg">"#)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: client)
        await store.start()
        await store.refreshHome()
        let title = try XCTUnwrap(store.movieChoices.first?.value)
        await store.loadCover(for: title)
        XCTAssertNil(store.poster(for: title))
        XCTAssertTrue(store.movieChoices.isEmpty)
        XCTAssertTrue(store.allAvailable.isEmpty)
        XCTAssertNil(store.titles.first?.identity)
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch") + #"<img src="/correct.jpg">"#)
        await store.refreshHome()
        XCTAssertEqual(store.movieChoices.first?.key, "tt0298148")
        XCTAssertEqual(store.poster(for: title)?.lastPathComponent, "correct.jpg")
    }

    @MainActor
    func testStaleLegacyCacheAndBookmarksSurviveAnAddressChangeUntilCorrected() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, client) = try scenario()
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch"))
        let known = try await client.listing(catalog)
        let shrek = try XCTUnwrap(known.first)
        try seedLegacyCatalog(catalog, in: root, known: shrek)
        KinoCatalogScenario.set(catalog, list: prisonerList, detail: shrekPage("Deutsch"))
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: client)
        await store.start()
        await store.refreshHome()
        XCTAssertTrue(store.allAvailable.isEmpty)
        XCTAssertTrue(store.movieChoices.isEmpty)
        XCTAssertTrue(store.continueWatching.isEmpty)
        XCTAssertEqual(store.progress.first?.value.time, 27)
        XCTAssertEqual(store.favoriteTitles.first?.name, "Shrek 2")
        let blocked = try XCTUnwrap(store.titles.first)
        XCTAssertTrue(blocked.identityConflict)
        XCTAssertNil(KinoRoomMedia(blocked, KinoEpisode(id: "test", season: 1, number: 1, links: [])))
        XCTAssertNil(KinoIndex.shared.trailerPage(for: blocked))
        XCTAssertFalse(KinoIntent("auf Deutsch", available: []).accepts(blocked))
        let retry = await store.confirmedMovie(shrek, key: "tt0298148")
        XCTAssertNil(retry)
        let restarted = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                                  catalogClient: client)
        await restarted.start()
        XCTAssertTrue(restarted.allAvailable.isEmpty)
        await restarted.refreshHome()
        XCTAssertTrue(restarted.movieChoices.isEmpty)
        KinoCatalogScenario.set(catalog, list: shrekBare, detail: shrekPage("Deutsch"))
        await restarted.refreshHome()
        XCTAssertEqual(restarted.movieChoices.map(\.key), ["tt0298148"])
        XCTAssertEqual(restarted.favoriteTitles.first?.identity, "tt0298148")
        XCTAssertEqual(restarted.continueWatching.first?.seconds, 27)
        let verified = await restarted.confirmedMovie(shrek, key: "tt0298148")
        XCTAssertEqual(verified?.identity, "tt0298148")

        // Even a legitimate replacement at the same path must start without the previous film's facts.
        KinoCatalogScenario.set(catalog, list: prisonerList, detail: prisonerPage)
        await restarted.refreshHome()
        XCTAssertTrue(restarted.movieChoices.isEmpty)
        let replacement = try await restarted.detail(XCTUnwrap(restarted.titles.first))
        XCTAssertEqual(replacement.title.identity, "tt0304141")
        XCTAssertTrue(restarted.continueWatching.isEmpty)
        XCTAssertNil(restarted.position(try XCTUnwrap(replacement.episodes.first).id))
        XCTAssertEqual(restarted.progress.first?.value.time, 27)
        XCTAssertEqual(restarted.favoriteTitles.first?.name, "Shrek 2")
        XCTAssertNil(restarted.favoriteTitles.first?.identity)
        XCTAssertFalse(KinoIntent("auf Deutsch", available: []).accepts(replacement.title))
        do {
            _ = try await restarted.detail(shrek)
            XCTFail("Der alte Favorit darf die neue Belegung nicht öffnen.")
        } catch is KinoCatalogConflict {}
    }

    @MainActor
    func testMatchVoteAndWatchRejectMismatchedDetailsAndRecoverInFreshProfile() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, client) = try scenario()
        try seedLegacyCatalog(catalog, in: root)
        let fixture = KinoMatchCatalogFixture()
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              transport: { body, _ in try await fixture.send(body) }, catalogClient: client)
        KinoCatalogScenario.set(catalog, list: shrekBare, detail: prisonerPage)
        await store.start()
        store.createProfile("Neues Profil")
        try await waitForPlayback { store.titles.count == 1 }
        XCTAssertNotNil(store.localProfile)
        let shrek = try XCTUnwrap(store.movieChoices.first?.value)
        let room = store.room
        room.configure(owner: UUID().uuidString, lastRoom: fixture.room)
        defer { room.forget() }
        await room.refresh()
        await store.respondToMatch(shrek, key: "tt0298148", in: fixture.room, vote: "yes")
        await store.respondToMatch(shrek, key: "tt0298148", in: fixture.room)
        let rejected = await fixture.operations
        XCTAssertTrue(rejected.contains("items"))
        XCTAssertFalse(rejected.contains("watch"))
        XCTAssertFalse(rejected.contains("vote"))
        let retained = await fixture.latest
        XCTAssertTrue(retained.isEmpty)
        XCTAssertTrue(store.movieChoices.isEmpty)
        XCTAssertTrue(store.allAvailable.isEmpty)
        XCTAssertNil(store.candidate)
        KinoCatalogScenario.set(catalog, list: shrekBare, detail: shrekPage("English"))
        await store.refreshHome()
        let confirmed = try XCTUnwrap(store.movieChoices.first)
        await room.send(KinoRoomRequest(op: .items, room: fixture.room, items: [confirmed.key]))
        await store.respondToMatch(confirmed.value, key: confirmed.key, in: fixture.room, vote: "yes")
        await store.respondToMatch(confirmed.value, key: confirmed.key, in: fixture.room)
        let accepted = await fixture.operations
        XCTAssertEqual(Array(accepted.suffix(2)), ["vote", "watch"])
    }

    @MainActor
    func testExplicitAudioExclusionsBeatTheListAndPreviousObservationsUntilCorrected() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, client) = try scenario()
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch"))
        let listed = try await client.listing(catalog)
        let shrek = try XCTUnwrap(listed.first)
        try seedLegacyCatalog(catalog, in: root, known: shrek)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: client)
        await store.start()
        await store.refreshHome()
        let german = KinoIntent("mit deutscher Tonspur", available: [])
        let english = KinoIntent("auf Englisch", available: [])
        XCTAssertTrue(german.accepts(try XCTUnwrap(store.allAvailable.first)))
        let structured = #"<script type="application/ld+json">{"@type":"Movie","name":"Shrek 2","audioLanguage":["kein Deutsch","English"]}</script>"#
        for page in [shrekPage("kein Deutsch"), shrekPage("keine deutsche Tonspur"), shrekPage("nicht auf Deutsch"),
                     shrekPage("no German"), shrekPage("ohne deutsche Tonspur"), shrekPage("Deutsch") + structured] {
            KinoCatalogScenario.set(catalog, list: shrekList, detail: page)
            let result = try await store.detail(shrek)
            XCTAssertEqual(result.title.facts?.excludedAudio, ["de"])
            XCTAssertFalse(german.accepts(result.title))
            XCTAssertFalse(german.accepts(try XCTUnwrap(store.allAvailable.first)))
            XCTAssertFalse(german.accepts(try XCTUnwrap(store.titles.first)))
            XCTAssertFalse(german.accepts(try XCTUnwrap(store.favoriteTitles.first)))
        }
        XCTAssertTrue(english.accepts(try XCTUnwrap(store.allAvailable.first)))
        XCTAssertTrue(english.accepts(try XCTUnwrap(store.titles.first)))
        XCTAssertTrue(english.accepts(try XCTUnwrap(store.favoriteTitles.first)))
        let restarted = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                                  catalogClient: client)
        await restarted.start()
        await restarted.refreshHome()
        XCTAssertFalse(german.accepts(try XCTUnwrap(restarted.allAvailable.first)))
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch"))
        let corrected = try await restarted.detail(shrek)
        XCTAssertTrue(german.accepts(corrected.title))
        XCTAssertTrue(german.accepts(try XCTUnwrap(restarted.allAvailable.first)))

        let denied = shrekList.replacingOccurrences(of: "Deutsch", with: "kein Deutsch")
        KinoCatalogScenario.set(catalog, list: denied, detail: shrekPage("Deutsch"))
        await restarted.refreshHome()
        XCTAssertFalse(german.accepts(try XCTUnwrap(restarted.allAvailable.first)))
        let contradicted = try await restarted.detail(shrek)
        XCTAssertFalse(german.accepts(contradicted.title))
        XCTAssertFalse(german.accepts(try XCTUnwrap(restarted.allAvailable.first)))
    }
}

extension KinoTixTests {
    @MainActor
    func testBookmarkCannotBypassAnUnloadedContradictoryShelf() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, originalClient) = try scenario()
        KinoCatalogScenario.set(catalog, list: prisonerList, detail: prisonerPage)
        let oldRows = try await originalClient.listing(catalog)
        let old = try XCTUnwrap(oldRows.first)
        try seedLegacyCatalog(catalog, in: root, known: old)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [KinoCatalogScenario.self]
        let cold = KinoCatalogClient(configuration: config)
        KinoCatalogScenario.set(catalog, list: shrekList, detail: prisonerPage)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: cold)
        await store.start()
        // The guest opens a saved item while the home shelf has not yet been loaded after startup.
        let vote = await store.confirmedMovie(old, key: "tt0304141")
        XCTAssertNil(vote)
        XCTAssertTrue(store.movieChoices.isEmpty)
        XCTAssertTrue(store.allAvailable.isEmpty)
        let rows = try await originalClient.listing(catalog, refresh: true)
        XCTAssertEqual(rows.first?.identity, "tt0298148")
        do {
            _ = try await originalClient.detail(old, in: catalog)
            XCTFail("Eine aktuelle widersprechende Katalogzeile darf nicht durch einen alten Favoriten umgangen werden.")
        } catch is KinoCatalogConflict {}
        KinoCatalogScenario.set(catalog, list: prisonerList, detail: prisonerPage)
        await store.refreshHome()
        XCTAssertEqual(store.movieChoices.first?.key, "tt0304141")
        XCTAssertEqual(store.continueWatching.first?.seconds, 27)
    }

    @MainActor
    func testColdCatalogListExclusionSupersedesSavedAudio() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (catalog, originalClient) = try scenario()
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch"))
        let oldRows = try await originalClient.listing(catalog)
        let old = try XCTUnwrap(oldRows.first)
        try seedLegacyCatalog(catalog, in: root, known: old)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [KinoCatalogScenario.self]
        let cold = KinoCatalogClient(configuration: config)
        KinoCatalogScenario.set(catalog, list: shrekList.replacingOccurrences(of: "Deutsch", with: "kein Deutsch"),
                                detail: shrekPage(""))
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: cold)
        await store.start()
        let resolved = try await store.detail(old)
        let german = KinoIntent("mit deutscher Tonspur", available: [])
        XCTAssertFalse(german.accepts(resolved.title))
        XCTAssertFalse(german.accepts(try XCTUnwrap(store.allAvailable.first)))
        XCTAssertEqual(store.continueWatching.first?.seconds, 27)
    }
}

extension KinoTixTests {
    @MainActor
    func testIndexOnlyTitleCanBeRetriedAfterRepairAndARestart() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (base, client) = try scenario()
        let catalog = KinoCatalog(id: base.id, name: base.name, origin: base.origin,
                                  index: base.origin.appending(path: "index.xml"), mediaHosts: base.mediaHosts,
                                  listing: base.listing, detail: base.detail)
        try seedLegacyCatalog(catalog, in: root)
        let other = #"<a href="/other">Sonstiges</a>"#
        KinoCatalogScenario.set(catalog, list: other, detail: prisonerPage)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: client)
        await store.start()
        await store.refreshHome()
        let results = await store.search("Same")
        let indexed = try XCTUnwrap(results.first)
        XCTAssertEqual(indexed.name, "Same")
        do {
            _ = try await store.detail(indexed)
            XCTFail("Die abweichende Detailseite wurde übernommen.")
        } catch is KinoCatalogConflict {}
        let restarted = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                                  catalogClient: client)
        await restarted.start()
        await restarted.refreshHome()
        KinoCatalogScenario.set(catalog, list: other, detail: "<h1>Same</h1>" + playable)
        let fresh = await restarted.search("Same")
        let retry = try XCTUnwrap(fresh.first)
        XCTAssertNil(retry.identity)
        let corrected = try await restarted.detail(retry)
        XCTAssertEqual(corrected.title.identity, indexed.identity)
        XCTAssertTrue(restarted.movieChoices.contains { $0.key == indexed.identity })
    }
}

extension KinoTixTests {
    @MainActor
    func testReusedAddressDoesNotLetReplacementDeleteAnOlderBookmark() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (base, client) = try scenario()
        let catalog = KinoCatalog(id: base.id, name: base.name, origin: base.origin,
                                  index: base.origin.appending(path: "index.xml"), mediaHosts: base.mediaHosts,
                                  listing: base.listing, detail: base.detail)
        KinoCatalogScenario.set(catalog, list: shrekList, detail: shrekPage("Deutsch"))
        let oldRows = try await client.listing(catalog)
        let saved = try XCTUnwrap(oldRows.first)
        try seedLegacyCatalog(catalog, in: root, known: saved)
        KinoCatalogScenario.set(catalog, list: #"<a href="/other">Sonstiges</a>"#, detail: "<h1>Same</h1>" + playable)
        let store = KinoStore(root: root, account: KinoAccountClient(keychainNamespace: UUID().uuidString),
                              catalogClient: client)
        await store.start()
        await store.refreshHome()
        let found = await store.search("Same")
        let requested = try XCTUnwrap(found.first)
        let replacement = try await store.detail(requested)
        XCTAssertEqual(replacement.title.name, "Same")
        XCTAssertFalse(store.favorites.contains(replacement.title.id))
        XCTAssertTrue(store.movieChoices.contains { $0.key == replacement.title.identity })
        XCTAssertFalse(store.isFavorite(replacement.title))
        XCTAssertFalse(store.toggleFavorite(replacement.title))
        let old = try XCTUnwrap(store.favoriteTitles.first)
        XCTAssertEqual(old.name, saved.name)
        XCTAssertEqual(store.progress.first?.value.time, 27)
        XCTAssertTrue(store.isFavorite(old))
        XCTAssertTrue(store.toggleFavorite(old))
        XCTAssertTrue(store.favoriteTitles.isEmpty)
        XCTAssertTrue(store.toggleFavorite(replacement.title))
        XCTAssertTrue(store.isFavorite(replacement.title))
        XCTAssertEqual(store.favoriteTitles.first?.name, "Same")
    }
}

extension KinoTixTests {
    func testSharedBufferRequiresProgressAndFiltersBriefWaitsAndSeeks() {
        var monitor = KinoRoomProgress()
        func step(_ at: Double, _ position: Double, empty: Bool = false, change: Bool = false, expected: Bool = true) -> Bool {
            _ = monitor.waiting(at: at, position: position, expected: expected, changed: change,
                                playerWaiting: false, bufferEmpty: empty)
            return monitor.shouldPauseRoom
        }
        XCTAssertFalse(step(0, 0, empty: true, change: true))
        XCTAssertFalse(step(0.9, 0, empty: true))
        XCTAssertFalse(step(1.0, 0.1))
        XCTAssertFalse(step(2.0, 1.1))
        XCTAssertFalse(step(2.16, 1.1, empty: true))
        XCTAssertFalse(step(2.32, 1.25))
        XCTAssertTrue(step(2.64, 1.25, empty: true))
        XCTAssertFalse(step(2.8, 1.25, empty: true, expected: false))
        XCTAssertFalse(step(3.0, 1.25, change: true))
        XCTAssertFalse(step(3.1, 23.0))
        XCTAssertFalse(step(3.65, 23.0, empty: true))
        XCTAssertTrue(step(4.35, 23.0, empty: true))
        XCTAssertFalse(step(4.5, 23.15))
        XCTAssertFalse(step(4.82, 23.15))
        XCTAssertTrue(step(5.0, 23.15))
        XCTAssertFalse(step(5.1, 23.15, change: true))
    }

    func testBufferEvidencePrecedesDriftAndResetsOnIntentionalControls() {
        var monitor = KinoRoomProgress()
        XCTAssertFalse(monitor.waiting(at: 0, position: 6, expected: true, changed: true, playerWaiting: false))
        XCTAssertFalse(monitor.waiting(at: 0.16, position: 6, expected: true, changed: false, playerWaiting: false))
        for wall in [0.33, 0.5, 0.81, 1.2, 1.5, 3.2] {
            XCTAssertTrue(monitor.waiting(at: wall, position: 6.002, expected: true, changed: false, playerWaiting: false))
        }
        XCTAssertFalse(monitor.waiting(at: 3.5, position: 6.002, expected: false, changed: true, playerWaiting: false))
        XCTAssertFalse(monitor.waiting(at: 4, position: 6.002, expected: false, changed: false, playerWaiting: true))
        XCTAssertFalse(monitor.waiting(at: 5, position: 23, expected: true, changed: true, playerWaiting: false))
        XCTAssertTrue(monitor.waiting(at: 5.12, position: 23, expected: true, changed: false, playerWaiting: true))
        XCTAssertFalse(monitor.waiting(at: 5.3, position: 23.2, expected: true, changed: false, playerWaiting: false))
    }
}
