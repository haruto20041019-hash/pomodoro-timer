export const TIMER_MODES = Object.freeze({
  pomodoro: Object.freeze({
    id: 'pomodoro',
    label: 'ポモドーロ',
    next: 'shortBreak',
    minMinutes: 1,
    maxMinutes: 90,
    notificationTitle: 'ポモドーロが完了しました',
    notificationBody: 'お疲れさまでした。休憩しましょう。'
  }),
  shortBreak: Object.freeze({
    id: 'shortBreak',
    label: '休憩',
    next: 'pomodoro',
    minMinutes: 1,
    maxMinutes: 60,
    notificationTitle: '休憩が終了しました',
    notificationBody: '次のポモドーロを始める準備ができました。'
  })
});

export const BGM_LINK_MODES = Object.freeze({
  pomodoroOnly: 'pomodoroOnly',
  always: 'always'
});

export const BGM_SOURCES = Object.freeze({
  builtin: 'builtin',
  custom: 'custom'
});

export const CUSTOM_BGM_LOOP_LIMIT_SECONDS = 1800;

export const DEFAULT_SETTINGS = Object.freeze({
  pomodoroMinutes: 25,
  breakMinutes: 5,
  notificationsEnabled: true,
  autoSwitchMode: true,
  autoStartNext: false,
  keepScreenAwake: false,
  bgmEnabled: false,
  bgmLinkMode: BGM_LINK_MODES.pomodoroOnly,
  bgmVolume: 0.7,
  bgmSource: BGM_SOURCES.builtin,
  bgmCustomLimit30m: true
});

const SETTINGS_KEY = 'pomodoro.web.settings';
const SESSION_KEY = 'pomodoro.web.session';
const COMPLETED_KEY_PREFIX = 'pomodoro.web.completed.';

export function clampMinutes(value, mode = 'pomodoro') {
  const def = TIMER_MODES[mode] ?? TIMER_MODES.pomodoro;
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return mode === 'shortBreak' ? DEFAULT_SETTINGS.breakMinutes : DEFAULT_SETTINGS.pomodoroMinutes;
  }
  const rounded = Math.round(num);
  return Math.min(Math.max(rounded, def.minMinutes), def.maxMinutes);
}

export function clampVolume(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.bgmVolume;
  }
  const clamped = Math.min(Math.max(num, 0.1), 1.0);
  return Math.round(clamped * 100) / 100;
}

export function shouldPlayBgm(snapshot) {
  if (!snapshot || !snapshot.settings || !snapshot.settings.bgmEnabled) {
    return false;
  }
  if (snapshot.settings.bgmLinkMode === BGM_LINK_MODES.always) {
    return true;
  }
  return snapshot.mode === 'pomodoro' && snapshot.state === 'running';
}

export function shouldWrapCustomBgmLoop({
  bgmSource,
  bgmCustomLimit30m,
  currentTimeSeconds,
  durationSeconds
}) {
  if (bgmSource !== BGM_SOURCES.custom || bgmCustomLimit30m !== true) {
    return false;
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= CUSTOM_BGM_LOOP_LIMIT_SECONDS) {
    return false;
  }
  return Number.isFinite(currentTimeSeconds) && currentTimeSeconds >= CUSTOM_BGM_LOOP_LIMIT_SECONDS;
}

export function formatTime(ms) {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const wholeSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(wholeSeconds / 60);
  const seconds = wholeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function getDayKey(timestampMs) {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access errors (e.g., restricted environments)
  }
  return null;
}

function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    pomodoroMinutes: clampMinutes(source.pomodoroMinutes ?? DEFAULT_SETTINGS.pomodoroMinutes, 'pomodoro'),
    breakMinutes: clampMinutes(source.breakMinutes ?? DEFAULT_SETTINGS.breakMinutes, 'shortBreak'),
    notificationsEnabled:
      typeof source.notificationsEnabled === 'boolean'
        ? source.notificationsEnabled
        : DEFAULT_SETTINGS.notificationsEnabled,
    autoSwitchMode:
      typeof source.autoSwitchMode === 'boolean'
        ? source.autoSwitchMode
        : DEFAULT_SETTINGS.autoSwitchMode,
    autoStartNext:
      typeof source.autoStartNext === 'boolean'
        ? source.autoStartNext
        : DEFAULT_SETTINGS.autoStartNext,
    keepScreenAwake:
      typeof source.keepScreenAwake === 'boolean'
        ? source.keepScreenAwake
        : DEFAULT_SETTINGS.keepScreenAwake,
    bgmEnabled:
      typeof source.bgmEnabled === 'boolean'
        ? source.bgmEnabled
        : DEFAULT_SETTINGS.bgmEnabled,
    bgmLinkMode:
      source.bgmLinkMode === BGM_LINK_MODES.always
        ? BGM_LINK_MODES.always
        : BGM_LINK_MODES.pomodoroOnly,
    bgmVolume: clampVolume(source.bgmVolume ?? DEFAULT_SETTINGS.bgmVolume),
    bgmSource:
      source.bgmSource === BGM_SOURCES.custom
        ? BGM_SOURCES.custom
        : BGM_SOURCES.builtin,
    bgmCustomLimit30m:
      typeof source.bgmCustomLimit30m === 'boolean'
        ? source.bgmCustomLimit30m
        : DEFAULT_SETTINGS.bgmCustomLimit30m
  };
}

export class PomodoroTimerCore {
  constructor({
    storage = getDefaultStorage(),
    nowProvider = () => Date.now(),
    onComplete = null
  } = {}) {
    this.storage = storage;
    this.nowProvider = nowProvider;
    this.onComplete = onComplete;

    this.settings = this._loadSettings();
    this.mode = 'pomodoro';
    this.state = 'idle';
    this.remainingMs = this.durationMs(this.mode);
    this.endTimestamp = null;

    this.currentDayKey = getDayKey(this.nowProvider());
    this.completedTodayCount = this._loadCompletedCount(this.currentDayKey);

    this._restoreSession();
  }

  durationMs(mode = this.mode) {
    const minutes =
      mode === 'shortBreak' ? this.settings.breakMinutes : this.settings.pomodoroMinutes;
    return minutes * 60 * 1000;
  }

  getSnapshot() {
    const totalMs = Math.max(1000, this.durationMs(this.mode));
    const progress = Math.min(Math.max(this.remainingMs / totalMs, 0), 1);
    return {
      mode: this.mode,
      state: this.state,
      remainingMs: this.remainingMs,
      totalMs,
      progress,
      formattedTime: formatTime(this.remainingMs),
      settings: { ...this.settings },
      completedTodayCount: this.completedTodayCount
    };
  }

  toggleStartPause() {
    if (this.state === 'running') {
      return this.pause();
    }
    return this.start();
  }

  start() {
    if (this.state === 'running') {
      return this.getSnapshot();
    }

    const now = this.nowProvider();
    this._refreshDayKeyIfNeeded(now);

    if (this.remainingMs <= 0) {
      this.remainingMs = this.durationMs(this.mode);
    }

    this.endTimestamp = now + this.remainingMs;
    this.state = 'running';
    this._saveSession();
    return this.getSnapshot();
  }

  pause() {
    if (this.state !== 'running') {
      return this.getSnapshot();
    }

    const now = this.nowProvider();
    if (typeof this.endTimestamp === 'number') {
      const remaining = this.endTimestamp - now;
      if (remaining <= 0) {
        return this._completeCurrentSession({ fromBackground: false, completedAt: now });
      }
      this.remainingMs = remaining;
    }

    this.endTimestamp = null;
    this.state = 'paused';
    this._saveSession();
    return this.getSnapshot();
  }

  reset() {
    this.endTimestamp = null;
    this.state = 'idle';
    this.remainingMs = this.durationMs(this.mode);
    this._saveSession();
    return this.getSnapshot();
  }

  selectMode(nextMode) {
    if (!TIMER_MODES[nextMode]) {
      return this.getSnapshot();
    }
    if (nextMode === this.mode && this.state === 'idle') {
      return this.getSnapshot();
    }

    this.endTimestamp = null;
    this.mode = nextMode;
    this.state = 'idle';
    this.remainingMs = this.durationMs(nextMode);
    this._saveSession();
    return this.getSnapshot();
  }

  skipToNextMode() {
    const nextMode = TIMER_MODES[this.mode].next;
    this.endTimestamp = null;
    this.mode = nextMode;
    this.state = 'idle';
    this.remainingMs = this.durationMs(nextMode);
    this._saveSession();
    return this.getSnapshot();
  }

  toggleNotifications() {
    return this.updateSettings({ notificationsEnabled: !this.settings.notificationsEnabled });
  }

  toggleBgm() {
    return this.updateSettings({ bgmEnabled: !this.settings.bgmEnabled });
  }

  updateDuration(mode, minutes) {
    const clamped = clampMinutes(minutes, mode);
    if (mode === 'shortBreak') {
      return this.updateSettings({ breakMinutes: clamped });
    }
    return this.updateSettings({ pomodoroMinutes: clamped });
  }

  updateSettings(partial) {
    if (!partial || typeof partial !== 'object') {
      return this.getSnapshot();
    }

    this.settings = normalizeSettings({ ...this.settings, ...partial });
    this._saveSettings();

    if (this.state === 'idle') {
      this.remainingMs = this.durationMs(this.mode);
      this._saveSession();
    }

    return this.getSnapshot();
  }

  resetCompletedTodayCount() {
    this._refreshDayKeyIfNeeded(this.nowProvider());
    this.completedTodayCount = 0;
    this._saveCompletedCount(0, this.currentDayKey);
    return this.getSnapshot();
  }

  sync({ fromBackground = false } = {}) {
    const now = this.nowProvider();
    this._refreshDayKeyIfNeeded(now);

    if (this.state !== 'running' || typeof this.endTimestamp !== 'number') {
      return this.getSnapshot();
    }

    const remaining = this.endTimestamp - now;
    if (remaining <= 0) {
      return this._completeCurrentSession({ fromBackground, completedAt: now });
    }

    this.remainingMs = remaining;
    return this.getSnapshot();
  }

  _completeCurrentSession({ fromBackground, completedAt }) {
    this._refreshDayKeyIfNeeded(completedAt);

    const finishedMode = this.mode;
    if (finishedMode === 'pomodoro') {
      this.completedTodayCount += 1;
      this._saveCompletedCount(this.completedTodayCount, this.currentDayKey);
    }

    if (this.settings.autoSwitchMode) {
      this.mode = TIMER_MODES[finishedMode].next;
    }

    this.remainingMs = this.durationMs(this.mode);
    this.endTimestamp = null;
    this.state = 'idle';

    if (this.settings.autoStartNext) {
      this.endTimestamp = completedAt + this.remainingMs;
      this.state = 'running';
    }

    this._saveSession();

    if (typeof this.onComplete === 'function') {
      this.onComplete({
        finishedMode,
        nextMode: this.mode,
        fromBackground,
        soundEnabled: this.settings.notificationsEnabled
      });
    }

    return this.getSnapshot();
  }

  _refreshDayKeyIfNeeded(now) {
    const nextKey = getDayKey(now);
    if (nextKey !== this.currentDayKey) {
      this.currentDayKey = nextKey;
      this.completedTodayCount = this._loadCompletedCount(nextKey);
    }
  }

  _loadSettings() {
    const raw = this._readJSON(SETTINGS_KEY);
    return normalizeSettings(raw);
  }

  _saveSettings() {
    this._writeJSON(SETTINGS_KEY, this.settings);
  }

  _loadCompletedCount(dayKey) {
    const raw = this._readRaw(`${COMPLETED_KEY_PREFIX}${dayKey}`);
    const parsed = Number.parseInt(raw ?? '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  _saveCompletedCount(count, dayKey) {
    this._writeRaw(`${COMPLETED_KEY_PREFIX}${dayKey}`, String(Math.max(0, count)));
  }

  _restoreSession() {
    const saved = this._readJSON(SESSION_KEY);
    if (!saved || typeof saved !== 'object') {
      return;
    }

    const mode = TIMER_MODES[saved.mode] ? saved.mode : 'pomodoro';
    const state =
      saved.state === 'running' || saved.state === 'paused' || saved.state === 'idle'
        ? saved.state
        : 'idle';

    this.mode = mode;

    if (state === 'running' && typeof saved.endTimestamp === 'number' && Number.isFinite(saved.endTimestamp)) {
      this.state = 'running';
      this.endTimestamp = saved.endTimestamp;
      this.sync({ fromBackground: true });
      return;
    }

    if (state === 'paused' && typeof saved.remainingMs === 'number' && Number.isFinite(saved.remainingMs)) {
      this.state = 'paused';
      this.remainingMs = Math.max(1000, Math.min(saved.remainingMs, this.durationMs(mode)));
      this.endTimestamp = null;
      return;
    }

    this.state = 'idle';
    this.remainingMs = this.durationMs(mode);
    this.endTimestamp = null;
  }

  _saveSession() {
    this._writeJSON(SESSION_KEY, {
      mode: this.mode,
      state: this.state,
      remainingMs: this.remainingMs,
      endTimestamp: this.endTimestamp
    });
  }

  _readRaw(key) {
    if (!this.storage) {
      return null;
    }
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  _writeRaw(key, value) {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(key, value);
    } catch {
      // Ignore storage quota or private mode errors
    }
  }

  _readJSON(key) {
    const raw = this._readRaw(key);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  _writeJSON(key, value) {
    try {
      this._writeRaw(key, JSON.stringify(value));
    } catch {
      // Ignore serialization errors
    }
  }
}
