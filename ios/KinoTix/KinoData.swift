import Foundation

struct KinoLocalProfile: Codable, Hashable, Identifiable {
    let id: UUID
    let name: String
}

/// Film metadata ships with the app. A title alone may suggest a catalog search, never an ID.
struct KinoIndex: Sendable {
    struct Film: Decodable, Sendable {
        struct Trailer: Decodable, Sendable { let url: String; let language: String? }
        struct Page: Decodable, Sendable { let url: String; let title: String; let language: String }
        let imdb: String
        let title: String
        let year: Int
        let names: [String]
        let genres: [String]
        let runtime: Int?
        let collection: String?
        let part: Int?
        let trailer: Trailer?
        let trailerPage: Page?
        let themes: String?
    }

    static let shared: KinoIndex = {
        guard let file = Bundle.main.url(forResource: "film-data", withExtension: "json"),
              let data = try? Data(contentsOf: file), let records = try? JSONDecoder().decode([Film].self, from: data) else {
            return KinoIndex([])
        }
        return KinoIndex(records)
    }()

    private let byIMDb: [String: Film]
    private let byNameYear: [String: [String]]
    private let byAlias: [String: String]

    init(_ films: [Film]) {
        var byID: [String: Film] = [:], matches: [String: [String]] = [:]
        for film in films where KinoID.imdb(film.imdb) != nil && byID[film.imdb] == nil {
            byID[film.imdb] = film
            for name in Set(([film.title] + film.names).map(KinoID.normalize)) where !name.isEmpty {
                matches[name + "|\(film.year)", default: []].append(film.imdb)
            }
        }
        byIMDb = byID
        byNameYear = matches
        byAlias = Dictionary(uniqueKeysWithValues: matches.compactMap { key, ids in
            guard ids.count == 1, let id = ids.first else { return nil }
            return ("n" + KinoID.sha(key), id)
        })
    }

    func recognizes(name: String, year: Int) -> Bool {
        byNameYear[KinoID.normalize(name) + "|\(year)"]?.count == 1
    }

    /// Two independently established IDs must agree, even when both films share a release year.
    func conflicts(name: String, imdb: String?, year: Int?, series: Bool) -> Bool {
        guard !series else { return false }
        let label = KinoID.titleAndYear(name)
        if let printed = label.year, let year, printed != year { return true }
        guard let id = KinoID.imdb(imdb) else { return false }
        let pair = KinoID.titleAndYear(name, year: year ?? label.year ?? byIMDb[id]?.year)
        guard let release = pair.year else { return false }
        if let film = byIMDb[id], film.year != release { return true }
        let matches = byNameYear[KinoID.normalize(pair.name) + "|\(release)"] ?? []
        return matches.count == 1 && matches.first != id
    }

    func compatible(id: String, alias: String, series: Bool) -> Bool {
        if id == alias { return true }
        guard let primary = KinoID.imdb(id), KinoID.imdb(alias) == nil else { return false }
        return series || byAlias[alias].map { $0 == primary } ?? true
    }

    func lookup(name: String, imdb: String?, year: Int?, series: Bool) -> KinoFacts? {
        guard !series, !conflicts(name: name, imdb: imdb, year: year, series: series) else { return nil }
        let pair = KinoID.titleAndYear(name, year: year)
        let film: Film
        if let imdb {
            guard let matched = byIMDb[imdb], pair.year == nil || matched.year == pair.year else { return nil }
            film = matched
        } else {
            guard let year = pair.year, let ids = byNameYear[KinoID.normalize(pair.name) + "|\(year)"],
                  ids.count == 1, let id = ids.first, let matched = byIMDb[id] else { return nil }
            film = matched
        }
        let trailer = film.trailer.flatMap { KinoAddress.https($0.url) }
        return KinoFacts(imdb: film.imdb, year: film.year, minutes: film.runtime, genres: film.genres,
                         trailer: trailer, collection: film.collection, part: film.part)
    }

    func name(for imdb: String) -> String? { byIMDb[imdb]?.title }
    func keywords(for imdb: String?) -> String { imdb.flatMap { byIMDb[$0]?.themes } ?? "" }
    var films: [Film] { Array(byIMDb.values) }

    func trailerPage(for title: KinoTitle) -> Film.Page? {
        guard !title.identityConflict, let imdb = title.facts?.imdb, let film = byIMDb[imdb], !title.isSeries,
              title.year == nil || title.year == film.year else { return nil }
        return film.trailerPage
    }

    func siblings(in collection: String, except id: String?) -> [Film] {
        byIMDb.values.filter { $0.collection == collection && $0.imdb != id }
            .sorted { ($0.part ?? Int.max, $0.year, $0.title) < ($1.part ?? Int.max, $1.year, $1.title) }
    }
}

struct KinoHomePreferences: Codable, Equatable, Sendable {
    static let defaults = ["continue","new","lists","taste","catalog"]
    static let labels = ["continue": "Weiterschauen", "new": "Neue Folgen", "lists": "Merkliste",
                         "taste": "Für dich", "catalog": "Mediathek"]
    var order = defaults
    var hidden: [String] = []
    var updated: Int64 = 0

    var valid: Bool {
        order.count == Self.defaults.count && Set(order) == Set(Self.defaults) &&
            Set(hidden).isSubset(of: Self.defaults) && Set(hidden).count == hidden.count && updated >= 0
    }

    var visible: [String] { order.filter { !hidden.contains($0) } }
}

struct KinoWatchEvent: Codable, Equatable, Identifiable, Sendable {
    let id: UUID
    let start: Int64
    let seconds: Double
    let media: String
    let season: Int
    let episode: Int
    let genres: [String]

    var valid: Bool {
        (1...300).contains(seconds) && start > 0 && start <= Int64(Date.now.timeIntervalSince1970 * 1000) + 300_000 &&
            KinoRoomMedia(id: media, alias: media, season: season, episode: episode).valid &&
            genres.count <= 6 && genres.allSatisfy { KinoID.safeLabel($0) == $0 }
    }
}

struct KinoTripProposal: Codable, Equatable, Sendable {
    struct Item: Codable, Equatable, Sendable {
        let id: String
        let alias: String
        let season: Int
        let episode: Int
        let quality: Int
        var media: KinoRoomMedia { KinoRoomMedia(id: id, alias: alias, season: season, episode: episode) }
    }
    let updated: Int64
    let minutes: Int
    let bytes: Int64
    let items: [Item]

    var valid: Bool {
        updated > 0 && (1...14_400).contains(minutes) && (1...10_000_000_000_000).contains(bytes) &&
            items.count <= 100 && items.allSatisfy { $0.media.valid && ($0.quality == 0 || (144...4320).contains($0.quality)) }
    }
}

/// Stored separately from 0.2.3 libraries to keep upgrades and rollback safe.
struct KinoFeatures: Codable {
    var home = KinoHomePreferences()
    var room: String? = nil
    var trip: KinoTripProposal? = nil
    var collecting = true
    var measurementStarted: Int64? = nil
    var events: [String: KinoWatchEvent] = [:]
    var outbox: [UUID] = []
    var cursor: Int64 = 0
    var sources: [String: KinoSourceStats] = [:]
    var tripSent: Int64 = 0
    var homeSent: Int64 = 0

    struct Upload: Encodable {
        var op = "sync"
        var home: KinoHomePreferences?
        var events: [KinoWatchEvent]?
        var trip: KinoTripProposal?
        var stats: Bool
        var since: Int64
    }

    struct Download: Decodable {
        var ok: Bool
        var home: KinoHomePreferences?
        var events: [KinoWatchEvent]?
        var trip: KinoTripProposal?
        var cursor: Int64?
        var more: Bool?
    }

    func pending() -> Upload {
        let batch = collecting ? outbox.prefix(100).compactMap { events[$0.uuidString] }.filter(\.valid) : []
        let candidate = trip.flatMap { $0.valid && $0.updated > tripSent ? $0 : nil }
        return Upload(home: home.valid && home.updated > homeSent ? home : nil, events: batch.isEmpty ? nil : batch,
                      trip: candidate, stats: collecting, since: cursor)
    }

    mutating func merge(_ response: Download, sent: Upload) {
        guard response.ok else { return }
        if let newer = response.home, newer.valid, newer.updated > home.updated { home = newer }
        if let newer = response.trip, newer.valid, newer.updated > (trip?.updated ?? 0) { trip = newer }
        homeSent = max(homeSent, sent.home?.updated ?? 0, response.home?.updated ?? 0)
        tripSent = max(tripSent, sent.trip?.updated ?? 0, response.trip?.updated ?? 0)
        if let sent = sent.events {
            let done = Set(sent.map(\.id))
            outbox.removeAll { done.contains($0) }
        }
        guard collecting, sent.stats else { return }
        for event in response.events ?? [] where event.valid {
            events[event.id.uuidString] = event
            measurementStarted = min(measurementStarted ?? event.start, event.start)
        }
        if let next = response.cursor, next >= cursor { cursor = next }
    }
}
