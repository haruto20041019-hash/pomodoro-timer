import Combine
import Foundation

enum TimerState: Equatable, Sendable {
    case idle
    case running
    case paused
}

@MainActor
final class TimerEngine: ObservableObject {
    @Published private(set) var mode: TimerMode = .pomodoro
    @Published private(set) var state: TimerState = .idle
    @Published private(set) var remainingSeconds: TimeInterval
    @Published var settings: PomodoroSettings {
        didSet {
            handleSettingsChanged(from: oldValue)
        }
    }
    @Published private(set) var completedTodayCount: Int
    @Published private(set) var statusBannerMessage: String?

    private let store: any SettingsStoring
    private let notificationService: any NotificationScheduling
    private let feedbackService: any FeedbackProviding
    private let nowProvider: () -> Date
    private let calendar: Calendar

    private var endDate: Date?
    private var currentDayKey: String
    private var isApplyingInternalSettingsUpdate = false

    nonisolated(unsafe) private var tickTask: Task<Void, Never>?
    nonisolated(unsafe) private var bannerTask: Task<Void, Never>?
    nonisolated(unsafe) private var authTask: Task<Void, Never>?

    init(
        store: any SettingsStoring = UserDefaultsSettingsStore(),
        notificationService: any NotificationScheduling = UserNotificationService(),
        feedbackService: any FeedbackProviding = SystemFeedbackService(),
        nowProvider: @escaping () -> Date = Date.init,
        calendar: Calendar = .current
    ) {
        self.store = store
        self.notificationService = notificationService
        self.feedbackService = feedbackService
        self.nowProvider = nowProvider
        self.calendar = calendar

        let loadedSettings = store.loadSettings()
        let initialDayKey = Self.dayKey(for: nowProvider(), calendar: calendar)
        self.settings = loadedSettings
        self.currentDayKey = initialDayKey
        self.completedTodayCount = store.loadCompletedCount(for: initialDayKey)
        self.remainingSeconds = loadedSettings.durationSeconds(for: .pomodoro)
    }

    deinit {
        tickTask?.cancel()
        bannerTask?.cancel()
        authTask?.cancel()
    }

    var totalSeconds: TimeInterval {
        max(1, settings.durationSeconds(for: mode))
    }

    var progress: Double {
        min(max(remainingSeconds / totalSeconds, 0), 1)
    }

    var formattedTime: String {
        Self.formatTime(remainingSeconds)
    }

    static func formatTime(_ seconds: TimeInterval) -> String {
        let wholeSeconds = Int(ceil(max(0, seconds)))
        let minutes = wholeSeconds / 60
        let remaining = wholeSeconds % 60
        return String(format: "%02d:%02d", minutes, remaining)
    }

    func toggleStartPause() {
        switch state {
        case .idle, .paused:
            start()
        case .running:
            pause()
        }
    }

    func start() {
        guard state != .running else { return }

        let now = nowProvider()
        refreshDayKeyIfNeeded(for: now)

        if remainingSeconds <= 0 {
            remainingSeconds = settings.durationSeconds(for: mode)
        }

        let duration = remainingSeconds
        endDate = now.addingTimeInterval(duration)
        state = .running

        feedbackService.playTapHaptic()
        feedbackService.setIdleTimerDisabled(settings.keepScreenAwake)
        startTickLoop()

        if settings.notificationsEnabled {
            notificationService.scheduleCompletion(for: mode, after: duration)
            requestNotificationAuthorizationIfNeeded()
        }
    }

    func pause() {
        guard state == .running else { return }

        let now = nowProvider()
        if let targetEndDate = endDate {
            let remaining = targetEndDate.timeIntervalSince(now)
            if remaining <= 0 {
                completeCurrentSession(fromBackground: false, completedAt: now)
                return
            }
            remainingSeconds = remaining
        }

        endDate = nil
        state = .paused
        tickTask?.cancel()
        tickTask = nil

        notificationService.cancelScheduledNotifications()
        feedbackService.setIdleTimerDisabled(false)
        feedbackService.playTapHaptic()
    }

    func reset() {
        tickTask?.cancel()
        tickTask = nil
        endDate = nil
        state = .idle
        remainingSeconds = settings.durationSeconds(for: mode)

        notificationService.cancelScheduledNotifications()
        feedbackService.setIdleTimerDisabled(false)
        feedbackService.playTapHaptic()
    }

    func selectMode(_ newMode: TimerMode) {
        if newMode == mode && state == .idle {
            return
        }

        tickTask?.cancel()
        tickTask = nil
        endDate = nil
        mode = newMode
        state = .idle
        remainingSeconds = settings.durationSeconds(for: newMode)

        notificationService.cancelScheduledNotifications()
        feedbackService.setIdleTimerDisabled(false)
        feedbackService.playModeSwitchHaptic()
    }

    func skipToNextMode() {
        tickTask?.cancel()
        tickTask = nil
        endDate = nil
        mode = mode.next
        state = .idle
        remainingSeconds = settings.durationSeconds(for: mode)

        notificationService.cancelScheduledNotifications()
        feedbackService.setIdleTimerDisabled(false)
        feedbackService.playModeSwitchHaptic()
    }

    func toggleNotifications() {
        settings.notificationsEnabled.toggle()
        feedbackService.playTapHaptic()
    }

    func updateDuration(minutes: Int, for targetMode: TimerMode) {
        var updated = settings
        updated.setMinutes(minutes, for: targetMode)
        settings = updated
    }

    func syncWithCurrentTime(fromBackground: Bool = false) {
        guard state == .running, let targetEndDate = endDate else { return }
        let now = nowProvider()
        let remaining = targetEndDate.timeIntervalSince(now)

        if remaining <= 0 {
            completeCurrentSession(fromBackground: fromBackground, completedAt: now)
        } else {
            remainingSeconds = remaining
        }
    }

    func handleAppDidBecomeActive() {
        refreshDayKeyIfNeeded(for: nowProvider())
        if state == .running {
            syncWithCurrentTime(fromBackground: true)
        }
    }

    func resetCompletedTodayCount() {
        refreshDayKeyIfNeeded(for: nowProvider())
        completedTodayCount = 0
        store.saveCompletedCount(0, for: currentDayKey)
    }

    private func completeCurrentSession(fromBackground: Bool, completedAt: Date) {
        tickTask?.cancel()
        tickTask = nil
        endDate = nil

        refreshDayKeyIfNeeded(for: completedAt)

        let finishedMode = mode
        if finishedMode == .pomodoro {
            completedTodayCount += 1
            store.saveCompletedCount(completedTodayCount, for: currentDayKey)
        }

        if !fromBackground {
            feedbackService.playCompletionFeedback(soundEnabled: settings.notificationsEnabled)
        }

        if settings.autoSwitchMode {
            mode = finishedMode.next
        }

        remainingSeconds = settings.durationSeconds(for: mode)
        state = .idle
        feedbackService.setIdleTimerDisabled(false)

        if settings.autoStartNext {
            let nextDuration = remainingSeconds
            endDate = completedAt.addingTimeInterval(nextDuration)
            state = .running
            feedbackService.setIdleTimerDisabled(settings.keepScreenAwake)
            startTickLoop()

            if settings.notificationsEnabled {
                notificationService.scheduleCompletion(for: mode, after: nextDuration)
                requestNotificationAuthorizationIfNeeded()
            }
        } else {
            notificationService.cancelScheduledNotifications()
        }
    }

    private func handleSettingsChanged(from oldValue: PomodoroSettings) {
        store.saveSettings(settings)

        if state == .idle {
            remainingSeconds = settings.durationSeconds(for: mode)
        } else if state == .running {
            feedbackService.setIdleTimerDisabled(settings.keepScreenAwake)
        }

        guard !isApplyingInternalSettingsUpdate else { return }

        if settings.notificationsEnabled != oldValue.notificationsEnabled {
            if settings.notificationsEnabled {
                if state == .running {
                    notificationService.scheduleCompletion(for: mode, after: max(1, remainingSeconds))
                }
                requestNotificationAuthorizationIfNeeded()
            } else {
                authTask?.cancel()
                authTask = nil
                notificationService.cancelScheduledNotifications()
            }
        }
    }

    private func requestNotificationAuthorizationIfNeeded() {
        authTask?.cancel()
        authTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let granted = await self.notificationService.requestAuthorizationIfNeeded()
            guard !Task.isCancelled else { return }

            if !granted {
                self.isApplyingInternalSettingsUpdate = true
                self.settings.notificationsEnabled = false
                self.isApplyingInternalSettingsUpdate = false
                self.notificationService.cancelScheduledNotifications()
                self.showStatusBanner("設定から通知を許可してください")
            }
        }
    }

    private func showStatusBanner(_ message: String) {
        bannerTask?.cancel()
        statusBannerMessage = message
        bannerTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(3))
            guard let self, !Task.isCancelled else { return }
            self.statusBannerMessage = nil
        }
    }

    private func startTickLoop() {
        tickTask?.cancel()
        tickTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(250))
                guard let self, !Task.isCancelled, self.state == .running else { break }
                self.syncWithCurrentTime(fromBackground: false)
            }
        }
    }

    private func refreshDayKeyIfNeeded(for date: Date) {
        let key = Self.dayKey(for: date, calendar: calendar)
        if key != currentDayKey {
            currentDayKey = key
            completedTodayCount = store.loadCompletedCount(for: key)
        }
    }

    private static func dayKey(for date: Date, calendar: Calendar) -> String {
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        let year = components.year ?? 0
        let month = components.month ?? 0
        let day = components.day ?? 0
        return String(format: "%04d-%02d-%02d", year, month, day)
    }
}
