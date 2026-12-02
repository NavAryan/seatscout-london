const version = 'seatscout-shell-v1'
const staticFiles = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable.png',
]
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(staticFiles)))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('seatscout-shell-') && key !== version)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (req.mode === 'navigate' && ['/', '/privacy', '/terms'].includes(url.pathname)) {
    event.respondWith(fetch(req).catch(() => caches.match('/offline.html')))
  } else if (staticFiles.includes(url.pathname)) {
    event.respondWith(caches.match(req).then((response) => response || fetch(req)))
  }
})
