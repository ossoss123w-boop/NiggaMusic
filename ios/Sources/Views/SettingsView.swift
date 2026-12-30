import SwiftUI

struct SettingsView: View {
    let client: BackendClient
    @EnvironmentObject private var engine: NativeAudioEngine
    @EnvironmentObject private var library: OfflineLibraryStore

    @State private var serverURL: String = ""
    @State private var testStatus: String?
    @State private var isTesting = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Servidor de Música") {
                    TextField("https://tu-servidor...", text: $serverURL)
                        .textInputAutocapitalization(.never)
                        .disableAutocorrection(true)
                        .keyboardType(.URL)

                    HStack {
                        Button("Guardar y probar") {
                            client.baseURLString = serverURL
                            Task { await runConnectionTest() }
                        }
                        .disabled(isTesting)

                        Spacer()

                        Button("Restaurar") {
                            client.baseURLString = BackendClient.defaultBaseURL
                            serverURL = client.baseURLString
                            Task { await runConnectionTest() }
                        }
                        .foregroundColor(ConvxTheme.accent)
                    }

                    if let testStatus {
                        Text(testStatus)
                            .font(.caption)
                            .foregroundColor(testStatus.contains("OK") ? .green : .orange)
                    }
                }

                Section("Almacenamiento Offline") {
                    let mb = Double(library.totalOfflineBytes) / (1024 * 1024)
                    Text("Canciones guardadas: \(library.offlineRecords.count) (\(String(format: "%.1f", mb)) MB)")
                    Button("Limpiar caché de pre-carga") {
                        library.clearPrebufferCache()
                    }
                    Button("Borrar descargas offline", role: .destructive) {
                        library.clearAllOffline()
                    }
                }

                Section("Reproducción Nativa iOS") {
                    Text("Audio en segundo plano activado con AVAudioSession (.playback) y pre-carga automática de las siguientes canciones en almacenamiento local.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                    Text("Consejo: minimiza la app o bloquea la pantalla; la música seguirá sonando y cambiando de canción sola sin necesidad de volver a entrar.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
            }
            .scrollContentBackground(.hidden)
            .background(ConvxTheme.background.ignoresSafeArea())
            .navigationTitle("Ajustes")
            .onAppear {
                serverURL = client.baseURLString
            }
        }
    }

    private func runConnectionTest() async {
        isTesting = true
        let ok = await client.testHealth()
        testStatus = ok ? "Conexión OK con el servidor" : "No responde (usa una URL HTTPS accesible)"
        isTesting = false
    }
}
