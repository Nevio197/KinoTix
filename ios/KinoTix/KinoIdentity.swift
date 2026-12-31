import CryptoKit
import Foundation

/// Only explicit metadata or a verified local record may attach a trailer or a collection.
struct KinoFacts: Codable, Hashable, Sendable {
    var imdb: String?
    var year: Int?
    var minutes: Int?
    var genres: [String] = []
    var languages: [String] = []
    var edition: String?
    var synopsis: String?
    var trailer: URL?
    var collection: String?
    var part: Int?
    // Optional so pre-0.3.1 libraries keep decoding. A conflict must survive a second enrichment.
    var identityConflict: Bool?
    // Keep an explicit denial distinct from a missing audio tag when merging a shelf and a detail page.
    var excludedAudio: [String]?

    var audioTracks: Set<String> {
        Set(languages.flatMap(KinoID.audioLanguages)).subtracting(excludedAudio ?? [])
    }

    func filling(_ other: Self?) -> Self {
        guard identityConflict != true, let other, other.identityConflict != true,
              !(imdb != nil && other.imdb != nil && imdb != other.imdb),
              !(year != nil && other.year != nil && year != other.year) else { return self }
        let excluded = Set(excludedAudio ?? []).union(other.excludedAudio ?? [])
        func allowed(_ values: [String]) -> [String] {
            guard !excluded.isEmpty else { return values }
            return values.filter { excluded.isDisjoint(with: KinoID.audioLanguages($0)) }
        }
        let tracks = allowed(languages)
        return Self(imdb: imdb ?? other.imdb, year: year ?? other.year,
                    minutes: minutes ?? other.minutes, genres: genres.isEmpty ? other.genres : genres,
                    languages: tracks.isEmpty ? allowed(other.languages) : tracks, edition: edition ?? other.edition,
                    synopsis: synopsis ?? other.synopsis, trailer: trailer ?? other.trailer,
                    collection: collection ?? other.collection, part: part ?? other.part,
                    excludedAudio: excluded.isEmpty ? nil : excluded.sorted())
    }
}

enum KinoID {
    static func sha(_ value: String) -> String {
        SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func normalize(_ text: String) -> String {
        let decomposed = text.lowercased().replacingOccurrences(of: "ß", with: "ss")
            .decomposedStringWithCanonicalMapping
        return String(decoding: decomposed.utf8.filter { (48...57).contains($0) || (97...122).contains($0) }, as: UTF8.self)
    }

    static func year(_ s: String?) -> Int? {
        guard let text = s, let year = Int(text.prefix(4)), (1888...2100).contains(year) else { return nil }
        return year
    }

    static func titleAndYear(_ raw: String, year: Int? = nil) -> (name: String, year: Int?) {
        var name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        var result = year.flatMap { (1888...2100).contains($0) ? $0 : nil }
        if let suffix = name.range(of: #"(?:\([0-9]{4}\)|\[[0-9]{4}\])$"#, options: .regularExpression),
           let detected = Self.year(String(name[suffix].dropFirst())), result == nil || result == detected {
            name = String(name[..<suffix.lowerBound])
            result = detected
        } else if let result, name.hasSuffix(" \(result)") {
            name = String(name.dropLast(5))
        } else if result == nil, name.count > 5, name.dropLast(4).last == " ",
                  let detected = Self.year(String(name.suffix(4))),
                  KinoIndex.shared.recognizes(name: String(name.dropLast(5)), year: detected) {
            // An unmarked number can be part of the title, as in "Blade Runner 2049".
            name = String(name.dropLast(5))
            result = detected
        }
        return (name.trimmingCharacters(in: .whitespacesAndNewlines), result)
    }

    static func alias(_ name: String, year: Int? = nil) -> String? {
        let pair = titleAndYear(name, year: year)
        let norm = normalize(pair.name)
        guard !norm.isEmpty else { return nil }
        return "n" + sha("\(norm)|\(pair.year ?? 0)")
    }

    static func imdb(_ text: String?) -> String? {
        guard let text, text.range(of: #"^tt[0-9]{7,12}$"#, options: .regularExpression) != nil else { return nil }
        return text
    }

    static func valid(_ id: String) -> Bool {
        imdb(id) != nil || id.range(of: #"^n[a-f0-9]{64}$"#, options: .regularExpression) != nil
    }

    static func safeLabel(_ raw: String, maxLength: Int = 32) -> String? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.count <= maxLength,
              text.range(of: #"^[\p{L}0-9 &+–-]+$"#, options: .regularExpression) != nil else { return nil }
        return text
    }

    static func language(_ raw: String) -> String? {
        // Audio labels can carry an explanatory suffix, e.g. "English (Deutsch Untertitel)".
        // Never use the subtitle language or assume that a negated label denotes a track.
        let label = raw.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        let base = label.replacingOccurrences(of: #"\s*[\(\[][^()\[\]]*[\)\]]\s*$"#, with: "", options: .regularExpression)
        if label != base, label.range(of: #"\b(?:untertitel|subtitles?|subs?|ut)\b"#, options: .regularExpression) != nil {
            let note = String(label.dropFirst(base.count))
            guard note.range(of: #"\b(?:deutsch\w*|englisch\w*|german|english|français|french|spanish|italian|de|en|fr|it|es)\b"#,
                             options: .regularExpression) != nil else { return nil }
        }
        let tag = base.wholeMatch(of: #/([a-z]{2,3})(?:[-_][a-z]{4})?(?:[-_](?:[a-z]{2}|[0-9]{3}))?/#)
            .map { String($0.1) } ?? base
        switch tag {
        case "de", "deutsch", "deu", "ger", "german": return "de"
        case "en", "englisch", "eng", "english": return "en"
        case "fr","französisch","fra","fre","french": return "fr"
        case "es","spanisch","spa","spanish": return "es"
        case "it","italienisch","ita","italian": return "it"
        default: return tag.range(of: #"^[a-z]{2}$"#, options: .regularExpression) != nil ? tag : nil
        }
    }

    static func audioLanguages(_ label: String) -> [String] {
        label.components(separatedBy: CharacterSet(charactersIn: ",/;|+")).compactMap(language)
    }

    static func audioMetadata(_ labels: [String]) -> (tracks: [String], excluded: [String]?) {
        var excluded = Set<String>()
        let expression = #/\b(?:kein(?:e[rnms]?)?|ohne|nicht|no)\s+(?:(?:auf|in|mit)\s+)?(deutsch|englisch|französisch|italienisch|spanisch|german|english|french|spanish|italian|[a-z]{2,3})(?:e[rnms]?)?\b(?!\s+(?:untertiteln?|subtitles?|subs?|ut)\b)/#
        for label in labels {
            for match in label.lowercased().matches(of: expression) {
                if let tag = language(String(match.1)) { excluded.insert(tag) }
            }
        }
        return (labels.flatMap(audioLanguages).filter { !excluded.contains($0) }, excluded.isEmpty ? nil : excluded.sorted())
    }
}

extension KinoTitle {
    var identityConflict: Bool {
        facts?.identityConflict == true ||
            KinoIndex.shared.conflicts(name: name, imdb: facts?.imdb, year: facts?.year, series: isSeries)
    }
    var identity: String? {
        guard !identityConflict else { return nil }
        return KinoID.imdb(facts?.imdb) ?? KinoID.alias(name, year: facts?.year)
    }
    var alias: String? { identityConflict ? nil : KinoID.alias(name, year: facts?.year) }
    var year: Int? { KinoID.titleAndYear(name, year: facts?.year).year }
    var editionHash: String? {
        guard let raw = facts?.edition, !KinoID.normalize(raw).isEmpty else { return nil }
        return KinoID.sha(KinoID.normalize(raw))
    }

    /// Compare the two independent records before borrowing facts, even if they share an address.
    func conflicts(with other: KinoTitle) -> Bool {
        if identityConflict || other.identityConflict { return true }
        if self == other { return false }
        if let a = year, let b = other.year, a != b { return true }
        let release = year ?? other.year
        func identifier(_ title: KinoTitle) -> String? {
            KinoID.imdb(title.facts?.imdb) ??
                KinoIndex.shared.lookup(name: title.name, imdb: nil, year: release, series: title.isSeries)?.imdb
        }
        if let a = identifier(self), let b = identifier(other) { return a != b }
        let lhs = KinoID.normalize(KinoID.titleAndYear(name, year: release).name)
        let rhs = KinoID.normalize(KinoID.titleAndYear(other.name, year: release).name)
        if lhs.isEmpty || rhs.isEmpty {
            return name.localizedCaseInsensitiveCompare(other.name) != .orderedSame
        }
        return lhs != rhs
    }

    func enriched(from known: KinoTitle? = nil) -> KinoTitle {
        var item = self
        let own = (facts ?? KinoFacts()).filling(known.flatMap { conflicts(with: $0) ? nil : $0.facts })
        if own.identityConflict == true ||
            KinoIndex.shared.conflicts(name: name, imdb: own.imdb, year: own.year, series: isSeries) {
            item.facts = KinoFacts(year: own.year, identityConflict: true)
            return item
        }
        item.facts = own.filling(KinoIndex.shared.lookup(name: name, imdb: own.imdb, year: own.year, series: isSeries))
        return item
    }
}

struct KinoRoomMedia: Codable, Equatable, Sendable {
    let id: String
    let alias: String
    let season: Int
    let episode: Int

    init(id: String, alias: String, season: Int, episode: Int) {
        self.id = id
        self.alias = alias
        self.season = season
        self.episode = episode
    }

    init?(_ title: KinoTitle, _ episode: KinoEpisode) {
        guard let id = title.identity else { return nil }
        self.init(id: id, alias: title.alias ?? id, season: title.isSeries ? episode.season : 0,
                  episode: title.isSeries ? episode.number : 0)
        if !valid { return nil }
    }

    var valid: Bool {
        KinoID.valid(id) && KinoID.valid(alias) &&
            KinoIndex.shared.compatible(id: id, alias: alias, series: season != 0) &&
            ((season == 0 && episode == 0) || ((1...999).contains(season) && (1...9999).contains(episode)))
    }

    func matches(_ title: KinoTitle) -> Bool {
        guard valid, !title.identityConflict, title.isSeries == (season != 0) else { return false }
        if let theirs = KinoID.imdb(id), let ours = KinoID.imdb(title.facts?.imdb) { return theirs == ours }
        guard let local = title.alias else { return false }
        return local == alias || local == id
    }

    func episode(in detail: KinoDetail) -> KinoEpisode? {
        guard matches(detail.title) else { return nil }
        if season == 0 { return detail.episodes.count == 1 ? detail.episodes.first : nil }
        return detail.episodes.first { $0.season == season && $0.number == episode }
    }
}
