import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI

struct KinoSocialHub: View {
    @ObservedObject var store: KinoStore
    @ObservedObject var room: KinoTogether
    @FocusState private var enteringCode: Bool
    @State private var showLeave = false
    @State private var showChooser = false
    @State private var showInvitation = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if !room.available {
                    KinoEmptyView(title: "Ein Kinosaal für euch", icon: "person.2.fill",
                                  message: store.localProfile == nil ? "Mit einem KinoTix-Konto kannst du private Filmabende und Auswahlrunden starten. Jeder nutzt seine eigene Quelle." :
                                    "Wechsle für Filmabende und Film-Match zum angemeldeten Hauptprofil.") {
                        Button(store.localProfile == nil ? "Zum Google-Konto" : "Zu den Profilen") { store.selectedTab = 4 }
                            .buttonStyle(KinoPrimaryButton())
                    }
                } else if let state = room.state {
                    roomHeading(state)
                    if state.mode == "watch" { watch(state) }
                    else { KinoMatchingView(store: store, room: room, state: state) }
                    if state.host, let link = state.invitation {
                        DisclosureGroup("Einladung teilen", isExpanded: $showInvitation) {
                            invitation(state, url: link)
                        }
                        .padding(15)
                        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 18))
                    }
                    participants(state)
                    Button("Raum verlassen", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                        showLeave = true
                    }
                    .buttonStyle(.bordered)
                    .frame(maxWidth: .infinity)
                } else {
                    join
                }

                if let note = room.status {
                    Label(note, systemImage: "info.circle").font(.footnote).foregroundStyle(KinoColors.muted)
                }
            }
            .padding(18)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(KinoColors.background.ignoresSafeArea())
        .onChange(of: room.state?.room, initial: true) { _, _ in
            showInvitation = room.state?.host == true && room.state?.online.count == 1
        }
        .onChange(of: room.state?.online.count) { _, count in
            if (count ?? 0) > 1 { showInvitation = false }
        }
        .confirmationDialog("Raum verlassen?", isPresented: $showLeave, titleVisibility: .visible) {
            Button("Verlassen", role: .destructive) { Task { await room.leave() } }
            if !room.connected {
                Button("Nur auf diesem iPhone schließen") { room.forget() }
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Bleiben andere online, kann der Filmabend ohne dich weitergehen.")
        }
        .sheet(isPresented: $showChooser) { KinoRoomChooser(store: store, room: room) }
    }

    private var join: some View {
        VStack(alignment: .leading, spacing: 16) {
            if room.lastRoom != nil {
                HStack {
                    Button("Zurück in den Raum", systemImage: "arrow.clockwise") { Task { await room.refresh() } }
                        .buttonStyle(.bordered)
                    Spacer()
                    Button("Vergessen") { room.forget() }.font(.footnote)
                }
            }
            VStack(alignment: .leading, spacing: 13) {
                Label("Filmabend beitreten", systemImage: "ticket.fill").font(.headline)
                TextField("Code oder Einladungslink", text: $room.invite)
                    .autocorrectionDisabled().textInputAutocapitalization(.characters)
                    .font(.body.monospaced())
                    .focused($enteringCode)
                    .submitLabel(.join)
                    .onSubmit { submitCode() }
                    .padding(12).background(KinoColors.background, in: RoundedRectangle(cornerRadius: 12))
                    .accessibilityIdentifier("room-invite")
                Button { submitCode() } label: {
                    Text("Beitreten").frame(maxWidth: .infinity)
                }.buttonStyle(KinoPrimaryButton())
                    .disabled(room.sending || room.invite.isEmpty)
                    .accessibilityIdentifier("room-join")
            }
            .padding(16)
            .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 20))
            Label("Eigenen Raum erstellen", systemImage: "person.2.fill").font(.title3.bold())
            Text("Öffne einen Film oder eine Folge und tippe auf „Together starten“. Jeder lädt den Titel aus der eigenen Mediathek.")
                .font(.subheadline).foregroundStyle(KinoColors.muted)
            Button("Film aussuchen", systemImage: "magnifyingglass") { store.selectedTab = 1 }
                .buttonStyle(.bordered)
            Divider()
            Label("Noch unentschlossen?", systemImage: "heart.fill").font(.title3.bold())
            Text("Beim Film-Match stimmt ihr unabhängig über gemeinsame Filme ab. Ihr seht nur die gemeinsamen Treffer.")
                .font(.subheadline).foregroundStyle(KinoColors.muted)
            Button("Film-Match starten", systemImage: "rectangle.stack.fill") { Task { await store.startMatching() } }
                .buttonStyle(.bordered).disabled(room.sending)
                .accessibilityIdentifier("match-create")
            Text("Beim Beitritt gleicht der Raum bis zu 200 Filmkennungen ab. Keine Videos, privaten Links oder Kontaktdaten werden mit anderen geteilt.")
                .font(.footnote).foregroundStyle(KinoColors.muted)
        }
    }

    private func submitCode() {
        guard !room.sending else { return }
        enteringCode = false
        Task { await store.joinRoom() }
    }

    private func roomHeading(_ state: KinoRoomState) -> some View {
        HStack {
            Label(state.mode == "watch" ? "Filmabend" : "Film-Match", systemImage: "lock.fill").font(.headline)
            Spacer()
            Circle().fill(room.fresh ? Color.mint : Color.orange).frame(width: 9, height: 9)
            Text(room.fresh ? "\(state.online.count) online" : "Verbinde …")
                .font(.caption.monospacedDigit()).foregroundStyle(KinoColors.muted)
        }
    }

    private func watch(_ state: KinoRoomState) -> some View {
        VStack(alignment: .leading, spacing: 13) {
            if let title = store.roomTitle {
                HStack(alignment: .top, spacing: 14) {
                    KinoCover(title: title, poster: store.poster(for: title))
                        .frame(width: 86, height: 120).clipShape(RoundedRectangle(cornerRadius: 12))
                    VStack(alignment: .leading, spacing: 8) {
                        Text(title.name).font(.title3.bold())
                        if let media = state.media, media.season > 0 {
                            Text("Staffel \(media.season) · Folge \(media.episode)").font(.subheadline)
                        }
                        if let staged = store.staged {
                            Text(kinoTime(staged.duration)).font(.caption.monospacedDigit())
                        }
                        Text(state.me?.availability ?? "").foregroundStyle(KinoColors.accent)
                    }
                }
            }
            if store.preparingRoom { ProgressView("Prüfe deine Fassung …") }
            if let issue = store.roomError {
                Label(issue, systemImage: "exclamationmark.circle").foregroundStyle(.orange).font(.subheadline)
            }
            if !store.preparingRoom && (state.me?.ready != true || store.staged == nil) {
                Button("Titel in meinen Quellen wählen", systemImage: "rectangle.stack") { showChooser = true }
                    .buttonStyle(.bordered)
                if let title = store.roomTitle {
                    if let staged = store.staged, !staged.otherSources.isEmpty {
                        Menu("Andere Quelle prüfen") {
                            ForEach(staged.otherSources) { source in
                                Button("Quelle \(source.group + 1) · \(source.label)") {
                                    store.checkRoomSource(title, preferredSource: source.group)
                                }
                            }
                        }.buttonStyle(.bordered)
                    }
                    Button("Erneut prüfen") { store.checkRoomSource(title) }.buttonStyle(.bordered)
                }
            }
            if state.host {
                Toggle("Nur ich steuere", isOn: Binding(get: { state.locked }, set: { next in
                    Task { await room.control(.lock, locked: next) }
                })).disabled(room.sending)
            } else if state.locked {
                Label("Der Gastgeber steuert.", systemImage: "lock").font(.subheadline)
            }
            if (state.started == true || state.playing), let staged = store.staged, state.me?.ready == true {
                Button {
                    store.roomHidden = false
                    store.presentRoomPlayback(staged.playback)
                } label: { Label("Zum Player", systemImage: "play.fill").frame(maxWidth: .infinity) }
                .buttonStyle(KinoPrimaryButton())
            } else if state.host {
                Button {
                    Task { await room.control(.start, position: 0) }
                } label: { Label("Countdown starten", systemImage: "play.fill").frame(maxWidth: .infinity) }
                .buttonStyle(KinoPrimaryButton())
                .disabled(!state.canStart || !room.fresh || room.sending || store.staged == nil)
                .accessibilityIdentifier("room-countdown")
                if !state.canStart {
                    Text("Der Countdown ist verfügbar, sobald alle verbundenen Gäste bereit sind. Ihr braucht mindestens zwei Geräte.")
                        .font(.footnote).foregroundStyle(KinoColors.muted)
                }
            } else if state.me?.ready == true {
                Text("Du bist bereit. Der Gastgeber startet den Countdown.").font(.subheadline)
            }
        }
        .padding(16)
        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 20))
    }

    private func invitation(_ state: KinoRoomState, url: URL) -> some View {
        VStack(spacing: 12) {
            if let code = state.code {
                Text(code).font(.title3.monospaced().bold()).tracking(1)
                    .textSelection(.enabled).accessibilityIdentifier("room-code")
            }
            KinoInviteQR(url: url)
            ShareLink(item: url) { Label("Link teilen", systemImage: "square.and.arrow.up") }.buttonStyle(.bordered)
            Text("Die Einladung ist ab Erstellung zwei Stunden gültig. Teile sie nur mit deinen Gästen.")
                .multilineTextAlignment(.center).font(.footnote).foregroundStyle(KinoColors.muted)
        }
        .padding(.top, 12)
        .frame(maxWidth: .infinity)
    }

    private func participants(_ state: KinoRoomState) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Im Raum").font(.headline)
            ForEach(state.members) { member in
                HStack {
                    Image(systemName: member.host ? "crown.fill" : "person.fill").foregroundStyle(KinoColors.accent)
                    Text(member.label).font(.subheadline)
                    Spacer()
                    Text(state.mode == "watch" ? member.availability : member.online ? "Online" : "Offline")
                        .font(.caption).foregroundStyle(KinoColors.muted)
                }
            }
        }
    }
}

private struct KinoInviteQR: View {
    let url: URL
    @State private var image: UIImage?
    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().interpolation(.none).scaledToFit()
                    .frame(width: 145, height: 145).padding(12).background(.white, in: RoundedRectangle(cornerRadius: 12))
                    .accessibilityLabel("QR-Code für den Raum")
            }
        }
        .task(id: url) {
            let filter = CIFilter.qrCodeGenerator()
            filter.message = Data(url.absoluteString.utf8)
            filter.correctionLevel = "M"
            guard let output = filter.outputImage, let cg = CIContext().createCGImage(output, from: output.extent) else { return }
            image = UIImage(cgImage: cg)
        }
    }
}

private struct KinoRoomChooser: View {
    @ObservedObject var store: KinoStore
    @ObservedObject var room: KinoTogether
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var results: [KinoTitle] = []
    var body: some View {
        NavigationStack {
            List {
                Section {
                    if results.isEmpty {
                        Text("Keine passende Quelle. Suche nach dem vereinbarten Titel oder füge ihn deiner Mediathek hinzu.")
                    }
                    ForEach(results) { title in
                        Button {
                            store.checkRoomSource(title)
                            dismiss()
                        } label: {
                            VStack(alignment: .leading) {
                                Text(title.name).font(.headline)
                                Text(title.provider).font(.caption)
                            }
                        }
                    }
                } header: { Text("Vor dem Start werden Titel, Folge und Laufzeit geprüft.") }
            }
            .navigationTitle("Eigene Quelle")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } } }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always))
            .task(id: query) {
                if query.isEmpty { results = store.roomChoices; return }
                do { try await Task.sleep(for: .milliseconds(240)) } catch { return }
                let next = await store.search(query)
                if !Task.isCancelled { results = next }
            }
        }
    }
}

private struct KinoMatchingView: View {
    @ObservedObject var store: KinoStore
    @ObservedObject var room: KinoTogether
    let state: KinoRoomState
    @State private var offset: CGSize = .zero
    @State private var reviewing = false
    @State private var candidates: [String: KinoTitle] = [:]
    @State private var seenMatches: Set<String> = []
    @State private var verifying = false

    private var pending: [String] {
        state.items.filter { id in
            candidates[id] != nil && (state.votes[id] == nil || (reviewing && state.votes[id] == "later"))
        }
    }

    var body: some View {
        VStack(spacing: 14) {
            if let key = state.matches.first(where: { !seenMatches.contains($0) && candidates[$0] != nil }),
               let match = candidates[key] {
                Label("Ihr habt ein Match!", systemImage: "heart.fill").font(.title2.bold()).foregroundStyle(.pink)
                Text(match.name).font(.title3.bold())
                startMatch(key)
                Button("Weitersuchen") { seenMatches.insert(key) }.buttonStyle(.bordered)
            } else if state.members.count < 2 {
                Text("Lade eine zweite Person ein. Ihr stimmt über dieselben verfügbaren Filme ab.")
                    .foregroundStyle(KinoColors.muted)
            } else if state.items.isEmpty {
                Text("Ihr habt keine gemeinsamen Filme. Prüft eure Kataloge und aktualisiert die Auswahl.")
                refresh
            } else if let key = pending.first, let title = candidates[key] {
                Text("\(pending.count) übrig · Stimmen bleiben privat").font(.caption).foregroundStyle(KinoColors.muted)
                VStack(spacing: 10) {
                    KinoCover(title: title, poster: store.poster(for: title))
                        .frame(width: 177, height: 234).clipShape(RoundedRectangle(cornerRadius: 18))
                    Text(title.name).font(.title3.bold()).multilineTextAlignment(.center)
                    if let facts = title.facts, !facts.genres.isEmpty {
                        Text(facts.genres.prefix(3).joined(separator: " · ")).font(.caption).foregroundStyle(KinoColors.muted)
                    }
                }
                .contentShape(Rectangle())
                .rotationEffect(.degrees(offset.width / 28))
                .offset(x: offset.width, y: offset.height / 5)
                .gesture(DragGesture(minimumDistance: 16).onChanged { value in
                    guard !room.sending, !verifying else { return }
                    offset = value.translation
                }.onEnded { value in
                    let translation = value.translation
                    withAnimation(.snappy) { offset = .zero }
                    if abs(translation.width) > 72 && abs(translation.width) > abs(translation.height) {
                        vote(key, translation.width < 0 ? "no" : "yes")
                    } else if translation.height < -68 { vote(key, "later") }
                })
                .accessibilityIdentifier("match-card")
                .task(id: title.id) { await store.loadCover(for: title) }
                HStack(spacing: 8) {
                    Button("Nein") { vote(key, "no") }.tint(.pink).accessibilityIdentifier("match-no")
                    Button("Später") { vote(key, "later") }.disabled(reviewing && state.votes[key] == "later")
                    Button("Ja") { vote(key, "yes") }.tint(.mint).accessibilityIdentifier("match-yes")
                }
                .controlSize(.large).buttonStyle(.bordered).disabled(room.sending || verifying)
                Text("Links Nein · Rechts Ja · Hoch Später").font(.caption).foregroundStyle(KinoColors.muted)
            } else {
                Text(state.matches.isEmpty ? "Noch kein gemeinsames Ja. Warte auf die zweite Stimme oder aktualisiere deine Auswahl." :
                     "Alle verfügbaren Filme sind bewertet.")
                if state.votes.values.contains("later") {
                    Button("Zurückgestellte Filme ansehen") { reviewing = true }.buttonStyle(.bordered)
                }
                refresh
            }
            if !state.matches.isEmpty {
                Divider()
                ForEach(state.matches, id: \.self) { key in
                    if let title = candidates[key], seenMatches.contains(key) {
                        Text(title.name).font(.headline)
                        startMatch(key)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(16)
        .background(KinoColors.surface, in: RoundedRectangle(cornerRadius: 20))
        .task(id: store.titles.map(\.id)) { updateChoices() }
        .onChange(of: store.catalogRevision) { _, _ in updateChoices() }
        .overlay { if verifying { ProgressView("Prüfe Auswahl …").padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10)) } }
    }

    private func updateChoices() {
        candidates = Dictionary(uniqueKeysWithValues: store.movieChoices)
    }

    private var refresh: some View {
        Button("Auswahl aktualisieren") {
            updateChoices()
            Task { await room.send(KinoRoomRequest(op: .items, room: state.room, items: store.movieChoices.map(\.key))) }
        }.buttonStyle(.bordered).disabled(room.sending || verifying)
    }

    private func vote(_ key: String, _ value: String? = nil) {
        guard !room.sending, !verifying, let title = candidates[key], value == nil || state.votes[key] != value else { return }
        verifying = true
        Task {
            defer { verifying = false }
            await store.respondToMatch(title, key: key, in: state.room, vote: value)
        }
    }

    private func startMatch(_ key: String) -> some View {
        Button("Together starten", systemImage: "play.fill") {
            vote(key)
        }.buttonStyle(KinoPrimaryButton()).disabled(room.sending || verifying)
    }
}
