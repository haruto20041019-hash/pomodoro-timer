const CACHE_NAME = 'pomodoro-pwa-v5';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './timer-core.js',
  './bgm-storage.js',
  './youtube-bgm.js',
  './app.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/favicon-32.png'
];

const AUDIO_ASSET = './audio/waterfall-bgm.m4a';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(ASSETS);
        await cache.add(AUDIO_ASSET).catch(() => {});
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

async function handleAudioRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(AUDIO_ASSET);

  if (cached) {
    const buffer = await cached.arrayBuffer();
    const totalLength = buffer.byteLength;
    const rangeHeader = request.headers.get('range');

    if (!rangeHeader) {
      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mp4',
          'Content-Length': String(totalLength),
          'Accept-Ranges': 'bytes'
        }
      });
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match || (match[1] === '' && match[2] === '')) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${totalLength}` }
      });
    }

    let start;
    let end;
    if (match[1] === '') {
      const suffixLength = Number.parseInt(match[2], 10);
      start = Math.max(0, totalLength - suffixLength);
      end = totalLength - 1;
    } else {
      start = Number.parseInt(match[1], 10);
      end =
        match[2] !== ''
          ? Math.min(Number.parseInt(match[2], 10), totalLength - 1)
          : totalLength - 1;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalLength || start > end) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${totalLength}` }
      });
    }

    const sliced = buffer.slice(start, end + 1);
    return new Response(sliced, {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': 'audio/mp4',
        'Content-Range': `bytes ${start}-${end}/${totalLength}`,
        'Content-Length': String(sliced.byteLength),
        'Accept-Ranges': 'bytes'
      }
    });
  }

  // Fallback to network when not cached yet; populate cache asynchronously
  cache.add(AUDIO_ASSET).catch(() => {});
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.includes('/audio/')) {
    event.respondWith(handleAudioRequest(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (url.pathname.includes('/icons/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  // Network-first for HTML/CSS/JS/manifest so PWA updates take effect immediately online
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
