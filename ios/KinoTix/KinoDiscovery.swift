import Foundation

/// A local projection of multilingual MiniLM embeddings. No URLs, account IDs or history leave the device.
struct KinoSemantics: Decodable, Sendable {
    let version: Int
    let dimensions: Int
    let vectors: [String: [Int8]]

    static let model: KinoSemantics? = {
        guard let file = Bundle.main.url(forResource: "film-model", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let model = try? JSONDecoder().decode(KinoSemantics.self, from: data), model.version == 1,
              model.dimensions == 64, model.vectors.values.allSatisfy({ $0.count == 64 }) else { return nil }
        return model
    }()

    static func tokenize(_ string: String) -> [String] {
        let raw = string.lowercased().replacingOccurrences(of: "ß", with: "ss")
            .decomposedStringWithCanonicalMapping
            .replacingOccurrences(of: #"[\u0300-\u036f]"#, with: "", options: .regularExpression)
        return raw.split(whereSeparator: { !$0.isASCII || (!$0.isLetter && !$0.isNumber) }).map(String.init)
    }

    func embedding(_ input: String) -> [Double] {
        var vector = [Double](repeating: 0, count: dimensions)
        let words = Self.tokenize(input)
        var used = Set<String>()
        for word in words.prefix(120) where used.insert(word).inserted {
            guard let values = vectors[word] else { continue }
            for i in vector.indices { vector[i] += Double(values[i]) }
        }
        let length = sqrt(vector.reduce(0) { $0 + $1 * $1 })
        return length > 0 ? vector.map { $0 / length } : []
    }

    func description(of title: KinoTitle) -> String {
        let facts = title.facts
        let themes = KinoIndex.shared.keywords(for: facts?.imdb)
        return [title.name, themes, (facts?.genres ?? []).joined(separator: " "), facts?.synopsis ?? ""].joined(separator: " ")
    }

    func similarity(_ lhs: [Double], _ rhs: [Double]) -> Double {
        zip(lhs, rhs).reduce(0) { $0 + $1.0 * $1.1 }
    }
}

struct KinoIntent: Sendable {
    var maxMinutes: Int?
    var minMinutes: Int?
    var language: String?
    var earliest: Int?
    var latest: Int?
    var reference: KinoTitle?
    var positive = ""
    var negative = ""
    var simpler = false
    var series: Bool?

    var excludedLanguages: Set<String> = []

    /// Remove exact filters before embedding. A query made up entirely of filters needs no topic score.
    private mutating func parseAudio(_ raw: String) -> String {
        var rest = raw.replacingOccurrences(
            of: #"\b(?:deutsch|englisch|franzosisch|italienisch|spanisch|german|english|french|spanish|italian)(?:e[rnms]?)?\s+(?:untertiteln?|subtitles?|subs?|ut)\b"#,
            with: " ", options: .regularExpression)
        let expression = #/\b(?:(kein(?:e[rnms]?)?|ohne|nicht|no)\s+)?(?:(?:auf|in|mit)\s+)?(deutsch|englisch|franzosisch|italienisch|spanisch|german|english|french|spanish|italian)(?:e[rnms]?)?(?:\s+(?:tonspur(?:en)?|ton|sprache|audio|fassung|synchronisierung))?\b/#
        for match in rest.matches(of: expression).reversed() {
            let label = String(match.2)
            guard let tag = KinoID.language(label == "franzosisch" ? "französisch" : label) else { continue }
            if match.1 != nil { excludedLanguages.insert(tag) }
            else { language = tag }
            rest.replaceSubrange(match.range, with: " ")
        }
        return rest
    }

    private mutating func parseRuntime(_ raw: String) -> String {
        let numbers: [String: Double] = ["eineinhalb": 1.5, "anderthalb": 1.5, "eine": 1, "einer": 1, "eins": 1,
            "zwei": 2, "drei": 3, "vier": 4, "funf": 5, "sechs": 6, "sieben": 7,
            "acht": 8, "neun": 9, "zehn": 10, "halb": 0.5, "halbe": 0.5]
        let expression = #/\b(?:(nicht langer als|nicht mehr als|nicht unter|nicht weniger als|langer als|kurzer als|weniger als|mehr als|uber|ab|unter|hochstens|mindestens|maximal|max\.?|bis)\s+)?([0-9]{1,4}(?:[.,][0-9]{1,3})?|[a-z]+)\s*(?:(?:stunden?|std\.?|h)(?:\s*(?:und\s+)?([0-5]?[0-9])(?:\s*(?:minuten?|min))?)?|(minuten?|min))\b/#
        var rest = raw
        for match in raw.matches(of: expression).reversed() {
            let amount = String(match.2).replacingOccurrences(of: ",", with: ".")
            guard let number = Double(amount) ?? numbers[amount] else { continue }
            let minutes = Int((number * (match.4 == nil ? 60 : 1)).rounded()) + (Int(match.3 ?? "0") ?? 0)
            switch String(match.1 ?? "") {
            case "langer als", "mehr als", "uber": minMinutes = max(minMinutes ?? 0, minutes + 1)
            case "mindestens", "nicht unter", "nicht weniger als", "ab": minMinutes = max(minMinutes ?? 0, minutes)
            case "unter", "kurzer als", "weniger als": maxMinutes = min(maxMinutes ?? Int.max, minutes - 1)
            default: maxMinutes = min(maxMinutes ?? Int.max, minutes)
            }
            rest.replaceSubrange(match.range, with: " ")
        }
        return rest
    }

    init(_ input: String, available: [KinoTitle]) {
        let raw = String(input.prefix(240)).lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "de_DE"))
            .replacingOccurrences(of: "ß", with: "ss")
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        let withoutAudio = parseAudio(raw)
        let words = KinoSemantics.tokenize(parseRuntime(withoutAudio))
        let text = " " + words.joined(separator: " ") + " "
        if text.contains(" serie ") || text.contains(" serien ") { series = true }
        else if text.contains(" film ") || text.contains(" filme ") { series = false }
        if let matched = raw.firstMatch(of: #/\b(ab|vor|nach|bis|aus(?: dem jahr)?)\s+((?:18|19|20)\d\d)\b/#),
           let year = Int(matched.2) {
            switch matched.1 {
            case "ab": earliest = year
            case "vor": latest = year - 1
            case "nach": earliest = year + 1
            case "bis": latest = year
            default: earliest = year; latest = year
            }
        }
        let starters = [" wie ", " ahnlich zu ", " ahnlich ", " vergleichbar mit ", " im stil von "]
        if let rest = starters.compactMap({ text.range(of: $0).map { String(text[$0.upperBound...]) } }).first {
            var best = 0
            func fits(_ name: String) -> Bool {
                let label = KinoSemantics.tokenize(name).joined(separator: " ")
                guard label.count > best && rest.hasPrefix(label + " ") else { return false }
                best = label.count
                return true
            }
            for title in available where fits(KinoID.titleAndYear(title.name, year: title.year).name) { reference = title }
            for record in KinoIndex.shared.films {
                if ([record.title] + record.names).contains(where: fits) {
                    reference = KinoTitle(id: record.imdb, name: record.title, poster: nil, provider: "", isSeries: false,
                                          catalogID: nil, url: nil, facts: KinoFacts(imdb: record.imdb, year: record.year)).enriched()
                }
            }
        }
        let excluded: Set<String> = ["wie","sowas","ahnlich","film","filme","serie","serien","gerne","suche","hochstens",
                                     "weniger","minuten","stunden","deutsch","englisch","franzosisch","italienisch","spanisch",
                                     "etwas","auf","und","oder","aber","nicht","ohne","bitte","mit","zu","mehr","ich","fur"]
        var wanted: [String] = [], avoid: [String] = []
        var negativeNext = false
        for token in words {
            if ["ohne","nicht","weniger","kein","keine"].contains(token) { negativeNext = true; continue }
            if ["aber","und","auf","mit"].contains(token) { negativeNext = false; continue }
            guard !excluded.contains(token) else { continue }
            if negativeNext {
                avoid.append(token)
                if ["kompliziert","komplex","anspruchsvoll","verwirrend","komplizierte"].contains(token) {
                    simpler = true
                    wanted += ["einfach", "leicht", "geradlinig"]
                    avoid += ["komplex", "kompliziert"]
                }
                negativeNext = false
            } else { wanted.append(token) }
        }
        positive = wanted.joined(separator: " ")
        negative = avoid.joined(separator: " ")
    }

    func accepts(_ title: KinoTitle) -> Bool {
        guard !title.identityConflict else { return false }
        if let series, series != title.isSeries { return false }
        if maxMinutes != nil || minMinutes != nil {
            guard let minutes = title.facts?.minutes, minutes > 0 else { return false }
            if let maxMinutes, minutes > maxMinutes { return false }
            if let minMinutes, minutes < minMinutes { return false }
        }
        if let earliest, (title.year ?? Int.min) < earliest { return false }
        if let latest, (title.year ?? Int.max) > latest { return false }
        if language != nil || !excludedLanguages.isEmpty {
            let known = title.facts?.audioTracks ?? []
            guard !known.isEmpty, known.isDisjoint(with: excludedLanguages) else { return false }
            if let language, !known.contains(language) { return false }
        }
        if let reference, reference.identity == title.identity || reference.alias == title.alias ||
            KinoID.normalize(reference.name) == KinoID.normalize(title.name) && reference.year == title.year { return false }
        return true
    }
}

struct KinoSuggestion: Identifiable, Sendable {
    let title: KinoTitle
    let reason: String
    let score: Double
    var id: String { title.id }
}

struct KinoDetailLists: Sendable {
    var parts: [KinoTitle] = []
    var suggestions: [KinoTitle] = []
}

enum KinoDiscovery {
    static func unique(_ items: [KinoTitle]) -> [KinoTitle] {
        var identifiers: Set<String> = []
        return items.filter { title in
            let keys = Set([title.identity, title.alias].compactMap { $0 } + [title.id])
            guard identifiers.isDisjoint(with: keys) else { return false }
            identifiers.formUnion(keys)
            return true
        }
    }

    static func search(_ input: String, available: [KinoTitle]) -> [KinoSuggestion]? {
        guard let model = KinoSemantics.model else { return nil }
        let intent = KinoIntent(input, available: available)
        let reference = intent.reference
        let similar = model.embedding(reference.map(model.description) ?? "")
        let want = model.embedding(intent.positive)
        let avoid = model.embedding(intent.negative)
        let referenceGenres = Set(reference?.facts?.genres ?? [])
        let removed = Set(KinoSemantics.tokenize(intent.negative))
        // Keep a verified version even if another provider listed this work without a runtime or language.
        return unique(available.filter(intent.accepts)).compactMap { candidate -> KinoSuggestion? in
            let metadata = model.description(of: candidate)
            let genres = candidate.facts?.genres ?? []
            let common = Set(genres).intersection(referenceGenres)
            let embedding = model.embedding(metadata)
            let knowledge = !want.isEmpty || !similar.isEmpty
            if knowledge && embedding.isEmpty && common.isEmpty { return nil }
            let words = Set(KinoSemantics.tokenize(metadata))
            if !removed.isDisjoint(with: words) { return nil }
            let likeness = model.similarity(similar, embedding)
            let similarity = model.similarity(want, embedding)
            let contrast = model.similarity(avoid, embedding)
            if reference != nil && common.isEmpty && likeness < 0.2 { return nil }
            if !want.isEmpty && reference == nil && similarity < 0.22 { return nil }
            let easy = intent.simpler && !words.isDisjoint(with: ["einfach","leicht","geradlinig","locker"])
            var score = likeness * 0.8 + Double(common.count) * 0.18 + similarity * 0.7 - max(0, contrast) * 0.42
            if easy { score += 0.32 }
            var reason: [String] = []
            if let reference {
                if let genre = common.sorted().first { reason.append("\(genre) wie bei \(reference.name)") }
                else { reason.append("Thematisch ähnlich wie \(reference.name)") }
            }
            if easy { reason.append("leichter erzählt") }
            else if reference == nil && !want.isEmpty {
                let strongest = genres.max { lhs, rhs in
                    model.similarity(want, model.embedding(lhs)) < model.similarity(want, model.embedding(rhs))
                }
                reason.append(strongest.map { "Passende Stimmung aus \($0)" } ?? "Ähnliche Themen im Katalog")
            }
            if let language = intent.language { reason.append(language == "de" ? "Deutsch" : language.uppercased()) }
            if intent.language == nil, !intent.excludedLanguages.isEmpty {
                let tracks = Set((candidate.facts?.languages ?? []).flatMap(KinoID.audioLanguages)).sorted().map {
                    Locale(identifier: "de").localizedString(forLanguageCode: $0) ?? $0.uppercased()
                }
                reason.append("Ton auf " + tracks.joined(separator: ", "))
            }
            if let minutes = candidate.facts?.minutes { reason.append("\(minutes) Min.") }
            if let year = candidate.year { reason.append(String(year)) }
            guard !reason.isEmpty && (knowledge || intent.language != nil || !intent.excludedLanguages.isEmpty || intent.maxMinutes != nil ||
                                      intent.minMinutes != nil || intent.earliest != nil || intent.latest != nil || intent.series != nil)
            else { return nil }
            return KinoSuggestion(title: candidate, reason: reason.joined(separator: " · "), score: score)
        }.sorted { $0.score == $1.score ? $0.title.name < $1.title.name : $0.score > $1.score }
    }

    static func recommendations(history: [KinoTitle], available: [KinoTitle], onlyFilms: Bool = false) -> [KinoTitle] {
        let catalog = unique(available)
        let seeds = unique(history)
        let represented = Set(seeds.compactMap(\.identity) + seeds.compactMap(\.alias))
        let candidates = catalog.filter {
            guard !onlyFilms || !$0.isSeries else { return false }
            return !represented.contains($0.identity ?? $0.id) && !represented.contains($0.alias ?? $0.id)
        }
        guard !seeds.isEmpty, let model = KinoSemantics.model else {
            return Array(candidates.sorted { ($0.year ?? 0, $0.name) > ($1.year ?? 0, $1.name) }.prefix(16))
        }
        let genres = Set(seeds.flatMap { $0.facts?.genres ?? [] })
        let centroid = model.embedding(seeds.prefix(7).map { model.description(of: $0) }.joined(separator: " "))
        let ranking = candidates.map { title -> (KinoTitle, Double) in
            let agreement = Set(title.facts?.genres ?? []).intersection(genres).count
            let similarity = model.similarity(centroid, model.embedding(model.description(of: title)))
            return (title, similarity + Double(agreement) * 0.25)
        }
        return ranking.sorted { $0.1 == $1.1 ? $0.0.name < $1.0.name : $0.1 > $1.1 }.prefix(16).map(\.0)
    }

    static func details(_ subject: KinoTitle, available: [KinoTitle]) -> KinoDetailLists {
        let catalog = unique(available.filter { !$0.isSeries && $0.id != subject.id })
        let collection = subject.facts?.collection
        let parts = catalog.filter {
            collection != nil && $0.facts?.collection == collection && $0.identity != subject.identity && $0.alias != subject.alias
        }.sorted { left, right in
            if let a = left.facts?.part, let b = right.facts?.part, a != b { return a < b }
            return (left.year ?? 9999, left.name) < (right.year ?? 9999, right.name)
        }
        let other = catalog.filter { collection == nil || $0.facts?.collection != collection }
        return KinoDetailLists(parts: parts, suggestions: recommendations(history: [subject], available: other, onlyFilms: true))
    }
}
