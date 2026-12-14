import SwiftUI

struct ScaleButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1.0)
            .animation(.easeOut(duration: 0.14), value: configuration.isPressed)
    }
}

struct ControlButtonsView: View {
    let state: TimerState
    let onToggleStartPause: () -> Void
    let onReset: () -> Void
    let onSkip: () -> Void

    private var showsSecondaryControls: Bool {
        state != .idle
    }

    var body: some View {
        HStack(spacing: 28) {
            Button(action: onReset) {
                Circle()
                    .fill(AppTheme.surfaceSubtle)
                    .frame(width: 46, height: 46)
                    .overlay(
                        Image(systemName: "arrow.counterclockwise")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(AppTheme.inkPrimary)
                    )
            }
            .buttonStyle(ScaleButtonStyle())
            .opacity(showsSecondaryControls ? 1 : 0)
            .allowsHitTesting(showsSecondaryControls)
            .accessibilityHidden(!showsSecondaryControls)
            .accessibilityLabel("リセット")

            Button(action: onToggleStartPause) {
                Circle()
                    .fill(AppTheme.inkPrimary)
                    .frame(width: 62, height: 62)
                    .overlay(
                        Image(systemName: state == .running ? "pause.fill" : "play.fill")
                            .font(.system(size: 22, weight: .semibold))
                            .foregroundStyle(Color.white)
                            .offset(x: state == .running ? 0 : 2)
                    )
            }
            .buttonStyle(ScaleButtonStyle())
            .accessibilityLabel(state == .running ? "一時停止" : "開始")

            Button(action: onSkip) {
                Circle()
                    .fill(AppTheme.surfaceSubtle)
                    .frame(width: 46, height: 46)
                    .overlay(
                        Image(systemName: "forward.end.fill")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(AppTheme.inkPrimary)
                    )
            }
            .buttonStyle(ScaleButtonStyle())
            .opacity(showsSecondaryControls ? 1 : 0)
            .allowsHitTesting(showsSecondaryControls)
            .accessibilityHidden(!showsSecondaryControls)
            .accessibilityLabel("次のセッションへスキップ")
        }
        .animation(.easeInOut(duration: 0.2), value: state)
    }
}
