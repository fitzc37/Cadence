import { saveState, state } from "./state.js";

export function startAppUpdates() {
  if (!("serviceWorker" in navigator)) return;
  let registration, pending, applying = false, banner, dismissed;
  const workerVersion = worker => new Promise(resolve => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => resolve("available"), 1500);
    channel.port1.onmessage = event => {
      clearTimeout(timeout);
      resolve(String(event.data?.version || "available"));
    };
    worker.postMessage({ type: "CADENCE_VERSION" }, [channel.port2]);
  });
  function makeBanner() {
    if (banner) return banner;
    banner = document.createElement("aside");
    banner.className = "app-update-banner";
    banner.setAttribute("aria-label", "App update");
    banner.innerHTML = '<div><strong>Cadence update ready</strong><p>Refresh to use the latest version. Your local plans will be saved.</p></div><div class="app-update-actions"><button type="button" data-update-now>Update now</button><button type="button" data-update-later>Later</button></div>';
    banner.querySelector("[data-update-now]").addEventListener("click", () => {
      if (pending?.state === "installed") {
        applying = true;
        saveState();
        banner.querySelector("[data-update-now]").disabled = true;
        pending.postMessage({ type: "CADENCE_ACTIVATE" });
      } else {
        saveState();
        location.reload();
      }
    });
    banner.querySelector("[data-update-later]").addEventListener("click", () => {
      dismissed = pending;
      banner.remove();
    });
    document.body.append(banner);
    return banner;
  }
  async function offer(worker) {
    if (!worker || !navigator.serviceWorker.controller) return;
    pending = worker;
    if (dismissed === worker) return;
    makeBanner();
    if (!banner.isConnected) document.body.append(banner);
    if (!state.reminderPrefs?.browserEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
    const version = await workerVersion(worker);
    const key = "cadence_update_notice_" + version;
    try {
      if (localStorage.getItem(key)) return;
      await registration.showNotification("Cadence update ready", {
        body: "Open Cadence to apply the latest update.",
        icon: "./icons/icon-192.png", badge: "./icons/icon-192.png",
        tag: "cadence-app-update", data: { type: "cadence-app-update" }
      });
      localStorage.setItem(key, "shown");
    } catch {}
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (applying) { location.reload(); return; }
    if (pending) {
      pending = null;
      makeBanner();
      if (!banner.isConnected) document.body.append(banner);
    }
  });
  navigator.serviceWorker.addEventListener("message", event => {
    if (event.data?.type !== "CADENCE_UPDATE_OPEN") return;
    dismissed = null;
    if (registration?.waiting) offer(registration.waiting);
    else if (pending) { makeBanner(); if (!banner.isConnected) document.body.append(banner); }
  });
  async function check() {
    if (!registration || !navigator.onLine) return;
    try { await registration.update(); if (registration.waiting) await offer(registration.waiting); } catch {}
  }
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(reg => {
    registration = reg;
    if (reg.waiting) offer(reg.waiting);
    const watchInstalling = () => {
      const worker = reg.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && reg.waiting) offer(reg.waiting);
      });
    };
    reg.addEventListener("updatefound", watchInstalling);
    watchInstalling();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    window.addEventListener("online", check);
    setInterval(check, 60 * 60 * 1000);
    if (new URL(location.href).searchParams.has("update")) check();
  }).catch(() => {});
}
