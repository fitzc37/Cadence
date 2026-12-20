import { saveState, state } from "./state.js";
import { shiftLocalDateKey, toast } from "./utils.js";

export function todayKey(offsetDays = 0) {
  return shiftLocalDateKey(offsetDays);
}

export function ensureStreakState() {
  if (!state.streak || typeof state.streak !== "object") {
    state.streak = {
      activity: {},      // { "YYYY-MM-DD": { tasks: 0, focusMin: 0, note: "" } }
      shields: {},       // { "YYYY-MM-DD": true }
      shieldsLeft: 2,
      bestStreak: 0,
      selectedDate: todayKey()
    };
  }
  state.streak.activity ||= {};
  state.streak.shields ||= {};
  if (typeof state.streak.shieldsLeft !== "number") state.streak.shieldsLeft = 2;
  if (typeof state.streak.bestStreak !== "number") state.streak.bestStreak = 0;
  if (!state.streak.selectedDate) state.streak.selectedDate = todayKey();
}

export function logDailyActivity({ tasksDelta = 0, focusMinDelta = 0, dateKey = null }) {
  ensureStreakState();
  const key = dateKey || todayKey();
  const cur = state.streak.activity[key] || { tasks: 0, focusMin: 0, note: "" };
  cur.tasks = Math.max(0, (cur.tasks || 0) + tasksDelta);
  cur.focusMin = Math.max(0, (cur.focusMin || 0) + focusMinDelta);
  state.streak.activity[key] = cur;

  const stats = computeStreakStats();
  if (stats.current > state.streak.bestStreak) {
    state.streak.bestStreak = stats.current;
  }
  saveState();
}

export function setDayNote(dateKey, note) {
  ensureStreakState();
  const cur = state.streak.activity[dateKey] || { tasks: 0, focusMin: 0, note: "" };
  cur.note = note.trim();
  state.streak.activity[dateKey] = cur;
  saveState();
}

export function toggleStreakShield(dateKey) {
  ensureStreakState();
  const act = state.streak.activity[dateKey];
  const hasActivity = Boolean(act && ((act.tasks || 0) > 0 || (act.focusMin || 0) > 0));
  if (hasActivity) {
    toast("This day already counts toward your streak.");
    return;
  }
  if (state.streak.shields[dateKey]) {
    delete state.streak.shields[dateKey];
    state.streak.shieldsLeft += 1;
    saveState();
    toast("Streak shield refunded.");
    return;
  }
  if (state.streak.shieldsLeft <= 0) {
    toast("No streak shields remaining.");
    return;
  }
  state.streak.shields[dateKey] = true;
  state.streak.shieldsLeft -= 1;
  saveState();
  toast("Streak shield applied.");
}

export function isDayActive(dateKey) {
  ensureStreakState();
  const act = state.streak.activity[dateKey];
  const active = Boolean(act && ((act.tasks || 0) > 0 || (act.focusMin || 0) > 0));
  const shielded = Boolean(state.streak.shields[dateKey]);
  return { active, shielded, counts: active || shielded, act: act || { tasks: 0, focusMin: 0, note: "" } };
}

export function computeStreakStats() {
  ensureStreakState();
  let current = 0;
  let offset = 0;



  // Allow today to be pending if not yet active, so yesterday's streak isn't zeroed out at 9 AM
  const todayInfo = isDayActive(todayKey(0));
  if (!todayInfo.counts) offset = 1;

  while (offset < 365) {
    const key = todayKey(-offset);
    const info = isDayActive(key);
    if (info.counts) {
      current++;
      offset++;
    } else {
      break;
    }
  }

  const activeDaysTotal = Object.values(state.streak.activity).filter(
    (d) => (d?.tasks || 0) > 0 || (d?.focusMin || 0) > 0
  ).length;

  const best = Math.max(state.streak.bestStreak || 0, current);
  return {
    current,
    best,
    activeDaysTotal,
    shieldsLeft: state.streak.shieldsLeft,
    todayDone: todayInfo.counts
  };
}
