/* Elsa数学小练 · Service Worker（离线缓存） */
const CACHE = 'elsa-math-v100';
const ASSETS = [
  './elsa.html',
  './css/app.css',
  './css/shadowing.css',
  './css/ui-refresh.css',
  './css/ui-handdrawn.css',
  './css/crayon-all.css',
  './css/exam-tracker.css',
  './css/tutor.css',
  './css/parent-board.css',
  './css/wordbook.css',
  './js/workbuddy-cloud-sdk.global.js',
  './js/cloud-config.local.js',
  './js/modules/cloud-sync.js',
  './js/data-wordbook.js',
  './js/data-listen.js',
  './js/data-listen-timing.js',
  './js/data-listen-sentzh.js',
  './js/data.js',
  './js/app.js',
  './js/ai-config.local.js',
  './js/modules/shadowing.js',
  './js/modules/ui-refresh.js',
  './js/modules/tutor.js',
  './js/modules/parent-board.js',
  './js/modules/ui-motion.js',
  './js/modules/exam-tracker.js',
  './js/modules/wordbook.js',
  './assets/elsa-bunny.png',
  './assets/shawn-bear.png',
  './assets/fox-teacher.png',
  './assets/elsa-core.png',
  './assets/shawn-core.png',
  './assets/home-map.svg',
  './assets/parent-board.svg',
  './assets/100-math-practice-30.xlsx',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './assets/listen-icon.png',
  './assets/shawn-module-icons.png',
  './assets/mult-cute-wallpaper.jpg',
  './assets/mult-table-original.png',
  './assets/mult-cute-wallpaper-compact-final.jpg',
  './apple-touch-icon.png',
  './elsa-logo.svg'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (cache) {
    return Promise.all(ASSETS.map(function (u) {
      return cache.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;

  const accept = req.headers.get('accept') || '';
  const isHTML = req.mode === 'navigate' || accept.indexOf('text/html') !== -1 || /\.html($|\?)/.test(req.url);

  // 页面（HTML）：网络优先 —— 在线时总是拿最新版，离线再回退缓存
  if (isHTML) {
    e.respondWith(
      fetch(req).then(function (res) {
        const copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          return hit || caches.match('./elsa.html');
        });
      })
    );
    return;
  }

  // 其他静态资源：网络优先 —— 在线永远拿最新，离线才回退缓存
  // （旧版用 ignoreSearch:true 的缓存优先，会让新版本命中旧缓存而一直显示老界面）
  e.respondWith(
    fetch(req).then(function (res) {
      const copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        return hit || caches.match(req, { ignoreSearch: true });
      });
    })
  );
});
