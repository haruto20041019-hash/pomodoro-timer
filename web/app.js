import {
  BGM_LINK_MODES,
  BGM_SOURCES,
  DEFAULT_YOUTUBE_VIDEO_ID,
  PomodoroTimerCore,
  TIMER_MODES,
  clampMinutes,
  extractYouTubeVideoId,
  shouldPlayBgm,
  shouldWrapCustomBgmLoop
} from './timer-core.js';
import {
  deleteCustomBgm,
  formatFileSize,
  loadCustomBgm,
  saveCustomBgmFile
} from './bgm-storage.js';
import { YouTubeBgmController } from './youtube-bgm.js';

const BUILTIN_BGM_SRC = './audio/waterfall-bgm.m4a';

const RING_RADIUS = 148;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const appShell = document.querySelector('.app-shell');
const settingsBtn = document.getElementById('settings-btn');
const bgmBtn = document.getElementById('bgm-btn');
const bgmIconOn = document.getElementById('bgm-icon-on');
const bgmIconOff = document.getElementById('bgm-icon-off');
const bellBtn = document.getElementById('bell-btn');
const bellIconOn = document.getElementById('bell-icon-on');
const bellIconOff = document.getElementById('bell-icon-off');
const bgmAudio = document.getElementById('bgm-audio');

const modePomodoroBtn = document.getElementById('mode-pomodoro-btn');
const modeBreakBtn = document.getElementById('mode-break-btn');

const ringProgressEl = document.getElementById('ring-progress');
const timeBoxBtn = document.getElementById('time-box-btn');
const timeDisplayEl = document.getElementById('time-display');

const resetBtn = document.getElementById('reset-btn');
const playPauseBtn = document.getElementById('play-pause-btn');
const playIconEl = document.getElementById('play-icon');
const pauseIconEl = document.getElementById('pause-icon');
const skipBtn = document.getElementById('skip-btn');

const ytDock = document.getElementById('yt-dock');
const ytDockStatus = document.getElementById('yt-dock-status');
const ytDockCloseBtn = document.getElementById('yt-dock-close-btn');

const toastBannerEl = document.getElementById('toast-banner');

// Settings sheet elements
const settingsOverlay = document.getElementById('settings-overlay');
const settingsDoneBtn = document.getElementById('settings-done-btn');
const pomoMinusBtn = document.getElementById('pomo-minus-btn');
const pomoPlusBtn = document.getElementById('pomo-plus-btn');
const pomoMinutesLabel = document.getElementById('pomo-minutes-label');
const breakMinusBtn = document.getElementById('break-minus-btn');
const breakPlusBtn = document.getElementById('break-plus-btn');
const breakMinutesLabel = document.getElementById('break-minutes-label');
const toggleAutoSwitch = document.getElementById('toggle-auto-switch');
const toggleAutoStart = document.getElementById('toggle-auto-start');
const toggleNotifications = document.getElementById('toggle-notifications');
const toggleWakeLock = document.getElementById('toggle-wake-lock');
const toggleBgm = document.getElementById('toggle-bgm');
const bgmSourceYoutubeBtn = document.getElementById('bgm-source-youtube');
const bgmSourceBuiltinBtn = document.getElementById('bgm-source-builtin');
const bgmSourceCustomBtn = document.getElementById('bgm-source-custom');
const bgmYoutubePanel = document.getElementById('bgm-youtube-panel');
const bgmYoutubeUrlInput = document.getElementById('bgm-youtube-url-input');
const bgmYoutubeApplyBtn = document.getElementById('bgm-youtube-apply-btn');
const bgmYoutubeStatus = document.getElementById('bgm-youtube-status');
const toggleBgmYtLimit30m = document.getElementById('toggle-bgm-yt-limit-30m');
const bgmBuiltinCredit = document.getElementById('bgm-builtin-credit');
const bgmCustomPanel = document.getElementById('bgm-custom-panel');
const bgmCustomFileStatus = document.getElementById('bgm-custom-file-status');
const bgmChooseFileBtn = document.getElementById('bgm-choose-file-btn');
const bgmClearFileBtn = document.getElementById('bgm-clear-file-btn');
const bgmFileInput = document.getElementById('bgm-file-input');
const toggleBgmLimit30m = document.getElementById('toggle-bgm-limit-30m');
const bgmModePomodoroBtn = document.getElementById('bgm-mode-pomodoro');
const bgmModeAlwaysBtn = document.getElementById('bgm-mode-always');
const bgmVolumeLabel = document.getElementById('bgm-volume-label');
const bgmVolumeRange = document.getElementById('bgm-volume-range');
const completedCountLabel = document.getElementById('completed-count-label');
const resetRecordDivider = document.getElementById('reset-record-divider');
const resetRecordBtn = document.getElementById('reset-record-btn');
const installTipSection = document.getElementById('install-tip-section');

// Duration picker sheet elements
const pickerOverlay = document.getElementById('picker-overlay');
const pickerPanel = pickerOverlay.querySelector('.sheet-panel');
const pickerCancelBtn = document.getElementById('picker-cancel-btn');
const pickerTitleEl = document.getElementById('picker-title');
const pickerMinusBtn = document.getElementById('picker-minus-btn');
const pickerPlusBtn = document.getElementById('picker-plus-btn');
const pickerValueLabel = document.getElementById('picker-value-label');
const pickerRangeInput = document.getElementById('picker-range');
const pickerPresetsContainer = document.getElementById('picker-presets');
const pickerConfirmBtn = document.getElementById('picker-confirm-btn');

let audioContext = null;
let wakeLockSentinel = null;
let tickIntervalId = null;
let toastTimeoutId = null;
let pickerMode = 'pomodoro';
let pickerMinutes = 25;
let bgmPausedFromLockScreen = false;
let isProgrammaticBgmPause = false;
let customBgmRecord = null;
let activeBgmSourceKey = 'builtin';
let ytStatusState = {
  isPlaying: false,
  needsManualTap: false,
  errorMessage: null
};

ringProgressEl.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
ringProgressEl.style.strokeDashoffset = '0';

function isStandaloneMode() {
  const mq = typeof window.matchMedia === 'function'
    ? window.matchMedia('(display-mode: standalone)').matches
    : false;
  return mq || window.navigator.standalone === true;
}

function showToast(message) {
  if (!message) {
    return;
  }
  toastBannerEl.textContent = message;
  toastBannerEl.classList.remove('hidden');
  if (toastTimeoutId !== null) {
    window.clearTimeout(toastTimeoutId);
  }
  toastTimeoutId = window.setTimeout(() => {
    toastBannerEl.classList.add('hidden');
    toastTimeoutId = null;
  }, 3000);
}

function unlockAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return;
  }
  if (!audioContext) {
    audioContext = new AudioCtx();
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {});
  }
}

function playCompletionChime() {
  try {
    unlockAudioContext();
    if (!audioContext) {
      return;
    }
    const now = audioContext.currentTime;
    const notes = [1046.5, 1318.51]; // C6 -> E6 gentle chime
    notes.forEach((freq, idx) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = now + idx * 0.14;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  } catch {
    // Ignore Web Audio failures
  }
}

async function requestBrowserNotificationPermissionIfNeeded() {
  if (!('Notification' in window) || !window.isSecureContext) {
    return;
  }
  if (Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // Ignore permission prompt errors
    }
  }
}

function sendBrowserNotification(modeId) {
  if (!('Notification' in window) || !window.isSecureContext) {
    return;
  }
  if (Notification.permission !== 'granted') {
    return;
  }
  const modeDef = TIMER_MODES[modeId] ?? TIMER_MODES.pomodoro;
  try {
    new Notification(modeDef.notificationTitle, {
      body: modeDef.notificationBody,
      icon: './icons/icon-192.png'
    });
  } catch {
    // Ignore Notification construction errors on unsupported platforms
  }
}

async function syncWakeLock(snapshot) {
  const shouldKeepAwake =
    snapshot.state === 'running' &&
    snapshot.settings.keepScreenAwake &&
    document.visibilityState === 'visible';

  if (shouldKeepAwake) {
    if (!wakeLockSentinel && 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function') {
      try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      } catch {
        wakeLockSentinel = null;
      }
    }
  } else if (wakeLockSentinel) {
    try {
      await wakeLockSentinel.release();
    } catch {
      // Ignore release errors
    } finally {
      wakeLockSentinel = null;
    }
  }
}

const core = new PomodoroTimerCore({
  onComplete: ({ finishedMode, fromBackground, soundEnabled }) => {
    if (!fromBackground && soundEnabled) {
      playCompletionChime();
    }
    if (soundEnabled) {
      sendBrowserNotification(finishedMode);
    }
  }
});

function updateMediaSessionMetadata(snapshot = core.getSnapshot()) {
  if (!('mediaSession' in navigator)) {
    return;
  }
  const useCustom =
    snapshot.settings.bgmSource === BGM_SOURCES.custom && Boolean(customBgmRecord?.objectUrl);
  const title = useCustom ? customBgmRecord.name : '滝のホワイトノイズ（実録）';

  try {
    const icon192 = new URL('./icons/icon-192.png', window.location.href).href;
    const icon512 = new URL('./icons/icon-512.png', window.location.href).href;
    if (typeof window.MediaMetadata === 'function') {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title,
        artist: 'ポモドーロ BGM',
        album: 'ポモドーロ',
        artwork: [
          { src: icon192, sizes: '192x192', type: 'image/png' },
          { src: icon512, sizes: '512x512', type: 'image/png' }
        ]
      });
    }
  } catch {
    // Ignore MediaMetadata failures
  }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) {
    return;
  }
  updateMediaSessionMetadata(core.getSnapshot());

  const safeSetHandler = (action, handler) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Ignore unsupported MediaSession actions
    }
  };

  safeSetHandler('play', () => {
    bgmPausedFromLockScreen = false;
    const snapshot = core.getSnapshot();
    if (shouldPlayBgm(snapshot)) {
      syncBgmPlayback(snapshot, { userGesture: true });
    }
  });

  safeSetHandler('pause', () => {
    bgmPausedFromLockScreen = true;
    pauseBgmProgrammatically();
    updateBgmUiState(core.getSnapshot());
  });

  safeSetHandler('stop', () => {
    bgmPausedFromLockScreen = true;
    pauseBgmProgrammatically();
    updateBgmUiState(core.getSnapshot());
  });
}

function applyActiveAudioSource(snapshot) {
  if (!bgmAudio) {
    return;
  }
  const useCustom =
    snapshot.settings.bgmSource === BGM_SOURCES.custom && Boolean(customBgmRecord?.objectUrl);
  const nextSrc = useCustom ? customBgmRecord.objectUrl : BUILTIN_BGM_SRC;
  const nextKey = useCustom ? customBgmRecord.objectUrl : 'builtin';

  if (activeBgmSourceKey !== nextKey) {
    activeBgmSourceKey = nextKey;
    pauseBgmProgrammatically();
    bgmAudio.src = nextSrc;
    bgmAudio.load();
    updateMediaSessionMetadata(snapshot);
  }
}

function enforceCustomBgmLoopLimit(snapshot) {
  if (!bgmAudio || !customBgmRecord?.objectUrl) {
    return;
  }
  if (
    shouldWrapCustomBgmLoop({
      bgmSource: snapshot.settings.bgmSource,
      bgmCustomLimit30m: snapshot.settings.bgmCustomLimit30m,
      currentTimeSeconds: bgmAudio.currentTime,
      durationSeconds: bgmAudio.duration
    })
  ) {
    try {
      bgmAudio.currentTime = 0;
    } catch {
      // Ignore seek errors before metadata loads
    }
  }
}

function pauseBgmProgrammatically() {
  if (!bgmAudio || bgmAudio.paused) {
    return;
  }
  isProgrammaticBgmPause = true;
  try {
    bgmAudio.pause();
  } finally {
    isProgrammaticBgmPause = false;
  }
}

function updateYtDockStatus(snapshot) {
  if (!ytDockStatus) {
    return;
  }
  if (ytStatusState.errorMessage) {
    ytDockStatus.textContent = ytStatusState.errorMessage;
    ytDockStatus.classList.add('is-error');
    return;
  }
  ytDockStatus.classList.remove('is-error');
  if (ytStatusState.needsManualTap) {
    ytDockStatus.textContent = '▶ 動画内をタップして再生';
    return;
  }
  if (snapshot.settings.bgmLinkMode === BGM_LINK_MODES.pomodoroOnly && snapshot.state !== 'running') {
    ytDockStatus.textContent = 'ポモドーロ開始で自動再生';
    return;
  }
  ytDockStatus.textContent = snapshot.settings.bgmYoutubeLimit30m ? '冒頭30分ループ' : '全編ループ';
}

const ytController = new YouTubeBgmController({
  mountElementId: 'yt-player-mount',
  onStatusChange: (status) => {
    ytStatusState = status;
    const snapshot = core.getSnapshot();
    updateYtDockStatus(snapshot);
    updateBgmUiState(snapshot);
  }
});

function updateBgmUiState(snapshot) {
  const bgmOn = snapshot.settings.bgmEnabled;
  const isYoutube = snapshot.settings.bgmSource === BGM_SOURCES.youtube;
  const isPlaying = isYoutube
    ? Boolean(bgmOn && ytController.isPlaying())
    : Boolean(bgmOn && bgmAudio && !bgmAudio.paused);

  bgmBtn.classList.toggle('is-muted', !bgmOn);
  bgmBtn.classList.toggle('is-playing', isPlaying);
  bgmBtn.setAttribute('aria-pressed', String(bgmOn));
  bgmIconOn.classList.toggle('hidden', !bgmOn);
  bgmIconOff.classList.toggle('hidden', bgmOn);

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = !isYoutube && isPlaying ? 'playing' : 'paused';
    } catch {
      // Ignore playbackState errors
    }
  }
}

function syncBgmPlayback(snapshot, { userGesture = false } = {}) {
  const isYoutube = snapshot.settings.bgmSource === BGM_SOURCES.youtube;

  if (isYoutube) {
    pauseBgmProgrammatically();
    const showDock = Boolean(snapshot.settings.bgmEnabled);
    ytDock.classList.toggle('hidden', !showDock);
    appShell.classList.toggle('has-yt-dock', showDock);

    if (showDock) {
      const videoId = extractYouTubeVideoId(snapshot.settings.bgmYoutubeUrl) || DEFAULT_YOUTUBE_VIDEO_ID;
      ytController.sync({
        videoId,
        shouldPlay: shouldPlayBgm(snapshot) && !bgmPausedFromLockScreen,
        volumePercent: Math.round(snapshot.settings.bgmVolume * 100),
        limit30m: snapshot.settings.bgmYoutubeLimit30m
      });
    } else {
      ytController.pause();
    }

    updateYtDockStatus(snapshot);
    updateBgmUiState(snapshot);
    return;
  }

  ytController.pause();
  ytDock.classList.add('hidden');
  appShell.classList.remove('has-yt-dock');

  if (!bgmAudio) {
    updateBgmUiState(snapshot);
    return;
  }

  applyActiveAudioSource(snapshot);
  enforceCustomBgmLoopLimit(snapshot);

  try {
    bgmAudio.volume = snapshot.settings.bgmVolume;
  } catch {
    // Ignore read-only volume platforms (iOS controls media volume at system level)
  }

  const wantPlay = shouldPlayBgm(snapshot) && !bgmPausedFromLockScreen;

  if (wantPlay) {
    if (bgmAudio.paused) {
      try {
        const playPromise = bgmAudio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              updateBgmUiState(core.getSnapshot());
            })
            .catch(() => {
              if (userGesture) {
                showToast('もう一度タップしてBGMを開始してください');
              }
              updateBgmUiState(core.getSnapshot());
            });
        }
      } catch {
        updateBgmUiState(core.getSnapshot());
      }
    }
  } else {
    pauseBgmProgrammatically();
  }

  updateBgmUiState(snapshot);
}

if (bgmAudio) {
  bgmAudio.addEventListener('play', () => {
    bgmPausedFromLockScreen = false;
    setupMediaSession();
    updateBgmUiState(core.getSnapshot());
  });

  bgmAudio.addEventListener('pause', () => {
    if (!isProgrammaticBgmPause && shouldPlayBgm(core.getSnapshot())) {
      bgmPausedFromLockScreen = true;
    }
    updateBgmUiState(core.getSnapshot());
  });

  bgmAudio.addEventListener('timeupdate', () => {
    enforceCustomBgmLoopLimit(core.getSnapshot());
  });
}

setupMediaSession();

function ensureTickLoop(state) {
  if (state === 'running') {
    if (tickIntervalId === null) {
      tickIntervalId = window.setInterval(() => {
        render(core.sync({ fromBackground: false }));
      }, 200);
    }
  } else if (tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

function render(snapshot, { userGesture = false } = {}) {
  appShell.dataset.mode = snapshot.mode;
  appShell.dataset.state = snapshot.state;

  // Bell button
  const notifOn = snapshot.settings.notificationsEnabled;
  bellBtn.classList.toggle('is-muted', !notifOn);
  bellBtn.setAttribute('aria-pressed', String(notifOn));
  bellIconOn.classList.toggle('hidden', !notifOn);
  bellIconOff.classList.toggle('hidden', notifOn);

  // Mode pills
  const isPomodoro = snapshot.mode === 'pomodoro';
  modePomodoroBtn.classList.toggle('is-active', isPomodoro);
  modePomodoroBtn.setAttribute('aria-selected', String(isPomodoro));
  modeBreakBtn.classList.toggle('is-active', !isPomodoro);
  modeBreakBtn.setAttribute('aria-selected', String(!isPomodoro));

  // Ring progress
  if (snapshot.progress <= 0) {
    ringProgressEl.style.opacity = '0';
    ringProgressEl.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;
  } else {
    ringProgressEl.style.opacity = '1';
    const offset = (1 - snapshot.progress) * RING_CIRCUMFERENCE;
    ringProgressEl.style.strokeDashoffset = `${offset}`;
  }

  // Time box
  timeDisplayEl.textContent = snapshot.formattedTime;
  const isIdle = snapshot.state === 'idle';
  timeBoxBtn.classList.toggle('is-locked', !isIdle);
  timeBoxBtn.setAttribute('aria-label', `残り時間 ${snapshot.formattedTime}`);

  // Bottom control buttons
  const isRunning = snapshot.state === 'running';
  playIconEl.classList.toggle('hidden', isRunning);
  pauseIconEl.classList.toggle('hidden', !isRunning);
  playPauseBtn.setAttribute('aria-label', isRunning ? '一時停止' : '開始');

  const showSecondary = !isIdle;
  resetBtn.classList.toggle('is-hidden', !showSecondary);
  skipBtn.classList.toggle('is-hidden', !showSecondary);
  resetBtn.setAttribute('aria-hidden', String(!showSecondary));
  skipBtn.setAttribute('aria-hidden', String(!showSecondary));
  resetBtn.tabIndex = showSecondary ? 0 : -1;
  skipBtn.tabIndex = showSecondary ? 0 : -1;

  // Settings sheet sync
  pomoMinutesLabel.textContent = `${snapshot.settings.pomodoroMinutes}分`;
  breakMinutesLabel.textContent = `${snapshot.settings.breakMinutes}分`;
  toggleAutoSwitch.checked = snapshot.settings.autoSwitchMode;
  toggleAutoStart.checked = snapshot.settings.autoStartNext;
  toggleNotifications.checked = snapshot.settings.notificationsEnabled;
  toggleWakeLock.checked = snapshot.settings.keepScreenAwake;

  // BGM settings sync
  toggleBgm.checked = snapshot.settings.bgmEnabled;
  const bgmSource = snapshot.settings.bgmSource;
  const isYoutubeSource = bgmSource === BGM_SOURCES.youtube;
  const isBuiltinSource = bgmSource === BGM_SOURCES.builtin;
  const isCustomSource = bgmSource === BGM_SOURCES.custom;

  bgmSourceYoutubeBtn.classList.toggle('is-active', isYoutubeSource);
  bgmSourceYoutubeBtn.setAttribute('aria-pressed', String(isYoutubeSource));
  bgmSourceBuiltinBtn.classList.toggle('is-active', isBuiltinSource);
  bgmSourceBuiltinBtn.setAttribute('aria-pressed', String(isBuiltinSource));
  bgmSourceCustomBtn.classList.toggle('is-active', isCustomSource);
  bgmSourceCustomBtn.setAttribute('aria-pressed', String(isCustomSource));

  bgmYoutubePanel.classList.toggle('hidden', !isYoutubeSource);
  bgmBuiltinCredit.classList.toggle('hidden', !isBuiltinSource);
  bgmCustomPanel.classList.toggle('hidden', !isCustomSource);

  if (document.activeElement !== bgmYoutubeUrlInput) {
    bgmYoutubeUrlInput.value = snapshot.settings.bgmYoutubeUrl;
  }
  const activeVideoId =
    extractYouTubeVideoId(snapshot.settings.bgmYoutubeUrl) || DEFAULT_YOUTUBE_VIDEO_ID;
  const ytLoopLabel = snapshot.settings.bgmYoutubeLimit30m ? '冒頭から30分ループ' : '全編ループ';
  bgmYoutubeStatus.textContent = `動画ID: ${activeVideoId}（${ytLoopLabel}）`;
  toggleBgmYtLimit30m.checked = snapshot.settings.bgmYoutubeLimit30m;

  if (customBgmRecord) {
    bgmCustomFileStatus.textContent = `${customBgmRecord.name}（${formatFileSize(customBgmRecord.size)}）`;
    bgmClearFileBtn.classList.remove('hidden');
  } else {
    bgmCustomFileStatus.textContent = 'ファイル未選択';
    bgmClearFileBtn.classList.add('hidden');
  }
  toggleBgmLimit30m.checked = snapshot.settings.bgmCustomLimit30m;

  const isPomodoroOnlyBgm = snapshot.settings.bgmLinkMode === BGM_LINK_MODES.pomodoroOnly;
  bgmModePomodoroBtn.classList.toggle('is-active', isPomodoroOnlyBgm);
  bgmModePomodoroBtn.setAttribute('aria-pressed', String(isPomodoroOnlyBgm));
  bgmModeAlwaysBtn.classList.toggle('is-active', !isPomodoroOnlyBgm);
  bgmModeAlwaysBtn.setAttribute('aria-pressed', String(!isPomodoroOnlyBgm));

  const volumePercent = Math.round(snapshot.settings.bgmVolume * 100);
  bgmVolumeLabel.textContent = `${volumePercent}%`;
  bgmVolumeRange.value = String(volumePercent);

  document.querySelectorAll('#pomo-presets .preset-chip').forEach((chip) => {
    chip.classList.toggle('is-selected', Number(chip.dataset.minutes) === snapshot.settings.pomodoroMinutes);
  });
  document.querySelectorAll('#break-presets .preset-chip').forEach((chip) => {
    chip.classList.toggle('is-selected', Number(chip.dataset.minutes) === snapshot.settings.breakMinutes);
  });

  completedCountLabel.textContent = `${snapshot.completedTodayCount}回`;
  const hasRecord = snapshot.completedTodayCount > 0;
  resetRecordDivider.classList.toggle('hidden', !hasRecord);
  resetRecordBtn.classList.toggle('hidden', !hasRecord);

  installTipSection.classList.toggle('hidden', isStandaloneMode());

  ensureTickLoop(snapshot.state);
  syncWakeLock(snapshot);
  syncBgmPlayback(snapshot, { userGesture });
}

// Sheet helpers
function openSheet(overlayEl) {
  overlayEl.classList.add('is-open');
  overlayEl.setAttribute('aria-hidden', 'false');
}

function closeSheet(overlayEl) {
  overlayEl.classList.remove('is-open');
  overlayEl.setAttribute('aria-hidden', 'true');
}

function renderPickerState() {
  const modeDef = TIMER_MODES[pickerMode] ?? TIMER_MODES.pomodoro;
  const presets = pickerMode === 'shortBreak' ? [5, 10, 15] : [15, 25, 30, 45, 50];

  pickerTitleEl.textContent = `${modeDef.label}の時間`;
  pickerPanel.classList.toggle('picker-panel-break', pickerMode === 'shortBreak');
  pickerValueLabel.textContent = String(pickerMinutes);
  pickerRangeInput.min = String(modeDef.minMinutes);
  pickerRangeInput.max = String(modeDef.maxMinutes);
  pickerRangeInput.value = String(pickerMinutes);

  pickerPresetsContainer.innerHTML = '';
  presets.forEach((minute) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-chip';
    if (pickerMode === 'shortBreak') {
      btn.dataset.presetMode = 'shortBreak';
    }
    if (minute === pickerMinutes) {
      btn.classList.add('is-selected');
    }
    btn.textContent = `${minute}分`;
    btn.addEventListener('click', () => {
      pickerMinutes = minute;
      renderPickerState();
    });
    pickerPresetsContainer.appendChild(btn);
  });
}

// Event listeners
settingsBtn.addEventListener('click', () => {
  openSheet(settingsOverlay);
});

settingsDoneBtn.addEventListener('click', () => {
  closeSheet(settingsOverlay);
});

bgmBtn.addEventListener('click', () => {
  bgmPausedFromLockScreen = false;
  const nextSnapshot = core.toggleBgm();
  if (nextSnapshot.settings.bgmEnabled) {
    if (shouldPlayBgm(nextSnapshot)) {
      let label = '滝の音';
      if (nextSnapshot.settings.bgmSource === BGM_SOURCES.youtube) {
        label = 'YouTube';
      } else if (nextSnapshot.settings.bgmSource === BGM_SOURCES.custom && customBgmRecord) {
        label = '手元の音声';
      }
      showToast(`BGMオン（${label}）`);
    } else {
      showToast('BGMオン（ポモドーロ開始時に再生）');
    }
  } else {
    showToast('BGMオフ');
  }
  render(nextSnapshot, { userGesture: true });
});

ytDockCloseBtn.addEventListener('click', () => {
  render(core.updateSettings({ bgmEnabled: false }));
});

bellBtn.addEventListener('click', () => {
  unlockAudioContext();
  const nextSnapshot = core.toggleNotifications();
  if (nextSnapshot.settings.notificationsEnabled) {
    requestBrowserNotificationPermissionIfNeeded();
    showToast('通知とサウンドをオンにしました');
  } else {
    showToast('通知とサウンドをオフにしました');
  }
  render(nextSnapshot);
});

modePomodoroBtn.addEventListener('click', () => {
  render(core.selectMode('pomodoro'));
});

modeBreakBtn.addEventListener('click', () => {
  render(core.selectMode('shortBreak'));
});

timeBoxBtn.addEventListener('click', () => {
  const snapshot = core.getSnapshot();
  if (snapshot.state !== 'idle') {
    return;
  }
  pickerMode = snapshot.mode;
  pickerMinutes =
    pickerMode === 'shortBreak'
      ? snapshot.settings.breakMinutes
      : snapshot.settings.pomodoroMinutes;
  renderPickerState();
  openSheet(pickerOverlay);
});

playPauseBtn.addEventListener('click', () => {
  unlockAudioContext();
  bgmPausedFromLockScreen = false;
  const current = core.getSnapshot();
  if (current.state !== 'running' && current.settings.notificationsEnabled) {
    requestBrowserNotificationPermissionIfNeeded();
  }
  render(core.toggleStartPause(), { userGesture: true });
});

resetBtn.addEventListener('click', () => {
  render(core.reset());
});

skipBtn.addEventListener('click', () => {
  render(core.skipToNextMode());
});

// Settings controls
pomoMinusBtn.addEventListener('click', () => {
  const { settings } = core.getSnapshot();
  render(core.updateDuration('pomodoro', settings.pomodoroMinutes - 1));
});

pomoPlusBtn.addEventListener('click', () => {
  const { settings } = core.getSnapshot();
  render(core.updateDuration('pomodoro', settings.pomodoroMinutes + 1));
});

breakMinusBtn.addEventListener('click', () => {
  const { settings } = core.getSnapshot();
  render(core.updateDuration('shortBreak', settings.breakMinutes - 1));
});

breakPlusBtn.addEventListener('click', () => {
  const { settings } = core.getSnapshot();
  render(core.updateDuration('shortBreak', settings.breakMinutes + 1));
});

document.querySelectorAll('#pomo-presets .preset-chip, #break-presets .preset-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const mode = chip.dataset.presetMode;
    const minutes = Number(chip.dataset.minutes);
    render(core.updateDuration(mode, minutes));
  });
});

toggleAutoSwitch.addEventListener('change', () => {
  render(core.updateSettings({ autoSwitchMode: toggleAutoSwitch.checked }));
});

toggleAutoStart.addEventListener('change', () => {
  render(core.updateSettings({ autoStartNext: toggleAutoStart.checked }));
});

toggleNotifications.addEventListener('change', () => {
  unlockAudioContext();
  const nextSnapshot = core.updateSettings({ notificationsEnabled: toggleNotifications.checked });
  if (nextSnapshot.settings.notificationsEnabled) {
    requestBrowserNotificationPermissionIfNeeded();
  }
  render(nextSnapshot);
});

toggleWakeLock.addEventListener('change', () => {
  render(core.updateSettings({ keepScreenAwake: toggleWakeLock.checked }));
});

toggleBgm.addEventListener('change', () => {
  bgmPausedFromLockScreen = false;
  render(core.updateSettings({ bgmEnabled: toggleBgm.checked }), { userGesture: true });
});

[bgmSourceYoutubeBtn, bgmSourceBuiltinBtn, bgmSourceCustomBtn].forEach((btn) => {
  btn.addEventListener('click', () => {
    bgmPausedFromLockScreen = false;
    const source = btn.dataset.bgmSource;
    render(core.updateSettings({ bgmSource: source }), { userGesture: true });
  });
});

function applyYouTubeUrl() {
  const raw = bgmYoutubeUrlInput.value.trim();
  const videoId = extractYouTubeVideoId(raw);
  if (!videoId) {
    showToast('有効なYouTubeのURLを入力してください');
    return;
  }
  bgmPausedFromLockScreen = false;
  const nextSnapshot = core.updateSettings({
    bgmYoutubeUrl: raw,
    bgmSource: BGM_SOURCES.youtube,
    bgmEnabled: true
  });
  showToast('YouTube BGMを設定しました');
  render(nextSnapshot, { userGesture: true });
}

bgmYoutubeApplyBtn.addEventListener('click', applyYouTubeUrl);

bgmYoutubeUrlInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    applyYouTubeUrl();
  }
});

toggleBgmYtLimit30m.addEventListener('change', () => {
  render(core.updateSettings({ bgmYoutubeLimit30m: toggleBgmYtLimit30m.checked }), { userGesture: true });
});

bgmChooseFileBtn.addEventListener('click', () => {
  bgmFileInput.value = '';
  bgmFileInput.click();
});

bgmFileInput.addEventListener('change', async () => {
  const file = bgmFileInput.files?.[0];
  if (!file) {
    return;
  }
  try {
    const saved = await saveCustomBgmFile(file);
    if (customBgmRecord?.objectUrl) {
      URL.revokeObjectURL(customBgmRecord.objectUrl);
    }
    const objectUrl = URL.createObjectURL(saved.blob);
    customBgmRecord = {
      name: saved.name,
      size: saved.size,
      objectUrl
    };
    bgmPausedFromLockScreen = false;
    const nextSnapshot = core.updateSettings({
      bgmSource: BGM_SOURCES.custom,
      bgmEnabled: true
    });
    showToast('音声ファイルを読み込みました');
    render(nextSnapshot, { userGesture: true });
  } catch {
    showToast('音声ファイルの読み込みに失敗しました');
  }
});

bgmClearFileBtn.addEventListener('click', async () => {
  await deleteCustomBgm();
  if (customBgmRecord?.objectUrl) {
    URL.revokeObjectURL(customBgmRecord.objectUrl);
  }
  customBgmRecord = null;
  const nextSnapshot = core.updateSettings({ bgmSource: BGM_SOURCES.builtin });
  showToast('カスタム音声を削除しました');
  render(nextSnapshot);
});

toggleBgmLimit30m.addEventListener('change', () => {
  const nextSnapshot = core.updateSettings({ bgmCustomLimit30m: toggleBgmLimit30m.checked });
  enforceCustomBgmLoopLimit(nextSnapshot);
  render(nextSnapshot);
});

[bgmModePomodoroBtn, bgmModeAlwaysBtn].forEach((btn) => {
  btn.addEventListener('click', () => {
    bgmPausedFromLockScreen = false;
    const mode = btn.dataset.bgmMode;
    render(core.updateSettings({ bgmLinkMode: mode }), { userGesture: true });
  });
});

bgmVolumeRange.addEventListener('input', () => {
  const volume = Number(bgmVolumeRange.value) / 100;
  render(core.updateSettings({ bgmVolume: volume }));
});

resetRecordBtn.addEventListener('click', () => {
  render(core.resetCompletedTodayCount());
});

// Duration picker controls
pickerCancelBtn.addEventListener('click', () => {
  closeSheet(pickerOverlay);
});

pickerMinusBtn.addEventListener('click', () => {
  pickerMinutes = clampMinutes(pickerMinutes - 1, pickerMode);
  renderPickerState();
});

pickerPlusBtn.addEventListener('click', () => {
  pickerMinutes = clampMinutes(pickerMinutes + 1, pickerMode);
  renderPickerState();
});

pickerRangeInput.addEventListener('input', () => {
  pickerMinutes = clampMinutes(pickerRangeInput.value, pickerMode);
  renderPickerState();
});

pickerConfirmBtn.addEventListener('click', () => {
  render(core.updateDuration(pickerMode, pickerMinutes));
  closeSheet(pickerOverlay);
});

document.querySelectorAll('[data-close-sheet]').forEach((backdrop) => {
  backdrop.addEventListener('click', () => {
    const target = backdrop.dataset.closeSheet;
    if (target === 'settings') {
      closeSheet(settingsOverlay);
    } else if (target === 'picker') {
      closeSheet(pickerOverlay);
    }
  });
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeSheet(settingsOverlay);
    closeSheet(pickerOverlay);
  }
});

// Lifecycle sync (returning from background / lock screen)
const syncFromBackground = () => {
  const snapshot = core.sync({ fromBackground: true });
  enforceCustomBgmLoopLimit(snapshot);
  render(snapshot);
};

async function initCustomBgm() {
  const loaded = await loadCustomBgm();
  if (!loaded) {
    return;
  }
  if (customBgmRecord?.objectUrl) {
    URL.revokeObjectURL(customBgmRecord.objectUrl);
  }
  const objectUrl = URL.createObjectURL(loaded.blob);
  customBgmRecord = {
    name: loaded.name,
    size: loaded.size,
    objectUrl
  };
  render(core.getSnapshot());
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    syncFromBackground();
  } else {
    syncWakeLock(core.getSnapshot());
  }
});

window.addEventListener('pageshow', syncFromBackground);
window.addEventListener('focus', syncFromBackground);

// Register offline Service Worker in secure contexts
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

// Initial render
render(core.sync({ fromBackground: true }));
initCustomBgm();
