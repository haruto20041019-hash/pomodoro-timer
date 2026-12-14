import SwiftUI

struct TimerRingView: View {
    let formattedTime: String
    let progress: Double
    let accentColor: Color
    let isIdle: Bool
    let outerDiameter: CGFloat
    let onTapTime: () -> Void

    private var strokeWidth: CGFloat {
        outerDiameter * 0.097
    }

    private var circleDiameter: CGFloat {
        outerDiameter - strokeWidth
    }

    var body: some View {
        ZStack {
            Circle()
                .stroke(AppTheme.ringTrack, lineWidth: strokeWidth)
                .frame(width: circleDiameter, height: circleDiameter)

            if progress >= 0.9999 {
                Circle()
                    .stroke(accentColor, lineWidth: strokeWidth)
                    .frame(width: circleDiameter, height: circleDiameter)
            } else if progress > 0 {
                Circle()
                    .trim(from: CGFloat(max(0, 1.0 - progress)), to: 1.0)
                    .stroke(
                        accentColor,
                        style: StrokeStyle(lineWidth: strokeWidth, lineCap: .butt)
                    )
                    .frame(width: circleDiameter, height: circleDiameter)
                    .rotationEffect(.degrees(-90))
            }

            Button {
                if isIdle {
                    onTapTime()
                }
            } label: {
                Text(formattedTime)
                    .font(.system(size: outerDiameter * 0.172, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(AppTheme.inkPrimary)
                    .padding(.horizontal, outerDiameter * 0.068)
                    .padding(.vertical, outerDiameter * 0.024)
                    .background(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(AppTheme.surfaceSubtle)
                    )
            }
            .buttonStyle(.plain)
            .allowsHitTesting(isIdle)
            .accessibilityLabel("残り時間 \(formattedTime)")
            .accessibilityHint(isIdle ? "タップして時間を変更" : "")
            .accessibilityRemoveTraits(isIdle ? [] : .isButton)
        }
        .frame(width: outerDiameter, height: outerDiameter)
        .animation(.linear(duration: 0.2), value: progress)
        .animation(.easeInOut(duration: 0.22), value: accentColor)
    }
}
