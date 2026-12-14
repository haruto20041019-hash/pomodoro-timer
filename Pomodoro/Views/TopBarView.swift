import SwiftUI

struct TopBarView: View {
    let notificationsEnabled: Bool
    let onOpenSettings: () -> Void
    let onToggleNotifications: () -> Void

    var body: some View {
        HStack {
            Button(action: onOpenSettings) {
                VStack(alignment: .leading, spacing: 4.5) {
                    ForEach(0..<3, id: \.self) { _ in
                        Capsule()
                            .fill(AppTheme.inkPrimary)
                            .frame(width: 20, height: 1.8)
                    }
                }
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("設定を開く")

            Spacer()

            Button(action: onToggleNotifications) {
                Image(systemName: notificationsEnabled ? "bell" : "bell.slash")
                    .font(.system(size: 20, weight: .regular))
                    .foregroundStyle(notificationsEnabled ? AppTheme.inkPrimary : AppTheme.inkMuted)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("通知のオン・オフ")
            .accessibilityValue(notificationsEnabled ? "オン" : "オフ")
        }
        .padding(.horizontal, 14)
    }
}
