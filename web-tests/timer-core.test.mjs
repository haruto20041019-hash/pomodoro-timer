import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BGM_LINK_MODES,
  BGM_SOURCES,
  CUSTOM_BGM_LOOP_LIMIT_SECONDS,
  DEFAULT_SETTINGS,
  DEFAULT_YOUTUBE_URL,
  DEFAULT_YOUTUBE_VIDEO_ID,
  PomodoroTimerCore,
  SETTINGS_SCHEMA_VERSION,
  clampMinutes,
  clampVolume,
  extractYouTubeVideoId,
  formatTime,
  shouldPlayBgm,
  shouldWrapBgmLoop,
  shouldWrapCustomBgmLoop
} from '../web/timer-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '../web');

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    }
  };
}

function createClock(initialMs = new Date(2026, 11, 14, 10, 0, 0).getTime()) {
  let now = initialMs;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    }
  };
}

test('default idle state matches 25:00 pomodoro', () => {
  const core = new PomodoroTimerCore({
    storage: createMemoryStorage(),
    nowProvider: createClock().now
  });
  const snap = core.getSnapshot();
  assert.equal(snap.mode, 'pomodoro');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '25:00');
  assert.equal(snap.progress, 1);
  assert.equal(snap.completedTodayCount, 0);
  assert.deepEqual(snap.settings, DEFAULT_SETTINGS);
});

test('mode switching updates duration and resets running timer', () => {
  const clock = createClock();
  const core = new PomodoroTimerCore({
    storage: createMemoryStorage(),
    nowProvider: clock.now
  });

  let snap = core.selectMode('shortBreak');
  assert.equal(snap.mode, 'shortBreak');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '05:00');
  assert.equal(snap.progress, 1);

  core.start();
  clock.advance(60_000);
  snap = core.sync();
  assert.equal(snap.state, 'running');
  assert.equal(snap.formattedTime, '04:00');

  snap = core.selectMode('pomodoro');
  assert.equal(snap.mode, 'pomodoro');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '25:00');
  assert.equal(snap.progress, 1);
});

test('start, tick, pause, resume, reset, and skip work accurately', () => {
  const clock = createClock();
  const core = new PomodoroTimerCore({
    storage: createMemoryStorage(),
    nowProvider: clock.now
  });

  core.start();
  clock.advance(300_000); // 5 min
  let snap = core.sync();
  assert.equal(snap.formattedTime, '20:00');
  assert.ok(Math.abs(snap.progress - 0.8) < 0.0001);

  snap = core.pause();
  assert.equal(snap.state, 'paused');
  assert.equal(snap.formattedTime, '20:00');

  // Advancing clock while paused does not alter remainingMs
  clock.advance(120_000);
  snap = core.sync();
  assert.equal(snap.remainingMs, 1_200_000);

  snap = core.start();
  assert.equal(snap.state, 'running');
  clock.advance(60_000);
  snap = core.sync();
  assert.equal(snap.formattedTime, '19:00');

  snap = core.reset();
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '25:00');
  assert.equal(snap.progress, 1);

  core.start();
  snap = core.skipToNextMode();
  assert.equal(snap.mode, 'shortBreak');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '05:00');
  assert.equal(snap.completedTodayCount, 0);
});

test('foreground completion increments count, fires callback, and supports autoStartNext', () => {
  const clock = createClock();
  const completions = [];
  const core = new PomodoroTimerCore({
    storage: createMemoryStorage(),
    nowProvider: clock.now,
    onComplete: (info) => completions.push(info)
  });

  core.start();
  clock.advance(1_500_000);
  let snap = core.sync({ fromBackground: false });

  assert.equal(snap.completedTodayCount, 1);
  assert.equal(snap.mode, 'shortBreak');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.formattedTime, '05:00');
  assert.deepEqual(completions, [
    {
      finishedMode: 'pomodoro',
      nextMode: 'shortBreak',
      fromBackground: false,
      soundEnabled: true
    }
  ]);

  core.updateSettings({ autoStartNext: true });
  core.selectMode('pomodoro');
  core.start();
  clock.advance(1_500_000);
  snap = core.sync({ fromBackground: false });

  assert.equal(snap.completedTodayCount, 2);
  assert.equal(snap.mode, 'shortBreak');
  assert.equal(snap.state, 'running');
  assert.equal(snap.formattedTime, '05:00');
});

test('background recovery and session reload restore running or completed state', () => {
  const storage = createMemoryStorage();
  const clock = createClock();
  const firstCompletions = [];

  const first = new PomodoroTimerCore({
    storage,
    nowProvider: clock.now,
    onComplete: (info) => firstCompletions.push(info)
  });
  first.start();

  // Simulate Safari/standalone app reload 10 minutes later
  clock.advance(600_000);
  const second = new PomodoroTimerCore({
    storage,
    nowProvider: clock.now
  });
  let snap = second.getSnapshot();
  assert.equal(snap.state, 'running');
  assert.equal(snap.formattedTime, '15:00');
  assert.equal(firstCompletions.length, 0);

  // Simulate app closed/backgrounded past endTimestamp and reopened
  clock.advance(1_000_000);
  const thirdCompletions = [];
  const third = new PomodoroTimerCore({
    storage,
    nowProvider: clock.now,
    onComplete: (info) => thirdCompletions.push(info)
  });
  snap = third.getSnapshot();
  assert.equal(snap.completedTodayCount, 1);
  assert.equal(snap.mode, 'shortBreak');
  assert.equal(snap.state, 'idle');
  assert.deepEqual(thirdCompletions, [
    {
      finishedMode: 'pomodoro',
      nextMode: 'shortBreak',
      fromBackground: true,
      soundEnabled: true
    }
  ]);
});

test('duration updates apply immediately when idle and preserve active running or paused time', () => {
  const clock = createClock();
  const core = new PomodoroTimerCore({
    storage: createMemoryStorage(),
    nowProvider: clock.now
  });

  let snap = core.updateDuration('pomodoro', 30);
  assert.equal(snap.formattedTime, '30:00');

  core.start();
  clock.advance(300_000);
  core.sync();

  snap = core.updateDuration('pomodoro', 45);
  assert.equal(snap.settings.pomodoroMinutes, 45);
  assert.equal(snap.formattedTime, '25:00');

  core.pause();
  snap = core.updateDuration('pomodoro', 20);
  assert.equal(snap.formattedTime, '25:00');

  snap = core.reset();
  assert.equal(snap.formattedTime, '20:00');

  assert.equal(clampMinutes(0, 'pomodoro'), 1);
  assert.equal(clampMinutes(120, 'pomodoro'), 90);
  assert.equal(clampMinutes(99, 'shortBreak'), 60);
});

test('settings persist and daily completion count rolls over on next day and resets cleanly', () => {
  const storage = createMemoryStorage();
  const clock = createClock(new Date(2026, 11, 14, 23, 50, 0).getTime());

  const first = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  first.updateSettings({ pomodoroMinutes: 40, breakMinutes: 10, notificationsEnabled: false });
  first.start();
  clock.advance(2_400_000); // next day 00:30
  first.sync();
  assert.equal(first.getSnapshot().completedTodayCount, 1);

  const second = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  assert.equal(second.getSnapshot().settings.pomodoroMinutes, 40);
  assert.equal(second.getSnapshot().settings.breakMinutes, 10);
  assert.equal(second.getSnapshot().settings.notificationsEnabled, false);
  assert.equal(second.getSnapshot().completedTodayCount, 1);

  second.resetCompletedTodayCount();
  assert.equal(second.getSnapshot().completedTodayCount, 0);

  // Next day rollover resets count to 0
  second.selectMode('pomodoro');
  second.start();
  clock.advance(2_400_000);
  second.sync();
  assert.equal(second.getSnapshot().completedTodayCount, 1);

  clock.advance(24 * 60 * 60 * 1000);
  assert.equal(second.sync().completedTodayCount, 0);
});

test('formatTime edge cases', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(100), '00:01');
  assert.equal(formatTime(59_200), '01:00');
  assert.equal(formatTime(1_500_000), '25:00');
  assert.equal(formatTime(5_400_000), '90:00');
});

test('PWA manifest, HTML meta tags, and Service Worker precache assets are valid and exist', () => {
  const manifestPath = path.join(webDir, 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.name, 'ポモドーロ');
  assert.equal(manifest.short_name, 'ポモドーロ');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('./'), `Expected relative icon src: ${icon.src}`);
    assert.ok(fs.existsSync(path.join(webDir, icon.src)), `Missing manifest icon: ${icon.src}`);
  }

  const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
  assert.match(html, /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="default"/);
  assert.match(html, /<meta\s+name="apple-mobile-web-app-title"\s+content="ポモドーロ"/);
  assert.match(html, /<link\s+rel="apple-touch-icon"[^>]*href="\.\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"/);

  for (const match of html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) {
    const rel = match[1];
    assert.ok(fs.existsSync(path.join(webDir, rel)), `Missing asset referenced in index.html: ${rel}`);
  }

  const swSource = fs.readFileSync(path.join(webDir, 'sw.js'), 'utf8');
  const assetsMatch = swSource.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(assetsMatch, 'ASSETS array not found in sw.js');
  const entries = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(entries.includes('./') && entries.includes('./index.html'));
  for (const entry of entries) {
    assert.ok(entry.startsWith('./'), `SW asset must be relative: ${entry}`);
    const fileRel = entry === './' ? './index.html' : entry;
    assert.ok(fs.existsSync(path.join(webDir, fileRel)), `Missing SW precache asset: ${entry}`);
  }
});

test('closed sheet overlay is hidden and backdrop stays transparent to prevent iOS status bar tinting', () => {
  const css = fs.readFileSync(path.join(webDir, 'styles.css'), 'utf8');
  assert.match(css, /color-scheme:\s*light;/);
  assert.match(css, /\.sheet-overlay\s*\{[^}]*visibility:\s*hidden;/s);
  assert.match(css, /\.sheet-overlay\.is-open\s*\{[^}]*visibility:\s*visible;/s);
  assert.match(css, /\.sheet-backdrop\s*\{[^}]*background-color:\s*transparent;/s);
  assert.match(css, /\.sheet-overlay\.is-open\s+\.sheet-backdrop\s*\{[^}]*background-color:\s*rgba\(38,\s*36,\s*59,\s*0\.26\);/s);
});

test('BGM settings defaults, toggleBgm, clampVolume, and persistence work correctly', () => {
  const storage = createMemoryStorage();
  const clock = createClock();

  const first = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  assert.equal(first.getSnapshot().settings.bgmEnabled, false);
  assert.equal(first.getSnapshot().settings.bgmLinkMode, BGM_LINK_MODES.pomodoroOnly);
  assert.equal(first.getSnapshot().settings.bgmVolume, 0.7);

  let snap = first.toggleBgm();
  assert.equal(snap.settings.bgmEnabled, true);

  snap = first.updateSettings({
    bgmLinkMode: BGM_LINK_MODES.always,
    bgmVolume: 0.45
  });
  assert.equal(snap.settings.bgmLinkMode, BGM_LINK_MODES.always);
  assert.equal(snap.settings.bgmVolume, 0.45);

  const second = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  assert.equal(second.getSnapshot().settings.bgmEnabled, true);
  assert.equal(second.getSnapshot().settings.bgmLinkMode, BGM_LINK_MODES.always);
  assert.equal(second.getSnapshot().settings.bgmVolume, 0.45);

  // Invalid bgmLinkMode normalizes to pomodoroOnly
  snap = second.updateSettings({ bgmLinkMode: 'invalid' });
  assert.equal(snap.settings.bgmLinkMode, BGM_LINK_MODES.pomodoroOnly);

  assert.equal(clampVolume(0), 0.1);
  assert.equal(clampVolume(1.5), 1.0);
  assert.equal(clampVolume('abc'), 0.7);
  assert.equal(clampVolume(0.556), 0.56);
});

test('shouldPlayBgm respects bgmEnabled and pomodoroOnly vs always modes', () => {
  const clock = createClock();
  const core = new PomodoroTimerCore({ storage: createMemoryStorage(), nowProvider: clock.now });

  // Disabled -> always false
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);
  core.start();
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);

  // pomodoroOnly -> true only while pomodoro is running
  core.updateSettings({ bgmEnabled: true, bgmLinkMode: BGM_LINK_MODES.pomodoroOnly });
  assert.equal(shouldPlayBgm(core.getSnapshot()), true);

  core.pause();
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);

  core.reset();
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);

  core.selectMode('shortBreak');
  core.start();
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);

  // always -> true regardless of mode or state
  core.updateSettings({ bgmLinkMode: BGM_LINK_MODES.always });
  assert.equal(shouldPlayBgm(core.getSnapshot()), true);

  core.pause();
  assert.equal(shouldPlayBgm(core.getSnapshot()), true);

  core.reset();
  assert.equal(shouldPlayBgm(core.getSnapshot()), true);

  core.selectMode('pomodoro');
  assert.equal(shouldPlayBgm(core.getSnapshot()), true);

  core.toggleBgm();
  assert.equal(shouldPlayBgm(core.getSnapshot()), false);
});

test('BGM audio asset, audio tag, and Service Worker 206 Range handler exist', () => {
  const audioPath = path.join(webDir, 'audio', 'waterfall-bgm.m4a');
  assert.ok(fs.existsSync(audioPath), 'Missing waterfall-bgm.m4a');
  const stat = fs.statSync(audioPath);
  assert.ok(stat.size > 100 * 1024, `Audio asset unexpectedly small: ${stat.size} bytes`);

  const storagePath = path.join(webDir, 'bgm-storage.js');
  assert.ok(fs.existsSync(storagePath), 'Missing bgm-storage.js');

  const ytPath = path.join(webDir, 'youtube-bgm.js');
  assert.ok(fs.existsSync(ytPath), 'Missing youtube-bgm.js');

  const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
  assert.match(html, /<audio[^>]*id="bgm-audio"[^>]*src="\.\/audio\/waterfall-bgm\.m4a"[^>]*loop[^>]*playsinline/);
  assert.match(html, /id="bgm-file-input"/);
  assert.match(html, /id="toggle-bgm-limit-30m"/);
  assert.match(html, /id="yt-dock"/);
  assert.match(html, /id="yt-player-mount"/);
  assert.match(html, /id="bgm-youtube-url-input"/);
  assert.match(html, /id="toggle-bgm-yt-limit-30m"/);

  const sw = fs.readFileSync(path.join(webDir, 'sw.js'), 'utf8');
  assert.match(sw, /const CACHE_NAME\s*=\s*'pomodoro-pwa-v5'/);
  assert.match(sw, /'\.\/bgm-storage\.js'/);
  assert.match(sw, /'\.\/youtube-bgm\.js'/);
  assert.match(sw, /status:\s*206/);
  assert.match(sw, /Content-Range/);
});

test('custom BGM settings persist and shouldWrapCustomBgmLoop enforces 30-min cap accurately', () => {
  const storage = createMemoryStorage();
  const clock = createClock();

  const first = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  assert.equal(first.getSnapshot().settings.bgmSource, BGM_SOURCES.youtube);
  assert.equal(first.getSnapshot().settings.bgmCustomLimit30m, true);
  assert.equal(CUSTOM_BGM_LOOP_LIMIT_SECONDS, 1800);

  first.updateSettings({ bgmSource: BGM_SOURCES.custom, bgmCustomLimit30m: false });
  const second = new PomodoroTimerCore({ storage, nowProvider: clock.now });
  assert.equal(second.getSnapshot().settings.bgmSource, BGM_SOURCES.custom);
  assert.equal(second.getSnapshot().settings.bgmCustomLimit30m, false);

  second.updateSettings({ bgmSource: 'unknown' });
  assert.equal(second.getSnapshot().settings.bgmSource, BGM_SOURCES.youtube);

  second.updateSettings({ bgmSource: BGM_SOURCES.builtin });
  assert.equal(second.getSnapshot().settings.bgmSource, BGM_SOURCES.builtin);

  // Builtin source never wraps at 30 minutes
  assert.equal(
    shouldWrapCustomBgmLoop({
      bgmSource: BGM_SOURCES.builtin,
      bgmCustomLimit30m: true,
      currentTimeSeconds: 1850,
      durationSeconds: 3600
    }),
    false
  );

  // Short (<30m) custom audio uses native loop instead of wrapping early
  assert.equal(
    shouldWrapCustomBgmLoop({
      bgmSource: BGM_SOURCES.custom,
      bgmCustomLimit30m: true,
      currentTimeSeconds: 1799.9,
      durationSeconds: 1500
    }),
    false
  );

  // Long (>30m) custom audio with limit ON wraps at >= 1800.0s, not 1799.9s
  assert.equal(
    shouldWrapCustomBgmLoop({
      bgmSource: BGM_SOURCES.custom,
      bgmCustomLimit30m: true,
      currentTimeSeconds: 1799.9,
      durationSeconds: 3600
    }),
    false
  );
  assert.equal(
    shouldWrapCustomBgmLoop({
      bgmSource: BGM_SOURCES.custom,
      bgmCustomLimit30m: true,
      currentTimeSeconds: 1800.0,
      durationSeconds: 3600
    }),
    true
  );

  // Long custom audio with limit OFF does not wrap early
  assert.equal(
    shouldWrapCustomBgmLoop({
      bgmSource: BGM_SOURCES.custom,
      bgmCustomLimit30m: false,
      currentTimeSeconds: 1850,
      durationSeconds: 3600
    }),
    false
  );
});

test('extractYouTubeVideoId parses standard, short, embed, shorts, live, and raw IDs', () => {
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=xxKRCooXBtI&t=4835s'),
    'xxKRCooXBtI'
  );
  assert.equal(extractYouTubeVideoId('https://youtu.be/xxKRCooXBtI?t=120'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('https://m.youtube.com/watch?v=xxKRCooXBtI'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/embed/xxKRCooXBtI'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/xxKRCooXBtI'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/xxKRCooXBtI'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('xxKRCooXBtI'), 'xxKRCooXBtI');
  assert.equal(extractYouTubeVideoId('youtube.com/watch?v=xxKRCooXBtI'), 'xxKRCooXBtI');

  assert.equal(extractYouTubeVideoId(''), null);
  assert.equal(extractYouTubeVideoId('not a url'), null);
  assert.equal(extractYouTubeVideoId('https://example.com/watch?v=xxKRCooXBtI'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=short'), null);
});

test('YouTube BGM defaults, v1->v2 migration, and 30-minute loop helper work cleanly', () => {
  assert.equal(DEFAULT_YOUTUBE_VIDEO_ID, 'xxKRCooXBtI');
  assert.equal(DEFAULT_YOUTUBE_URL, 'https://www.youtube.com/watch?v=xxKRCooXBtI');
  assert.equal(SETTINGS_SCHEMA_VERSION, 2);

  // v1 stored settings with builtin -> migrates to youtube
  const v1Storage = createMemoryStorage();
  v1Storage.setItem(
    'pomodoro.web.settings',
    JSON.stringify({ pomodoroMinutes: 25, bgmSource: 'builtin' })
  );
  const migrated = new PomodoroTimerCore({ storage: v1Storage, nowProvider: createClock().now });
  assert.equal(migrated.getSnapshot().settings.bgmSource, BGM_SOURCES.youtube);
  assert.equal(migrated.getSnapshot().settings.settingsVersion, 2);

  // Explicit switch back to builtin after v2 persists as builtin
  migrated.updateSettings({ bgmSource: BGM_SOURCES.builtin });
  const reloaded = new PomodoroTimerCore({ storage: v1Storage, nowProvider: createClock().now });
  assert.equal(reloaded.getSnapshot().settings.bgmSource, BGM_SOURCES.builtin);

  // v1 stored settings with custom -> preserves custom
  const v1CustomStorage = createMemoryStorage();
  v1CustomStorage.setItem(
    'pomodoro.web.settings',
    JSON.stringify({ pomodoroMinutes: 25, bgmSource: 'custom' })
  );
  const customMigrated = new PomodoroTimerCore({
    storage: v1CustomStorage,
    nowProvider: createClock().now
  });
  assert.equal(customMigrated.getSnapshot().settings.bgmSource, BGM_SOURCES.custom);

  // shouldWrapBgmLoop for YouTube 30m loop
  assert.equal(
    shouldWrapBgmLoop({ limit30m: true, currentTimeSeconds: 1799.5, durationSeconds: 28800 }),
    false
  );
  assert.equal(
    shouldWrapBgmLoop({ limit30m: true, currentTimeSeconds: 1800.0, durationSeconds: 28800 }),
    true
  );
  assert.equal(
    shouldWrapBgmLoop({ limit30m: true, currentTimeSeconds: 1805.0, durationSeconds: 0 }),
    true
  );
  assert.equal(
    shouldWrapBgmLoop({ limit30m: false, currentTimeSeconds: 1850.0, durationSeconds: 28800 }),
    false
  );
});
