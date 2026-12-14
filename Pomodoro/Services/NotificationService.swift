import Foundation
import UserNotifications

@MainActor
protocol NotificationScheduling: AnyObject {
    func requestAuthorizationIfNeeded() async -> Bool
    func scheduleCompletion(for mode: TimerMode, after seconds: TimeInterval)
    func cancelScheduledNotifications()
}

@MainActor
final class UserNotificationService: NotificationScheduling {
    private let completionIdentifier = "pomodoro.timer.completion"
    private var pendingSchedule: (mode: TimerMode, seconds: TimeInterval)?

    private var center: UNUserNotificationCenter {
        UNUserNotificationCenter.current()
    }

    func requestAuthorizationIfNeeded() async -> Bool {
        let settings = await center.notificationSettings()
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            return true
        case .notDetermined:
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
            if granted, let pending = pendingSchedule {
                enqueueCompletion(for: pending.mode, after: pending.seconds)
            }
            return granted
        case .denied:
            return false
        @unknown default:
            return false
        }
    }

    func scheduleCompletion(for mode: TimerMode, after seconds: TimeInterval) {
        let interval = max(1, seconds)
        pendingSchedule = (mode, interval)
        enqueueCompletion(for: mode, after: interval)
    }

    func cancelScheduledNotifications() {
        pendingSchedule = nil
        center.removePendingNotificationRequests(withIdentifiers: [completionIdentifier])
        center.removeDeliveredNotifications(withIdentifiers: [completionIdentifier])
    }

    private func enqueueCompletion(for mode: TimerMode, after seconds: TimeInterval) {
        center.removePendingNotificationRequests(withIdentifiers: [completionIdentifier])

        let content = UNMutableNotificationContent()
        content.title = mode.completionNotificationTitle
        content.body = mode.completionNotificationBody
        content.sound = .default

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, seconds), repeats: false)
        let request = UNNotificationRequest(
            identifier: completionIdentifier,
            content: content,
            trigger: trigger
        )
        center.add(request)
    }
}

final class NotificationDelegate: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        []
    }
}
