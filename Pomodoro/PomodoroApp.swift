import SwiftUI
import UserNotifications

@main
struct PomodoroApp: App {
    @StateObject private var engine = TimerEngine()
    private let notificationDelegate = NotificationDelegate()

    init() {
        UNUserNotificationCenter.current().delegate = notificationDelegate
    }

    var body: some Scene {
        WindowGroup {
            ContentView(engine: engine)
        }
    }
}
