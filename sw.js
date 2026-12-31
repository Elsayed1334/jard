/* جرد — Service Worker: تخزين الهيكل للعمل بدون إنترنت */
var V = 'jard-v20';
var SHELL = ['./','./index.html','./style.css?v=9','./app.js?v=19','./sheet.js?v=1','./firebase-config.js?v=2','./auth.js?v=4','./apple-touch-icon.png','./manifest.webmanifest','./logo.svg','./icon-192.png','./icon-512.png','./favicon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(V).then(function (c) { return c.addAll(SHELL).catch(function(){}); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.map(function (k) { return k === V ? null : caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;            /* Firebase وغيرها: شبكة فقط */
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (r) {
      var cp = r.clone(); caches.open(V).then(function (c) { c.put('./index.html', cp); });
      return r;
    }).catch(function () { return caches.match('./index.html'); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (r) {
      if (r && r.status === 200 && r.type === 'basic') { var cp = r.clone(); caches.open(V).then(function (c) { c.put(req, cp); }); }
      return r;
    }).catch(function () { return hit; });
  }));
});
