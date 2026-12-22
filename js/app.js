import { startVisitPresence } from "./visit-presence.js";
import { completeEmailSession } from "./supabase-sync.js";
import { completeGoogleSignIn } from "./google-auth.js";
import { applyTheme, activeTrack, loadState, saveState, state } from "./state.js";
import { initOnboarding, startOnboarding } from "./onboarding.js";
import { renderApp } from "./views.js";
import { runSmartReminderChecks, updateNotifBadges, pushNotification } from "./notifications.js";
import { flushAnalyticsQueue, recordSessionStart, trackEvent } from "./tracker.js";
import { getCurrentSegmentIndex, getSegmentCount, toast, uid } from "./utils.js";
import { STORAGE_KEY, LEGACY_KEY } from "./config.js";
import { computeStreakStats, ensureStreakState, logDailyActivity } from "./streak.js";
import { currentAuthUser, getCloudSyncStatus, isSupabaseConfigured, pushStateToCloud, signOutCloud } from "./supabase-sync.js";
import { GUEST_KEY, PERMISSIONS_KEY } from "./auth-gate.js";
import { runEntryFlow, showPasswordRecovery } from "./auth-gate.js";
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

// 3. Online / Offline & Live Cloud Sync Status Pill
function formatSyncTime(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function syncNetworkPill(detailOverride = null) {
  const online = navigator.onLine;
  const sidePill = document.getElementById("netStatusPill");
  const sideLabel = document.getElementById("netStatusLabel");
  const mobPill = document.getElementById("mobileNetPill");
  const user = currentAuthUser();
  const cloudReady = isSupabaseConfigured() && Boolean(user);
  const status = detailOverride || getCloudSyncStatus();

  let label = "Local only";
  let title = "Saved on this device. Sign in to sync with Cadence Cloud.";
  let stateClass = "is-local";
  let clickable = false;

  if (!online) {
    label = "Offline";
    title = "Offline mode — changes are saved locally and sync when you reconnect.";
    stateClass = "offline";
  } else if (cloudReady) {
    clickable = true;
    if (status.state === "syncing") {
      label = "Syncing…";
      title = "Syncing your workspace to Cadence Cloud…";
      stateClass = "is-syncing";
      clickable = false;
    } else if (status.state === "error") {
      label = "Retry sync";
      title = status.message ? `Sync failed: ${status.message}. Click to retry.` : "Sync failed. Click to retry.";
      stateClass = "is-error";
    } else if (status.state === "synced") {
      const t = formatSyncTime(status.at);
      label = "Synced";
      title = t ? `Last synced at ${t}. Click to sync now.` : "All changes synced. Click to sync now.";
      stateClass = "is-synced";
    } else {
      label = "Synced";
      title = "Connected to Cadence Cloud. Click to sync now.";
      stateClass = "is-synced";
    }
  }

  if (sidePill) {
    sidePill.classList.remove("offline", "is-syncing", "is-synced", "is-error", "is-local", "is-clickable");
    sidePill.classList.add(stateClass);
    if (clickable) sidePill.classList.add("is-clickable");
    sidePill.title = title;
    sidePill.setAttribute("aria-label", `${label}. ${title}`);
    if (sideLabel) sideLabel.textContent = label;
    else sidePill.textContent = label;
  }
  if (mobPill) {
    mobPill.textContent = label;
    mobPill.classList.toggle("offline", !online);
  }
  if (online && !detailOverride) flushAnalyticsQueue();
}

document.getElementById("netStatusPill")?.addEventListener("click", async () => {
  if (!navigator.onLine) {
    toast("You're offline. Changes stay saved on this device.");
    return;
  }
  if (!isSupabaseConfigured() || !currentAuthUser()) {
    toast("Sign in from Settings to enable cloud sync.");
    return;
  }
  const st = getCloudSyncStatus();
  if (st.state === "syncing") return;
  try {
    await pushStateToCloud({ silent: false });
  } catch (err) {
    toast(err?.message || "Could not sync right now. Try again.");
  }
});

window.addEventListener("cadence:sync-status", (e) => syncNetworkPill(e.detail));
window.addEventListener("online", () => syncNetworkPill());
window.addEventListener("offline", () => syncNetworkPill());

// 4. Focus Timer (synced to sidebar + Today Daily routines card)
let focusSeconds = 25 * 60;
let focusInterval = null;
let focusEndAt = null;
let focusTask = null;
let focusDuration = 25;
const focusStorageKey = "cadence_focus_clock_v1";
function persistFocusClock() {
  try { sessionStorage.setItem(focusStorageKey, JSON.stringify({ userId: currentAuthUser()?.id || state.userId, endAt: focusEndAt, seconds: focusSeconds, task: focusTask, duration: focusDuration })); } catch {}
}
function restoreFocusClock() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(focusStorageKey) || "null");
    if (!saved || saved.userId !== (currentAuthUser()?.id || state.userId)) return;
    focusTask = saved.task;
    focusDuration = Math.min(480, Math.max(5, Number(saved.duration) || 25));
    focusSeconds = Math.max(0, Number(saved.seconds) || 0);
    focusEndAt = saved.endAt;
    if (focusEndAt) {
      focusInterval = setInterval(tickFocusClock, 250);
      tickFocusClock();
    }
    renderFocusClock();
  } catch {}
}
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
  const completedMinutes = focusDuration;
  state.focusHistory = [{ date: new Date().getFullYear() + "-" + String(new Date().getMonth()+1).padStart(2,"0") + "-" + String(new Date().getDate()).padStart(2,"0"), minutes: completedMinutes, taskId: focusTask?.id || "", title: focusTask?.title || "" }, ...(state.focusHistory || [])].slice(0, 500);
  focusSeconds = 25 * 60;
  focusDuration = 25;
  focusTask = null;
  persistFocusClock();
  renderFocusClock();
  if (focusStartBtn) focusStartBtn.textContent = "Start";
  state.analytics.focusMinutes = (state.analytics.focusMinutes || 0) + completedMinutes;
  logDailyActivity({ focusMinDelta: completedMinutes });
  saveState();
  trackEvent("focus_session_completed", { minutes: completedMinutes });
  pushNotification({
    title: `${completedMinutes}-Minute Focus Block Complete`,
    body: "Nice work! Take a 5-minute break before your next task.",
    pushOs: true
  });
  toast("Focus block completed!");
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
    persistFocusClock();
    if (focusStartBtn) focusStartBtn.textContent = "Resume";
    renderFocusClock();
    toast("Focus session paused.");
    return;
  }
  focusEndAt = Date.now() + focusSeconds * 1000;
  if (focusStartBtn) focusStartBtn.textContent = "Pause";
  playSound("focusStart");
  focusInterval = setInterval(tickFocusClock, 250);
  persistFocusClock();
  renderFocusClock();
  toast(`Focus session started — ${focusDuration} min.`);
}

focusStartBtn?.addEventListener("click", toggleFocusTimer);
document.getElementById("sidebarFocusBtn")?.addEventListener("click", () => {
  toggleFocusTimer();
  setMobileMenu(false);
});
window.addEventListener("cadence:toggle-focus", toggleFocusTimer);
window.addEventListener("cadence:focus-task", e => {
  const task = activeTrack()?.tasks.find(t => t.id === e.detail.id);
  if (!task) return;
  if (focusInterval || focusTask) {
    toast("Reset the current focus session before changing tasks.");
    return;
  }
  focusTask = { id: task.id, title: task.title };
  focusDuration = Math.min(480, Math.max(5, Number(task.details?.minutes) || 25));
  focusSeconds = focusDuration * 60;
  toggleFocusTimer();
});

window.addEventListener("cadence:reset-focus", () => document.getElementById("focusResetBtn")?.click());
document.getElementById("focusResetBtn")?.addEventListener("click", () => {
  clearInterval(focusInterval);
  focusInterval = null;
  focusEndAt = null;
  focusSeconds = 25 * 60;
  focusDuration = 25;
  focusTask = null;
  persistFocusClock();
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


// 4c. Complete Sign-Out & Device Reset Modal
const signOutModal = document.getElementById("signOutModal");
const signOutAck = document.getElementById("signOutAckCheck");
const confirmSignOutBtn = document.getElementById("confirmSignOutBtn");

export function openSignOutModal() {
  if (!signOutModal) return;
  const totalPlans = state.tracks.length;
  const completedTasks = state.tracks.reduce((sum, t) => sum + t.tasks.filter((x) => x.done).length, 0);
  const streak = computeStreakStats().current;
  const cloudUser = currentAuthUser();

  const planEl = document.getElementById("soTrackCount");
  const taskEl = document.getElementById("soTaskCount");
  const streakEl = document.getElementById("soStreakCount");
  const cloudText = document.getElementById("signOutCloudText");

  if (planEl) planEl.textContent = String(totalPlans);
  if (taskEl) taskEl.textContent = String(completedTasks);
  if (streakEl) streakEl.textContent = `${streak}d`;
  if (cloudText) {
    cloudText.textContent = cloudUser?.is_anonymous
      ? "This guest account is tied to this browser. Signing out can permanently remove your access. Link an email in Settings first."
      : cloudUser
      ? `Signed in as ${cloudUser.email || "your cloud account"}. Any changes already pushed to Cadence Cloud stay safely backed up.`
      : "You're currently in a local-only workspace. Download a JSON backup before signing out if you want to restore it later.";
  }

  if (signOutAck) signOutAck.checked = false;
  if (confirmSignOutBtn) {
    confirmSignOutBtn.disabled = true;
    confirmSignOutBtn.innerHTML = "<span>Sign out &amp; reset</span>";
  }

  setMobileMenu(false);
  signOutModal.classList.remove("hidden");
  setTimeout(() => document.getElementById("cancelSignOutBtn")?.focus(), 40);
}

function closeSignOutModal() {
  signOutModal?.classList.add("hidden");
}

document.getElementById("sidebarSignOutBtn")?.addEventListener("click", openSignOutModal);
document.getElementById("cancelSignOutBtn")?.addEventListener("click", closeSignOutModal);
window.addEventListener("cadence:open-signout", openSignOutModal);

signOutModal?.addEventListener("click", (e) => {
  if (e.target === signOutModal) closeSignOutModal();
});

signOutAck?.addEventListener("change", () => {
  if (confirmSignOutBtn) confirmSignOutBtn.disabled = !signOutAck.checked;
});

document.getElementById("signOutBackupBtn")?.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "cadence-backup.json";
  a.click();
  toast("Backup downloaded safely.");
});

confirmSignOutBtn?.addEventListener("click", async () => {
  if (!signOutAck?.checked || confirmSignOutBtn.disabled) return;
  confirmSignOutBtn.disabled = true;
  confirmSignOutBtn.innerHTML = "<span>Signing out…</span>";

  try {
    await signOutCloud();
  } catch {}

  // Clear all local Cadence state so the next launch starts fresh like the first time
  const keysToClear = [
    STORAGE_KEY,
    LEGACY_KEY,
    GUEST_KEY,
    "cadence_local_guest_v1",
    PERMISSIONS_KEY,
    "cadence_supabase_session_v1",
    "cadence_ui_sounds_v1",
    "cadence_focus_clock_v1"
  ];
  for (const key of keysToClear) {
    try { localStorage.removeItem(key); } catch {}
  }

  closeSignOutModal();
  document.body.classList.add("is-signing-out");
  setTimeout(() => location.reload(), 320);
});


// 4d. Delete Plan Confirmation Modal
const deleteTrackModal = document.getElementById("deleteTrackModal");
const confirmDeleteTrackBtn = document.getElementById("confirmDeleteTrackBtn");
let pendingDeleteTrackId = null;

function openDeleteTrackModal(trackId) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track || !deleteTrackModal) return;
  pendingDeleteTrackId = track.id;
  const nameEl = document.getElementById("deleteTrackName");
  const countEl = document.getElementById("deleteTrackTaskCount");
  const taskCount = track.tasks?.length || 0;
  if (nameEl) nameEl.textContent = track.title || "this plan";
  if (countEl) countEl.textContent = `${taskCount} ${taskCount === 1 ? "task" : "tasks"}`;
  deleteTrackModal.classList.remove("hidden");
  setTimeout(() => document.getElementById("cancelDeleteTrackBtn")?.focus(), 40);
}

function closeDeleteTrackModal() {
  pendingDeleteTrackId = null;
  deleteTrackModal?.classList.add("hidden");
}

window.addEventListener("cadence:open-delete-track", (e) => {
  openDeleteTrackModal(e.detail?.trackId);
});
document.getElementById("cancelDeleteTrackBtn")?.addEventListener("click", closeDeleteTrackModal);
deleteTrackModal?.addEventListener("click", (e) => {
  if (e.target === deleteTrackModal) closeDeleteTrackModal();
});
confirmDeleteTrackBtn?.addEventListener("click", () => {
  if (!pendingDeleteTrackId) return;
  if (state.tracks.length <= 1) {
    closeDeleteTrackModal();
    toast("You need at least one track. Create another first.");
    return;
  }
  state.tracks = state.tracks.filter((t) => t.id !== pendingDeleteTrackId);
  if (!state.tracks.some((t) => t.id === state.activeTrackId)) {
    state.activeTrackId = state.tracks[0].id;
  }
  closeDeleteTrackModal();
  saveState();
  renderApp();
  toast("Plan deleted.");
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
  if (e.key === "Escape") {
    if (!deleteTrackModal?.classList.contains("hidden")) {
      closeDeleteTrackModal();
      return;
    }
    if (!signOutModal?.classList.contains("hidden")) {
      closeSignOutModal();
      return;
    }
    if (!quickModal?.classList.contains("hidden")) {
      closeQuickTaskModal();
      return;
    }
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
  startVisitPresence();
  ensureStreakState();
  applyTheme();
  syncNetworkPill();
  renderFocusClock();
  recordSessionStart();

  const hasExisting = loadState();
  restoreFocusClock();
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

// Restore the local workspace before an OAuth or email callback updates the profile.
loadState();
completeEmailSession().then(async recovery => {
  if (recovery) await showPasswordRecovery();
  await completeGoogleSignIn();
}).catch(error => { alert(error.message); }).then(() => runEntryFlow()).then(bootCadence).catch((error) => {
  console.error("Cadence entry flow failed:", error);
  const gate = document.getElementById("entryGate");
  if (gate) {
    gate.classList.add("hidden");
    gate.innerHTML = "";
  }
  bootCadence();
});
