import SwiftUI

@main
struct SoilPassportApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 0.078, green: 0.051, blue: 0.031)
                    .ignoresSafeArea()
                // Stays inside the safe area, so the notch and home bar never cover the app.
                WebAppView()
            }
            .preferredColorScheme(.dark)
        }
    }
}
