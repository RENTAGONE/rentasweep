/* RentaSweep service worker.
 * Caches the app shell, serves /offline.html when a page cannot be fetched, and never
 * touches /api/ requests. Bump VERSION when shell files change. */
'use strict';

var VERSION = 'v4';
var SHELL = 'rs-shell-' + VERSION;
var RUNTIME = 'rs-runtime-' + VERSION;
var OFFLINE_URL = '/offline.html';
var PRECACHE = [
  '/', OFFLINE_URL, '/styles.css', '/ui.js', '/manifest.json', '/icon.svg', '/logo.svg', '/logo.png', '/logo-lockup.svg', '/icon-192.png', '/icon-512.png', '/og-card.svg',
  '/login', '/signup', '/verify', '/device', '/logout', '/workspace', '/docs', '/changelog', '/status', '/privacy', '/terms',
  '/404.html', '/500.html'
];
var FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/* A response is safe to keep only when it is a plain 200 that did not redirect. */
function cacheable(res) {
  return res && res.ok && !res.redirected && res.type !== 'opaqueredirect';
}

/* Key pages by path only, so one time tokens in query strings are never stored. */
function pageKey(url) {
  return new Request(url.origin + url.pathname);
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL).then(function (cache) {
      return Promise.all(PRECACHE.map(function (path) {
        return fetch(path, { credentials: 'same-origin' }).then(function (res) {
          if (cacheable(res)) return cache.put(path, res);
        }).catch(function () { /* one missing file must not block install */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return (k.indexOf('rs-shell-') === 0 || k.indexOf('rs-runtime-') === 0) && k !== SHELL && k !== RUNTIME;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function navigate(request) {
  var url = new URL(request.url);
  return fetch(request).then(function (res) {
    if (cacheable(res)) {
      var copy = res.clone();
      caches.open(SHELL).then(function (cache) { cache.put(pageKey(url), copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(pageKey(url)).then(function (hit) {
      return hit || caches.match(OFFLINE_URL);
    }).then(function (res) {
      return res || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    });
  });
}

function staleWhileRevalidate(request) {
  return caches.open(SHELL).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var network = fetch(request).then(function (res) {
        if (cacheable(res)) cache.put(request, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    });
  });
}

function fontsFirst(request) {
  return caches.open(RUNTIME).then(function (cache) {
    return cache.match(request).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
        return res;
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    if (FONT_HOSTS.indexOf(url.hostname) > -1) event.respondWith(fontsFirst(request));
    return;
  }
  if (url.pathname.indexOf('/api/') === 0) return;
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
