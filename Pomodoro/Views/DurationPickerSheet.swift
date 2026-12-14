import SwiftUI

struct DurationPickerSheet: View {
    let mode: TimerMode
    let onConfirm: (Int) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var selectedMinutes: Int

    init(mode: TimerMode, initialMinutes: Int, onConfirm: @escaping (Int) -> Void) {
        self.mode = mode
        self.onConfirm = onConfirm
        self._selectedMinutes = State(initialValue: initialMinutes)
    }

    private var minuteRange: ClosedRange<Int> {
        switch mode {
        case .pomodoro:
            return PomodoroSettings.pomodoroMinuteRange
        case .shortBreak:
            return PomodoroSettings.breakMinuteRange
        }
    }

    private var presets: [Int] {
        switch mode {
        case .pomodoro:
            return [15, 25, 30, 45, 50]
        case .shortBreak:
            return [5, 10, 15]
        }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Picker("時間", selection: $selectedMinutes) {
                    ForEach(Array(minuteRange), id: \.self) { minute in
                        Text("\(minute)分").tag(minute)
                    }
                }
                #if os(iOS)
                .pickerStyle(.wheel)
                #endif
                .frame(height: 150)

                HStack(spacing: 8) {
                    ForEach(presets, id: \.self) { minute in
                        let isSelected = minute == selectedMinutes
                        Button {
                            selectedMinutes = minute
                        } label: {
                            Text("\(minute)分")
                                .font(.system(size: 13, weight: isSelected ? .semibold : .regular))
                                .foregroundStyle(isSelected ? Color.white : AppTheme.inkPrimary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(
                                    Capsule()
                                        .fill(isSelected ? mode.accentColor : AppTheme.surfaceSubtle)
                                )
                        }
                        .buttonStyle(.plain)
                    }
                }

                Button {
                    onConfirm(selectedMinutes)
                    dismiss()
                } label: {
                    Text("決定")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(Color.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(
                            Capsule()
                                .fill(mode.accentColor)
                        )
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 20)
            }
            .padding(.top, 8)
            .padding(.bottom, 16)
            .navigationTitle("\(mode.displayName)の時間")
            .inlineNavigationTitleDisplayMode()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("キャンセル") {
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.height(340)])
    }
}
