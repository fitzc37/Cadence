import { activeTrack, saveState, state } from "./state.js";
import { getCurrentSegmentIndex, isRewardCheckpoint, isSegmentComplete, localDateKey, toast, uid } from "./utils.js";

export function pushNotification({ title, body, dedupeKey = null, pushOs = true }) {
  if (dedupeKey && state.notifications.some((n) => n.dedupeKey === dedupeKey)) {
    return null;
  }

  const item = {
    id: uid(),
    title,
    body,
    dedupeKey,
    read: false,
    createdAt: new Date().toISOString()
  };

  state.notifications.unshift(item);
  state.notifications = state.notifications.slice(0, 60);
  saveState();
  updateNotifBadges();

  if (pushOs && state.reminderPrefs.browserEnabled && "Notification" in window && Notification.permission === "granted") {
    showSystemNotification(title, body);
  }
  return item;
}

export async function showSystemNotification(title, body) {
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: "./icons/icon-192.png",
          badge: "./icons/icon-192.png",
          tag: "cadence-alert"
        });
        return;
      }
    }
    new Notification(title, { body, icon: "./icons/icon-192.png" });
  } catch {}
}

export async function requestBrowserNotifications() {
  if (!("Notification" in window)) {
    toast("Browser notifications are not supported on this device.");
    return false;
  }
  const perm = await Notification.requestPermission();
  state.reminderPrefs.browserEnabled = perm === "granted";
  saveState();
  if (perm === "granted") {
    await showSystemNotification("Cadence Reminders Active", "You will receive checkpoint and daily focus alerts.");
    toast("Notifications enabled.");
    return true;
  }
  toast("Notification permission was blocked.");
  return false;
}

export function runSmartReminderChecks() {
  if (!state.tracks.length) return;
  const track = activeTrack();
  const currentSeg = getCurrentSegmentIndex(track);
  const segTasks = track.tasks.filter((t) => t.segment === currentSeg);
  const remaining = segTasks.filter((t) => !t.done).length;
  const today = localDateKey();

  if (state.reminderPrefs.lastDailyDate !== today && remaining > 0) {
    state.reminderPrefs.lastDailyDate = today;
    pushNotification({
      title: `Segment ${currentSeg} Focus (${track.title})`,
      body: `You have ${remaining} task${remaining === 1 ? "" : "s"} left in your current segment.`,
      dedupeKey: `daily_${track.id}_${today}`,
      pushOs: true
    });
  }

  for (const t of state.tracks) {
    const segs = Math.max(1, Math.ceil(t.durationWeeks / t.segmentWeeks));
    for (let i = 1; i <= segs; i++) {
      const list = t.tasks.filter((x) => x.segment === i);
      if (isRewardCheckpoint(t, i) && list.length > 0 && isSegmentComplete(t, i) && t.rewards[i] && !t.claimed[i]) {
        pushNotification({
          title: `Unclaimed Reward — ${t.title}`,
          body: `Segment ${i} is 100% done! Claim "${t.rewards[i]}" in Habit tracker.`,
          dedupeKey: `reward_ready_${t.id}_${i}`,
          pushOs: false
        });
      }
    }
  }
}

export function updateNotifBadges() {
  const unread = state.notifications.filter((n) => !n.read).length;
  const topBadge = document.getElementById("notifBadge");
  const navCount = document.getElementById("navNotifCount");
  const topDot = document.getElementById("topbarNotifDot");
  const mobDot = document.getElementById("mobileNotifDot");
  if (topBadge) topBadge.textContent = String(unread);
  if (navCount) navCount.textContent = String(unread);
  if (topDot) topDot.classList.toggle("hidden", unread === 0);
  if (mobDot) mobDot.classList.toggle("hidden", unread === 0);
}
