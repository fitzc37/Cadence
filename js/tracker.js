import { saveState, state } from "./state.js";
import { uid } from "./utils.js";
import { CADENCE_TRACK_FUNCTION_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";
import { getSupabaseAccessToken } from "./supabase-sync.js";

export function trackEvent(name, meta = {}) {
  if (!state.analytics.enabled) return;

  const entry = {
    id: uid(),
    userId: state.userId,
    userName: state.profile.name || "Anonymous",
    name,
    meta,
    synced: false,
    at: new Date().toISOString()
  };

  state.analytics.events.unshift(entry);
  state.analytics.events = state.analytics.events.slice(0, 200);
  saveState();

  if (navigator.onLine && state.analytics.webhookUrl) {
    flushAnalyticsQueue();
  }
}

export function recordSessionStart() {
  if (!state.analytics.enabled) return;
  state.analytics.sessions = (state.analytics.sessions || 0) + 1;
  saveState();
  trackEvent("session_started", { online: navigator.onLine });
}

let flushPromise = null;

export function flushAnalyticsQueue() {
  if (flushPromise) return flushPromise;
  flushPromise = flushAnalyticsQueueInternal().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

async function flushAnalyticsQueueInternal() {
  const url = (state.analytics.webhookUrl || "").trim();
  if (!url || !navigator.onLine || !state.analytics.enabled || !state.analytics.shareEnabled) return;

  const pending = state.analytics.events.filter((e) => !e.synced);
  if (!pending.length) return;

  try {
    const headers = { "Content-Type": "application/json" };
    if (url.replace(/\/$/, "") === CADENCE_TRACK_FUNCTION_URL.replace(/\/$/, "")) {
      const accessToken = await getSupabaseAccessToken();
      if (!accessToken) return; // Keep the queue locally until a user signs in.
      headers.apikey = SUPABASE_ANON_KEY;
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        app: "Cadence",
        userId: state.userId,
        profile: state.profile,
        sessions: state.analytics.sessions,
        focusMinutes: state.analytics.focusMinutes,
        events: pending.slice(0, 100)
      })
    });
    if (res.ok) {
      const sentIds = new Set(pending.slice(0, 100).map((event) => event.id));
      state.analytics.events.forEach((event) => {
        if (sentIds.has(event.id)) event.synced = true;
      });
      saveState();
    }
  } catch {}
}
