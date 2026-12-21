// Minimal service worker so the game can be installed as an app.
// Always goes to the network (the game needs a live connection anyway).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
