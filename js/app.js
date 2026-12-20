import { applyTheme, loadState, saveState, state } from "./state.js";
import { initOnboarding, startOnboarding } from "./onboarding.js";
import { renderApp } from "./views.js";
import { runSmartReminderChecks, updateNotifBadges, pushNotification } from "./notifications.js";
import { flushAnalyticsQueue, recordSessionStart, trackEvent } from "./tracker.js";
import { toast } from "./utils.js";
import { ensureStreakState, logDailyActivity } from "./streak.js";
import { runEntryFlow } from "./auth-gate.js";
import { playSound, soundsEnabled, toggleSounds } from "./ui-sounds.js";



// 1. Register Offline Service Worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}



// 2. PWA Install Prompting 
let deferredInstallPrompt = null;
const installBtn = document.getElementById("installPwaBtn");
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installBtn?.classList.remove("hidden");
});
installBtn?.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice.outcome === "accepted") {
    trackEvent("pwa_installed");
    installBtn.classList.add("hidden");
  }
  deferredInstallPrompt = null;
});



// 3. Online / Offline Status sync
function syncNetworkPill() {
  const online = navigator.onLine;
  const sidePill = document.getElementById("netStatusPill");
  const mobPill = document.getElementById("mobileNetPill");
  if (sidePill) {
    sidePill.textContent = online ? "Online · Device Saved" : "Offline · Device Only";
    sidePill.classList.toggle("offline", !online);
  }
  if (mobPill) {
    mobPill.textContent = online ? "Online" : "Offline";
    mobPill.classList.toggle("offline", !online);
  }
  if (online) flushAnalyticsQueue();
}
window.addEventListener("online", syncNetworkPill);
window.addEventListener("offline", syncNetworkPill);



// 4. Focus Timer 
let focusSeconds = 25 * 60;
let focusInterval = null;
let focusEndAt = null;
const focusDisplay = document.getElementById("focusDisplay");
const focusStartBtn = document.getElementById("focusStartBtn");

function renderFocusClock() {
  const mins = String(Math.floor(focusSeconds / 60)).padStart(2, "0");
  const secs = String(focusSeconds % 60).padStart(2, "0");
  if (focusDisplay) focusDisplay.textContent = `${mins}:${secs}`;
}

function finishFocusSession() {
  clearInterval(focusInterval);
  focusInterval = null;
  focusEndAt = null;
  focusSeconds = 25 * 60;
  renderFocusClock();
  if (focusStartBtn) focusStartBtn.textContent = "Start";
  state.analytics.focusMinutes = (state.analytics.focusMinutes || 0) + 25;
  logDailyActivity({ focusMinDelta: 25 });
  saveState();
  trackEvent("focus_session_completed", { minutes: 25 });
  pushNotification({
    title: "25-Minute Focus Block Complete",
    body: "Nice work! Take a 5-minute break before your next task.",
    pushOs: true
  });
  toast("25-minute focus block completed!");
  playSound("focus");
  if (state.activeView === "analytics") renderApp();
}

function tickFocusClock() {
  if (focusEndAt === null) return;
  focusSeconds = Math.max(0, Math.ceil((focusEndAt - Date.now()) / 1000));
  renderFocusClock();
  if (focusSeconds === 0) finishFocusSession();
}

focusStartBtn?.addEventListener("click", () => {
  if (focusInterval) {
    tickFocusClock();
    if (!focusInterval) return;
    clearInterval(focusInterval);
    focusInterval = null;
    focusEndAt = null;
    if (focusStartBtn) focusStartBtn.textContent = "Resume";
    return;
  }
  focusEndAt = Date.now() + focusSeconds * 1000;
  focusStartBtn.textContent = "Pause";
  playSound("focusStart");
  focusInterval = setInterval(tickFocusClock, 250);
});

document.getElementById("focusResetBtn")?.addEventListener("click", () => {
  clearInterval(focusInterval);
  focusInterval = null;
  focusEndAt = null;
  focusSeconds = 25 * 60;
  renderFocusClock();
  if (focusStartBtn) focusStartBtn.textContent = "Start";
});



// 5. Navigation and Global Controls
initOnboarding(() => {
  runSmartReminderChecks();
  renderApp();
});

const sidebar = document.getElementById("sidebar");
const menuToggle = document.getElementById("menuToggle");

function setMobileMenu(open) {
  sidebar?.classList.toggle("open", open);
  menuToggle?.setAttribute("aria-expanded", String(Boolean(open)));
}

document.querySelectorAll("[data-view]").forEach((btn) => {
  btn.onclick = () => {
    state.activeView = btn.dataset.view;
    saveState();
    renderApp();
    setMobileMenu(false);
  };
});

document.getElementById("notifBellBtn")?.addEventListener("click", () => {
  state.activeView = "notifications";
  saveState();
  renderApp();
  setMobileMenu(false);
});

document.getElementById("newTrackBtn")?.addEventListener("click", () => startOnboarding(true));
document.getElementById("themeToggle")?.addEventListener("click", () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  applyTheme();
  saveState();
});



// Sound toggle in sidebar to stay synced with Settings panel
const soundToggleBtn = document.getElementById("soundToggleBtn");
const soundToggleLabel = document.getElementById("soundToggleLabel");

export function syncSoundToggleUI() {
  const on = soundsEnabled();
  if (soundToggleBtn) soundToggleBtn.setAttribute("aria-pressed", String(on));
  if (soundToggleLabel) soundToggleLabel.textContent = on ? "On" : "Off";
}

soundToggleBtn?.addEventListener("click", () => {
  const enabled = toggleSounds();
  syncSoundToggleUI();
  window.dispatchEvent(new CustomEvent("cadence:sound-changed", { detail: { enabled } }));
  if (enabled) playSound("complete");
  toast(enabled ? "Interface sounds enabled." : "Interface sounds muted.");
});

window.addEventListener("cadence:sound-changed", syncSoundToggleUI);
syncSoundToggleUI();

menuToggle?.addEventListener("click", () => {
  const isOpen = sidebar?.classList.contains("open");
  setMobileMenu(!isOpen);
});



// 5b. Keyboard Shortcuts
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (!document.getElementById("entryGate")?.classList.contains("hidden")) return;
  if (e.key === "/") {
    e.preventDefault();
    state.activeView = "roadmap";
    renderApp();
    setTimeout(() => document.getElementById("taskSearch")?.focus(), 20);
  } else if (e.key.toLowerCase() === "t") {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme();
    saveState();
  } else if (e.key.toLowerCase() === "c") {
    state.activeView = "calendar";
    saveState();
    renderApp();
  }
});




// 6. Entry flow and app boot. Preserves all existing workspace data.
function bootCadence() {
  ensureStreakState();
  applyTheme();
  syncNetworkPill();
  renderFocusClock();
  recordSessionStart();

  if (loadState()) {
    document.getElementById("app").classList.remove("hidden");
    runSmartReminderChecks();
    updateNotifBadges();
    renderApp();
  } else {
    startOnboarding(false);
  }
}

runEntryFlow().then(bootCadence).catch((error) => {
  console.error("Cadence entry flow failed:", error);
  const gate = document.getElementById("entryGate");
  if (gate) {
    gate.classList.add("hidden");
    gate.innerHTML = "";
  }
  bootCadence();
});
