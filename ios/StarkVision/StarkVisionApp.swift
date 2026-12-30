import SwiftUI

@main
struct StarkVisionApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .tint(Palette.mint)
                .preferredColorScheme(.dark)
        }
    }
}

enum Palette {
    static let background = Color(red: 16 / 255, green: 20 / 255, blue: 22 / 255)
    static let surface = Color(red: 26 / 255, green: 32 / 255, blue: 34 / 255)
    static let mint = Color(red: 156 / 255, green: 1, blue: 213 / 255)
}

struct PrimaryAction: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(Palette.background)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(Palette.mint, in: RoundedRectangle(cornerRadius: 16))
            .opacity(enabled ? (configuration.isPressed ? 0.75 : 1) : 0.4)
    }
}
