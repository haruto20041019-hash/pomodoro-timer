import SwiftUI

struct SettingsView: View {
    @ObservedObject var engine: TimerEngine
    @Environment(\.dismiss) private var dismiss

    private let pomodoroPresets = [15, 25, 30, 45, 50]
    private let breakPresets = [5, 10, 15]

    var body: some View {
        NavigationStack {
            Form {
                Section("タイマー時間") {
                    VStack(alignment: .leading, spacing: 10) {
                        Stepper(
                            "ポモドーロ: \(engine.settings.pomodoroMinutes)分",
                            value: $engine.settings.pomodoroMinutes,
                            in: PomodoroSettings.pomodoroMinuteRange
                        )
                        presetRow(
                            presets: pomodoroPresets,
                            selectedValue: engine.settings.pomodoroMinutes,
                            accent: AppTheme.pomodoroAccent
                        ) { minutes in
                            engine.updateDuration(minutes: minutes, for: .pomodoro)
                        }
                    }
                    .padding(.vertical, 4)

                    VStack(alignment: .leading, spacing: 10) {
                        Stepper(
                            "休憩: \(engine.settings.breakMinutes)分",
                            value: $engine.settings.breakMinutes,
                            in: PomodoroSettings.breakMinuteRange
                        )
                        presetRow(
                            presets: breakPresets,
                            selectedValue: engine.settings.breakMinutes,
                            accent: AppTheme.breakAccent
                        ) { minutes in
                            engine.updateDuration(minutes: minutes, for: .shortBreak)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section("動作") {
                    Toggle("終了後に自動で切り替え", isOn: $engine.settings.autoSwitchMode)
                    Toggle("次のタイマーを自動開始", isOn: $engine.settings.autoStartNext)
                    Toggle("通知とサウンド", isOn: $engine.settings.notificationsEnabled)
                    Toggle("タイマー中は画面をオンに保つ", isOn: $engine.settings.keepScreenAwake)
                }

                Section("今日の記録") {
                    HStack {
                        Text("完了したポモドーロ")
                        Spacer()
                        Text("\(engine.completedTodayCount)回")
                            .foregroundStyle(AppTheme.inkMuted)
                            .monospacedDigit()
                    }

                    if engine.completedTodayCount > 0 {
                        Button("今日の記録をリセット", role: .destructive) {
                            engine.resetCompletedTodayCount()
                        }
                    }
                }
            }
            .navigationTitle("設定")
            .inlineNavigationTitleDisplayMode()
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完了") {
                        dismiss()
                    }
                }
            }
        }
    }

    private func presetRow(
        presets: [Int],
        selectedValue: Int,
        accent: Color,
        onSelect: @escaping (Int) -> Void
    ) -> some View {
        HStack(spacing: 8) {
            ForEach(presets, id: \.self) { minutes in
                let isSelected = minutes == selectedValue
                Button {
                    onSelect(minutes)
                } label: {
                    Text("\(minutes)分")
                        .font(.system(size: 13, weight: isSelected ? .semibold : .regular))
                        .foregroundStyle(isSelected ? Color.white : AppTheme.inkPrimary)
                        .padding(.horizontal, 11)
                        .padding(.vertical, 6)
                        .background(
                            Capsule()
                                .fill(isSelected ? accent : AppTheme.surfaceSubtle)
                        )
                }
                .buttonStyle(.plain)
            }
        }
    }
}
