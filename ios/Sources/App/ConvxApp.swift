import SwiftUI

@main
struct ConvxApp: App {
    @StateObject private var libraryStore: OfflineLibraryStore
    @StateObject private var audioEngine: NativeAudioEngine
    private let client: BackendClient

    init() {
        let client = BackendClient()
        let library = OfflineLibraryStore()
        let engine = NativeAudioEngine(client: client, library: library)
        self.client = client
        _libraryStore = StateObject(wrappedValue: library)
        _audioEngine = StateObject(wrappedValue: engine)
    }

    var body: some Scene {
        WindowGroup {
            ContentView(client: client)
                .environmentObject(libraryStore)
                .environmentObject(audioEngine)
                .preferredColorScheme(.dark)
                .tint(Color(red: 0.98, green: 0.176, blue: 0.282))
        }
    }
}
