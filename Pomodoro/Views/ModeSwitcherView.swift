import SwiftUI

struct ModeSwitcherView: View {
    let selectedMode: TimerMode
    let onSelectMode: (TimerMode) -> Void

    var body: some View {
        HStack(spacing: 10) {
            ForEach(TimerMode.allCases) { mode in
                let isSelected = mode == selectedMode
                Button {
                    onSelectMode(mode)
                } label: {
                    Text(mode.displayName)
                        .font(.system(size: 14, weight: isSelected ? .medium : .regular))
                        .foregroundStyle(isSelected ? Color.white : AppTheme.inkMuted)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 7)
                        .background(
                            Capsule()
                                .fill(isSelected ? mode.accentColor : Color.clear)
                        )
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isSelected ? [.isSelected] : [])
            }
        }
        .animation(.easeInOut(duration: 0.22), value: selectedMode)
    }
}
