import SwiftUI

struct KinoProfilesView: View {
    @ObservedObject var store: KinoStore
    @State private var name = ""
    var body: some View {
        List {
            Section {
                profile(store.accountEmail == nil ? "Gast" : "Mein Profil", id: nil)
                ForEach(store.localProfiles) { person in profile(person.name, id: person.id) }
            } header: { Text("Profil wechseln") }
            footer: {
                Text("Kataloge werden beim Erstellen übernommen. Ein lokales Profil hat eine eigene Merkliste, Startseite und Statistik. Nur das angemeldete Hauptprofil nutzt den Abgleich und Together.")
            }
            Section("Neues lokales Profil") {
                TextField("Profilname", text: $name).accessibilityIdentifier("profile-name")
                Button("Profil erstellen") { store.createProfile(name) }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.localProfiles.count >= 12)
                    .accessibilityIdentifier("profile-create")
            }
            if store.room.state != nil {
                Text("Verlasse vor einem Profilwechsel den aktiven Raum.")
            }
        }
        .disabled(store.isBusy || store.room.state != nil)
        .navigationTitle("Profile")
        .scrollContentBackground(.hidden)
        .background(KinoColors.background)
    }

    private func profile(_ name: String, id: UUID?) -> some View {
        Button {
            store.switchProfile(id)
        } label: {
            HStack {
                Image(systemName: id == nil ? "person.crop.circle.fill" : "person.crop.circle")
                Text(name)
                Spacer()
                if store.localProfile == id { Image(systemName: "checkmark") }
            }
        }
        .accessibilityIdentifier(id == nil ? "profile-main" : "profile-local")
    }
}

struct KinoSearchResults: View {
    @ObservedObject var store: KinoStore
    let entries: [KinoSuggestion]
    let loading: Bool
    let unavailable: Bool
    let basic: () -> Void

    var body: some View {
        if loading {
            ProgressView("Vergleiche Themen und Filter …").frame(maxWidth: .infinity, minHeight: 160)
        } else if entries.isEmpty {
            KinoEmptyView(title: unavailable ? "Suchmodell nicht verfügbar" : "Keine bestätigten Treffer",
                          icon: "magnifyingglass",
                          message: unavailable ? "Nutze die klassische Suche." :
                            "Ein Titel ohne bestätigte Laufzeit oder Tonspur erfüllt entsprechende Filter nicht. Öffne einen Titel für weitere Angaben oder lockere die Filter.") {
                Button("Zur Titelsuche", action: basic).buttonStyle(.bordered)
            }
        } else {
            LazyVStack(alignment: .leading, spacing: 12) {
                Text("Aus deiner Mediathek").font(.headline)
                ForEach(entries) { entry in
                    NavigationLink(value: entry.title) {
                        HStack(spacing: 14) {
                            KinoCover(title: entry.title, poster: store.poster(for: entry.title))
                                .frame(width: 78, height: 108).clipShape(RoundedRectangle(cornerRadius: 11))
                            VStack(alignment: .leading, spacing: 7) {
                                Text(entry.title.name).font(.headline).foregroundStyle(.white)
                                Text(entry.reason).font(.subheadline).foregroundStyle(KinoColors.muted)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(10)
                        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 16))
                    }.buttonStyle(.plain)
                        .task(id: store.coverScope) { await store.loadCover(for: entry.title) }
                }
            }
        }
    }
}

struct KinoLicensesView: View {
    var body: some View {
        ScrollView {
            if let url = Bundle.main.url(forResource: "FILM-NOTICES", withExtension: "txt"),
               let text = try? String(contentsOf: url, encoding: .utf8) {
                Text(verbatim: text).font(.footnote).textSelection(.enabled).padding(18)
            }
        }
        .background(KinoColors.background)
        .navigationTitle("Quellen und Lizenzen").navigationBarTitleDisplayMode(.inline)
    }
}
