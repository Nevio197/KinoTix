import AVFoundation
import Foundation
import SwiftUI

struct KinoTravelItem: Sendable, Identifiable {
    let title: KinoTitle
    let episode: KinoEpisode
    let seconds: Int
    let exactTime: Bool
    let bytes: Int64
    let exactSize: Bool
    let quality: Int
    let local: Bool
    let watched: Bool
    let gap: Bool
    var id: String { episode.id }
    var transfer: KinoTripProposal.Item? {
        guard !local, let media = KinoRoomMedia(title, episode) else { return nil }
        return KinoTripProposal.Item(id: media.id, alias: media.alias, season: media.season, episode: media.episode, quality: quality)
    }
    var name: String {
        title.name + (title.isSeries ? " · S\(episode.season) F\(episode.number)" : "")
    }
}

struct KinoTravelPlan: Sendable {
    let capacity: Int64
    let minutes: Int
    let entries: [KinoTravelItem]
    let unavailable: Int
    var spent: Int64 { entries.reduce(0) { $0 + $1.bytes } }
    var seconds: Int { entries.reduce(0) { $0 + $1.seconds } }
    var remaining: Int64 { max(0, capacity - spent) }
    var estimated: Bool { entries.contains(where: { !$0.exactSize || !$0.exactTime }) }

    static func bytes(_ value: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: value, countStyle: .decimal)
    }

    static func estimate(seconds: Int, quality: Int) -> Int64 {
        let mbps = KinoQualityPolicy.estimatedMbps(quality == 0 ? 360 : quality)
        return Int64((Double(seconds) * mbps * 125_000 * 1.08).rounded(.up))
    }

    static func pick(candidates: [KinoTravelItem], capacity: Int64, minutes: Int, omitted: Set<String>, unavailable: Int) -> Self {
        let ranked = candidates.enumerated().sorted { a, b in
            let left = a.element, right = b.element
            let ra = left.watched ? 2 : left.title.isSeries ? 0 : 1
            let rb = right.watched ? 2 : right.title.isSeries ? 0 : 1
            return ra == rb ? a.offset < b.offset : ra < rb
        }
        var accepted: [KinoTravelItem] = []
        var blocked = Set<String>(), ids = Set<String>()
        var firstGap: [String: (Int, Int)] = [:]
        for item in candidates where item.gap && item.title.isSeries {
            let key = item.title.identity ?? item.title.id
            let at = (item.episode.season, item.episode.number)
            if let previous = firstGap[key], previous < at { continue }
            firstGap[key] = at
        }
        var used: Int64 = 0, seconds = 0
        for (_, entry) in ranked {
            let key = entry.title.identity ?? entry.title.id
            let identity = "\(key)|\(entry.episode.season)|\(entry.episode.number)"
            guard !blocked.contains(key), !ids.contains(identity) else { continue }
            if let first = firstGap[key], (entry.episode.season, entry.episode.number) >= first { continue }
            guard !entry.gap, !omitted.contains(entry.id),
                  entry.bytes > 0, entry.bytes <= capacity - used,
                  entry.seconds > 0, entry.seconds <= minutes * 60 - seconds else {
                if entry.title.isSeries && !entry.watched { blocked.insert(key) }
                continue
            }
            // Do not append watched earlier episodes after a newer part of that series.
            if entry.watched && entry.title.isSeries && accepted.contains(where: { ($0.title.identity ?? $0.title.id) == key }) { continue }
            accepted.append(entry)
            ids.insert(identity)
            used += entry.bytes
            seconds += entry.seconds
            if accepted.count == 100 { break }
        }
        return KinoTravelPlan(capacity: capacity, minutes: minutes, entries: accepted, unavailable: unavailable)
    }
}

extension KinoStore {
    func planCandidates(selected: Set<String>, quality: Int) async -> (rows: [KinoTravelItem], unavailable: Int) {
        let snapshot = coverScope
        let available = KinoDiscovery.unique(allAvailable)
        let chosen = selected.isEmpty ? available : available.filter { selected.contains($0.id) }
        let pool = chosen.enumerated().sorted { a,b in
            let left = favorites.contains(a.element.id) ? 0 : a.element.isSeries ? 1 : 2
            let right = favorites.contains(b.element.id) ? 0 : b.element.isSeries ? 1 : 2
            return left == right ? a.offset < b.offset : left < right
        }.map(\.element)
        var result: [KinoTravelItem] = []
        var unavailable = 0
        for title in pool.prefix(selected.isEmpty ? 30 : 100) {
            guard !Task.isCancelled, coverScope == snapshot else { return ([],0) }
            let details: KinoDetail
            if title.isSeries || title.catalogID != nil && !selected.isEmpty {
                guard let found = try? await detail(title) else { unavailable += 1; continue }
                details = found
            } else {
                let id = title.catalogID == nil ? title.id : KinoAddress.episodeID(title.id, 1, 1)
                details = KinoDetail(title: title, description: "",
                                     episodes: [KinoEpisode(id: id, season: 1, number: 1, links: title.catalogID == nil ? [title.url].compactMap { $0 } : [])])
            }
            var last: KinoEpisode?
            let ordered = details.episodes.sorted { ($0.season, $0.number) < ($1.season, $1.number) }
            for episode in ordered.prefix(150) {
                let old = position(episode.id)
                let isLocal = title.url?.isFileURL == true
                var seconds = old?.duration.flatMap { $0 > 0 && $0 <= 86400 ? Int($0.rounded(.up)) : nil }
                var measuredBytes: Int64?
                var height = quality
                if isLocal, let url = title.url {
                    guard let report = await Self.inspectLocal(url) else { unavailable += 1; continue }
                    seconds = report.seconds
                    measuredBytes = report.bytes
                    height = report.height
                }
                let catalogRuntime = details.title.isSeries ? nil : details.title.facts?.minutes.map { $0 * 60 }
                let runtime = seconds ?? catalogRuntime ?? (details.title.isSeries ? 45 : 105) * 60
                let bytes = measuredBytes ?? KinoTravelPlan.estimate(seconds: runtime, quality: quality)
                let gap: Bool
                if let last {
                    gap = !(episode.season == last.season && episode.number == last.number + 1 ||
                            episode.season == last.season + 1 && episode.number == 1)
                } else {
                    gap = details.title.isSeries && (episode.season > 1 || episode.number > 1)
                }
                if gap { unavailable += 1 }
                last = episode
                result.append(KinoTravelItem(title: details.title, episode: episode, seconds: runtime, exactTime: seconds != nil,
                                             bytes: bytes, exactSize: measuredBytes != nil, quality: height, local: isLocal,
                                             watched: old?.finished == true, gap: gap))
            }
        }
        guard snapshot == coverScope else { return ([],0) }
        return (result, unavailable)
    }

    nonisolated static func inspectLocal(_ url: URL) async -> (seconds: Int, bytes: Int64, height: Int)? {
        guard url.isFileURL, let bytes = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, bytes > 0 else { return nil }
        let asset = AVURLAsset(url: url)
        guard (try? await asset.load(.isPlayable)) == true, let duration = try? await asset.load(.duration),
              duration.isNumeric, duration.seconds.isFinite, (1...86400).contains(duration.seconds),
              let tracks = try? await asset.loadTracks(withMediaType: .video), let video = tracks.first else { return nil }
        let size = try? await video.load(.naturalSize)
        let height = size.map { (0...16_384).contains($0.height) ? Int($0.height) : 0 } ?? 0
        return (Int(duration.seconds.rounded(.up)), Int64(bytes), height)
    }
}

struct KinoTravelView: View {
    @ObservedObject var store: KinoStore
    @Environment(\.dismiss) private var dismiss
    @State private var minutes = 360
    @State private var gigabytes = 15.0
    @State private var quality = 0
    @State private var selected = Set<String>()
    @State private var omitted = Set<String>()
    @State private var candidates: [KinoTravelItem] = []
    @State private var unavailable = 0
    @State private var planning = false
    @State private var calculated = false
    @State private var note: String?
    @State private var job: Task<Void, Never>?
    @State private var showConfirmation = false

    private var capacity: Int64 { Int64(gigabytes * 1_000_000_000) }
    private var plan: KinoTravelPlan {
        KinoTravelPlan.pick(candidates: candidates, capacity: capacity, minutes: minutes, omitted: omitted, unavailable: unavailable)
    }
    private var shareText: String {
        let outline = plan.entries.map { "\($0.name) · ca. \($0.seconds / 60) Min. · \(KinoTravelPlan.bytes($0.bytes))" }
        return (["Mein KinoTix-Reisepaket", "Schätzung für \(minutes) Minuten"] + outline).joined(separator: "\n")
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Stepper("Dauer · \(minutes / 60) Std. \(minutes % 60) Min.", value: $minutes, in: 15...14400, step: 15)
                    Stepper("Platz · \(gigabytes.formatted()) GB", value: $gigabytes, in: 0.5...200, step: 0.5)
                    Picker("Qualität", selection: $quality) {
                        Text("Sparsam").tag(0)
                        Text("Bis 720p").tag(720)
                        Text("Bis 1080p").tag(1080)
                    }
                    NavigationLink {
                        KinoTripPicker(store: store, selected: $selected)
                    } label: {
                        LabeledContent("Titel", value: selected.isEmpty ? "Automatisch" : String(selected.count))
                    }
                    if planning {
                        ProgressView("Prüfe deine Mediathek …")
                        Button("Abbrechen") { job?.cancel(); planning = false }
                    } else {
                        Button(calculated ? "Neu zusammenstellen" : "Paket vorschlagen", systemImage: "wand.and.stars") { calculate() }
                            .accessibilityIdentifier("travel-plan")
                    }
                } header: { Text("Für deine Reise") }
                footer: {
                    Text("Auf dem iPhone planst du für Windows oder Mac. Lokal importierte Dateien prüft KinoTix direkt. Den Download bestätigst du am Computer nach der Größen- und Speicherprüfung.")
                }
                .disabled(store.isBusy)
                if calculated { results }
                if let note { Section { Text(note).font(.footnote).foregroundStyle(KinoColors.muted) } }
                if let trip = store.features.trip, !trip.items.isEmpty {
                    Section("Gespeicherter Vorschlag") {
                        Text("\(trip.items.count) Titel · \(trip.minutes) Min. · \(KinoTravelPlan.bytes(trip.bytes))")
                        if store.canSync {
                            Text(store.features.tripSent >= trip.updated ? "Im Konto verfügbar" : "Abgleich steht noch aus")
                                .font(.footnote).foregroundStyle(KinoColors.muted)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(KinoColors.background)
            .navigationTitle("Reisemodus").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
            .onDisappear {
                if planning { job?.cancel(); planning = false }
            }
            .onChange(of: quality) { _, _ in clear() }
            .onChange(of: selected) { _, _ in clear() }
            .confirmationDialog("Vorschlag im Konto speichern?", isPresented: $showConfirmation, titleVisibility: .visible) {
                Button("Für den Computer speichern") { savePlan() }
            } message: {
                Text("Übertragen werden nur Titelkennungen, Folgen und gewünschte Qualität. Lokale Dateien bleiben auf dem iPhone. Ein bisheriger Vorschlag wird ersetzt.")
            }
        }
    }

    @ViewBuilder private var results: some View {
        let choice = plan
        Section {
            if choice.entries.isEmpty {
                Text("Keine passenden Titel. Wähle mehr Zeit, Speicher oder andere Titel.")
            } else {
                LabeledContent("Laufzeit", value: "\(choice.seconds / 60) Min.")
                LabeledContent("Paketgröße", value: KinoTravelPlan.bytes(choice.spent))
                LabeledContent("Verbleibend", value: KinoTravelPlan.bytes(choice.remaining))
                if choice.estimated {
                    Text("Schätzung nach Laufzeit und gewünschter Qualität. Unbekannte Größen sind mit ≈ markiert.")
                        .font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            if unavailable > 0 {
                Label("\(unavailable) Lücken oder nicht prüfbare Titel ausgelassen.", systemImage: "exclamationmark.triangle")
                    .font(.footnote).foregroundStyle(.orange)
                ForEach(candidates.filter(\.gap).prefix(10)) { entry in
                    Text("\(entry.title.name) · Vor Staffel \(entry.episode.season), Folge \(entry.episode.number) fehlt ein Abschnitt. Weitere Folgen wurden ausgelassen.")
                        .font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            if !omitted.isEmpty { Button("Ausgetauschte Titel wieder zulassen") { omitted.removeAll() } }
        } header: { Text("\(choice.entries.count) im Reisepaket") }
        if !choice.entries.isEmpty {
            Section {
                ForEach(choice.entries) { entry in
                    HStack {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(entry.name).font(.subheadline.weight(.semibold))
                            let runtime = (entry.exactTime ? "" : "≈ ") + "\(entry.seconds / 60) Min."
                            let size = (entry.exactSize ? "" : "≈ ") + KinoTravelPlan.bytes(entry.bytes)
                            let level = entry.quality == 0 ? "Sparsam" : "\(entry.quality)p"
                            Text("\(runtime) · \(size) · \(level)").font(.caption).foregroundStyle(KinoColors.muted)
                            if entry.local { Label("Lokal abspielbar", systemImage: "checkmark.circle").font(.caption).foregroundStyle(.mint) }
                            else { Text("Größe und Wiedergabe am Computer prüfen").font(.caption).foregroundStyle(KinoColors.muted) }
                        }
                        Spacer(minLength: 4)
                        Button {
                            omitted.insert(entry.id)
                            note = nil
                        } label: { Image(systemName: "arrow.triangle.2.circlepath").frame(minWidth: 36, minHeight: 42) }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Titel austauschen")
                    }
                }
            } header: { Text("Auswahl") }
            Section {
                let transferable = choice.entries.compactMap(\.transfer)
                if store.canSync && !transferable.isEmpty {
                    Button("\(transferable.count) an Computer übergeben", systemImage: "desktopcomputer") { showConfirmation = true }
                }
                ShareLink(item: shareText) { Label("Plan teilen", systemImage: "square.and.arrow.up") }
                Button("Lokale Dateien erneut prüfen", systemImage: "checkmark.shield") { calculate(preserve: true) }
            } footer: {
                if !store.canSync { Text("Mit einem angemeldeten Hauptprofil kannst du Vorschläge über dein Konto an den Computer senden.") }
            }
        }
    }

    private func clear() {
        job?.cancel()
        planning = false
        calculated = false
        note = nil
    }

    private func calculate(preserve: Bool = false) {
        clear()
        if !preserve { omitted = [] }
        planning = true
        job = Task {
            let response = await store.planCandidates(selected: selected, quality: quality)
            guard !Task.isCancelled else { return }
            candidates = response.rows
            unavailable = response.unavailable
            planning = false
            calculated = true
        }
    }

    private func savePlan() {
        let proposal = KinoTripProposal(updated: max((store.features.trip?.updated ?? 0) + 1, store.now()), minutes: minutes,
                                        bytes: capacity, items: plan.entries.compactMap(\.transfer))
        guard proposal.valid, !proposal.items.isEmpty, store.canSync else { return }
        store.features.trip = proposal
        store.saveFeatures()
        note = "Auf diesem iPhone gespeichert. Abgleich läuft …"
        job = Task {
            await store.syncFeatures()
            note = store.features.tripSent >= proposal.updated ?
                "Vorschlag im Konto gespeichert. Öffne den Reisemodus am Computer." :
                "Abgleich steht noch aus. Der Vorschlag bleibt lokal gespeichert."
        }
    }
}

private struct KinoTripPicker: View {
    @ObservedObject var store: KinoStore
    @Binding var selected: Set<String>
    @State private var search = ""
    var body: some View {
        List {
            Button("Automatisch auswählen") { selected.removeAll() }
            ForEach(store.allAvailable.filter { search.isEmpty || $0.name.localizedCaseInsensitiveContains(search) }) { title in
                Button {
                    if !selected.insert(title.id).inserted { selected.remove(title.id) }
                } label: {
                    HStack {
                        Text(title.name).foregroundStyle(.white)
                        Spacer()
                        if selected.contains(title.id) { Image(systemName: "checkmark") }
                    }
                }
            }
        }
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Film oder Serie")
        .navigationTitle("Titel auswählen").navigationBarTitleDisplayMode(.inline)
    }
}
