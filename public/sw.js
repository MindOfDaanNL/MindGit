'use strict';

var CACHE_NAME = 'mindgit-v1';
var STATIC_URLS = [
  '/',
  '/repos',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/icons/icon.svg',
];

// Install: cache statische assets
self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(STATIC_URLS);
    })
  );
  self.skipWaiting();
});

// Activate: verwijder oude caches
self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(names) {
      return Promise.all(
        names.filter(function(n) { return n !== CACHE_NAME; })
          .map(function(n) { return caches.delete(n); })
      );
    })
  );
  self.clients.claim();
});

// Fetch: cache-first voor statische assets, network-first voor API
self.addEventListener('fetch', function(event) {
  var url = new URL(event.request.url);
  var isStatic = STATIC_URLS.some(function(s) { return url.pathname === s; });
  var isAsset = url.pathname.match(/\.(css|js|json|svg|png|jpg|woff2?)$/);
  var isSocketIO = url.pathname.match(/\/socket\.io\//);
  var isAPI = url.pathname.match(/^\/api\/|\/repos\/(sync|status|diff|commit|prs)/);

  if (isStatic || isAsset) {
    // Cache-first voor statische bestanden
    event.respondWith(
      caches.match(event.request).then(function(cached) {
        return cached || fetch(event.request).then(function(response) {
          return caches.open(CACHE_NAME).then(function(cache) {
            cache.put(event.request, response.clone());
            return response;
          });
        });
      })
    );
  } else if (isSocketIO || isAPI) {
    // Network-first voor API/socket - altijd vers
    event.respondWith(
      fetch(event.request).catch(function() {
        return new Response(
          JSON.stringify({ success: false, error: 'Je bent offline.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
  } else {
    // Network-first voor de rest (HTML pagina's)
    event.respondWith(
      fetch(event.request).catch(function() {
        return caches.match('/repos');
      })
    );
  }
});

// Push notificaties (future use)
self.addEventListener('push', function(event) {
  var data = event.data ? event.data.json() : {};
  var title = data.title || 'MindGit';
  var options = {
    body: data.body || '',
    icon: '/icons/icon.svg',
    badge: '/icons/icon.svg',
  };
  event.waitUntil(self.registration.showNotification(title, options));
});