import Foundation
#if os(iOS)
import AudioToolbox
import UIKit
#endif

@MainActor
protocol FeedbackProviding: AnyObject {
    func playTapHaptic()
    func playModeSwitchHaptic()
    func playCompletionFeedback(soundEnabled: Bool)
    func setIdleTimerDisabled(_ disabled: Bool)
}

@MainActor
final class SystemFeedbackService: FeedbackProviding {
    func playTapHaptic() {
        #if os(iOS)
        let generator = UIImpactFeedbackGenerator(style: .light)
        generator.prepare()
        generator.impactOccurred()
        #endif
    }

    func playModeSwitchHaptic() {
        #if os(iOS)
        let generator = UISelectionFeedbackGenerator()
        generator.prepare()
        generator.selectionChanged()
        #endif
    }

    func playCompletionFeedback(soundEnabled: Bool) {
        #if os(iOS)
        let generator = UINotificationFeedbackGenerator()
        generator.prepare()
        generator.notificationOccurred(.success)
        if soundEnabled {
            AudioServicesPlaySystemSound(1007)
        }
        #endif
    }

    func setIdleTimerDisabled(_ disabled: Bool) {
        #if os(iOS)
        UIApplication.shared.isIdleTimerDisabled = disabled
        #endif
    }
}
