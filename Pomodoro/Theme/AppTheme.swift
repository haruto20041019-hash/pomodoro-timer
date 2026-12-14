import SwiftUI

enum AppTheme {
    static let background = Color(hex: 0xFAFAFC)
    static let pomodoroAccent = Color(hex: 0x0689B3)
    static let breakAccent = Color(hex: 0x2CC192)
    static let inkPrimary = Color(hex: 0x26243B)
    static let inkMuted = Color(hex: 0x9696A0)
    static let surfaceSubtle = Color(hex: 0xF3F2F8)
    static let ringTrack = Color(hex: 0xEAEAF0)
}

extension TimerMode {
    var accentColor: Color {
        switch self {
        case .pomodoro:
            return AppTheme.pomodoroAccent
        case .shortBreak:
            return AppTheme.breakAccent
        }
    }
}

extension Color {
    init(hex: UInt32) {
        let red = Double((hex >> 16) & 0xFF) / 255.0
        let green = Double((hex >> 8) & 0xFF) / 255.0
        let blue = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: red, green: green, blue: blue, opacity: 1.0)
    }
}

extension View {
    @ViewBuilder
    func inlineNavigationTitleDisplayMode() -> some View {
        #if os(iOS)
        self.navigationBarTitleDisplayMode(.inline)
        #else
        self
        #endif
    }
}
