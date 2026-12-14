import SwiftUI

struct ContentView: View {
    @ObservedObject var engine: TimerEngine
    @Environment(\.scenePhase) private var scenePhase

    @State private var showingSettings = false
    @State private var showingDurationPicker = false

    var body: some View {
        GeometryReader { proxy in
            let outerDiameter = min(max(proxy.size.width - 64, 240), 340)

            ZStack(alignment: .top) {
                AppTheme.background
                    .ignoresSafeArea()

                VStack(spacing: 0) {
                    TopBarView(
                        notificationsEnabled: engine.settings.notificationsEnabled,
                        onOpenSettings: { showingSettings = true },
                        onToggleNotifications: { engine.toggleNotifications() }
                    )
                    .padding(.top, 6)

                    ModeSwitcherView(
                        selectedMode: engine.mode,
                        onSelectMode: { engine.selectMode($0) }
                    )
                    .padding(.top, 16)

                    Spacer(minLength: 24)

                    TimerRingView(
                        formattedTime: engine.formattedTime,
                        progress: engine.progress,
                        accentColor: engine.mode.accentColor,
                        isIdle: engine.state == .idle,
                        outerDiameter: outerDiameter,
                        onTapTime: {
                            if engine.state == .idle {
                                showingDurationPicker = true
                            }
                        }
                    )

                    Spacer(minLength: 24)

                    ControlButtonsView(
                        state: engine.state,
                        onToggleStartPause: { engine.toggleStartPause() },
                        onReset: { engine.reset() },
                        onSkip: { engine.skipToNextMode() }
                    )
                    .padding(.bottom, 36)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                if let message = engine.statusBannerMessage {
                    Text(message)
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(AppTheme.inkPrimary)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(
                            Capsule()
                                .fill(AppTheme.surfaceSubtle)
                        )
                        .padding(.top, 56)
                        .transition(.opacity)
                }
            }
        }
        .animation(.easeInOut(duration: 0.2), value: engine.statusBannerMessage)
        .sheet(isPresented: $showingSettings) {
            SettingsView(engine: engine)
        }
        .sheet(isPresented: $showingDurationPicker) {
            DurationPickerSheet(
                mode: engine.mode,
                initialMinutes: engine.settings.minutes(for: engine.mode)
            ) { newMinutes in
                engine.updateDuration(minutes: newMinutes, for: engine.mode)
            }
        }
        #if os(iOS)
        .onChange(of: scenePhase) { newPhase in
            if newPhase == .active {
                engine.handleAppDidBecomeActive()
            }
        }
        #else
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                engine.handleAppDidBecomeActive()
            }
        }
        #endif
        .preferredColorScheme(.light)
    }
}
