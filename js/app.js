import { applyTheme, activeTrack, loadState, saveState, state } from "./state.js";
import { initOnboarding, startOnboarding } from "./onboarding.js";
import { renderApp } from "./views.js";
import { runSmartReminderChecks, updateNotifBadges, pushNotification } from "./notifications.js";
import { flushAnalyticsQueue, recordSessionStart, trackEvent } from "./tracker.js";
import { getCurrentSegmentIndex, getSegmentCount, toast, uid } from "./utils.js";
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
    sidePill.textContent = online ? "Online" : "Offline";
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

// 4. Focus Timer (synced to sidebar + Today Daily routines card)
let focusSeconds = 25 * 60;
let focusInterval = null;
let focusEndAt = null;
const focusDisplay = document.getElementById("focusDisplay");
const focusStartBtn = document.getElementById("focusStartBtn");

export function getFocusClockText() {
  const mins = String(Math.floor(focusSeconds / 60)).padStart(2, "0");
  const secs = String(focusSeconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function isFocusRunning() {
  return Boolean(focusInterval);
}

function renderFocusClock() {
  const txt = getFocusClockText();
  if (focusDisplay) focusDisplay.textContent = txt;
  document.querySelectorAll(".js-focus-live-clock").forEach((el) => {
    el.textContent = txt;
  });
  document.querySelectorAll(".js-focus-play-icon").forEach((btn) => {
    btn.setAttribute("aria-label", focusInterval ? "Pause focus session" : "Start focus session");
    btn.innerHTML = focusInterval
      ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`
      : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
  });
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
  if (["analytics", "today", "progress"].includes(state.activeView)) renderApp();
}

function tickFocusClock() {
  if (focusEndAt === null) return;
  focusSeconds = Math.max(0, Math.ceil((focusEndAt - Date.now()) / 1000));
  renderFocusClock();
  if (focusSeconds === 0) finishFocusSession();
}

export function toggleFocusTimer() {
  if (focusInterval) {
    tickFocusClock();
    if (!focusInterval) return;
    clearInterval(focusInterval);
    focusInterval = null;
    focusEndAt = null;
    if (focusStartBtn) focusStartBtn.textContent = "Resume";
    renderFocusClock();
    toast("Focus session paused.");
    return;
  }
  focusEndAt = Date.now() + focusSeconds * 1000;
  if (focusStartBtn) focusStartBtn.textContent = "Pause";
  playSound("focusStart");
  focusInterval = setInterval(tickFocusClock, 250);
  renderFocusClock();
  toast("Focus session started — 25 min deep work.");
}

focusStartBtn?.addEventListener("click", toggleFocusTimer);
document.getElementById("sidebarFocusBtn")?.addEventListener("click", () => {
  toggleFocusTimer();
  setMobileMenu(false);
});
window.addEventListener("cadence:toggle-focus", toggleFocusTimer);

document.getElementById("focusResetBtn")?.addEventListener("click", () => {
  clearInterval(focusInterval);
  focusInterval = null;
  focusEndAt = null;
  focusSeconds = 25 * 60;
  renderFocusClock();
  if (focusStartBtn) focusStartBtn.textContent = "Start";
});

// 4b. Quick Add Task Modal
const quickModal = document.getElementById("quickTaskModal");
const quickForm = document.getElementById("quickTaskForm");
const quickInput = document.getElementById("quickTaskInput");
const quickSegSelect = document.getElementById("quickTaskSeg");
const quickTypeSelect = document.getElementById("quickTaskType");

export function openQuickTaskModal() {
  const track = activeTrack();
  if (!track || !quickModal) return;
  const segCount = getSegmentCount(track);
  const currentSeg = getCurrentSegmentIndex(track);
  if (quickSegSelect) {
    quickSegSelect.innerHTML = Array.from({ length: segCount }, (_, i) =>
      `<option value="${i + 1}" ${i + 1 === currentSeg ? "selected" : ""}>Segment ${i + 1}</option>`
    ).join("");
  }
  if (quickInput) quickInput.value = "";
  quickModal.classList.remove("hidden");
  setTimeout(() => quickInput?.focus(), 40);
}

function closeQuickTaskModal() {
  quickModal?.classList.add("hidden");
}

window.addEventListener("cadence:open-quick-task", openQuickTaskModal);
document.getElementById("closeQuickTaskModal")?.addEventListener("click", closeQuickTaskModal);
document.getElementById("cancelQuickTask")?.addEventListener("click", closeQuickTaskModal);
quickModal?.addEventListener("click", (e) => {
  if (e.target === quickModal) closeQuickTaskModal();
});
quickForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const track = activeTrack();
  const title = quickInput?.value.trim();
  if (!track || !title) return;
  const segment = Number(quickSegSelect?.value) || getCurrentSegmentIndex(track);
  const type = quickTypeSelect?.value || "core";
  track.tasks.push({ id: uid(), title, type, segment, done: false });
  saveState();
  trackEvent("task_added", { type, segment });
  closeQuickTaskModal();
  renderApp();
  toast("Task added to your plan.");
});

// 5. Navigation and Global Controls
initOnboarding(() => {
  runSmartReminderChecks();
  renderApp();
});

const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const menuToggle = document.getElementById("menuToggle");

function setMobileMenu(open) {
  sidebar?.classList.toggle("open", open);
  sidebarBackdrop?.classList.toggle("open", open);
  menuToggle?.setAttribute("aria-expanded", String(Boolean(open)));
}

sidebarBackdrop?.addEventListener("click", () => setMobileMenu(false));

document.querySelectorAll("[data-view]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.activeView = btn.dataset.view;
    saveState();
    renderApp();
    renderFocusClock();
    setMobileMenu(false);
  });
});

document.getElementById("workspaceSwitchBtn")?.addEventListener("click", () => {
  state.activeView = "roadmap";
  saveState();
  renderApp();
  setMobileMenu(false);
});

const openNotifs = () => {
  state.activeView = "notifications";
  saveState();
  renderApp();
  setMobileMenu(false);
};
document.getElementById("notifBellBtn")?.addEventListener("click", openNotifs);
document.getElementById("mobileNotifBtn")?.addEventListener("click", openNotifs);

document.getElementById("newTrackBtn")?.addEventListener("click", () => startOnboarding(true));
document.getElementById("themeToggle")?.addEventListener("click", () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  applyTheme();
  saveState();
});

// Global topbar search jumps cleanly to Tasks view and filters live
const globalSearch = document.getElementById("globalSearchInput");
globalSearch?.addEventListener("input", (e) => {
  state.searchQuery = e.target.value;
  if (state.activeView !== "roadmap") {
    state.activeView = "roadmap";
    saveState();
  }
  renderApp();
});

// Sound toggle synced with Settings panel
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
  if (e.key === "Escape" && !quickModal?.classList.contains("hidden")) {
    closeQuickTaskModal();
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (!document.getElementById("entryGate")?.classList.contains("hidden")) return;
  if (e.key === "/") {
    e.preventDefault();
    if (globalSearch && window.innerWidth > 860) {
      globalSearch.focus();
    } else {
      state.activeView = "roadmap";
      renderApp();
      setTimeout(() => document.getElementById("taskSearch")?.focus(), 20);
    }
  } else if (e.key.toLowerCase() === "n") {
    e.preventDefault();
    openQuickTaskModal();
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

  const hasExisting = loadState();
  if (hasExisting) {
    document.getElementById("app")?.classList.remove("hidden");
    runSmartReminderChecks();
    updateNotifBadges();
    renderApp();
    renderFocusClock();
  } else {
    document.getElementById("app")?.classList.add("hidden");
    startOnboarding(false);
  }
  const gate = document.getElementById("entryGate");
  if (gate && !gate.classList.contains("hidden")) {
    gate.classList.add("hidden");
    gate.innerHTML = "";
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
