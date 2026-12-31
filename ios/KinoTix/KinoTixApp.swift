import Network
import SwiftUI
import AVKit

@main
struct KinoTixApp: App {
    @StateObject private var store: KinoStore
    @State private var showIntro = true
    @AppStorage("showStartupIntro") private var showStartupIntro = true

    init() {
        if let resolver = URL(string: "https://cloudflare-dns.com/dns-query") {
            let addresses: [NWEndpoint] = [
                .hostPort(host: "1.1.1.1", port: .https),
                .hostPort(host: "1.0.0.1", port: .https),
                .hostPort(host: "2606:4700:4700::1111", port: .https)
            ]
            NWParameters.PrivacyContext.default.requireEncryptedNameResolution(
                true, fallbackResolver: .https(resolver, serverAddresses: addresses)
            )
        }
        _store = StateObject(wrappedValue: KinoStore())
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if showStartupIntro, showIntro, let url = Bundle.main.url(forResource: "startup-intro", withExtension: "mp4") {
                    StartupIntro(url: url) { showIntro = false }
                } else {
                    KinoTixRootView(store: store)
                }
            }
            .onOpenURL { url in
                guard KinoRoomRequest.invitation(url.absoluteString) != nil else { return }
                showIntro = false
                store.acceptInvitation(url)
            }
        }
    }
}

private struct StartupIntro: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var player: AVPlayer
    let finish: () -> Void

    init(url: URL, finish: @escaping () -> Void) {
        _player = State(initialValue: AVPlayer(url: url))
        self.finish = finish
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Color.black.ignoresSafeArea()
            IntroVideo(player: player).ignoresSafeArea().accessibilityHidden(true)
            Button("Überspringen", action: finish)
                .buttonStyle(.bordered)
                .tint(.white)
                .padding()
                .accessibilityIdentifier("startup-intro-skip")
        }
        .preferredColorScheme(.dark)
        .statusBarHidden()
        .task(id: scenePhase) {
            guard scenePhase == .active else { player.pause(); return }
            let audio = AVAudioSession.sharedInstance()
            try? audio.setCategory(.playback, mode: .moviePlayback)
            player.play()
            // A damaged local asset must not keep the library behind a black screen.
            while !Task.isCancelled {
                let prior = player.currentTime().seconds
                do { try await Task.sleep(for: .seconds(6)) } catch { return }
                if player.currentItem?.status == .failed || player.currentTime().seconds <= prior {
                    finish()
                    return
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification,
                                                        object: player.currentItem)) { _ in finish() }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.failedToPlayToEndTimeNotification,
                                                        object: player.currentItem)) { _ in finish() }
        .onDisappear {
            player.pause()
            DispatchQueue.global(qos: .userInitiated).async {
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
        }
    }
}

private struct IntroVideo: UIViewControllerRepresentable {
    let player: AVPlayer

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.showsPlaybackControls = false
        controller.allowsPictureInPicturePlayback = false
        controller.player = player
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {}
}
