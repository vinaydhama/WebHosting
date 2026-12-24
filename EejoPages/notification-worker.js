// Enables browser notification display while an Eejo page is running.
// Polling stays in the page; this worker does not provide background push.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));