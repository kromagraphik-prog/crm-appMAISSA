// CRM v5.25 — service worker (PWA) : installe l'application sur téléphone, page hors-ligne.
// Stratégie : navigation → réseau puis cache puis page hors-ligne ; API GET → réseau puis cache
// (données fraîches prioritaires) ; assets (icônes, polices) → cache d'abord. POST jamais intercepté.
const CACHE = 'crm-v5.30.1'; // v5.28 : nouveau nom → les anciens caches sont supprimés à l'activation
const PRECACHE = ['/', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-192.png', '/icons/maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return; // écritures : jamais interceptées
  const url = new URL(r.url);
  if (url.origin !== self.location.origin) return; // polices Google etc. : laisser passer
  // navigations (ouverture de l'app) : réseau → cache → hors-ligne
  if (r.mode === 'navigate' || (r.headers.get('accept') || '').includes('text/html')) {
    e.respondWith(
      fetch(r)
        .then((res) => {
          const cp = res.clone();
          caches.open(CACHE).then((c) => c.put('/', cp));
          return res;
        })
        .catch(async () => (await caches.match('/')) || caches.match('/offline.html')),
    );
    return;
  }
  // assets statiques : cache d'abord
  if (/^\/(icons|fonts)\//.test(url.pathname) || url.pathname === '/manifest.webmanifest') {
    e.respondWith(caches.match(r).then((c) => c || fetch(r).then((res) => { const cp = res.clone(); caches.open(CACHE).then((c2) => c2.put(r, cp)); return res; })));
    return;
  }
  // v5.28 : les réponses /api/* ne sont PLUS mises en cache (jamais de données métier en cache) —
  // réseau uniquement ; hors ligne, un message clair est renvoyé à l'application.
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(r).catch(async () => new Response(JSON.stringify({ error: 'Vous êtes hors ligne — réessayez une fois la connexion rétablie.' }), { status: 503, headers: { 'content-type': 'application/json' } })),
    );
    return;
  }
});

// v5.28 : purge de tous les caches — demandée par l'application à la déconnexion
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'purge') {
    e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))));
  }
});

// v5.25 : notifications push — message vide (sans chiffrement) : le service worker récupère le
// dernier titre/texte dans /api/push/latest (avec le cookie de session) puis affiche la notification.
self.addEventListener('push', (e) => {
  // v5.30.1 : le serveur envoie un payload chiffré {title, body, url} — le navigateur le déchiffre
  // (event.data) et affiche immédiatement ; fallback /api/push/latest conservé pour compatibilité.
  const show = (t, b, u) => self.registration.showNotification(t || 'Nouvelle notification du CRM', { body: b || 'Ouvrez le CRM pour en savoir plus.', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'crm-alert', renotify: false, data: { url: u || '/' } });
  let d = null;
  try { d = e.data && e.data.text() ? JSON.parse(e.data.text()) : null; } catch {}
  if (d && d.title) return e.waitUntil(show(d.title, d.body, d.url));
  e.waitUntil(
    (async () => {
      let t = 'Nouvelle notification du CRM';
      let b = 'Ouvrez le CRM pour en savoir plus.';
      let u = '/';
      try {
        const r = await fetch('/api/push/latest', { credentials: 'include', cache: 'no-store' });
        if (r.ok) {
          const j = await r.json();
          if (j && j.title) { t = j.title; b = j.body || ''; u = j.url || '/'; }
        }
      } catch {}
      await show(t, b, u);
    })(),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // v5.28 : ouvrir la page concernée par la notification (contrats, tâches, alertes…)
  const u0 = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    (async () => {
      const cl = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (cl.length) {
        cl[0].focus();
        try { cl[0].navigate(u0); } catch {}
        return cl[0];
      }
      return clients.openWindow(u0);
    })(),
  );
});
