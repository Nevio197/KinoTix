import AVKit
import SwiftUI
import UniformTypeIdentifiers

enum KinoColors {
    static let background = Color(red: 0.041, green: 0.049, blue: 0.075)
    static let surface = Color(red: 0.085, green: 0.099, blue: 0.146)
    static let raised = Color(red: 0.135, green: 0.155, blue: 0.216)
    static let accent = Color(red: 0.71, green: 0.86, blue: 1)
    static let muted = Color(red: 0.71, green: 0.75, blue: 0.83)
}

struct KinoPrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.controlSize) private var controlSize

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .fontWeight(.semibold)
            .foregroundStyle(KinoColors.background)
            .padding(.horizontal, 15)
            .padding(.vertical, 8)
            .frame(minHeight: controlSize == .large ? 50 : 44)
            .background(.tint, in: Capsule())
            .opacity(!enabled ? 0.48 : configuration.isPressed ? 0.78 : 1)
    }
}

@MainActor
struct KinoTixRootView: View {
    @ObservedObject var store: KinoStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var addingSource = false

    var body: some View {
        TabView(selection: $store.selectedTab) {
            NavigationStack {
                destinations(home)
                    .navigationTitle("KinoTix")
                    .toolbar { addToolbar }
            }
            .tabItem { Label("Start", systemImage: "house") }
            .tag(0)

            NavigationStack {
                destinations(KinoSearchView(store: store))
                    .navigationTitle("Suche")
                    .toolbar { addToolbar }
            }
            .tabItem { Label("Suche", systemImage: "magnifyingglass") }
            .tag(1)

            NavigationStack {
                destinations(favorites)
                    .navigationTitle("Merkliste")
            }
            .tabItem { Label("Merkliste", systemImage: "bookmark") }
            .tag(2)

            NavigationStack {
                destinations(KinoSocialHub(store: store, room: store.room))
                    .navigationTitle("Together")
            }
            .tabItem { Label("Together", systemImage: "person.2.fill") }
            .tag(3)

            NavigationStack {
                KinoSettingsView(store: store, add: { addingSource = true })
                    .navigationTitle("Einstellungen")
            }
            .tabItem { Label("Einstellungen", systemImage: "gearshape") }
            .tag(4)
        }
        .id(store.coverScope)
        .tint(KinoColors.accent)
        .preferredColorScheme(.dark)
        .sheet(isPresented: $addingSource) { KinoAddSourceView(store: store) }
        .fullScreenCover(isPresented: Binding(
            get: { store.playback != nil },
            set: { if !$0 { store.closePlayback() } }
        )) {
            KinoPlayerHost(store: store)
        }
        .task { await store.start() }
        .onChange(of: scenePhase, initial: true) { _, phase in
            store.sceneChanged(isActive: phase == .active)
        }
    }

    private var addToolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button("Quelle hinzufügen", systemImage: "plus") {
                addingSource = true
            }
        }
    }

    private func destinations<Content: View>(_ content: Content) -> some View {
        content.navigationDestination(for: KinoTitle.self) { KinoDetailView(title: $0, store: store) }
    }

    private var home: some View {
        KinoHomeView(store: store) { addingSource = true }
    }

    private var favorites: some View {
        ScrollView {
            let titles = store.favoriteTitles
            Group {
                if titles.isEmpty {
                    KinoEmptyView(title: "Deine Merkliste ist leer", icon: "bookmark",
                                  message: "Merke Filme oder Serien auf ihrer Titelseite.") { EmptyView() }
                } else {
                    KinoTitleGrid(titles: titles, store: store)
                }
            }
            .padding(18)
        }
        .background(KinoColors.background.ignoresSafeArea())
    }
}

private struct KinoSearchView: View {
    @ObservedObject var store: KinoStore
    @State private var query = ""
    @State private var result: [KinoTitle] = []
    @State private var loading = false
    @State private var semantic = false
    @State private var suggestions: [KinoSuggestion] = []
    @State private var noModel = false
    @FocusState private var typing: Bool

    private var term: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ScrollView {
            Picker("Suchmodus", selection: $semantic) {
                Text("Titelsuche").tag(false)
                Text("KI-Filmsuche").tag(true)
            }
            .pickerStyle(.segmented).padding(.horizontal, 18)
            .accessibilityIdentifier("search-mode")
            HStack(spacing: 9) {
                Image(systemName: "magnifyingglass").foregroundStyle(KinoColors.muted)
                TextField(semantic ? "Beschreibe deinen Film" : "Film oder Serie", text: $query, axis: .vertical)
                    .lineLimit(1...3)
                    .focused($typing)
                    .submitLabel(.search)
                    .onSubmit { typing = false }
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("search-input")
                if !query.isEmpty {
                    Button("Suchfeld leeren", systemImage: "xmark.circle.fill") { query = "" }
                        .labelStyle(.iconOnly).foregroundStyle(KinoColors.muted)
                }
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 12)
            .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 14))
            .padding(.horizontal, 18)
            .padding(.top, 8)
            Group {
                if semantic && term.isEmpty {
                    KinoEmptyView(title: "Worauf hast du Lust?", icon: "sparkles",
                                  message: "Die Suche vergleicht Themen in deiner Mediathek lokal auf dem iPhone. Laufzeit und Tonspur zählen nur mit bestätigten Angaben.") {
                        Button("Wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden") {
                            query = "Wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden"
                        }
                        .buttonStyle(.bordered)
                    }
                } else if semantic {
                    KinoSearchResults(store: store, entries: suggestions, loading: loading, unavailable: noModel) {
                        semantic = false
                    }
                } else if term.isEmpty {
                    KinoEmptyView(title: "Film oder Serie suchen", icon: "magnifyingglass",
                                  message: "Durchsuche deine Mediathek und Kataloge.") { EmptyView() }
                } else if result.isEmpty && loading {
                    ProgressView("Suche läuft …").frame(maxWidth: .infinity, minHeight: 180)
                } else if result.isEmpty {
                    KinoEmptyView(title: "Keine Treffer", icon: "magnifyingglass",
                                  message: "Versuche es mit einem anderen Suchbegriff.") { EmptyView() }
                } else {
                    KinoTitleGrid(titles: result, store: store)
                }
            }
            .padding(18)
        }
        .background(KinoColors.background.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
        .task(id: (semantic ? "ki:" : "name:") + term + store.catalogRevision.uuidString) {
            let search = term
            result = []
            suggestions = []
            noModel = false
            guard !search.isEmpty else { loading = false; return }
            loading = true
            do { try await Task.sleep(for: .milliseconds(230)) } catch { return }
            if semantic {
                let available = store.allAvailable
                let choices = await Task.detached(priority: .userInitiated) {
                    KinoDiscovery.search(search, available: available)
                }.value
                guard !Task.isCancelled, search == term else { return }
                suggestions = Array((choices ?? []).prefix(50))
                noModel = choices == nil
                loading = false
                return
            }
            let titles = await store.search(search)
            guard !Task.isCancelled, search == term else { return }
            result = titles
            loading = false
        }
    }
}

struct KinoDetailView: View {
    let title: KinoTitle
    @ObservedObject var store: KinoStore
    @State private var detail: KinoDetail?
    @State private var error: String?
    @State private var chosenSeason: Int?
    @State private var retry = 0
    @State private var launching = false
    @State private var bookmarkConflict = false
    @State private var theme: KinoTheme?
    @State private var related = KinoDetailLists()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var artwork: URL? { detail?.title.poster ?? store.poster(for: title) }

    private var allEpisodes: [KinoEpisode] {
        (detail?.episodes ?? []).sorted { ($0.season, $0.number) < ($1.season, $1.number) }
    }
    private var seasons: [Int] { Array(Set(allEpisodes.map(\.season))).sorted() }
    private var currentSeason: Int { chosenSeason ?? seasons.first ?? 1 }
    private var seasonEpisodes: [KinoEpisode] { allEpisodes.filter { $0.season == currentSeason } }
    private var resumeEntry: KinoResume? {
        store.continueWatching.first { entry in
            entry.title.id == title.id && entry.season == currentSeason &&
                seasonEpisodes.contains(where: { $0.number == entry.episode })
        }
    }

    var body: some View {
        ScrollViewReader { reader in
            detailPage
                .onReceive(store.preview.$player) { player in
                    guard player != nil, store.preview.key == title.id else { return }
                    Task { @MainActor in
                        await Task.yield()
                        guard store.preview.key == title.id else { return }
                        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) {
                            reader.scrollTo("kinotix-trailer", anchor: .center)
                        }
                    }
                }
        }
    }

    private var detailPage: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                KinoDetailHeader(title: detail?.title ?? title, theme: theme)

                if let error {
                    KinoEmptyView(title: "Titel konnte nicht geladen werden", icon: "wifi.exclamationmark", message: error) {
                        Button("Erneut versuchen") { retry += 1 }.buttonStyle(.bordered)
                    }
                } else if let detail, store.isBlocked(detail.title) {
                    KinoEmptyView(title: "Angaben prüfen", icon: "exclamationmark.triangle",
                                  message: KinoCatalogConflict().localizedDescription) {
                        Button("Erneut versuchen") { retry += 1 }.buttonStyle(.bordered)
                    }
                } else if let detail {
                    if let entry = resumeEntry {
                        Button {
                            guard !launching else { return }
                            launching = true
                            Task {
                                defer { launching = false }
                                await store.resume(entry)
                            }
                        } label: {
                            Label("Fortsetzen bei \(kinoTime(entry.seconds))", systemImage: "play.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .controlSize(.large)
                        .buttonStyle(KinoPrimaryButton())
                        .disabled(launching)
                    } else if let episode = seasonEpisodes.first {
                        Button {
                            play(detail, episode)
                        } label: {
                            Label(title.isSeries ? "Staffel \(episode.season), Folge \(episode.number) abspielen" : "Abspielen",
                                  systemImage: "play.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .controlSize(.large)
                        .buttonStyle(KinoPrimaryButton())
                        .disabled(launching)
                    }

                    if let episode = seasonEpisodes.first(where: { $0.id == resumeEntry?.id }) ?? seasonEpisodes.first {
                        Button {
                            Task { await store.startRoom(detail.title, episode: episode) }
                        } label: {
                            Label("Together starten", systemImage: "person.2.fill").frame(maxWidth: .infinity)
                        }
                        .controlSize(.large)
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("together-create")
                    }

                    KinoPreviewButton(preview: store.preview, detail: detail)
                        .id("kinotix-trailer")

                    if !detail.description.isEmpty {
                        Text(detail.description).foregroundStyle(KinoColors.muted)
                    }

                    if title.isSeries && !allEpisodes.isEmpty {
                        episodeList(detail)
                    } else if allEpisodes.isEmpty {
                        KinoEmptyView(title: "Keine abspielbaren Folgen", icon: "play.slash",
                                      message: "Prüfe die Quelle und lade den Titel erneut.") {
                            Button("Erneut versuchen") { retry += 1 }.buttonStyle(.bordered)
                        }
                    }
                    if let status = store.status, !status.isEmpty {
                        Text(status).font(.footnote).foregroundStyle(KinoColors.muted)
                    }
                    if !detail.title.isSeries {
                        if !related.parts.isEmpty {
                            KinoTitleShelf(label: detail.title.facts?.collection ?? "Weitere Teile", items: related.parts,
                                           store: store, showPart: true)
                        }
                        if !related.suggestions.isEmpty {
                            KinoTitleShelf(label: "Das könnte dir auch gefallen", items: related.suggestions, store: store)
                        }
                    }
                } else {
                    ProgressView("Titel wird geladen …").frame(maxWidth: .infinity, minHeight: 110)
                }
            }
            .padding(18)
        }
        .coordinateSpace(name: "KinoTitleScroll")
        .background(LinearGradient(colors: [theme?.glow ?? KinoColors.background, KinoColors.background],
                                   startPoint: .top, endPoint: .center).ignoresSafeArea())
        .tint(theme?.accent ?? KinoColors.accent)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: artwork) {
            let url = artwork
            let colors = await KinoPalette.shared.theme(url)
            guard !Task.isCancelled && artwork == url else { return }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.32)) { theme = colors }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                let item = detail?.title ?? title
                let favorite = store.isFavorite(item)
                Button(favorite ? "Von Merkliste entfernen" : "Auf Merkliste setzen",
                       systemImage: favorite ? "bookmark.fill" : "bookmark") {
                    bookmarkConflict = !store.toggleFavorite(item)
                }
                .disabled(!favorite && store.isBlocked(item))
            }
        }
        .alert("Anderer Titel auf der Merkliste", isPresented: $bookmarkConflict) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Der Katalog hat diese Adresse neu vergeben. Entferne den früheren Titel zuerst aus deiner Merkliste, wenn du den neuen speichern möchtest.")
        }
        .task(id: retry) {
            detail = nil
            error = nil
            do {
                detail = try await store.detail(title)
                try Task.checkCancellation()
                if let position = store.continueWatching.first(where: { $0.title.id == title.id }),
                   seasons.contains(position.season) {
                    chosenSeason = position.season
                }
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
        .task(id: detail?.title) {
            guard let subject = detail?.title, !subject.isSeries else { return }
            let immediate = store.allAvailable
            related = await Task.detached(priority: .utility) {
                KinoDiscovery.details(subject, available: immediate)
            }.value
            guard !Task.isCancelled else { return }
            let complete = await store.related(to: subject)
            if !Task.isCancelled { related = complete }
        }
    }

    private func episodeList(_ detail: KinoDetail) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Folgen").font(.title2.bold())
                Spacer()
                if seasons.count > 1 {
                    Picker("Staffel", selection: Binding(get: { currentSeason }, set: { chosenSeason = $0 })) {
                        ForEach(seasons, id: \.self) { Text("Staffel \($0)").tag($0) }
                    }
                    .pickerStyle(.menu)
                }
            }
            ForEach(seasonEpisodes, id: \.id) { episode in
                HStack {
                Button {
                    play(detail, episode)
                } label: {
                    HStack {
                        Text("Folge \(episode.number)").font(.body.weight(.semibold))
                        Spacer()
                        Image(systemName: "play.circle").foregroundStyle(KinoColors.accent)
                    }
                    .padding(13)
                    .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 11))
                }
                .buttonStyle(.plain)
                .disabled(launching)
                Button {
                    Task { await store.startRoom(detail.title, episode: episode) }
                } label: {
                    Image(systemName: "person.2").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel("Folge \(episode.number) zusammen ansehen")
                }
            }
        }
    }

    private func play(_ detail: KinoDetail, _ episode: KinoEpisode) {
        guard !launching else { return }
        launching = true
        Task {
            defer { launching = false }
            await store.play(detail, episode: episode)
        }
    }
}

private struct KinoDetailHeader: View {
    let title: KinoTitle
    let theme: KinoTheme?

    var body: some View {
        HStack(alignment: .bottom, spacing: 16) {
            KinoCover(title: title)
                .frame(width: 110, height: 156)
                .clipShape(RoundedRectangle(cornerRadius: 15))
            VStack(alignment: .leading, spacing: 7) {
                Text(KinoID.titleAndYear(title.name, year: title.year).name)
                    .font(.title2.bold())
                    .fixedSize(horizontal: false, vertical: true)
                    .foregroundStyle(.primary)
                Text(title.provider.isEmpty ? (title.isSeries ? "Serie" : "Video") : title.provider)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(KinoColors.muted)
                let summary = [title.year.map(String.init), title.facts?.minutes.map { "\($0) Min." }].compactMap { $0 }
                if !summary.isEmpty {
                    Text(summary.joined(separator: " · ")).font(.caption).foregroundStyle(theme?.accent ?? KinoColors.accent)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 23).fill(
                LinearGradient(colors: [theme?.header ?? KinoColors.raised, KinoColors.surface],
                               startPoint: .topLeading, endPoint: .bottomTrailing)
            )
        }
    }
}

struct KinoTitleGrid: View {
    let titles: [KinoTitle]
    @ObservedObject var store: KinoStore
    private let columns = [GridItem(.adaptive(minimum: 130, maximum: 240), spacing: 12, alignment: .top)]

    var body: some View {
        LazyVGrid(columns: columns, spacing: 13) {
            ForEach(titles, id: \.id) { title in
                NavigationLink(value: title) {
                    VStack(alignment: .leading, spacing: 0) {
                        KinoCover(title: title, poster: store.poster(for: title))
                            .aspectRatio(0.78, contentMode: .fit)
                        Text(title.name)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(2, reservesSpace: true)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .background(KinoColors.surface)
                    .clipShape(RoundedRectangle(cornerRadius: 15))
                }
                .buttonStyle(.plain)
                .task(id: store.coverScope) { await store.loadCover(for: title) }
            }
        }
    }
}

struct KinoCover: View {
    let title: KinoTitle
    var poster: URL? = nil

    var body: some View {
        GeometryReader { geometry in
            AsyncImage(url: poster ?? title.poster) { phase in
                if let image = phase.image {
                    image.resizable()
                        .scaledToFill()
                } else {
                    ZStack {
                        LinearGradient(colors: [KinoColors.raised, KinoColors.surface],
                                       startPoint: .topLeading, endPoint: .bottomTrailing)
                        Image(systemName: title.isSeries ? "rectangle.stack" : "play.rectangle")
                            .font(.title.weight(.light))
                            .foregroundStyle(KinoColors.accent.opacity(0.82))
                    }
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height)
            .clipped()
        }
        .accessibilityHidden(true)
    }
}

struct KinoResumeRow: View {
    let entry: KinoResume

    var body: some View {
        HStack(spacing: 12) {
            KinoCover(title: entry.title)
                .frame(width: 48, height: 62)
                .clipShape(RoundedRectangle(cornerRadius: 7))
            VStack(alignment: .leading, spacing: 4) {
                Text(entry.title.name).font(.headline).lineLimit(2)
                if entry.title.isSeries {
                    Text("Staffel \(entry.season) · Folge \(entry.episode)")
                        .font(.caption)
                }
                Text(entry.seconds > 0 ? "Fortsetzen bei \(kinoTime(entry.seconds))" : "Neue Folge starten")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(KinoColors.accent)
            }
            Spacer(minLength: 0)
            Image(systemName: "play.circle.fill").font(.title2).foregroundStyle(KinoColors.accent)
                .accessibilityHidden(true)
        }
        .padding(9)
        .padding(.trailing, 5)
        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct KinoEmptyView<Actions: View>: View {
    let title: String
    let icon: String
    let message: String
    @ViewBuilder var actions: () -> Actions

    var body: some View {
        VStack(spacing: 11) {
            Image(systemName: icon).font(.title2).foregroundStyle(KinoColors.accent)
                .accessibilityHidden(true)
            Text(title).font(.headline)
            Text(message).font(.subheadline).foregroundStyle(KinoColors.muted)
            actions()
        }
        .padding(22)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 17))
    }
}

func kinoTime(_ time: Double) -> String {
    guard time.isFinite, time >= 0, time < 172_800 else { return "0:00" }
    let seconds = Int(time)
    let hours = seconds / 3600
    let minutes = seconds / 60 % 60
    let remainder = seconds % 60
    return hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, remainder) :
        String(format: "%d:%02d", minutes, remainder)
}

private struct KinoSettingsView: View {
    @ObservedObject var store: KinoStore
    let add: () -> Void
    @State private var removing: KinoCatalog?
    @AppStorage("showStartupIntro") private var showStartupIntro = true
    @State private var showEditor = false

    var body: some View {
        List {
            Section("Profil") {
                NavigationLink {
                    KinoProfilesView(store: store)
                } label: {
                    LabeledContent("Profile", value: store.profileLabel)
                }
                .accessibilityIdentifier("profiles-list")
                Button("Startseite anpassen", systemImage: "rectangle.3.group") { showEditor = true }
                Toggle("Wiedergabezeit für Wrapped erfassen", isOn: Binding(get: { store.features.collecting }, set: store.setCollecting))
                    .accessibilityIdentifier("wrapped-setting")
            }
            Section {
                account
            } header: {
                Text("Google-Konto")
            } footer: {
                Text("Kataloge, direkte Videolinks und Wiedergabestände werden über dein KinoTix-Konto abgeglichen. Die Merkliste und lokale Dateien bleiben auf diesem Gerät.")
            }

            Section("Wiedergabe") {
                Toggle("KinoTix-Startfilm", isOn: $showStartupIntro)
            }
            Section("Über KinoTix") {
                NavigationLink("Filmdaten und Lizenzen") { KinoLicensesView() }
                LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")
            }
            Section("Kataloge") {
                if store.catalogs.isEmpty {
                    Text("Du hast noch keinen Katalog hinzugefügt.")
                        .font(.subheadline).foregroundStyle(KinoColors.muted)
                }
                ForEach(store.catalogs, id: \.id) { catalog in
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(catalog.name)
                            Text(catalog.origin.host() ?? catalog.origin.absoluteString)
                                .font(.caption).foregroundStyle(KinoColors.muted).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        Button(role: .destructive) { removing = catalog } label: {
                            Image(systemName: "trash")
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Katalog \(catalog.name) entfernen")
                    }
                }
                Button("Quelle hinzufügen", systemImage: "plus", action: add)
            }

            if let status = store.status, !status.isEmpty {
                Section {
                    Label(status, systemImage: "info.circle")
                        .font(.footnote)
                        .foregroundStyle(KinoColors.muted)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .sheet(isPresented: $showEditor) { KinoHomeEditor(store: store) }
        .background(KinoColors.background.ignoresSafeArea())
        .confirmationDialog("Katalog entfernen?", isPresented: Binding(
            get: { removing != nil },
            set: { if !$0 { removing = nil } }
        ), titleVisibility: .visible, presenting: removing) { catalog in
            Button("„\(catalog.name)“ entfernen", role: .destructive) {
                Task { await store.removeCatalog(catalog) }
            }
            Button("Abbrechen", role: .cancel) {}
        }
    }

    @ViewBuilder private var account: some View {
        if let email = store.accountEmail {
            LabeledContent("Angemeldet", value: email)
            Button("Jetzt synchronisieren", systemImage: "arrow.clockwise") {
                Task { await store.syncNow() }
            }
            .disabled(store.isBusy || !store.canSync)
            Button("Abmelden", role: .destructive) { Task { await store.signOut() } }
        } else if let email = store.accountCandidate {
            LabeledContent("Ausgewähltes Konto", value: email)
            Button("Mit diesem Konto verbinden", systemImage: "person.crop.circle.badge.checkmark") {
                Task { await store.confirmAccount() }
            }
            .disabled(store.isBusy)
            Button("Abbrechen", role: .cancel) { Task { await store.cancelSignIn() } }
        } else if store.accountPending {
            ProgressView("Warte auf die Google-Anmeldung …")
            Text("Kehre nach der Bestätigung im Browser zu KinoTix zurück. Hier kannst du dein Konto dann verbinden.")
                .font(.footnote).foregroundStyle(KinoColors.muted)
            Button("Abbrechen", role: .cancel) { Task { await store.cancelSignIn() } }
        } else {
            Text("Gastmodus").foregroundStyle(KinoColors.muted)
            Button("Mit Google anmelden", systemImage: "person.crop.circle") {
                Task { await store.signIn() }
            }
        }
    }
}

private struct KinoAddSourceView: View {
    @ObservedObject var store: KinoStore
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var name = ""
    @State private var feedback: String?
    @State private var submitting = false
    @State private var openingFiles = false
    @FocusState private var editing: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("HTTPS-Adresse", text: $address)
                        .textContentType(.URL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($editing)
                    TextField("Name (optional)", text: $name)
                    Button("Quelle übernehmen", systemImage: "plus.circle") { submit() }
                        .disabled(submitting || address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                } header: {
                    Text("Webadresse")
                } footer: {
                    Text("Füge ein direktes HTTPS-Video oder die Adresse eines KinoTix-Katalogs hinzu.")
                }

                Section {
                    Button("Datei auswählen", systemImage: "folder") { openingFiles = true }
                        .disabled(submitting)
                } footer: {
                    Text("Wähle eine KinoTix-Katalogdatei oder ein Video.")
                }

                if submitting {
                    ProgressView("Quelle wird geprüft …")
                } else if let feedback {
                    Text(feedback).font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            .scrollContentBackground(.hidden)
            .background(KinoColors.background.ignoresSafeArea())
            .navigationTitle("Quelle hinzufügen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } }
            }
            .fileImporter(isPresented: $openingFiles, allowedContentTypes: [.movie, .json, .video]) { result in
                switch result {
                case .success(let url):
                    importFile(url)
                case .failure(let error):
                    feedback = error.localizedDescription
                }
            }
        }
        .tint(KinoColors.accent)
    }

    private func submit() {
        guard !submitting else { return }
        editing = false
        submitting = true
        feedback = nil
        let input = address.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = name.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            defer { submitting = false }
            await store.add(input, name: label.isEmpty ? nil : label)
            if let status = store.status, !status.isEmpty { feedback = status } else { dismiss() }
        }
    }

    private func importFile(_ url: URL) {
        guard !submitting else { return }
        submitting = true
        feedback = nil
        Task {
            let scoped = url.startAccessingSecurityScopedResource()
            defer {
                if scoped { url.stopAccessingSecurityScopedResource() }
                submitting = false
            }
            await store.importFile(url)
            if let status = store.status, !status.isEmpty { feedback = status } else { dismiss() }
        }
    }
}

private struct KinoPlayerHost: View {
    @ObservedObject var store: KinoStore
    @State private var sleepMode: Int?
    @State private var sleepDeadline: Date?

    var body: some View {
        if let item = store.playback {
            KinoTixPlayerView(playback: item, store: store, sleepMode: $sleepMode, sleepDeadline: $sleepDeadline)
                .id(item.id)
        }
    }
}

@MainActor
private struct KinoTixPlayerView: View {
    let playback: KinoPlayback
    @ObservedObject var store: KinoStore
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var session: KinoPlayerSession
    @State private var nextEpisode: KinoEpisode?
    @State private var loadedDetail: KinoDetail?
    @State private var countdown: Int?
    @State private var nextTask: Task<Void, Never>?
    @State private var loadingNext = false
    @Binding private var sleepMode: Int?
    @Binding private var sleepDeadline: Date?
    @State private var notice: String?

    init(playback: KinoPlayback, store: KinoStore, sleepMode: Binding<Int?>, sleepDeadline: Binding<Date?>) {
        self.playback = playback
        self.store = store
        _sleepMode = sleepMode
        _sleepDeadline = sleepDeadline
        _session = StateObject(wrappedValue: KinoPlayerSession(playback: playback, store: store))
    }

    var body: some View {
        VStack(spacing: 9) {
            header
            ZStack {
                Color.black
                PlayerController(player: session.player, shared: playback.together != nil)
                if let error = session.error {
                    KinoEmptyView(title: "Wiedergabe fehlgeschlagen", icon: "play.slash", message: error) {
                        Button("Erneut versuchen") { begin() }.buttonStyle(.bordered)
                    }
                    .padding(.horizontal, 18)
                } else if session.loading {
                    ProgressView("Video wird geladen …")
                        .padding(12)
                        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 12))
                        .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if playback.together != nil {
                KinoSharedControls(room: store.room, session: session)
            }
            if playback.together == nil, let info = session.hint {
                Text(info).font(.footnote).foregroundStyle(KinoColors.muted)
            }
            if let countdown {
                HStack {
                    Text("Nächste Folge in \(countdown) s").font(.subheadline.bold())
                    Spacer(minLength: 4)
                    Button("Abbrechen") { cancelNext() }.buttonStyle(.bordered)
                }
                .padding(.horizontal, 16)
            } else if let notice {
                Text(notice).font(.footnote).foregroundStyle(KinoColors.muted)
                    .padding(.vertical, 4)
                    .padding(.horizontal, 12)
            }
        }
        .padding(.vertical, 8)
        .background(Color.black.ignoresSafeArea())
        .tint(KinoColors.accent)
        .task {
            begin()
            guard playback.title.isSeries else { return }
            let detail = try? await store.detail(playback.title)
            guard !Task.isCancelled, let detail else { return }
            let episodes = detail.episodes.sorted { ($0.season, $0.number) < ($1.season, $1.number) }
            if let current = episodes.firstIndex(where: { $0.id == playback.episode.id }),
               episodes.indices.contains(current + 1) {
                loadedDetail = detail
                nextEpisode = episodes[current + 1]
            }
        }
        .task(id: sleepDeadline) {
            guard let deadline = sleepDeadline else { return }
            do { try await Task.sleep(for: .seconds(max(0, deadline.timeIntervalSinceNow))) } catch { return }
            if !Task.isCancelled && sleepDeadline == deadline { stopForSleep() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { session.save() }
            if phase == .active, let deadline = sleepDeadline, deadline <= .now { stopForSleep() }
        }
        .onDisappear {
            cancelNext()
            session.stop()
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Button {
                session.stop()
                store.closePlayback()
            } label: {
                Image(systemName: "xmark")
                    .frame(width: 42, height: 42)
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("Player schließen")

            VStack(alignment: .leading, spacing: 3) {
                Text(playback.title.name).font(.headline).lineLimit(1)
                if playback.title.isSeries {
                    Text("Staffel \(playback.episode.season) · Folge \(playback.episode.number)")
                        .font(.caption).foregroundStyle(KinoColors.muted)
                }
            }

            Spacer(minLength: 0)

            if nextEpisode != nil {
                Button {
                    advance()
                } label: {
                    Image(systemName: "forward.end.fill").frame(width: 42, height: 42)
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("Nächste Folge")
                .disabled(loadingNext)
            }

            KinoQualityMenu(session: session)

            Menu {
                Button("Aus") { setSleep(nil) }
                ForEach([15, 30, 45, 60, 90], id: \.self) { minutes in
                    Button("\(minutes) Minuten") { setSleep(minutes) }
                }
                Button("Nach diesem Video") { setSleep(0) }
            } label: {
                Image(systemName: sleepMode == nil ? "moon.zzz" : "moon.zzz.fill")
                    .frame(width: 42, height: 42)
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("Schlaftimer")
        }
        .padding(.horizontal, 12)
    }

    private func begin() {
        session.start { seconds, duration, finished in
            store.record(playback, seconds: seconds, duration: duration, finished: finished)
            if finished { finishedPlaying() }
        }
    }

    private func finishedPlaying() {
        if sleepMode == 0 || sleepDeadline.map({ $0 <= .now }) == true {
            stopForSleep()
            return
        }
        guard nextEpisode != nil else { return }
        if playback.together != nil && store.room.state?.host != true { return }
        cancelNext()
        nextTask = Task {
            for seconds in (1...8).reversed() {
                countdown = seconds
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
            }
            guard !Task.isCancelled else { return }
            advance()
        }
    }

    private func cancelNext() {
        nextTask?.cancel()
        nextTask = nil
        countdown = nil
    }

    private func advance() {
        guard let nextEpisode, let loadedDetail, !loadingNext else { return }
        cancelNext()
        loadingNext = true
        session.save()
        Task {
            defer { loadingNext = false }
            if playback.together != nil {
                guard store.room.state?.canControl == true, let media = KinoRoomMedia(loadedDetail.title, nextEpisode) else {
                    notice = "Der Gastgeber steuert die Folge."
                    return
                }
                store.candidate = loadedDetail.title
                await store.room.control(.change, media: media)
                return
            }
            await store.play(loadedDetail, episode: nextEpisode)
            if let status = store.status, store.playback?.id == playback.id { notice = status }
        }
    }

    private func setSleep(_ minutes: Int?) {
        sleepMode = minutes
        sleepDeadline = minutes.flatMap { $0 > 0 ? .now.addingTimeInterval(Double($0 * 60)) : nil }
        if let minutes, minutes > 0 {
            notice = "Schlaftimer · \(minutes) Min."
        } else {
            notice = minutes == nil ? nil : "Schlaftimer · Nach diesem Video"
        }
    }

    private func stopForSleep() {
        cancelNext()
        sleepMode = nil
        sleepDeadline = nil
        if playback.together != nil {
            if store.room.state?.canControl == true { session.transport(.pause) }
            else { session.stop(); store.closePlayback() }
        } else {
            session.player.pause()
        }
        session.save()
        notice = "Schlaftimer · Wiedergabe angehalten"
    }
}

private struct PlayerController: UIViewControllerRepresentable {
    let player: AVPlayer
    let shared: Bool

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = player
        controller.videoGravity = .resizeAspect
        controller.allowsPictureInPicturePlayback = !shared
        controller.showsPlaybackControls = !shared
        controller.entersFullScreenWhenPlaybackBegins = false
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
        if controller.player !== player { controller.player = player }
    }
}
