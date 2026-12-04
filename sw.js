/* Service worker: lưu sẵn toàn bộ web để chạy khi mất mạng. Đổi CACHE khi cập nhật. */
var CACHE = 'htpcmt-v15';
var FILES = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'manifest.webmanifest', 'fonts/fonts.css',
  'assets/logo.png', 'assets/bg-home.jpg', 'assets/bg-timer.jpg', 'assets/slogan.png', 'assets/lotus.jpg', 'assets/icon-192.png', 'assets/icon-512.png',
  "fonts/Roboto-400-latin-ext.woff2",
  "fonts/Roboto-400-latin.woff2",
  "fonts/Roboto-400-vietnamese.woff2",
  "fonts/Roboto-500-latin-ext.woff2",
  "fonts/Roboto-500-latin.woff2",
  "fonts/Roboto-500-vietnamese.woff2",
  "fonts/Roboto-700-latin-ext.woff2",
  "fonts/Roboto-700-latin.woff2",
  "fonts/Roboto-700-vietnamese.woff2",
  "fonts/Roboto-900-latin-ext.woff2",
  "fonts/Roboto-900-latin.woff2",
  "fonts/Roboto-900-vietnamese.woff2",
  "fonts/RobotoCondensed-700-latin-ext.woff2",
  "fonts/RobotoCondensed-700-latin.woff2",
  "fonts/RobotoCondensed-700-vietnamese.woff2",
];
// cache: 'reload' = bỏ qua bộ nhớ đệm HTTP để chắc chắn lấy bản mới
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // không chặn request tới Google
  // Mở ngay bản đã lưu (nhanh, không phụ thuộc mạng), đồng thời tải bản mới về cho lần mở sau
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req, { cache: 'no-cache' }).then(function (res) { if (res && res.ok) c.put(req, res.clone()); return res; })
        .catch(function () { return hit || c.match('index.html'); });
      return hit || net;
    });
  }));
});
