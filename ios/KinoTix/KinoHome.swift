import SwiftUI

struct KinoHomeView: View {
    @ObservedObject var store: KinoStore
    let add: () -> Void
    @State private var taste: [KinoTitle] = []
    @State private var edit = false
    @State private var planning = false
    @State private var wrapped = false

    private var refreshKey: String {
        [store.coverScope.uuidString, store.titles.map(\.id).joined(), store.favoriteTitles.map(\.id).joined(),
         store.progress.first.map { "\($0.itemID)|\($0.value.finished == true)" } ?? ""].joined(separator: "/")
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                actions
                if store.titles.isEmpty && store.continueWatching.isEmpty && store.favoriteTitles.isEmpty {
                    KinoEmptyView(title: "Deine Mediathek ist leer", icon: "play.rectangle.on.rectangle",
                                  message: "Füge einen Videolink oder einen KinoTix-Katalog hinzu.") {
                        Button("Quelle hinzufügen", systemImage: "plus", action: add).buttonStyle(KinoPrimaryButton())
                    }
                } else {
                    ForEach(store.features.home.visible, id: \.self) { row in section(row) }
                    if !hasVisibleContent {
                        KinoEmptyView(title: "Keine sichtbaren Reihen", icon: "rectangle.stack",
                                      message: "Blende Reihen ein oder stelle die Standardansicht wieder her.") {
                            Button("Startseite anpassen") { edit = true }.buttonStyle(.bordered)
                        }
                    }
                }
                if let text = store.status, !text.isEmpty {
                    Label(text, systemImage: "info.circle").font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 14)
        }
        .background(KinoColors.background.ignoresSafeArea())
        .sheet(isPresented: $edit) { KinoHomeEditor(store: store) }
        .sheet(isPresented: $planning) { KinoTravelView(store: store) }
        .sheet(isPresented: $wrapped) { KinoWrappedView(store: store) }
        .task(id: refreshKey + store.catalogRevision.uuidString) {
            let titles = store.allAvailable
            let watched = Set(store.progress.compactMap { row in
                store.position(row.itemID).map { $0.catalog?.url ?? row.itemID }
            })
            let history = titles.filter { watched.contains($0.id) } + store.favoriteTitles.filter { !store.isBlocked($0) }
            let result = await Task.detached(priority: .utility) {
                KinoDiscovery.recommendations(history: history, available: titles)
            }.value
            guard !Task.isCancelled else { return }
            taste = result
        }
        // A detail load may change catalogRevision. Never let it trigger its own network request again.
        .task(id: refreshKey) {
            await store.updateNextEpisodes()
        }
        .refreshable {
            await store.refreshHome()
            await store.updateNextEpisodes()
        }
    }

    private var hasVisibleContent: Bool {
        store.features.home.visible.contains { row in
            switch row {
            case "continue": !store.continueWatching.isEmpty
            case "new": !store.newEpisodes.isEmpty
            case "lists": !store.favoriteTitles.isEmpty
            case "taste": !taste.isEmpty
            default: !store.titles.isEmpty
            }
        }
    }

    private var actions: some View {
        HStack(spacing: 8) {
            Button { planning = true } label: { Label("Reisemodus", systemImage: "airplane") }
                .accessibilityIdentifier("travel-open")
            Button { wrapped = true } label: { Label("Wrapped", systemImage: "sparkles") }
                .accessibilityIdentifier("wrapped-open")
            Spacer(minLength: 0)
            Button { edit = true } label: { Image(systemName: "slider.horizontal.3") }
                .accessibilityLabel("Startseite anpassen")
                .accessibilityIdentifier("home-edit")
        }
        .buttonStyle(.bordered)
        .font(.subheadline.weight(.medium))
        .controlSize(.regular)
        .lineLimit(1)
        .minimumScaleFactor(0.82)
    }

    @ViewBuilder private func section(_ row: String) -> some View {
        let heading = KinoHomePreferences.labels[row] ?? row
        switch row {
        case "continue", "new":
            let items = row == "continue" ? store.continueWatching : store.newEpisodes
            if !items.isEmpty {
                LazyVStack(alignment: .leading, spacing: 12) {
                    Text(heading).font(.title2.bold())
                    ForEach(items) { entry in
                        Button { Task { await store.resume(entry) } } label: {
                            KinoResumeRow(entry: entry)
                        }.buttonStyle(.plain)
                        .task(id: store.coverScope) { await store.loadCover(for: entry.title) }
                    }
                }
            }
        case "lists":
            if !store.favoriteTitles.isEmpty { KinoTitleShelf(label: heading, items: store.favoriteTitles, store: store) }
        case "taste":
            if !taste.isEmpty && (store.titles.count > 1 || store.features.home.hidden.contains("catalog")) {
                KinoTitleShelf(label: heading, items: taste, store: store)
            }
        default:
            if !store.titles.isEmpty {
                VStack(alignment: .leading, spacing: 13) {
                    Text(heading).font(.title2.bold())
                    KinoTitleGrid(titles: store.titles, store: store)
                }
            }
        }
    }
}

struct KinoHomeEditor: View {
    @ObservedObject var store: KinoStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(store.features.home.order, id: \.self) { key in
                        let hidden = store.features.home.hidden.contains(key)
                        HStack {
                            Button {
                                var prefs = store.features.home
                                if hidden { prefs.hidden.removeAll { $0 == key } }
                                else { prefs.hidden.append(key) }
                                store.setHome(prefs)
                            } label: {
                                Image(systemName: hidden ? "eye.slash" : "eye")
                                    .foregroundStyle(hidden ? KinoColors.muted : KinoColors.accent)
                                    .frame(width: 36, height: 42)
                            }
                            .accessibilityLabel(hidden ? "Einblenden" : "Ausblenden")
                            .accessibilityIdentifier("home-visibility-" + key)
                            .buttonStyle(.borderless)
                            Text(KinoHomePreferences.labels[key] ?? key)
                                .foregroundStyle(hidden ? KinoColors.muted : .white)
                            Spacer()
                        }
                    }
                    .onMove { source, target in
                        var prefs = store.features.home
                        prefs.order.move(fromOffsets: source, toOffset: target)
                        store.setHome(prefs)
                    }
                } footer: {
                    Text("Ziehe die Griffe zum Sortieren. Mit dem Auge blendest du eine Reihe ein oder aus. Leere Reihen erscheinen erst bei passendem Inhalt.")
                }
                Button("Standard wiederherstellen") { store.setHome(KinoHomePreferences()) }
                    .accessibilityIdentifier("home-reset")
            }
            .environment(\.editMode, .constant(.active))
            .scrollContentBackground(.hidden)
            .background(KinoColors.background)
            .navigationTitle("Startseite anpassen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
        }.tint(KinoColors.accent)
    }
}

struct KinoTitleShelf: View {
    let label: String
    let items: [KinoTitle]
    @ObservedObject var store: KinoStore
    var showPart = false

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            Text(label).font(.title3.bold())
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(items) { item in
                        NavigationLink(value: item) {
                            VStack(alignment: .leading, spacing: 0) {
                                KinoCover(title: item, poster: store.poster(for: item))
                                    .frame(width: 132, height: 180)
                                if let fraction = store.fraction(item) {
                                    ProgressView(value: fraction).tint(KinoColors.accent)
                                        .accessibilityLabel("\(Int(fraction * 100)) Prozent gesehen")
                                }
                                VStack(alignment: .leading, spacing: 5) {
                                    let label = [showPart ? item.facts?.part.map { "Teil \($0)" } : nil,
                                                 item.year.map(String.init)].compactMap { $0 }
                                    if !label.isEmpty {
                                        Text(label.joined(separator: " · ")).font(.caption.weight(.semibold)).foregroundStyle(KinoColors.accent)
                                    }
                                    Text(KinoID.titleAndYear(item.name, year: item.year).name)
                                        .font(.subheadline.weight(.semibold)).lineLimit(3, reservesSpace: true)
                                }
                                .padding(9)
                            }
                            .frame(width: 132, alignment: .leading)
                            .background(KinoColors.surface)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                        }
                        .buttonStyle(.plain)
                        .task(id: store.coverScope) { await store.loadCover(for: item) }
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }
}

extension KinoStore {
    func fraction(_ title: KinoTitle) -> Double? {
        let key = title.catalogID == nil ? title.id : KinoAddress.episodeID(title.id, 1, 1)
        guard let item = position(key), let time = item.time, let duration = item.duration, duration > 0 else { return nil }
        return item.finished == true ? 1 : min(1, max(0, time / duration))
    }

    func updateNextEpisodes() async {
        let scope = coverScope
        let refs = progress.filter { $0.value.catalog?.isSeries == true }
        var seen: Set<String> = []
        let available = allAvailable
        var results: [KinoResume] = []
        var checked = 0
        for row in refs {
            guard !Task.isCancelled, scope == coverScope else { return }
            guard let reference = row.value.catalog, seen.insert(reference.url).inserted, row.value.finished == true,
                  checked < 12 else { continue }
            checked += 1
            let title: KinoTitle
            if let found = available.first(where: { $0.id == reference.url }) {
                title = found
            } else {
                guard let catalog = catalogs.first(where: { reference.url.hasPrefix("catalog:" + $0.id + ":") }),
                      let path = KinoAddress.catalogPath(reference.url, for: catalog),
                      let local = URL(string: path, relativeTo: catalog.origin)?.absoluteURL else { continue }
                title = KinoTitle(id: reference.url, name: reference.title, poster: nil, provider: catalog.name,
                                  isSeries: true, catalogID: catalog.id, url: local)
            }
            guard !isBlocked(title), matches(reference, title: title), let details = try? await detail(title),
                  let current = details.episodes.firstIndex(where: { $0.id == row.itemID }),
                  details.episodes.indices.contains(current + 1) else { continue }
            let next = details.episodes[current + 1]
            guard position(next.id) == nil,
                  next.season == reference.season && next.number == reference.episode + 1 ||
                  next.season == reference.season + 1 && next.number == 1 else { continue }
            results.append(KinoResume(id: next.id, title: details.title, season: next.season, episode: next.number, seconds: 0))
            if scope == coverScope { newEpisodes = results }
        }
        if scope == coverScope, !Task.isCancelled { newEpisodes = results }
    }

    func related(to subject: KinoTitle) async -> KinoDetailLists {
        let scope = coverScope
        var options = allAvailable
        if let collection = subject.facts?.collection, !catalogs.isEmpty {
            let expected = KinoIndex.shared.siblings(in: collection, except: subject.facts?.imdb)
            let existing = Set(options.compactMap { $0.facts?.imdb })
            let names = Set(expected.flatMap { [$0.title] + $0.names }.map(KinoID.normalize))
            if expected.contains(where: { !existing.contains($0.imdb) }) {
                let hits = await search(collection)
                for item in hits {
                    guard scope == coverScope && !Task.isCancelled else { return KinoDetailLists() }
                    guard !isBlocked(item) else { continue }
                    if item.facts?.collection == collection { options.append(item); continue }
                    let label = KinoID.normalize(KinoID.titleAndYear(item.name).name)
                    guard names.contains(label), item.facts?.imdb == nil else { continue }
                    if let checked = try? await detail(item), checked.title.facts?.collection == collection {
                        options.append(checked.title)
                    }
                }
            }
        }
        let snapshot = options
        return await Task.detached(priority: .utility) {
            KinoDiscovery.details(subject, available: snapshot)
        }.value
    }
}
