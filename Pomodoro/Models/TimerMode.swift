import Foundation

enum TimerMode: String, CaseIterable, Identifiable, Sendable {
    case pomodoro
    case shortBreak

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .pomodoro:
            return "ポモドーロ"
        case .shortBreak:
            return "休憩"
        }
    }

    var next: TimerMode {
        switch self {
        case .pomodoro:
            return .shortBreak
        case .shortBreak:
            return .pomodoro
        }
    }

    var completionNotificationTitle: String {
        switch self {
        case .pomodoro:
            return "ポモドーロが完了しました"
        case .shortBreak:
            return "休憩が終了しました"
        }
    }

    var completionNotificationBody: String {
        switch self {
        case .pomodoro:
            return "お疲れさまでした。休憩しましょう。"
        case .shortBreak:
            return "次のポモドーロを始める準備ができました。"
        }
    }
}
