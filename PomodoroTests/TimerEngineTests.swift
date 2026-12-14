import Foundation
import Testing
@testable import Pomodoro

private final class InMemorySettingsStore: SettingsStoring, @unchecked Sendable {
    var settings: PomodoroSettings
    var completedCountsByDay: [String: Int]

    init(
        settings: PomodoroSettings = PomodoroSettings(),
        completedCountsByDay: [String: Int] = [:]
    ) {
        self.settings = settings
        self.completedCountsByDay = completedCountsByDay
    }

    func loadSettings() -> PomodoroSettings {
        settings
    }

    func saveSettings(_ settings: PomodoroSettings) {
        self.settings = settings
    }

    func loadCompletedCount(for dayKey: String) -> Int {
        completedCountsByDay[dayKey] ?? 0
    }

    func saveCompletedCount(_ count: Int, for dayKey: String) {
        completedCountsByDay[dayKey] = count
    }
}

@MainActor
private final class MockNotificationService: NotificationScheduling {
    var authorizationResult = true
    var authorizationRequestCount = 0
    var scheduledCalls: [(mode: TimerMode, seconds: TimeInterval)] = []
    var cancelCount = 0

    func requestAuthorizationIfNeeded() async -> Bool {
        authorizationRequestCount += 1
        return authorizationResult
    }

    func scheduleCompletion(for mode: TimerMode, after seconds: TimeInterval) {
        scheduledCalls.append((mode: mode, seconds: seconds))
    }

    func cancelScheduledNotifications() {
        cancelCount += 1
    }
}

@MainActor
private final class MockFeedbackService: FeedbackProviding {
    var tapHapticCount = 0
    var modeSwitchHapticCount = 0
    var completionFeedbackCalls: [Bool] = []
    var idleTimerDisabledValues: [Bool] = []

    func playTapHaptic() {
        tapHapticCount += 1
    }

    func playModeSwitchHaptic() {
        modeSwitchHapticCount += 1
    }

    func playCompletionFeedback(soundEnabled: Bool) {
        completionFeedbackCalls.append(soundEnabled)
    }

    func setIdleTimerDisabled(_ disabled: Bool) {
        idleTimerDisabledValues.append(disabled)
    }
}

private final class FakeClock {
    var now: Date

    init(start: Date = Date(timeIntervalSince1970: 1_700_000_000)) {
        self.now = start
    }

    func advance(by seconds: TimeInterval) {
        now = now.addingTimeInterval(seconds)
    }
}

@MainActor
struct TimerEngineTests {
    private static func utcCalendar() -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        return calendar
    }

    private func makeEngine(
        settings: PomodoroSettings = PomodoroSettings(),
        completedCountsByDay: [String: Int] = [:],
        startDate: Date = Date(timeIntervalSince1970: 1_700_000_000)
    ) -> (
        engine: TimerEngine,
        store: InMemorySettingsStore,
        notifications: MockNotificationService,
        feedback: MockFeedbackService,
        clock: FakeClock
    ) {
        let store = InMemorySettingsStore(
            settings: settings,
            completedCountsByDay: completedCountsByDay
        )
        let notifications = MockNotificationService()
        let feedback = MockFeedbackService()
        let clock = FakeClock(start: startDate)
        let engine = TimerEngine(
            store: store,
            notificationService: notifications,
            feedbackService: feedback,
            nowProvider: { clock.now },
            calendar: Self.utcCalendar()
        )
        return (engine, store, notifications, feedback, clock)
    }

    @Test
    func defaultIdleState() {
        let (engine, _, _, _, _) = makeEngine()
        #expect(engine.mode == .pomodoro)
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 1500)
        #expect(engine.formattedTime == "25:00")
        #expect(engine.progress == 1.0)
        #expect(engine.completedTodayCount == 0)
    }

    @Test
    func modeSwitchWhileIdleAndWhileRunning() {
        let (engine, _, notifications, feedback, _) = makeEngine()

        engine.selectMode(.shortBreak)
        #expect(engine.mode == .shortBreak)
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 300)
        #expect(engine.formattedTime == "05:00")
        #expect(engine.progress == 1.0)
        #expect(feedback.modeSwitchHapticCount == 1)

        engine.start()
        #expect(engine.state == .running)
        #expect(notifications.scheduledCalls.count == 1)

        let cancelCountBeforeSwitch = notifications.cancelCount
        engine.selectMode(.pomodoro)
        #expect(engine.mode == .pomodoro)
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 1500)
        #expect(engine.formattedTime == "25:00")
        #expect(notifications.cancelCount > cancelCountBeforeSwitch)
        #expect(feedback.idleTimerDisabledValues.last == false)
    }

    @Test
    func startTickPauseAndResume() {
        let (engine, _, notifications, _, clock) = makeEngine()

        engine.start()
        #expect(engine.state == .running)
        #expect(notifications.scheduledCalls.count == 1)
        #expect(notifications.scheduledCalls[0].mode == .pomodoro)
        #expect(notifications.scheduledCalls[0].seconds == 1500)

        clock.advance(by: 300)
        engine.syncWithCurrentTime()
        #expect(engine.remainingSeconds == 1200)
        #expect(engine.formattedTime == "20:00")
        #expect(abs(engine.progress - 0.8) < 0.0001)

        let cancelBeforePause = notifications.cancelCount
        engine.pause()
        #expect(engine.state == .paused)
        #expect(engine.remainingSeconds == 1200)
        #expect(notifications.cancelCount == cancelBeforePause + 1)

        // Advancing clock while paused must not change remaining time.
        clock.advance(by: 120)
        engine.syncWithCurrentTime()
        #expect(engine.remainingSeconds == 1200)

        engine.start()
        #expect(engine.state == .running)
        #expect(notifications.scheduledCalls.count == 2)
        #expect(notifications.scheduledCalls[1].seconds == 1200)
    }

    @Test
    func resetRestoresFullDurationAndCancelsNotifications() {
        let (engine, _, notifications, _, clock) = makeEngine()

        engine.start()
        clock.advance(by: 600)
        engine.syncWithCurrentTime()
        #expect(engine.formattedTime == "15:00")

        let cancelBeforeReset = notifications.cancelCount
        engine.reset()
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 1500)
        #expect(engine.formattedTime == "25:00")
        #expect(engine.progress == 1.0)
        #expect(notifications.cancelCount == cancelBeforeReset + 1)
    }

    @Test
    func foregroundCompletionIncrementsCountAndAutoSwitchesWithoutAutoStart() {
        let settings = PomodoroSettings(
            pomodoroMinutes: 25,
            breakMinutes: 5,
            notificationsEnabled: true,
            autoSwitchMode: true,
            autoStartNext: false
        )
        let (engine, _, notifications, feedback, clock) = makeEngine(settings: settings)

        engine.start()
        clock.advance(by: 1500)
        engine.syncWithCurrentTime(fromBackground: false)

        #expect(engine.completedTodayCount == 1)
        #expect(feedback.completionFeedbackCalls == [true])
        #expect(engine.mode == .shortBreak)
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 300)
        #expect(engine.formattedTime == "05:00")
        #expect(notifications.cancelCount >= 1)
    }

    @Test
    func autoStartNextStartsBreakAndSchedulesNotification() {
        let settings = PomodoroSettings(
            pomodoroMinutes: 25,
            breakMinutes: 5,
            notificationsEnabled: true,
            autoSwitchMode: true,
            autoStartNext: true
        )
        let (engine, _, notifications, _, clock) = makeEngine(settings: settings)

        engine.start()
        #expect(notifications.scheduledCalls.count == 1)

        clock.advance(by: 1500)
        engine.syncWithCurrentTime(fromBackground: false)

        #expect(engine.completedTodayCount == 1)
        #expect(engine.mode == .shortBreak)
        #expect(engine.state == .running)
        #expect(engine.remainingSeconds == 300)
        #expect(notifications.scheduledCalls.count == 2)
        #expect(notifications.scheduledCalls[1].mode == .shortBreak)
        #expect(notifications.scheduledCalls[1].seconds == 300)
    }

    @Test
    func backgroundCompletionCompletesWithoutDoubleForegroundFeedback() {
        let (engine, _, _, feedback, clock) = makeEngine()

        engine.start()
        clock.advance(by: 1600)
        engine.handleAppDidBecomeActive()

        #expect(engine.completedTodayCount == 1)
        #expect(engine.mode == .shortBreak)
        #expect(engine.state == .idle)
        #expect(feedback.completionFeedbackCalls.isEmpty)
    }

    @Test
    func durationUpdateRespectsIdleVsRunningOrPaused() {
        let (engine, _, _, _, clock) = makeEngine()

        engine.updateDuration(minutes: 30, for: .pomodoro)
        #expect(engine.state == .idle)
        #expect(engine.remainingSeconds == 1800)
        #expect(engine.formattedTime == "30:00")

        engine.start()
        clock.advance(by: 300)
        engine.syncWithCurrentTime()
        #expect(engine.remainingSeconds == 1500)

        // Updating duration while running preserves current session remaining time.
        engine.updateDuration(minutes: 45, for: .pomodoro)
        #expect(engine.settings.pomodoroMinutes == 45)
        #expect(engine.remainingSeconds == 1500)
        #expect(engine.formattedTime == "25:00")

        // Preserved while paused too; reset applies the new setting.
        engine.pause()
        engine.updateDuration(minutes: 20, for: .pomodoro)
        #expect(engine.remainingSeconds == 1500)
        engine.reset()
        #expect(engine.remainingSeconds == 1200)
        #expect(engine.formattedTime == "20:00")
    }

    @Test
    func settingsAndDailyCountPersistenceAcrossInstancesAndDayRollover() {
        let suiteName = "com.pomodoro.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsSettingsStore(userDefaults: defaults, keyPrefix: "test.")
        let notifications = MockNotificationService()
        let feedback = MockFeedbackService()
        let calendar = Self.utcCalendar()
        let day1 = calendar.date(from: DateComponents(year: 2026, month: 12, day: 14, hour: 10))!
        let clock = FakeClock(start: day1)

        let firstEngine = TimerEngine(
            store: store,
            notificationService: notifications,
            feedbackService: feedback,
            nowProvider: { clock.now },
            calendar: calendar
        )
        firstEngine.updateDuration(minutes: 40, for: .pomodoro)
        firstEngine.updateDuration(minutes: 10, for: .shortBreak)
        firstEngine.settings.autoStartNext = true
        firstEngine.start()
        clock.advance(by: 2400)
        firstEngine.syncWithCurrentTime()
        #expect(firstEngine.completedTodayCount == 1)

        let secondEngine = TimerEngine(
            store: store,
            notificationService: notifications,
            feedbackService: feedback,
            nowProvider: { clock.now },
            calendar: calendar
        )
        #expect(secondEngine.settings.pomodoroMinutes == 40)
        #expect(secondEngine.settings.breakMinutes == 10)
        #expect(secondEngine.settings.autoStartNext == true)
        #expect(secondEngine.completedTodayCount == 1)
        #expect(secondEngine.formattedTime == "40:00")

        // Advance to next day and verify rollover resets daily counter.
        clock.advance(by: 24 * 60 * 60)
        secondEngine.handleAppDidBecomeActive()
        #expect(secondEngine.completedTodayCount == 0)
    }

    @Test
    func notificationToggleSchedulesAndCancelsAndHandlesDeniedAuth() async {
        let (engine, _, notifications, _, _) = makeEngine()

        #expect(engine.settings.notificationsEnabled == true)
        engine.start()
        #expect(notifications.scheduledCalls.count == 1)

        let cancelBeforeDisable = notifications.cancelCount
        engine.toggleNotifications()
        #expect(engine.settings.notificationsEnabled == false)
        #expect(notifications.cancelCount == cancelBeforeDisable + 1)

        engine.toggleNotifications()
        #expect(engine.settings.notificationsEnabled == true)
        #expect(notifications.scheduledCalls.count == 2)

        // When authorization is denied, engine disables notifications and sets banner.
        notifications.authorizationResult = false
        engine.toggleNotifications() // off
        engine.toggleNotifications() // on -> triggers async auth check
        await Task.yield()
        await Task.yield()
        #expect(engine.settings.notificationsEnabled == false)
        #expect(engine.statusBannerMessage == "設定から通知を許可してください")
    }

    @Test
    func timeFormattingEdgeCases() {
        #expect(TimerEngine.formatTime(0) == "00:00")
        #expect(TimerEngine.formatTime(0.1) == "00:01")
        #expect(TimerEngine.formatTime(59.2) == "01:00")
        #expect(TimerEngine.formatTime(1500) == "25:00")
        #expect(TimerEngine.formatTime(5400) == "90:00")

        let (engine, _, _, _, clock) = makeEngine(
            settings: PomodoroSettings(pomodoroMinutes: 1, breakMinutes: 5)
        )
        engine.start()
        clock.advance(by: 0.8)
        engine.syncWithCurrentTime()
        #expect(engine.formattedTime == "01:00")

        clock.advance(by: 59.1)
        engine.syncWithCurrentTime()
        #expect(engine.formattedTime == "00:01")

        engine.reset()
        engine.updateDuration(minutes: 90, for: .pomodoro)
        #expect(engine.formattedTime == "90:00")
    }
}
