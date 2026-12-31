/* جرد — Service Worker: تخزين الهيكل للعمل بدون إنترنت.
   الملفات بتيجي من الشبكة الأول (عشان التحديثات توصل فورًا)، والكاش احتياطي وقت الأوفلاين. */
var V = 'jard-v35';
var SHELL = ['./','./index.html','./style.css?v=10','./app.js?v=33','./sheet.js?v=2','./firebase-config.js?v=2','./auth.js?v=6','./apple-touch-icon.png','./manifest.webmanifest','./logo.svg','./icon-192.png','./icon-512.png','./favicon.png'];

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
  var isImg = /\.(png|jpe?g|svg|webp|ico)$/i.test(url.pathname);
  if (isImg && req.mode !== 'navigate') {
    e.respondWith(caches.match(req).then(function (hit) { return hit || fetch(req).then(function (r) {
      if (r && r.status === 200 && r.type === 'basic') { var cp = r.clone(); caches.open(V).then(function (c) { c.put(req, cp); }); }
      return r;
    }); }));
    return;
  }
  /* HTML/JS/CSS: الشبكة الأول، والكاش لو مفيش نت */
  e.respondWith(fetch(req).then(function (r) {
    if (r && r.status === 200 && r.type === 'basic') { var cp = r.clone(); caches.open(V).then(function (c) { c.put(req, cp); }); }
    return r;
  }).catch(function () {
    return caches.match(req).then(function (h) { return h || caches.match('./index.html'); });
  }));
});
