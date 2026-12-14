import { shouldWrapBgmLoop } from './timer-core.js';

let apiLoadPromise = null;

export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment'));
  }

  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }

  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    let settled = false;

    const finishResolve = () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(window.YT);
    };

    const finishReject = (err) => {
      if (settled) {
        return;
      }
      settled = true;
      apiLoadPromise = null;
      reject(err);
    };

    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === 'function') {
        try {
          previousReady();
        } catch {
          // Ignore errors from any prior hook
        }
      }
      finishResolve();
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (existingScript) {
      if (window.YT && typeof window.YT.Player === 'function') {
        finishResolve();
      }
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => finishReject(new Error('YouTubeプレイヤーの読み込みに失敗しました'));
    document.head.appendChild(script);
  });

  return apiLoadPromise;
}

export class YouTubeBgmController {
  constructor({ mountElementId, onStatusChange = null } = {}) {
    this.mountElementId = mountElementId;
    this.onStatusChange = onStatusChange;

    this.player = null;
    this.playerReady = false;
    this.creatingPlayer = false;
    this.currentVideoId = null;
    this.lastKnownPlaying = false;
    this.needsManualTap = false;
    this.errorMessage = null;

    this.loopTimerId = null;
    this.manualTapTimerId = null;

    this.desired = {
      videoId: null,
      shouldPlay: false,
      volumePercent: 70,
      limit30m: true
    };
  }

  isPlaying() {
    return this.lastKnownPlaying;
  }

  sync({ videoId, shouldPlay, volumePercent, limit30m }) {
    const videoChanged = Boolean(videoId && videoId !== this.desired.videoId);
    this.desired = {
      videoId,
      shouldPlay: Boolean(shouldPlay),
      volumePercent: typeof volumePercent === 'number' ? volumePercent : 70,
      limit30m: Boolean(limit30m)
    };

    if (videoChanged) {
      this.errorMessage = null;
      this.needsManualTap = false;
    }

    if (!this.player && !this.creatingPlayer) {
      this._ensurePlayer();
      return;
    }

    if (this.player && this.playerReady) {
      this._applyDesiredState();
    }
  }

  pause() {
    this.desired = { ...this.desired, shouldPlay: false };
    this.needsManualTap = false;
    this._clearManualTapCheck();
    this._stopLoopCheck();

    if (this.player && this.playerReady) {
      try {
        this.player.pauseVideo();
      } catch {
        // Ignore pause errors
      }
    }
    this.lastKnownPlaying = false;
    this._notify();
  }

  _ensurePlayer() {
    if (this.creatingPlayer || this.player || !this.desired.videoId) {
      return;
    }
    this.creatingPlayer = true;
    const initialVideoId = this.desired.videoId;

    loadYouTubeIframeApi()
      .then((YT) => {
        this.creatingPlayer = false;
        const mountEl = document.getElementById(this.mountElementId);
        if (!mountEl) {
          return;
        }

        const playerVars = {
          autoplay: 0,
          controls: 1,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          fs: 0,
          start: 0,
          enablejsapi: 1
        };

        if (window.location?.origin && window.location.origin.startsWith('http')) {
          playerVars.origin = window.location.origin;
        }

        this.currentVideoId = initialVideoId;
        this.player = new YT.Player(this.mountElementId, {
          width: '100%',
          height: '100%',
          videoId: initialVideoId,
          playerVars,
          events: {
            onReady: () => {
              this.playerReady = true;
              this._applyDesiredState();
            },
            onStateChange: (event) => {
              this._handlePlayerStateChange(YT, event.data);
            },
            onError: (event) => {
              this._handlePlayerError(event.data);
            }
          }
        });
      })
      .catch(() => {
        this.creatingPlayer = false;
        this.lastKnownPlaying = false;
        this.errorMessage = 'オフライン中はYouTubeを読み込めません';
        this._notify();
      });
  }

  _applyDesiredState() {
    if (!this.player || !this.playerReady) {
      return;
    }

    try {
      this.player.setVolume(this.desired.volumePercent);
    } catch {
      // Ignore volume errors
    }

    if (this.desired.videoId && this.desired.videoId !== this.currentVideoId) {
      this.currentVideoId = this.desired.videoId;
      try {
        if (this.desired.shouldPlay) {
          this.player.loadVideoById({ videoId: this.currentVideoId, startSeconds: 0 });
        } else {
          this.player.cueVideoById({ videoId: this.currentVideoId, startSeconds: 0 });
        }
      } catch {
        // Ignore load errors
      }
    } else if (this.desired.shouldPlay) {
      try {
        const currentTimeSeconds = this.player.getCurrentTime?.() ?? 0;
        const durationSeconds = this.player.getDuration?.() ?? 0;
        if (
          shouldWrapBgmLoop({
            limit30m: this.desired.limit30m,
            currentTimeSeconds,
            durationSeconds
          })
        ) {
          this.player.seekTo(0, true);
        }
        this.player.playVideo();
      } catch {
        // Ignore play errors
      }
    } else {
      try {
        this.player.pauseVideo();
      } catch {
        // Ignore pause errors
      }
    }

    if (this.desired.shouldPlay) {
      this._scheduleManualTapCheck();
    } else {
      this.needsManualTap = false;
      this._clearManualTapCheck();
      this._stopLoopCheck();
    }
    this._notify();
  }

  _handlePlayerStateChange(YT, state) {
    const P = YT.PlayerState;
    if (state === P.PLAYING) {
      this.lastKnownPlaying = true;
      this.needsManualTap = false;
      this.errorMessage = null;
      this._clearManualTapCheck();
      this._startLoopCheck();
      this._notify();
      return;
    }

    if (state === P.BUFFERING) {
      this._clearManualTapCheck();
      return;
    }

    if (state === P.ENDED) {
      if (this.desired.shouldPlay) {
        try {
          this.player.seekTo(0, true);
          this.player.playVideo();
          return;
        } catch {
          // Fall through if seek fails
        }
      }
      this.lastKnownPlaying = false;
      this._stopLoopCheck();
      this._notify();
      return;
    }

    if (state === P.PAUSED || state === P.UNSTARTED || state === P.CUED) {
      this.lastKnownPlaying = false;
      this._stopLoopCheck();
      this._notify();
    }
  }

  _handlePlayerError(code) {
    this.lastKnownPlaying = false;
    this.needsManualTap = false;
    this._stopLoopCheck();
    this._clearManualTapCheck();

    if (code === 101 || code === 150) {
      this.errorMessage = 'この動画は埋め込み再生に対応していません';
    } else if (code === 2 || code === 100) {
      this.errorMessage = '動画IDを読み込めませんでした';
    } else if (code === 5) {
      this.errorMessage = 'この環境ではYouTube再生に対応していません';
    } else {
      this.errorMessage = 'YouTubeの読み込みに失敗しました';
    }
    this._notify();
  }

  _startLoopCheck() {
    if (this.loopTimerId !== null) {
      return;
    }
    this.loopTimerId = window.setInterval(() => {
      if (!this.player || !this.playerReady || !this.desired.shouldPlay) {
        return;
      }
      try {
        const currentTimeSeconds = this.player.getCurrentTime();
        const durationSeconds = this.player.getDuration();
        if (
          shouldWrapBgmLoop({
            limit30m: this.desired.limit30m,
            currentTimeSeconds,
            durationSeconds
          })
        ) {
          this.player.seekTo(0, true);
          this.player.playVideo();
        }
      } catch {
        // Ignore transient time checks
      }
    }, 500);
  }

  _stopLoopCheck() {
    if (this.loopTimerId !== null) {
      window.clearInterval(this.loopTimerId);
      this.loopTimerId = null;
    }
  }

  _scheduleManualTapCheck() {
    this._clearManualTapCheck();
    this.manualTapTimerId = window.setTimeout(() => {
      this.manualTapTimerId = null;
      if (!this.desired.shouldPlay || this.errorMessage || !this.player || !this.playerReady) {
        return;
      }
      try {
        const state = this.player.getPlayerState();
        // 1 = PLAYING, 3 = BUFFERING
        if (state !== 1 && state !== 3) {
          this.needsManualTap = true;
          this._notify();
        }
      } catch {
        // Ignore state query errors
      }
    }, 1400);
  }

  _clearManualTapCheck() {
    if (this.manualTapTimerId !== null) {
      window.clearTimeout(this.manualTapTimerId);
      this.manualTapTimerId = null;
    }
  }

  _notify() {
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange({
        isPlaying: this.lastKnownPlaying,
        needsManualTap: this.needsManualTap,
        errorMessage: this.errorMessage
      });
    }
  }
}
