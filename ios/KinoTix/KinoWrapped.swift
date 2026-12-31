import Foundation
import SwiftUI

/// Integrate elapsed wall time only when AVPlayer actually advances. Seeks and stalls re-anchor the next sample.
struct KinoWatchMeter {
    private var point: (wall: Double, position: Double)?
    private var first: Double?
    private var elapsed: Double = 0

    mutating func discontinuity() { point = nil }

    mutating func sample(wall: Double, position: Double, rate: Double, advancing: Bool) {
        guard advancing, wall.isFinite, position.isFinite, position >= 0, rate.isFinite, (0.1...4).contains(rate) else {
            point = nil
            return
        }
        defer { point = (wall, position) }
        guard let point else { return }
        let dt = wall - point.wall, movement = position - point.position
        guard (0.025...2.5).contains(dt), movement > 0,
              abs(movement - dt * rate) <= max(0.12, dt * rate * 0.25) else { return }
        first = first ?? point.wall
        elapsed += min(dt, movement / rate)
    }

    mutating func take(flush: Bool = false) -> (start: Int64, seconds: Int)? {
        let seconds = min(300, Int(elapsed))
        guard let first, seconds >= (flush ? 1 : 30) else { return nil }
        elapsed -= Double(seconds)
        let result = (Int64(first * 1000), seconds)
        self.first = elapsed > 0 ? (point?.wall ?? first + Double(seconds)) - elapsed : nil
        return result
    }
}

extension KinoStore {
    func addWatch(_ playback: KinoPlayback, segment: (start: Int64, seconds: Int)) {
        guard features.collecting, self.playback?.id == playback.id, let work = playback.title.identity else { return }
        let genres = (playback.title.facts?.genres ?? []).compactMap { KinoID.safeLabel($0) }
        let record = KinoWatchEvent(id: UUID(), start: segment.start, seconds: Double(segment.seconds), media: work,
                                    season: playback.title.isSeries ? playback.episode.season : 0,
                                    episode: playback.title.isSeries ? playback.episode.number : 0, genres: Array(genres.prefix(6)))
        guard record.valid else { return }
        features.measurementStarted = min(features.measurementStarted ?? record.start, record.start)
        features.events[record.id.uuidString] = record
        if canSync { features.outbox.append(record.id) }
        saveFeatures()
        queueFeatures()
    }

    func setCollecting(_ enabled: Bool) {
        features.collecting = enabled
        saveFeatures()
        queueFeatures()
    }
}

struct KinoYearSummary: Sendable {
    var from: Date?
    var through: Date?
    var seconds = 0.0
    var movies = 0
    var episodes = 0
    var favoriteGenres: [String] = []
    var topDays: [Date] = []
    var marathon = 0

    init(events: [KinoWatchEvent], year: Int, calendar: Calendar = .current) {
        guard let start = calendar.date(from: DateComponents(year: year, month: 1, day: 1)),
              let end = calendar.date(byAdding: .year, value: 1, to: start) else { return }
        var seen = Set<UUID>(), films = Set<String>(), episodes = Set<String>(), chain = Set<String>()
        var genreTotals: [String: Double] = [:], dayTotals: [Date: Double] = [:]
        var previous: (media: String, end: Date)?
        for event in events.sorted(by: { $0.start < $1.start }) where event.valid && seen.insert(event.id).inserted {
            let actual = Date(timeIntervalSince1970: Double(event.start) / 1000)
            let left = max(start, actual)
            let right = min(end, actual.addingTimeInterval(event.seconds))
            let watched = right.timeIntervalSince(left)
            guard watched > 0 else { continue }
            from = min(from ?? left, left)
            through = max(through ?? right, right)
            seconds += watched
            for genre in Set(event.genres) { genreTotals[genre, default: 0] += watched }
            let day = calendar.startOfDay(for: left)
            guard let tomorrow = calendar.date(byAdding: .day, value: 1, to: day) else { continue }
            dayTotals[day, default: 0] += min(tomorrow, right).timeIntervalSince(left)
            if right > tomorrow { dayTotals[tomorrow, default: 0] += right.timeIntervalSince(tomorrow) }
            if event.season > 0 {
                let key = "\(event.media)|\(event.season)|\(event.episode)"
                episodes.insert(key)
                if previous?.media != event.media || left.timeIntervalSince(previous?.end ?? .distantPast) > 1_800 {
                    chain.removeAll()
                }
                chain.insert(key)
                marathon = max(marathon, chain.count)
                previous = (event.media, right)
            } else {
                films.insert(event.media)
                previous = nil
                chain.removeAll()
            }
        }
        movies = films.count
        self.episodes = episodes.count
        favoriteGenres = genreTotals.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }
            .prefix(3).map(\.key)
        topDays = dayTotals.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }
            .prefix(3).map(\.key)
    }

    var duration: String {
        let total = Int(seconds)
        if total < 60 { return "\(total) Sek." }
        if total < 3600 { return "\(total / 60) Min." }
        return "\(total / 3600) Std. \(total / 60 % 60) Min."
    }

    var movieCount: String { movies == 1 ? "1 Film" : "\(movies) Filme" }
    var episodeCount: String { episodes == 1 ? "1 Folge" : "\(episodes) Folgen" }

    var period: String {
        guard let from, let through else { return "" }
        let format = Date.FormatStyle(date: .abbreviated, time: .omitted, locale: Locale(identifier: "de_DE"))
        return Calendar.current.isDate(from, inSameDayAs: through) ? "Erfasst am \(from.formatted(format))" :
            "Erfasst vom \(from.formatted(format)) bis \(through.formatted(format))"
    }
}

struct KinoWrappedView: View {
    @ObservedObject var store: KinoStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var page = 0
    @State private var year = Calendar.current.component(.year, from: .now)
    @State private var summary = KinoYearSummary(events: [], year: 2000)
    @State private var image: Image?

    private var years: [Int] {
        let calendar = Calendar.current
        let options = store.features.events.values.map {
            calendar.component(.year, from: Date(timeIntervalSince1970: Double($0.start) / 1000))
        }
        return Set(options + [calendar.component(.year, from: .now)]).sorted(by: >)
    }

    private var days: String {
        let format = Date.FormatStyle(date: .abbreviated, time: .omitted, locale: Locale(identifier: "de_DE"))
        return summary.topDays.map { $0.formatted(format) }.joined(separator: " · ")
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                if !store.features.collecting {
                    Label("Statistik pausiert", systemImage: "pause.circle").font(.subheadline).foregroundStyle(.orange)
                }
                if summary.seconds < 1 {
                    KinoEmptyView(title: "Noch keine gemessene Zeit", icon: "sparkles",
                                  message: "Dein Rückblick beginnt mit tatsächlich abgespielten Sekunden. Ältere Wiedergabestände verraten nicht, wie lange du geschaut hast.") { EmptyView() }
                    Spacer()
                } else {
                    Text(summary.period).font(.footnote).foregroundStyle(KinoColors.muted)
                    TabView(selection: $page) {
                        card(0, "Deine Kinozeit", summary.duration, "Pausen, Sprünge und Vorschauen sind nicht enthalten.", .indigo, "clock.fill")
                        card(1, "Dein Programm", "\(summary.movieCount)\n\(summary.episodeCount)", "Jeder abgespielte Titel und jede Folge zählt einmal.", .teal, "film.stack.fill")
                        card(2, "Deine Genres", summary.favoriteGenres.isEmpty ? "Noch offen" : summary.favoriteGenres.joined(separator: "\n"),
                             summary.favoriteGenres.isEmpty ? "Deine bisherigen Titel haben keine Genreangaben." : "Sortiert nach gemessener Zeit.", .purple, "heart.fill")
                        card(3, "Serienmarathon", summary.marathon > 1 ? "\(summary.marathon) Folgen" : "Noch keiner",
                             "Folgen derselben Serie mit höchstens 30 Minuten Abstand.", .blue, "play.rectangle.on.rectangle.fill")
                        card(4, "Deine aktivsten Tage", days, "An diesen Tagen lief KinoTix am längsten.", .pink, "calendar")
                        KinoShareCard(summary: summary, year: year).tag(5)
                    }
                    .tabViewStyle(.page(indexDisplayMode: .always))
                    if page == 5 {
                        if let image {
                            ShareLink(item: image, preview: SharePreview("Mein KinoTix Wrapped \(String(year))", image: image)) {
                                Label("Abschlusskarte teilen", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                            }.buttonStyle(KinoPrimaryButton())
                        }
                    } else {
                        Button {
                            withAnimation(reduceMotion ? nil : .snappy) { page = min(page + 1, 5) }
                        } label: {
                            Label("Weiter", systemImage: "chevron.right").frame(maxWidth: .infinity)
                        }.buttonStyle(.bordered)
                            .accessibilityIdentifier("wrapped-next")
                    }
                }
                Toggle("Wiedergabezeit erfassen", isOn: Binding(get: { store.features.collecting }, set: store.setCollecting))
                    .font(.subheadline)
                    .accessibilityIdentifier("wrapped-toggle")
            }
            .padding(18)
            .background(KinoColors.background.ignoresSafeArea())
            .navigationTitle("KinoTix Wrapped")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu(String(year)) {
                        ForEach(years, id: \.self) { item in Button(String(item)) { year = item; page = 0 } }
                    }
                }
                ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } }
            }
            .task(id: "\(year)|\(store.features.events.count)") {
                let snapshot = Array(store.features.events.values)
                let selected = year
                let result = await Task.detached(priority: .utility) { KinoYearSummary(events: snapshot, year: selected) }.value
                guard !Task.isCancelled else { return }
                summary = result
                if result.seconds > 0 {
                    let renderer = ImageRenderer(content: KinoShareCard(summary: result, year: selected)
                        .frame(width: 360, height: 540).environment(\.colorScheme, .dark))
                    renderer.scale = 3
                    image = renderer.uiImage.map { Image(uiImage: $0) }
                }
            }
        }
    }

    private func card(_ index: Int, _ label: String, _ amount: String, _ note: String, _ tint: Color, _ symbol: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Image(systemName: symbol).font(.largeTitle.bold()).accessibilityHidden(true)
            Spacer(minLength: 4)
            Text(label).font(.title3.weight(.semibold))
            Text(amount).font(.system(size: 39, weight: .heavy, design: .rounded))
                .minimumScaleFactor(0.48).lineLimit(4)
                .offset(y: page == index || reduceMotion ? 0 : 22)
                .opacity(page == index || reduceMotion ? 1 : 0.4)
                .animation(reduceMotion ? nil : .spring(duration: 0.5), value: page)
            Text(note).font(.footnote)
            Spacer(minLength: 20)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(22).foregroundStyle(.white)
        .background(LinearGradient(colors: [tint.opacity(0.74), KinoColors.surface, .black], startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: RoundedRectangle(cornerRadius: 27))
        .tag(index)
    }
}

private struct KinoShareCard: View {
    let summary: KinoYearSummary
    let year: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 13) {
            Label("KinoTix Wrapped", systemImage: "sparkles").font(.headline)
            Spacer(minLength: 0)
            Text(String(year)).font(.system(size: 70, weight: .black, design: .rounded)).foregroundStyle(.mint)
            Text(summary.duration).font(.largeTitle.bold()).minimumScaleFactor(0.48).lineLimit(1)
            Text("\(summary.movieCount) · \(summary.episodeCount)").font(.headline)
            if let genre = summary.favoriteGenres.first { Text(genre).font(.title3.bold()) }
            Spacer(minLength: 0)
            Text(summary.period).font(.footnote).padding(.bottom, 23)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(22).foregroundStyle(.white)
        .background(LinearGradient(colors: [.indigo.opacity(0.72), KinoColors.surface, .black], startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: RoundedRectangle(cornerRadius: 27))
    }
}
