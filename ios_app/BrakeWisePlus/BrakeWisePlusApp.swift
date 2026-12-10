import SwiftUI

@main
struct BrakeWisePlusApp: App {
    @StateObject private var tool = ToolModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(tool)
                .onAppear {
                    // A tool screen held in the hand for long stretches.
                    UIApplication.shared.isIdleTimerDisabled = true
                    tool.start()
                }
        }
        .onChange(of: scenePhase) { phase in
            switch phase {
            case .active: tool.start()
            case .background: tool.stop()
            default: break
            }
        }
    }
}
