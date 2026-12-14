import Foundation

struct PomodoroSettings: Equatable, Sendable {
    static let pomodoroMinuteRange = 1...90
    static let breakMinuteRange = 1...60

    var pomodoroMinutes: Int {
        didSet {
            let clamped = Self.clamp(pomodoroMinutes, to: Self.pomodoroMinuteRange)
            if pomodoroMinutes != clamped {
                pomodoroMinutes = clamped
            }
        }
    }

    var breakMinutes: Int {
        didSet {
            let clamped = Self.clamp(breakMinutes, to: Self.breakMinuteRange)
            if breakMinutes != clamped {
                breakMinutes = clamped
            }
        }
    }

    var notificationsEnabled: Bool
    var autoSwitchMode: Bool
    var autoStartNext: Bool
    var keepScreenAwake: Bool

    init(
        pomodoroMinutes: Int = 25,
        breakMinutes: Int = 5,
        notificationsEnabled: Bool = true,
        autoSwitchMode: Bool = true,
        autoStartNext: Bool = false,
        keepScreenAwake: Bool = false
    ) {
        self.pomodoroMinutes = Self.clamp(pomodoroMinutes, to: Self.pomodoroMinuteRange)
        self.breakMinutes = Self.clamp(breakMinutes, to: Self.breakMinuteRange)
        self.notificationsEnabled = notificationsEnabled
        self.autoSwitchMode = autoSwitchMode
        self.autoStartNext = autoStartNext
        self.keepScreenAwake = keepScreenAwake
    }

    func durationSeconds(for mode: TimerMode) -> TimeInterval {
        TimeInterval(minutes(for: mode) * 60)
    }

    func minutes(for mode: TimerMode) -> Int {
        switch mode {
        case .pomodoro:
            return pomodoroMinutes
        case .shortBreak:
            return breakMinutes
        }
    }

    mutating func setMinutes(_ minutes: Int, for mode: TimerMode) {
        switch mode {
        case .pomodoro:
            pomodoroMinutes = minutes
        case .shortBreak:
            breakMinutes = minutes
        }
    }

    private static func clamp(_ value: Int, to range: ClosedRange<Int>) -> Int {
        min(max(value, range.lowerBound), range.upperBound)
    }
}

protocol SettingsStoring: Sendable {
    func loadSettings() -> PomodoroSettings
    func saveSettings(_ settings: PomodoroSettings)
    func loadCompletedCount(for dayKey: String) -> Int
    func saveCompletedCount(_ count: Int, for dayKey: String)
}

final class UserDefaultsSettingsStore: SettingsStoring, @unchecked Sendable {
    private let userDefaults: UserDefaults
    private let keyPrefix: String

    init(userDefaults: UserDefaults = .standard, keyPrefix: String = "pomodoro.") {
        self.userDefaults = userDefaults
        self.keyPrefix = keyPrefix
    }

    func loadSettings() -> PomodoroSettings {
        let defaults = PomodoroSettings()
        let pomodoroMinutes = intValue(forKey: "pomodoroMinutes") ?? defaults.pomodoroMinutes
        let breakMinutes = intValue(forKey: "breakMinutes") ?? defaults.breakMinutes
        let notificationsEnabled = boolValue(forKey: "notificationsEnabled") ?? defaults.notificationsEnabled
        let autoSwitchMode = boolValue(forKey: "autoSwitchMode") ?? defaults.autoSwitchMode
        let autoStartNext = boolValue(forKey: "autoStartNext") ?? defaults.autoStartNext
        let keepScreenAwake = boolValue(forKey: "keepScreenAwake") ?? defaults.keepScreenAwake

        return PomodoroSettings(
            pomodoroMinutes: pomodoroMinutes,
            breakMinutes: breakMinutes,
            notificationsEnabled: notificationsEnabled,
            autoSwitchMode: autoSwitchMode,
            autoStartNext: autoStartNext,
            keepScreenAwake: keepScreenAwake
        )
    }

    func saveSettings(_ settings: PomodoroSettings) {
        userDefaults.set(settings.pomodoroMinutes, forKey: key("pomodoroMinutes"))
        userDefaults.set(settings.breakMinutes, forKey: key("breakMinutes"))
        userDefaults.set(settings.notificationsEnabled, forKey: key("notificationsEnabled"))
        userDefaults.set(settings.autoSwitchMode, forKey: key("autoSwitchMode"))
        userDefaults.set(settings.autoStartNext, forKey: key("autoStartNext"))
        userDefaults.set(settings.keepScreenAwake, forKey: key("keepScreenAwake"))
    }

    func loadCompletedCount(for dayKey: String) -> Int {
        max(0, userDefaults.integer(forKey: completedCountKey(for: dayKey)))
    }

    func saveCompletedCount(_ count: Int, for dayKey: String) {
        userDefaults.set(max(0, count), forKey: completedCountKey(for: dayKey))
    }

    private func key(_ name: String) -> String {
        keyPrefix + name
    }

    private func completedCountKey(for dayKey: String) -> String {
        "\(keyPrefix)completedCount.\(dayKey)"
    }

    private func intValue(forKey name: String) -> Int? {
        let fullKey = key(name)
        guard userDefaults.object(forKey: fullKey) != nil else { return nil }
        return userDefaults.integer(forKey: fullKey)
    }

    private func boolValue(forKey name: String) -> Bool? {
        let fullKey = key(name)
        guard userDefaults.object(forKey: fullKey) != nil else { return nil }
        return userDefaults.bool(forKey: fullKey)
    }
}
