import { PTS } from "./config.js";

let toastTimer = null;

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? ("id_" + Math.random().toString(36).slice(2, 10));

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));



/** Return a YYYY-MM-DD key in the user's local timezone (not UTC). */
export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}



/** Shift a local calendar date without relying on fixed 24-hour intervals. */
export function shiftLocalDateKey(offsetDays = 0, baseDate = new Date()) {
  const shifted = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offsetDays);
  return localDateKey(shifted);
}

function parseDateKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export function isValidDateKey(value) {
  return parseDateKey(value) !== null;
}

export function toast(msg, action = null) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.replaceChildren();
  const span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);

  if (action && typeof action.onClick === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-undo";
    btn.textContent = action.label || "Undo";
    btn.onclick = () => {
      el.classList.add("hidden");
      action.onClick();
    };
    el.appendChild(btn);
  }

  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), action ? 5200 : 3400);
}

export function getSegmentCount(track) {
  const duration = Math.max(1, Number(track?.durationWeeks) || 1);
  const segmentWeeks = Math.max(1, Number(track?.segmentWeeks) || 1);
  return Math.max(1, Math.ceil(duration / segmentWeeks));
}

export function getCurrentSegmentIndex(track) {
  const start = parseDateKey(track?.startDate);
  if (!start) return 1;
  const todayKey = localDateKey();
  const today = parseDateKey(todayKey);



  // Compare calendar dates using UTC midnights so daylight-saving changes do not
  // move a task into the previous or next segment.
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.floor((todayUtc - startUtc) / 86400000);
  const diffWeeks = Math.floor(diffDays / 7);
  const idx = Math.floor(diffWeeks / Math.max(1, Number(track.segmentWeeks) || 1)) + 1;
  return Math.min(getSegmentCount(track), Math.max(1, idx));
}

export function getSegmentDates(track, segNum) {
  const start = parseDateKey(track?.startDate) || new Date();
  const s = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (segNum - 1) * Math.max(1, Number(track.segmentWeeks) || 1) * 7);
  const segmentEnd = new Date(s.getFullYear(), s.getMonth(), s.getDate() + Math.max(1, Number(track.segmentWeeks) || 1) * 7 - 1);
  const planStart = parseDateKey(track?.startDate) || new Date();
  const planEnd = new Date(
    planStart.getFullYear(),
    planStart.getMonth(),
    planStart.getDate() + Math.max(1, Number(track.durationWeeks) || 1) * 7 - 1
  );
  const e = segmentEnd > planEnd ? planEnd : segmentEnd;
  const fmt = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${fmt(s)} – ${fmt(e)}`;
}

export function isSegmentComplete(track, segmentNumber) {
  const segmentTasks = (track?.tasks || []).filter((task) => task.segment === Number(segmentNumber));
  return segmentTasks.length > 0 && segmentTasks.every((task) => task.done);
}



/**
 * Reward schedule: 1 = every segment; 2 = every second segment;
 * 0 = midpoint and final segment only.
 */
export function isRewardCheckpoint(track, segmentNumber) {
  const segment = Number(segmentNumber);
  const segmentCount = getSegmentCount(track);
  const frequency = Number(track?.rewardEvery ?? 1);
  if (!Number.isInteger(segment) || segment < 1 || segment > segmentCount) return false;
  if (frequency === 0) return segment === Math.ceil(segmentCount / 2) || segment === segmentCount;
  if (frequency > 0) {
    // For plans shorter than the chosen interval, make the final segment a
    // checkpoint so the user is never left with an unclaimable first reward.
    return segment % frequency === 0 || (segmentCount < frequency && segment === segmentCount);
  }
  return segment === 1;
}

export function getFirstRewardCheckpoint(track) {
  for (let segment = 1; segment <= getSegmentCount(track); segment++) {
    if (isRewardCheckpoint(track, segment)) return segment;
  }
  return 1;
}

export function trackStats(track) {
  const tasks = Array.isArray(track?.tasks) ? track.tasks : [];
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  const xp = tasks.reduce((a, t) => a + (t.done ? (PTS[t.type] || 10) : 0), 0);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const segCount = getSegmentCount(track);
  let completedSegs = 0;
  for (let i = 1; i <= segCount; i++) {
    if (isSegmentComplete(track, i)) completedSegs++;
  }
  return { total, done, xp, pct, segCount, completedSegs };
}
