const CACHE_NAME = "cadence-shell-v19";
const ASSETS = [
  "./",
  "./index.html",
  "./privacy.html",
  "./css/privacy.css",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./css/tokens.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/dashboard.css",
  "./css/utilities.css",
  "./css/calendar.css",
  "./css/experience.css",
  "./js/app.js",
  "./js/app-updates.js",
  "./js/auth-gate.js",
  "./js/google-auth.js",
  "./js/visit-presence.js",
  "./js/config.js",
  "./js/utils.js",
  "./js/state.js",
  "./js/planning.js",
  "./js/planning-ui.js",
  "./js/supabase-config.js",
  "./js/supabase-sync.js",
  "./js/streak.js",
  "./js/notifications.js",
  "./js/tracker.js",
  "./js/ui-sounds.js",
  "./js/onboarding.js",
  "./js/dashboard-views.js",
  "./js/views.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener("message", event => {
  if (event.data?.type === "CADENCE_ACTIVATE") self.skipWaiting();
  if (event.data?.type === "CADENCE_VERSION") event.ports[0]?.postMessage({ version: CACHE_NAME });
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("cadence-shell-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith("/staff.html") || url.pathname.endsWith("/staff-console.js") || url.pathname.endsWith("/staff.css") || url.pathname.endsWith("/staff-dashboard.js")) return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  const isCodeAsset = /\.(html|css|js|webmanifest)$/i.test(url.pathname);
  if (isCodeAsset) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.notification.data?.type === "cadence-app-update") {
    event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async clients => {
      const app = clients.find(client => {
        const url = new URL(client.url);
        return url.origin === self.location.origin && (url.pathname.endsWith("/") || url.pathname.endsWith("/index.html"));
      });
      if (app) {
        app.postMessage({ type: "CADENCE_UPDATE_OPEN" });
        return app.focus();
      }
      return self.clients.openWindow("./index.html?update=1");
    }));
    return;
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("./index.html");
    })
  );
});
