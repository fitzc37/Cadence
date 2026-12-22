import { taskDetails } from "./planning.js";
import { LEGACY_KEY, STORAGE_KEY } from "./config.js";
import { isValidDateKey, localDateKey, toast, uid } from "./utils.js";

export const state = {
  theme: "light",
  userId: uid(),
  profile: { name: "", role: "", bio: "" },
  activeTrackId: null,
  activeView: "today",
  filter: "all",
  searchQuery: "",
  collapsedSegments: {},
  tracks: [],
  notifications: [],
  streak: {
    activity: {},
    shields: {},
    shieldsLeft: 2,
    bestStreak: 0,
    selectedDate: localDateKey()
  },
  analytics: {
    enabled: false,
    shareEnabled: false,
    webhookUrl: "",
    sessions: 0,
    focusMinutes: 0,
    events: []
  },
  focusHistory: [],
  habits: [],
  reminderPrefs: {
    browserEnabled: false,
    dailyHour: "09:00",
    lastDailyDate: ""
  }
};

export function validateAndNormalize(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.tracks)) return null;

  const usedIds = new Set();
  const makeUniqueId = (value) => {
    const base = String(value || uid()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || uid();
    let candidate = base;
    while (usedIds.has(candidate)) candidate = uid();
    usedIds.add(candidate);
    return candidate;
  };

  const validTracks = raw.tracks
    .filter((track) => track && typeof track === "object" && typeof track.title === "string" && Array.isArray(track.tasks))
    .slice(0, 100)
    .map((track) => {
      const durationWeeks = Math.floor(Math.min(520, Math.max(1, Number(track.durationWeeks) || 8)));
      const segmentWeeks = Math.floor(Math.min(52, Math.max(1, Number(track.segmentWeeks) || 2)));
      const segmentCount = Math.max(1, Math.ceil(durationWeeks / segmentWeeks));
      const rawRewards = track.rewards && typeof track.rewards === "object" && !Array.isArray(track.rewards) ? track.rewards : {};
      const rawClaimed = track.claimed && typeof track.claimed === "object" && !Array.isArray(track.claimed) ? track.claimed : {};
      const rewards = Object.fromEntries(Object.entries(rawRewards)
        .filter(([key]) => /^\d+$/.test(key) && Number(key) >= 1 && Number(key) <= segmentCount)
        .map(([key, value]) => [String(Number(key)), String(value ?? "").slice(0, 300)]));
      const claimed = Object.fromEntries(Object.entries(rawClaimed)
        .filter(([key, value]) => /^\d+$/.test(key) && Number(key) >= 1 && Number(key) <= segmentCount && Boolean(value))
        .map(([key]) => [String(Number(key)), true]));

      const startDate = isValidDateKey(track.startDate) ? track.startDate : localDateKey();

      return {
        id: makeUniqueId(track.id),
        focusId: String(track.focusId || "custom").slice(0, 80),
        title: track.title.trim().slice(0, 180) || "Untitled Plan",
        startDate,
        durationWeeks,
        segmentWeeks,
        hoursPerWeek: Math.floor(Math.min(168, Math.max(1, Number(track.hoursPerWeek) || 6))),
        rewardEvery: [0, 1, 2].includes(Number(track.rewardEvery ?? 1)) ? Number(track.rewardEvery ?? 1) : 1,
        tasks: track.tasks
          .filter((task) => task && typeof task === "object")
          .slice(0, 5000)
          .map((task) => ({
            id: makeUniqueId(task.id),
            title: String(task.title || "").trim().slice(0, 500) || "Untitled task",
            type: ["core", "practice", "milestone"].includes(task.type) ? task.type : "core",
            segment: Math.min(segmentCount, Math.max(1, Math.floor(Number(task.segment) || 1))),
            done: Boolean(task.done),
            details: taskDetails(task.details)
          })),
        rewards,
        claimed
      };
    });

  if (!validTracks.length) return null;

  const rawProfile = raw.profile && typeof raw.profile === "object" ? raw.profile : {};
  const rawAnalytics = raw.analytics && typeof raw.analytics === "object" ? raw.analytics : {};
  const rawStreak = raw.streak && typeof raw.streak === "object" ? raw.streak : {};
  const rawReminderPrefs = raw.reminderPrefs && typeof raw.reminderPrefs === "object" ? raw.reminderPrefs : {};
  const allowedViews = ["today", "progress", "roadmap", "calendar", "rewards", "notifications", "portfolio", "analytics", "settings"];
  const allowedFilters = ["all", "current", "active", "done"];
  const safeTheme = raw.theme === "dark" ? "dark" : "light";

  return {
    ...state,
    ...raw,
    theme: safeTheme,
    userId: String(raw.userId || state.userId).slice(0, 120),
    profile: {
      ...state.profile,
      ...rawProfile,
      name: String(rawProfile.name || "").slice(0, 120),
      role: String(rawProfile.role || "").slice(0, 160),
      bio: String(rawProfile.bio || "").slice(0, 2000)
    },
    activeView: allowedViews.includes(raw.activeView) ? raw.activeView : "today",
    filter: allowedFilters.includes(raw.filter) ? raw.filter : "all",
    analytics: {
      ...state.analytics,
      ...rawAnalytics,
      enabled: rawAnalytics.enabled === true,
      shareEnabled: rawAnalytics.shareEnabled === true,
      webhookUrl: String(rawAnalytics.webhookUrl || "").slice(0, 2048),
      sessions: Math.min(1000000000, Math.max(0, Number.isFinite(Number(rawAnalytics.sessions)) ? Number(rawAnalytics.sessions) : 0)),
      focusMinutes: Math.min(1000000000, Math.max(0, Number.isFinite(Number(rawAnalytics.focusMinutes)) ? Number(rawAnalytics.focusMinutes) : 0)),
      events: Array.isArray(rawAnalytics.events) ? rawAnalytics.events.filter((event) => event && typeof event === "object").slice(0, 200) : []
    },
    reminderPrefs: {
      ...state.reminderPrefs,
      ...rawReminderPrefs,
      browserEnabled: Boolean(rawReminderPrefs.browserEnabled),
      dailyHour: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(rawReminderPrefs.dailyHour || "")) ? rawReminderPrefs.dailyHour : "09:00",
      lastDailyDate: isValidDateKey(rawReminderPrefs.lastDailyDate) ? rawReminderPrefs.lastDailyDate : ""
    },
    habits: Array.isArray(raw.habits) ? raw.habits.filter(h => h && typeof h.title === "string").slice(0, 100).map(h => ({
      id: String(h.id || uid()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || uid(),
      title: h.title.trim().slice(0, 120),
      days: Array.isArray(h.days) ? [...new Set(h.days.filter(isValidDateKey))].slice(-3660) : []
    })) : [],
    focusHistory: Array.isArray(raw.focusHistory) ? raw.focusHistory.filter(x => x && typeof x === "object" && isValidDateKey(x.date)).slice(0, 500).map(x => ({ date: x.date, minutes: Math.min(480, Math.max(1, Number(x.minutes) || 25)), taskId: String(x.taskId || "").slice(0, 80), title: String(x.title || "").slice(0, 500) })) : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications.filter((item) => item && typeof item === "object").slice(0, 60) : [],
    streak: {
      ...state.streak,
      ...rawStreak,
      shieldsLeft: Math.max(0, Math.min(100, Number(rawStreak.shieldsLeft ?? state.streak.shieldsLeft) || 0)),
      bestStreak: Math.min(36500, Math.max(0, Number.isFinite(Number(rawStreak.bestStreak)) ? Number(rawStreak.bestStreak) : 0)),
      selectedDate: isValidDateKey(rawStreak.selectedDate) ? rawStreak.selectedDate : localDateKey(),
      activity: Object.fromEntries(Object.entries(rawStreak.activity && typeof rawStreak.activity === "object" && !Array.isArray(rawStreak.activity) ? rawStreak.activity : {})
        .filter(([key, value]) => isValidDateKey(key) && value && typeof value === "object")
        .map(([key, value]) => [key, {
          tasks: Math.max(0, Number(value.tasks) || 0),
          focusMin: Math.max(0, Number(value.focusMin) || 0),
          note: String(value.note || "").slice(0, 1000)
        }])),
      shields: Object.fromEntries(Object.entries(rawStreak.shields && typeof rawStreak.shields === "object" && !Array.isArray(rawStreak.shields) ? rawStreak.shields : {})
        .filter(([key, value]) => isValidDateKey(key) && Boolean(value))
        .map(([key]) => [key, true]))
    },
    collapsedSegments: raw.collapsedSegments && typeof raw.collapsedSegments === "object" ? raw.collapsedSegments : {},
    tracks: validTracks,
    activeTrackId: validTracks.some((track) => track.id === raw.activeTrackId) ? raw.activeTrackId : validTracks[0].id
  };
}

export function replaceState(next) {
  const normalized = validateAndNormalize(next);
  if (!normalized) return false;
  Object.assign(state, normalized);
  return true;
}

export function saveState(opts = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (!opts?.silentSync && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cadence:state-saved"));
    }
  } catch {
    toast("Could not save locally — check browser storage settings.");
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (replaceState(parsed)) {
      saveState({ silentSync: true });
      return true;
    }
    // Preserve profile, theme, and activeView even when no tracks exist yet (e.g. right after signup)
    if (parsed && typeof parsed === "object") {
      if (parsed.profile && typeof parsed.profile === "object") {
        state.profile = {
          name: String(parsed.profile.name || state.profile.name || "").slice(0, 120),
          role: String(parsed.profile.role || state.profile.role || "").slice(0, 160),
          bio: String(parsed.profile.bio || state.profile.bio || "").slice(0, 2000)
        };
      }
      if (parsed.theme === "dark" || parsed.theme === "light") state.theme = parsed.theme;
      if (parsed.activeView) state.activeView = "today";
    }
  } catch {}
  return false;
}

export function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme || "light");
}

export function activeTrack() {
  return state.tracks.find((t) => t.id === state.activeTrackId) || state.tracks[0];
}
