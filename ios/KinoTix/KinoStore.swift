import Foundation
import SwiftUI
import UIKit
import UniformTypeIdentifiers

@MainActor
final class KinoStore: ObservableObject {
    @Published private(set) var titles: [KinoTitle] = []
    @Published private(set) var continueWatching: [KinoResume] = []
    @Published private(set) var catalogs: [KinoCatalog] = []
    @Published private(set) var favorites: Set<String> = []
    @Published private(set) var favoriteTitles: [KinoTitle] = []
    @Published private(set) var accountEmail: String?
    @Published private(set) var accountCandidate: String?
    @Published private(set) var accountPending = false
    @Published private(set) var status: String?
    @Published private(set) var isBusy = false
    weak var activeSession: KinoPlayerSession?
    @Published private(set) var playback: KinoPlayback? {
        willSet {
            // End the previous measurement while its profile and media ID are still active.
            if playback?.id != newValue?.id { activeSession?.stop() }
        }
    }
    @Published private(set) var coverScope = UUID()
    @Published private(set) var catalogRevision = UUID()
    @Published var selectedTab = 0
    @Published private(set) var localProfiles: [KinoLocalProfile] = []
    @Published private(set) var localProfile: UUID?
    var canSync: Bool { owner != nil && localProfile == nil }
    var profileLabel: String {
        localProfiles.first(where: { $0.id == localProfile })?.name ?? (owner == nil ? "Gast" : "Mein Profil")
    }
    @Published var features = KinoFeatures()
    @Published var preparingRoom = false
    @Published var roomTitle: KinoTitle?
    @Published var roomError: String?
    @Published var roomChoices: [KinoTitle] = []
    @Published var newEpisodes: [KinoResume] = []
    let room: KinoTogether
    let preview = KinoPreview()
    let path = KinoPathMonitor()
    var candidate: KinoTitle?
    var staged: KinoStagedPlayer?
    var readinessTask: Task<Void, Never>?
    var pendingReady = false
    var profileSyncing = false
    var profilePending: Task<Void, Never>?
    var roomHidden = false
    var launches = 0

    private struct Library: Codable {
        var rows: [String: KinoSyncRow] = [:]
        var outbox: [String: KinoSyncRow] = [:]
        var localItems: [String: KinoTitle] = [:]
        var favorites: [String: KinoTitle] = [:]
        var observedTitles: [String: KinoTitle] = [:]
        // Per profile and local only. Retain the original bookmarks and positions for a corrected catalog.
        var rejectedCatalogRows: Set<String>?
    }

    let client: KinoCatalogClient
    let account: KinoAccountClient
    private let folder: URL
    private var library = Library()
    private(set) var owner: KinoAccountIdentity?
    private var homeTitles: [KinoTitle] = []
    private var listed: [String: KinoTitle] = [:]
    private var searchRows: [String: KinoTitle] = [:]
    private var detailChecks: [String: UUID] = [:]
    private var started = false
    private var syncing = false
    private var refreshing = false
    private var backgroundSync: Task<Void, Never>?
    private var pendingSync: Task<Void, Never>?
    private var signInPolling: Task<Void, Never>?
    private var signInAttempt: UUID?
    private var openingSignIn = false
    private var waitingForBrowser = false
    private var leftForBrowser = false
    private var confirmingSignIn = false
    private var sceneIsActive = false
    private var playRequest = UUID()
    private var coverTasks: [String: Task<Void, Never>] = [:]
    private var coverRetryAfter: [String: Date] = [:]

    init(root: URL? = nil, account: KinoAccountClient = KinoAccountClient(), transport: KinoTogether.Transport? = nil,
         catalogClient: KinoCatalogClient = KinoCatalogClient()) {
        folder = root ?? URL.applicationSupportDirectory.appending(path: "KinoTix", directoryHint: .isDirectory)
        self.account = account
        client = catalogClient
        room = KinoTogether(transport: transport ?? { body, owner in
            try await account.feature(.room, body: body, ownerID: owner)
        })
        room.didChange = { [weak self] old, new in self?.roomChanged(from: old, to: new) }
    }

    func start() async {
        guard !started else { return }
        started = true
        select(nil)
        do {
            if let identity = try await account.restore() { select(identity) }
        } catch {
            status = error.localizedDescription
        }
        await becameActive()
        backgroundSync = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(30))
                guard !Task.isCancelled else { break }
                await self?.syncNow()
            }
        }
    }

    func sceneChanged(isActive: Bool) {
        sceneIsActive = isActive
        room.scene(active: isActive)
        if waitingForBrowser {
            if !isActive { leftForBrowser = true }
            else if leftForBrowser { waitingForBrowser = false }
        }
        if isActive {
            startAccountPolling()
            Task { await becameActive() }
        }
    }

    private func becameActive() async {
        guard sceneIsActive else { return }
        if canSync { await syncNow() }
        else if !catalogs.isEmpty && homeTitles.isEmpty { await refreshCatalogs() }
    }

    func refreshHome() async {
        if canSync { await syncNow() }
        if !catalogs.isEmpty { await refreshCatalogs(force: true) }
    }

    func syncNow() async {
        guard let owner, canSync, !syncing else { return }
        let scope = coverScope
        Task { [weak self] in await self?.syncFeatures() }
        syncing = true
        defer { syncing = false }
        do {
            let outgoing = library.outbox.values.sorted { $0.updatedAt < $1.updatedAt }.prefix(1000)
            if !outgoing.isEmpty { try await account.writeRows(Array(outgoing), for: owner.id) }
            guard self.owner?.id == owner.id, scope == coverScope else { return }
            for row in outgoing where library.outbox[row.key]?.updatedAt == row.updatedAt {
                library.outbox.removeValue(forKey: row.key)
            }
            if !outgoing.isEmpty { save() }
            let received = try await account.readRows(for: owner.id)
            guard self.owner?.id == owner.id, scope == coverScope else { return }
            let previous = catalogs
            var changed = false
            for row in received where valid(row) && (library.rows[row.key]?.updatedAt ?? 0) < row.updatedAt {
                if playback?.episode.id == row.itemID && row.kind == "progress" { continue }
                library.rows[row.key] = row
                changed = true
            }
            if changed {
                save()
                rebuild()
            }
            status = "Konto synchronisiert."
            if catalogs != previous || (!catalogs.isEmpty && homeTitles.isEmpty) {
                await refreshCatalogs()
            }
        } catch {
            if self.owner?.id == owner.id, scope == coverScope {
                status = "Abgleich gerade nicht möglich. Änderungen bleiben auf diesem Gerät gespeichert."
            }
        }
    }

    func signIn() async {
        guard owner == nil, !accountPending else { return }
        let attempt = UUID()
        signInAttempt = attempt
        accountPending = true
        openingSignIn = true
        status = nil
        do {
            let challenge = try await account.beginSignIn()
            guard signInAttempt == attempt else { return }
            waitingForBrowser = true
            leftForBrowser = !sceneIsActive
            guard await UIApplication.shared.open(challenge.url) else {
                throw KinoStoreError("Der Link zur Google-Anmeldung konnte nicht geöffnet werden.")
            }
            guard signInAttempt == attempt else { return }
            openingSignIn = false
            startAccountPolling()
        } catch {
            guard signInAttempt == attempt else { return }
            await cancelSignIn()
            if !(error is CancellationError) { status = error.localizedDescription }
        }
    }

    private func startAccountPolling() {
        guard let attempt = signInAttempt, signInPolling == nil, canPollAccount(attempt) else { return }
        signInPolling = Task { [weak self] in
            guard let self else { return }
            defer {
                if self.signInAttempt == attempt { self.signInPolling = nil }
            }
            while self.canPollAccount(attempt), !Task.isCancelled {
                await self.pollAccount(attempt)
                guard self.canPollAccount(attempt) else { break }
                do { try await Task.sleep(for: .seconds(2)) } catch { break }
            }
        }
    }

    private func canPollAccount(_ attempt: UUID) -> Bool {
        sceneIsActive && !openingSignIn && !waitingForBrowser && signInAttempt == attempt && accountCandidate == nil
    }

    private func pollAccount(_ attempt: UUID) async {
        do {
            if let candidate = try await account.pollSignIn(), signInAttempt == attempt {
                accountCandidate = candidate
            }
        } catch is CancellationError {
            // iOS may cancel an HTTP request as Safari takes the foreground.
        } catch {
            guard signInAttempt == attempt else { return }
            await cancelSignIn()
            status = (error is DecodingError) ?
                "Die Anmeldung konnte nicht bestätigt werden. Starte sie bitte erneut." : error.localizedDescription
        }
    }

    func confirmAccount() async {
        guard accountPending, accountCandidate != nil, !isBusy else { return }
        confirmingSignIn = true
        isBusy = true
        defer {
            confirmingSignIn = false
            isBusy = false
        }
        do {
            let identity = try await account.confirmSignIn()
            accountCandidate = nil
            accountPending = false
            signInAttempt = nil
            signInPolling?.cancel()
            signInPolling = nil
            select(identity)
            await syncNow()
        } catch {
            confirmingSignIn = false
            await cancelSignIn()
            if !(error is CancellationError) { status = error.localizedDescription }
        }
    }

    func cancelSignIn() async {
        guard accountPending, !confirmingSignIn, signInAttempt != nil else { return }
        signInAttempt = nil
        openingSignIn = false
        waitingForBrowser = false
        leftForBrowser = false
        accountCandidate = nil
        signInPolling?.cancel()
        signInPolling = nil
        await account.cancelSignIn()
        accountPending = false
    }

    func signOut() async {
        guard owner != nil else { return }
        do {
            if room.state != nil { await room.leave() }
            try await account.signOut()
            select(nil)
            status = nil
            await refreshCatalogs()
        } catch {
            status = error.localizedDescription
        }
    }

    func search(_ query: String) async -> [KinoTitle] {
        let terms = query.lowercased().split(whereSeparator: \.isWhitespace)
        guard !terms.isEmpty else { return [] }
        let scope = coverScope
        var found = titles.filter { title in terms.allSatisfy { title.name.lowercased().contains($0) } }
        var seen = Set(found.map(\.id))
        let snapshot = catalogs
        for catalog in snapshot {
            guard scope == coverScope, !Task.isCancelled else { return [] }
            let result = (try? await client.search(query, in: catalog)) ?? []
            for title in result where seen.insert(title.id).inserted { found.append(title) }
        }
        guard scope == coverScope, catalogs == snapshot, !Task.isCancelled else { return [] }
        let page = found.prefix(100)
        // XML index entries may never appear on the home shelf. Keep the unmodified query rows for
        // a controlled retry after repair, without presenting the old rejected identity to the UI.
        searchRows = searchRows.filter { detailChecks[$0.key] != nil }
        for item in page where item.catalogID != nil && listed[item.id] == nil {
            searchRows[item.id] = item
        }
        return page.map { visibleTitle(listed[$0.id] ?? $0) }
    }

    private func catalogRow(_ id: String) -> KinoTitle? { listed[id] ?? searchRows[id] }

    func isBlocked(_ title: KinoTitle) -> Bool {
        // A bad catalog record can never disable playback or progress for an imported file.
        guard title.catalogID != nil else { return false }
        if title.identityConflict || library.rejectedCatalogRows?.contains(title.id) == true { return true }
        if let current = catalogRow(title.id), current != title, current.conflicts(with: title) { return true }
        if let known = library.observedTitles[title.id], known != title, known.conflicts(with: title) { return true }
        return false
    }

    private func visibleTitle(_ row: KinoTitle) -> KinoTitle {
        if isBlocked(row) {
            var item = row
            item.facts = KinoFacts(identityConflict: true)
            return item
        }
        let known = library.observedTitles[row.id]
        return withKnownCover(row.enriched(from: known))
    }

    private func rejectCatalogRow(_ id: String) {
        if library.rejectedCatalogRows == nil { library.rejectedCatalogRows = [] }
        library.rejectedCatalogRows?.insert(id)
        if preview.key == id { preview.stop() }
        if candidate?.id == id { candidate = nil }
        roomChoices.removeAll { $0.id == id }
        newEpisodes.removeAll { $0.title.id == id }
        if playback?.title.id == id { closePlayback() }
        if staged?.playback.title.id == id, let state = room.state {
            readinessTask?.cancel()
            staged = nil
            pendingReady = false
            preparingRoom = false
            readinessTask = Task { await reportMissing(ambiguous: false, state: state) }
        }
    }

    func poster(for title: KinoTitle) -> URL? {
        if let poster = title.poster { return poster }
        guard !isBlocked(title) else { return nil }
        if let poster = library.observedTitles[title.id]?.poster { return poster }
        guard let favorite = library.favorites[title.id], !title.conflicts(with: favorite) else { return nil }
        return favorite.poster
    }

    func loadCover(for title: KinoTitle) async {
        guard let catalogID = title.catalogID, !isBlocked(title) else { return }
        let scope = coverScope
        while !Task.isCancelled, scope == coverScope, poster(for: title) == nil,
              coverTasks[title.id] == nil, (coverRetryAfter[title.id] ?? .distantPast) <= .now,
              let catalog = catalogs.first(where: { $0.id == catalogID }) {
            if coverTasks.count >= 4, let pending = coverTasks.values.first {
                await pending.value
                continue
            }
            let source = catalogRow(title.id) ?? title
            let observation = library.observedTitles[title.id]
            let task = Task { [weak self, client] in
                let result: URL?
                let mismatch: Bool
                do {
                    result = try await client.cover(source, in: catalog)
                    mismatch = false
                } catch {
                    result = nil
                    mismatch = error is KinoCatalogConflict
                }
                guard let self, coverScope == scope else { return }
                coverTasks[title.id] = nil
                guard !Task.isCancelled, catalogs.contains(catalog), !isBlocked(title),
                      source == (catalogRow(title.id) ?? title), observation == library.observedTitles[title.id],
                      detailChecks[title.id] == nil else { return }
                if mismatch {
                    quarantine(title.id)
                    return
                }
                if let url = result {
                    let known = library.observedTitles[title.id] ?? title
                    if poster(for: known) == nil {
                        library.observedTitles[title.id] = replacingPoster(of: known, with: url)
                        save()
                        rebuild()
                    }
                } else {
                    coverRetryAfter[title.id] = Date.now.addingTimeInterval(120)
                }
            }
            coverTasks[title.id] = task
            await task.value
            return
        }
    }

    func detail(_ title: KinoTitle) async throws -> KinoDetail {
        if let id = title.catalogID {
            guard let catalog = catalogs.first(where: { $0.id == id }) else {
                throw KinoStoreError("Füge den Katalog für diesen Titel hinzu.")
            }
            let scope = coverScope
            let original = catalogRow(title.id)
            let source = original ?? title
            // A stale navigation item cannot redirect a tap to another film after refreshing the shelf.
            var requested = title
            if title.identityConflict { requested.facts = nil }
            guard !requested.conflicts(with: source),
                  original != nil || library.rejectedCatalogRows?.contains(title.id) != true else { throw KinoCatalogConflict() }
            let check = UUID()
            detailChecks[title.id] = check
            defer { if detailChecks[title.id] == check { detailChecks[title.id] = nil } }
            func current() -> Bool {
                !Task.isCancelled && scope == coverScope && catalogs.contains(catalog) && detailChecks[title.id] == check &&
                    original == catalogRow(title.id)
            }
            let result: KinoDetail
            do {
                result = try await client.detail(source, in: catalog)
            } catch is KinoCatalogConflict {
                guard current() else { throw CancellationError() }
                quarantine(title.id)
                throw KinoCatalogConflict()
            }
            guard current() else { throw CancellationError() }
            // Only a fresh, consistent list/detail pair may supersede an earlier conflicting observation.
            let observed = result.title
            let restored = library.rejectedCatalogRows?.remove(title.id) != nil
            if library.observedTitles[title.id] != observed || restored {
                library.observedTitles[title.id] = observed
                save()
                rebuild()
                catalogRevision = UUID()
            }
            return KinoDetail(title: observed, description: result.description, episodes: result.episodes)
        }
        guard let url = title.url else { throw KinoStoreError("Der Titel hat keine Videoadresse.") }
        return KinoDetail(title: title.enriched(), description: title.facts?.synopsis ?? "", episodes: [
            KinoEpisode(id: title.id, season: 1, number: 1, links: [url])
        ])
    }

    private func quarantine(_ id: String) {
        guard library.rejectedCatalogRows?.contains(id) != true else { return }
        rejectCatalogRow(id)
        save()
        rebuild()
        catalogRevision = UUID()
    }

    func play(_ detail: KinoDetail, episode: KinoEpisode) async {
        guard !isBusy else { return }
        preview.stop()
        let scope = coverScope
        let request = UUID()
        playRequest = request
        isBusy = true
        defer { isBusy = false }
        do {
            let variants = try await variants(for: detail, episode: episode)
            guard let first = variants.first else { throw KinoStoreError("Keine abspielbare Quelle gefunden.") }
            guard scope == coverScope, playRequest == request, !Task.isCancelled else { return }
            let entry = position(episode.id)
            let seconds = entry?.finished == true || !matches(entry?.catalog, title: detail.title) ? 0 : entry?.time ?? 0
            playback = KinoPlayback(title: detail.title, episode: episode, url: first.url, resumeTime: seconds,
                                    variants: variants)
            status = nil
        } catch {
            if playRequest == request, !(error is CancellationError) { status = error.localizedDescription }
        }
    }

    func resume(_ item: KinoResume) async {
        do {
            let detail = try await detail(item.title)
            guard let episode = detail.episodes.first(where: { $0.id == item.id }) else {
                throw KinoStoreError("Die gespeicherte Folge ist im Katalog gerade nicht verfügbar.")
            }
            await play(detail, episode: episode)
        } catch {
            if !(error is CancellationError) { status = error.localizedDescription }
        }
    }

    func closePlayback() {
        playRequest = UUID()
        if playback?.together != nil { roomHidden = true; selectedTab = 3 }
        playback = nil
        scheduleSync()
    }

    func presentRoomPlayback(_ stagedPlayback: KinoPlayback?) {
        guard playback == nil || playback?.together != nil else { return }
        if stagedPlayback != nil { preview.stop() }
        if playback?.id != stagedPlayback?.id { playback = stagedPlayback }
    }

    func record(_ current: KinoPlayback, seconds: Double, duration: Double, finished: Bool) {
        guard playback?.id == current.id, !isBlocked(current.title), seconds.isFinite, duration.isFinite,
              duration > 0, duration <= 86_400, seconds > 0, seconds <= duration + 0.5 else { return }
        let previous = position(current.episode.id)
        if previous?.finished == finished, abs((previous?.time ?? -10) - seconds) < 0.4 { return }
        let reference = current.title.catalogID == nil ? nil : KinoCatalogReference(
            url: current.title.id, title: current.title.name, season: current.episode.season,
            episode: current.episode.number, isSeries: current.title.isSeries
        )
        let share = reference != nil || current.title.url.map(KinoAddress.shareable) == true
        library.observedTitles[current.title.id] = withKnownCover(
            library.observedTitles[current.title.id]?.enriched(from: current.title) ?? current.title
        )
        store("progress", current.episode.id,
              KinoSyncValue(time: min(seconds, duration), duration: duration, finished: finished, catalog: reference),
              share: share)
    }

    func learnPlaybackFacts(_ current: KinoPlayback, duration: Double, languages: [String]) {
        guard playback?.id == current.id, !current.title.isSeries, !isBlocked(current.title),
              duration.isFinite, (1...86_400).contains(duration) else { return }
        var title = current.title
        var known = (library.observedTitles[title.id] ?? title).facts ?? KinoFacts()
        if known.minutes == nil || title.url?.isFileURL == true {
            known.minutes = Int(ceil(duration / 60))
        }
        let valid = Set(languages.compactMap(KinoID.language)).subtracting(known.excludedAudio ?? [])
        if !valid.isEmpty { known.languages = valid.sorted() }
        title.facts = known
        guard title != library.observedTitles[title.id] else { return }
        library.observedTitles[title.id] = title
        save()
        rebuild()
    }

    func add(_ address: String, name: String?) async {
        guard !isBusy else { return }
        guard let url = KinoAddress.https(address.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            status = "Gib eine vollständige HTTPS-Adresse ein."
            return
        }
        let scope = coverScope
        isBusy = true
        defer { isBusy = false }
        do {
            let ext = url.pathExtension.lowercased()
            if ["mp4", "m4v", "mov", "m3u8", "webm", "ogv"].contains(ext) {
                let title = mediaTitle(url, name: name)
                if canSync, KinoAddress.shareable(url) {
                    store("media", title.id, KinoSyncValue(url: url, title: title.name))
                } else {
                    library.localItems[title.id] = title
                    save()
                    rebuild()
                }
            } else {
                let catalog = try await client.discover(url)
                guard scope == coverScope else { return }
                try addCatalog(catalog)
                await refreshCatalogs()
            }
            status = "Quelle hinzugefügt."
        } catch {
            status = error.localizedDescription
        }
    }

    func importFile(_ url: URL) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            if url.pathExtension.lowercased() == "json" {
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size > 0 && size <= 65_536 else { throw KinoStoreError("Katalogdateien dürfen höchstens 64 KB groß sein.") }
                try addCatalog(KinoCatalogClient.decodeCatalog(Data(contentsOf: url)))
                await refreshCatalogs()
            } else {
                let files = folder.appending(path: "videos", directoryHint: .isDirectory)
                try FileManager.default.createDirectory(at: files, withIntermediateDirectories: true)
                let destination = files.appending(path: UUID().uuidString + "." + url.pathExtension)
                try FileManager.default.copyItem(at: url, to: destination)
                let title = mediaTitle(destination, name: url.deletingPathExtension().lastPathComponent)
                library.localItems[title.id] = title
                save()
                rebuild()
            }
            status = "Datei hinzugefügt."
        } catch {
            status = (error as? DecodingError) == nil ? error.localizedDescription : "Die Datei ist kein gültiger KinoTix-Katalog."
        }
    }

    private func addCatalog(_ catalog: KinoCatalog) throws {
        try KinoCatalogClient.validate(catalog)
        if let existing = catalogs.first(where: { $0.id == catalog.id }), existing.origin.host != catalog.origin.host {
            throw KinoStoreError("Diese Katalogkennung gehört bereits zu einer anderen Adresse.")
        }
        store("catalog", catalog.id, KinoSyncValue(source: catalog))
    }

    func removeCatalog(_ catalog: KinoCatalog) async {
        store("catalog", catalog.id, KinoSyncValue(removed: true))
        await refreshCatalogs()
    }

    func isFavorite(_ title: KinoTitle) -> Bool {
        guard let saved = library.favorites[title.id] else { return false }
        if title.catalogID == nil { return true }
        // A blocked bookmark can still be removed deliberately from its own detail view.
        if title.identityConflict { return saved.name == title.name }
        return !saved.conflicts(with: title)
    }

    @discardableResult
    func toggleFavorite(_ title: KinoTitle) -> Bool {
        if library.favorites[title.id] != nil {
            guard isFavorite(title) else { return false }
            library.favorites[title.id] = nil
        } else {
            guard !isBlocked(title) else { return false }
            library.favorites[title.id] = withKnownCover(title)
        }
        save()
        rebuild()
        return true
    }

    private func refreshCatalogs(force: Bool = false) async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        let snapshot = catalogs
        let scope = coverScope
        var result: [KinoTitle] = []
        var succeeded = false
        await withTaskGroup(of: [KinoTitle]?.self) { group in
            for catalog in snapshot {
                group.addTask { [client] in try? await client.listing(catalog, refresh: force) }
            }
            for await items in group {
                if let items {
                    result.append(contentsOf: items)
                    succeeded = true
                }
            }
        }
        if scope == coverScope, snapshot == catalogs {
            let previouslyRejected = library.rejectedCatalogRows ?? []
            homeTitles = result
            listed = Dictionary(result.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for item in result {
                if item.identityConflict || library.observedTitles[item.id].map({ item.conflicts(with: $0) }) == true {
                    rejectCatalogRow(item.id)
                }
            }
            if previouslyRejected != (library.rejectedCatalogRows ?? []) { save() }
            rebuild()
            catalogRevision = UUID()
            if !snapshot.isEmpty, !succeeded { status = "Die Kataloge konnten gerade nicht geladen werden." }
            if force {
                // Retry a bounded number automatically. Every blocked row can also be retried directly.
                for item in result.filter({ previouslyRejected.contains($0.id) && !$0.identityConflict }).prefix(5) {
                    guard !Task.isCancelled, scope == coverScope else { break }
                    _ = try? await detail(item)
                }
            }
        }
        if scope != coverScope || snapshot != catalogs {
            Task { [weak self] in await self?.refreshCatalogs() }
        }
    }

    private func store(_ kind: String, _ id: String, _ value: KinoSyncValue, share: Bool = true) {
        let key = kind + ":" + id
        let previous = library.rows[key]?.updatedAt ?? 0
        let row = KinoSyncRow(kind: kind, itemID: id, updatedAt: max(now(), previous + 1), value: value)
        guard valid(row) else { return }
        library.rows[key] = row
        if canSync, share { library.outbox[key] = row }
        save()
        rebuild()
        if share { scheduleSync() }
    }

    private func scheduleSync() {
        guard canSync, !library.outbox.isEmpty, pendingSync == nil else { return }
        pendingSync = Task { [weak self] in
            try? await Task.sleep(for: .seconds(3))
            guard !Task.isCancelled else { return }
            self?.pendingSync = nil
            await self?.syncNow()
        }
    }

    private func select(_ identity: KinoAccountIdentity?, local: UUID? = nil) {
        preview.stop()
        pendingSync?.cancel()
        pendingSync = nil
        playback = nil
        homeTitles = []
        listed = [:]
        searchRows = [:]
        detailChecks = [:]
        catalogRevision = UUID()
        coverScope = UUID()
        for task in coverTasks.values { task.cancel() }
        coverTasks.removeAll()
        coverRetryAfter.removeAll()
        readinessTask?.cancel()
        profilePending?.cancel()
        profilePending = nil
        room.configure(owner: nil, lastRoom: nil)
        staged = nil
        candidate = nil
        roomTitle = nil
        roomChoices = []
        newEpisodes = []
        selectedTab = room.invite.isEmpty ? 0 : 3
        owner = identity
        localProfiles = (try? JSONDecoder().decode([KinoLocalProfile].self, from: Data(contentsOf: profileIndex()))) ?? []
        localProfile = localProfiles.contains(where: { $0.id == local }) ? local : nil
        accountEmail = identity?.email
        library = (try? JSONDecoder().decode(Library.self, from: Data(contentsOf: file()))) ?? Library()
        // iOS can move the sandbox between updates. Keep the original progress ID when rebasing imported files.
        var didRebase = false
        for (id, item) in library.localItems {
            guard let url = item.url, url.isFileURL, !FileManager.default.fileExists(atPath: url.path),
                  UUID(uuidString: url.deletingPathExtension().lastPathComponent) != nil else { continue }
            let rebased = folder.appending(path: "videos").appending(path: url.lastPathComponent)
            guard FileManager.default.fileExists(atPath: rebased.path) else { continue }
            let rebuilt = KinoTitle(id: id, name: item.name, poster: item.poster, provider: item.provider,
                                    isSeries: item.isSeries, catalogID: nil, url: rebased, facts: item.facts)
            library.localItems[id] = rebuilt
            if library.favorites[id] != nil { library.favorites[id] = rebuilt }
            if let observed = library.observedTitles[id] {
                library.observedTitles[id] = rebuilt.enriched(from: observed)
            }
            didRebase = true
        }
        if didRebase { save() }
        features = (try? JSONDecoder().decode(KinoFeatures.self, from: Data(contentsOf: featureFile()))) ?? KinoFeatures()
        room.configure(owner: canSync ? identity?.id : nil, lastRoom: features.room)
        rebuild()
    }

    private func primaryFile() -> URL {
        let id = owner.flatMap { UUID(uuidString: $0.id) }?.uuidString ?? "guest"
        return folder.appending(path: id + ".json")
    }

    private func profileIndex() -> URL {
        primaryFile().deletingPathExtension().appendingPathExtension("local-profiles-v1.json")
    }

    private func file() -> URL {
        guard let localProfile else { return primaryFile() }
        return primaryFile().deletingPathExtension().appendingPathExtension(localProfile.uuidString + ".json")
    }

    func switchProfile(_ id: UUID?) {
        guard !isBusy, room.state == nil, playback == nil, localProfile != id,
              id == nil || localProfiles.contains(where: { $0.id == id }) else { return }
        select(owner, local: id)
        status = nil
        Task { await refreshHome() }
    }

    func createProfile(_ name: String) {
        let label = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24))
        guard !label.isEmpty, localProfiles.count < 12, !isBusy, room.state == nil && playback == nil else { return }
        let previous = localProfiles
        let next = KinoLocalProfile(id: UUID(), name: label)
        // Additional profiles start with a local copy of catalog definitions, never another profile's progress.
        var items = Library()
        items.rows = library.rows.filter { $0.value.kind == "catalog" && $0.value.value.source != nil }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let destination = primaryFile().deletingPathExtension().appendingPathExtension(next.id.uuidString + ".json")
            try JSONEncoder().encode(items).write(to: destination, options: [.atomic,.completeFileProtectionUntilFirstUserAuthentication])
            try JSONEncoder().encode(previous + [next]).write(to: profileIndex(), options: [.atomic,.completeFileProtectionUntilFirstUserAuthentication])
            localProfiles = previous + [next]
            switchProfile(next.id)
        } catch { status = "Das Profil konnte nicht gespeichert werden." }
    }

    private func featureFile() -> URL {
        file().deletingPathExtension().appendingPathExtension("profile-v1.json")
    }

    func saveFeatures() {
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try JSONEncoder().encode(features).write(to: featureFile(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch { status = "Profiländerungen konnten nicht gespeichert werden." }
    }

    var allAvailable: [KinoTitle] {
        let allowed = Set(catalogs.map(\.id))
        var seen = Set<String>()
        let previouslyOpened = library.observedTitles.values.filter {
            $0.catalogID.map(allowed.contains) == true
        }.sorted { $0.name < $1.name }
        return (titles + favoriteTitles + previouslyOpened).compactMap { item in
            guard !item.identityConflict, !isBlocked(item), seen.insert(item.id).inserted else { return nil }
            return (library.observedTitles[item.id] ?? item).enriched(from: item)
        }
    }

    var progress: [KinoSyncRow] {
        library.rows.values.filter { $0.kind == "progress" }.sorted { $0.updatedAt > $1.updatedAt }
    }

    func position(_ episodeID: String) -> KinoSyncValue? {
        guard let value = library.rows["progress:" + episodeID]?.value else { return nil }
        if let reference = value.catalog, let current = listed[reference.url] ?? library.observedTitles[reference.url],
           isBlocked(current) || !matches(reference, title: current) { return nil }
        return value
    }

    func feedback(_ message: String?) { status = message }

    private func save() {
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try JSONEncoder().encode(library).write(to: file(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            status = "Änderungen konnten auf diesem Gerät nicht gespeichert werden."
        }
    }

    func matches(_ reference: KinoCatalogReference?, title: KinoTitle) -> Bool {
        guard let reference else { return true }
        let saved = KinoTitle(id: reference.url, name: reference.title, poster: nil, provider: "",
                              isSeries: reference.isSeries, catalogID: title.catalogID, url: nil)
        return saved.id == title.id && !title.conflicts(with: saved)
    }

    private func rebuild() {
        catalogs = library.rows.values.compactMap { $0.kind == "catalog" ? $0.value.source : nil }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        let direct = library.rows.values.compactMap { row -> KinoTitle? in
            guard row.kind == "media", let url = row.value.url else { return nil }
            return mediaTitle(url, name: row.value.title)
        }
        let ids = Set(catalogs.map(\.id))
        var byID = library.localItems
        var order = Array(library.localItems.keys.sorted())
        for item in direct + homeTitles.filter({ $0.catalogID.map(ids.contains) == true }) {
            if byID[item.id] == nil { order.append(item.id) }
            byID[item.id] = item.catalogID == nil ? item : visibleTitle(item)
        }
        let visibleFavorites = library.favorites.values.filter { $0.catalogID.map(ids.contains) ?? true }.map { title in
            if let current = byID[title.id], !title.conflicts(with: current) { return current }
            return visibleTitle(title)
        }
        favoriteTitles = visibleFavorites
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        favorites = Set(favoriteTitles.filter { !isBlocked($0) }.map(\.id))
        titles = order.compactMap { byID[$0] }.map { $0.catalogID == nil ? visibleTitle($0) : $0 }

        var resumedTitles = Set<String>()
        continueWatching = library.rows.values
            .filter { $0.kind == "progress" && $0.value.finished == false && ($0.value.time ?? 0) > 0 }
            .sorted { $0.updatedAt > $1.updatedAt }
            .compactMap { row in
                guard let seconds = row.value.time else { return nil }
                if let reference = row.value.catalog,
                   let catalog = catalogs.first(where: { reference.url.hasPrefix("catalog:" + $0.id + ":") }),
                   let path = KinoAddress.catalogPath(reference.url, for: catalog),
                   let url = URL(string: path, relativeTo: catalog.origin)?.absoluteURL {
                    let title = withKnownCover(byID[reference.url] ?? library.observedTitles[reference.url]
                        ?? KinoTitle(id: reference.url, name: reference.title, poster: nil, provider: catalog.name,
                                     isSeries: reference.isSeries, catalogID: catalog.id, url: url))
                    guard !isBlocked(title), matches(reference, title: title),
                          resumedTitles.insert(title.id).inserted else { return nil }
                    return KinoResume(id: row.itemID, title: title, season: reference.season,
                                      episode: reference.episode, seconds: seconds)
                }
                guard let title = byID[row.itemID], resumedTitles.insert(title.id).inserted else { return nil }
                return KinoResume(id: row.itemID, title: title, season: 1, episode: 1, seconds: seconds)
            }
    }

    private func withKnownCover(_ title: KinoTitle) -> KinoTitle {
        guard title.poster == nil, let poster = poster(for: title) else { return title }
        return replacingPoster(of: title, with: poster)
    }

    private func replacingPoster(of title: KinoTitle, with url: URL) -> KinoTitle {
        KinoTitle(id: title.id, name: title.name, poster: url, provider: title.provider,
                  isSeries: title.isSeries, catalogID: title.catalogID, url: title.url, facts: title.facts)
    }

    private func mediaTitle(_ url: URL, name: String?) -> KinoTitle {
        let value = (name ?? url.deletingPathExtension().lastPathComponent)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .filter { !$0.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) }
        return KinoTitle(id: KinoAddress.mediaID(url.absoluteString),
                         name: value.isEmpty ? "Video" : String(value.unicodeScalars.prefix(150)),
                         poster: nil, provider: url.isFileURL ? "Lokale Datei" : "Videolink",
                         isSeries: false, catalogID: nil, url: url)
    }

    private func valid(_ row: KinoSyncRow) -> Bool {
        guard row.updatedAt > 0, row.updatedAt <= now() + 300_000 else { return false }
        if row.kind == "catalog" {
            guard row.itemID.range(of: #"^[a-z0-9][a-z0-9-]{0,30}$"#, options: .regularExpression) != nil else { return false }
            if row.value.removed == true { return row.value.source == nil }
            guard let source = row.value.source, source.id == row.itemID else { return false }
            return (try? KinoCatalogClient.validate(source)) != nil
        }
        guard row.itemID.range(of: #"^media:[a-f0-9]{64}$"#, options: .regularExpression) != nil else { return false }
        if row.kind == "media" {
            if row.value.removed == true { return row.value.url == nil }
            guard let url = row.value.url, let title = row.value.title else { return false }
            return KinoAddress.shareable(url) && KinoAddress.mediaID(url.absoluteString) == row.itemID &&
                !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && title.unicodeScalars.count <= 150
        }
        guard row.kind == "progress", let time = row.value.time, let duration = row.value.duration,
              row.value.finished != nil, time.isFinite, duration.isFinite,
              (0...86_400).contains(duration), (0...(duration + 0.5)).contains(time) else { return false }
        if let reference = row.value.catalog {
            return reference.url.hasPrefix("catalog:") && reference.title.count <= 180 &&
                (1...999).contains(reference.season) && (1...9_999).contains(reference.episode) &&
                KinoAddress.episodeID(reference.url, reference.season, reference.episode) == row.itemID
        }
        return true
    }

    func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
}

private struct KinoStoreError: LocalizedError {
    let errorDescription: String?
    init(_ description: String) { errorDescription = description }
}
