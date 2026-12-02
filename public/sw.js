// Stores the app on the phone so it opens with no internet.
// Online, the app's own files come from the network first, so a new version shows
// up straight away. Offline (or on a very slow connection) the saved copy is used.
// The large library and model files rarely change, so those come from the cache first.
// Bump CACHE whenever FILES changes.
const CACHE = 'soil-passport-v8';
const NETWORK_TIMEOUT_MS = 4000;
const FILES = [
  './',
  'index.html',
  'style.css',
  'dossier.css',
  'js/app.js',
  'js/analysis.js',
  'js/analyzer.js',
  'js/classifier.js',
  'js/config.js',
  'js/hotkey.js',
  'js/decision.js',
  'js/embedder.js',
  'js/embedding.js',
  'js/model-weights.js',
  'js/photo.js',
  'js/readings.js',
  'js/record.js',
  'js/sounds.js',
  'js/store.js',
  'js/terminal.js',
  'vendor/tf.fesm.min.js',
  'model/model.json',
  'model/weights.bin',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function refreshFromNetwork(request) {
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

const fromCache = (request) => caches.match(request, { ignoreSearch: true });
const isLargeAsset = (url) => /\/(vendor|model)\//.test(new URL(url).pathname);

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function respond(event) {
  const { request } = event;
  if (isLargeAsset(request.url)) {
    const cached = await fromCache(request);
    if (cached) return cached;
    return refreshFromNetwork(request);
  }
  const network = refreshFromNetwork(request);
  event.waitUntil(network.catch(() => {})); // a slow answer still updates the cache
  try {
    return await withTimeout(network, NETWORK_TIMEOUT_MS);
  } catch (error) {
    const cached = (await fromCache(request))
      ?? (request.mode === 'navigate' ? await fromCache('index.html') : undefined);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const sameOrigin = new URL(request.url).origin === self.location.origin;
  if (request.method === 'GET' && sameOrigin) event.respondWith(respond(event));
});
