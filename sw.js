/* Economy012 offline service worker. Change VERSION for new shell releases. */
'use strict';
const VERSION = '2026-12-23.2';
const PREFIX = 'economy012-pwa-';
const CACHE = PREFIX + VERSION;
const scope = new URL(self.registration.scope);
const url = path => new URL(path, scope).href;
const APP = url('./');
const SHELL = [APP, url('./manifest.webmanifest'), url('./icon-192.png'), url('./icon-512.png'), url('./icon-maskable-512.png'), url('./apple-touch-icon.png')];
const FILES = new Set(SHELL.slice(1));
const freshRequest = path => new Request(path, {cache: 'reload', credentials: 'same-origin'});
async function missingFiles(cache) {
  const entries = await Promise.all(SHELL.map(path => cache.match(path)));
  return SHELL.filter((_, index) => !entries[index]);
}
async function cacheStatus(repair = false) {
  const cache = await caches.open(CACHE);
  let missing = await missingFiles(cache);
  if (repair && missing.length) { await cache.addAll(missing.map(freshRequest)); missing = await missingFiles(cache); }
  return {ready: missing.length === 0, version: VERSION};
}
self.addEventListener('install', event => {
  event.waitUntil((async () => { const cache = await caches.open(CACHE); await cache.addAll(SHELL.map(freshRequest)); })());
  // An update waits until the user approves it, or all old app windows close.
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (type === 'ACTIVATE_UPDATE') { event.waitUntil(self.skipWaiting()); return; }
  if (type !== 'CACHE_STATUS' && type !== 'CACHE_REPAIR') return;
  const port = event.ports && event.ports[0];
  if (!port) return;
  event.waitUntil(cacheStatus(type === 'CACHE_REPAIR').then(result => port.postMessage(result)).catch(() => port.postMessage({ready:false, version:VERSION})));
});
async function fallback() {
  const cache = await caches.open(CACHE);
  return (await cache.match(APP)) || new Response('<!doctype html><html lang="ckb" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ئابووری ١٢</title><body style="background:#2C2630;color:#F5EEF2;font:18px Tahoma,Arial,sans-serif;padding:2rem;line-height:2"><h1>ئابووری ١٢</h1><p>ناوەڕۆکی ئۆفلاین بەردەست نییە. پەیوەندی بە ئینتەرنێت بکە و پەڕەکە لە نوێوە بکەرەوە.</p><a style="color:#BDC7AA" href="./">دووبارە هەوڵ بدە</a></body></html>', {status:503, headers:{'Content-Type':'text/html; charset=utf-8'}});
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const target = new URL(request.url);
  if (target.origin !== scope.origin || target.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate' && (target.pathname === scope.pathname || target.pathname === new URL('index.html',scope).pathname)) {
    // Network first: a new index.html deployed alone still becomes available online.
    const network = fetch(request, {cache:'no-cache'}).then(response => {
      let stored = Promise.resolve();
      const finalURL = new URL(response.url || request.url);
      if (response.ok && finalURL.origin === scope.origin && (finalURL.pathname === scope.pathname || finalURL.pathname === new URL('index.html',scope).pathname) && /text\/html/i.test(response.headers.get('Content-Type') || '')) {
        const copy = response.clone();
        stored = caches.open(CACHE).then(cache => cache.put(APP,copy)).catch(() => {});
      }
      return {response, stored};
    });
    event.waitUntil(network.then(result => result.stored).catch(() => {}));
    event.respondWith(network.then(result => result.response.status >= 500 ? fallback() : result.response).catch(fallback));
    return;
  }
  if (FILES.has(target.href)) {
    // The small install assets are versioned together with this worker.
    event.respondWith((async () => { const cache = await caches.open(CACHE); return (await cache.match(request)) || fetch(request); })());
  }
});
