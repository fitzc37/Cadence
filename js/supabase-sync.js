import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";
import { replaceState, saveState, state } from "./state.js";
import { localDateKey, toast, uid } from "./utils.js";

const AUTH_STORAGE_KEY = "cadence_supabase_session_v1";

export function isSupabaseConfigured() {
  const keyLooksValid =
    typeof SUPABASE_ANON_KEY === "string" &&
    (SUPABASE_ANON_KEY.startsWith("sb_publishable_") || SUPABASE_ANON_KEY.startsWith("eyJ"));
  return SUPABASE_URL.startsWith("https://") &&
    !SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
    keyLooksValid &&
    !SUPABASE_ANON_KEY.includes("YOUR-SUPABASE-ANON");
}

function getSession() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function setSession(session) {
  try {
    if (session) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    throw new Error("Your browser could not store the secure login session. Check its storage settings.");
  }
}

export function currentAuthUser() {
  return getSession()?.user || null;
}

function getTokenExpiry(session) {
  if (session?.expires_at != null && Number.isFinite(Number(session.expires_at))) return Number(session.expires_at);
  const tokenPart = session?.access_token?.split(".")?.[1];
  if (!tokenPart || typeof atob !== "function") return null;
  try {
    const normalized = tokenPart.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    return Number(payload.exp) || null;
  } catch {
    return null;
  }
}



/**
 * Safely checks whether a stored session is still valid or can be refreshed.
 * Returns { status: "valid" | "none" | "expired" | "offline", user: object | null }.
 * Never wipes local workspace data.
 */
export async function validateStoredSession() {
  const session = getSession();
  if (!session?.access_token) return { status: "none", user: null };

  const expiry = getTokenExpiry(session);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!expiry || expiry > nowSec + 60) {
    // Opportunistically hydrate missing profile fields from session metadata
    const meta = session.user?.user_metadata || {};
    if (!state.profile?.name && (meta.name || meta.display_name)) {
      state.profile.name = String(meta.name || meta.display_name).trim();
    }
    if (!state.profile?.role && (meta.role || meta.role_title)) {
      state.profile.role = String(meta.role || meta.role_title).trim();
    }
    if (!state.profile?.bio && meta.bio) {
      state.profile.bio = String(meta.bio).trim();
    }
    return { status: "valid", user: session.user || null };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    // Allow offline returning user access to their local cached workspace.
    return { status: "offline", user: session.user || null };
  }

  if (!isSupabaseConfigured()) {
    return { status: "expired", user: null };
  }

  try {
    const refreshed = await refreshSession();
    return { status: "valid", user: refreshed?.user || null };
  } catch {
    // refreshSession already cleared the stale token on hard auth failure.
    return { status: "expired", user: null };
  }
}

export async function getSupabaseAccessToken() {
  const session = getSession();
  if (!session?.access_token) return null;
  const expiry = getTokenExpiry(session);
  if (expiry && expiry <= Math.floor(Date.now() / 1000) + 60) {
    const refreshed = await refreshSession();
    return refreshed?.access_token || null;
  }
  return session.access_token;
}

async function readResponse(res) {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { message: text }; }
}

let refreshPromise = null;

async function refreshSession() {
  const session = getSession();
  if (!session?.refresh_token) {
    setSession(null);
    throw new Error("Your cloud session has expired. Sign in again to continue syncing.");
  }
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    const data = await readResponse(res);
    if (!res.ok || !data.access_token) {
      setSession(null);
      throw new Error(data.msg || data.error_description || data.message || "Cloud session expired. Please sign in again.");
    }
    setSession({ access_token: data.access_token, refresh_token: data.refresh_token || session.refresh_token, expires_at: data.expires_at, user: data.user || session.user });
    return getSession();
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

async function authRequest(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(body),
  });
  const data = await readResponse(res);
  if (!res.ok) throw new Error(data.msg || data.error_description || data.message || "Authentication failed");
  if (data.access_token) {
    setSession({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at, user: data.user });
  }
  return data;
}

// Anonymous sessions have their own user ID and can sync under the same owner policies.
export async function signInAnonymously() {
  if (!isSupabaseConfigured()) throw new Error("Guest cloud access is not configured.");
  const existing = currentAuthUser();
  if (existing?.is_anonymous && await getSupabaseAccessToken()) return existing;
  const data = await authRequest("signup", { data: {} });
  if (!data.access_token || !data.user) throw new Error("Guest cloud access is unavailable.");
  return data.user;
}

export async function updateGuestAccount(attributes) {
  const token = await getSupabaseAccessToken();
  if (!token || !currentAuthUser()?.is_anonymous && !currentAuthUser()?.email) {
    throw new Error("Start a cloud guest session first.");
  }
  const redirect = typeof location !== "undefined" ? location.origin + location.pathname : "";
  const res = await fetch(SUPABASE_URL + "/auth/v1/user?redirect_to=" + encodeURIComponent(redirect), {
    method: "PUT", headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(attributes)
  });
  const data = await readResponse(res);
  if (!res.ok) throw new Error(data.msg || data.message || data.error_description || "Could not update account.");
  const session = getSession();
  if (session) setSession({ ...session, user: data.user || data });
  return data.user || data;
}

// Supabase email confirmation links can return an implicit session in the URL fragment.
export async function completeEmailSession() {
  if (typeof location === "undefined") return;
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("access_token"), refresh = params.get("refresh_token");
  if (!token || !refresh) return;
  history.replaceState(null, "", location.pathname + location.search);
  const res = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token }
  });
  const user = await readResponse(res);
  if (!res.ok || !user.id) throw new Error("This confirmation link has expired. Please sign in again.");
  setSession({ access_token: token, refresh_token: refresh, expires_at: Number(params.get("expires_at")) || undefined, user });
  await hydrateProfileFromCloud(user);
  return params.get("type") === "recovery";
}

/** Sync profile attributes directly to Supabase `profiles` table (non-blocking helper). */
export async function syncProfileToCloud(profile = {}) {
  const user = currentAuthUser();
  if (!user || !isSupabaseConfigured() || !navigator.onLine) return false;
  const cleanName = String(profile.name || state.profile?.name || "").trim().slice(0, 120);
  const cleanRole = String(profile.role || state.profile?.role || "").trim().slice(0, 160);
  const cleanBio = String(profile.bio || state.profile?.bio || "").trim().slice(0, 2000);
  if (!cleanName && !cleanRole && !cleanBio) return false;
  try {
    await restRequest("profiles", {
      method: "POST",
      query: "?on_conflict=id",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: {
        id: user.id,
        display_name: cleanName || "Owner",
        role_title: cleanRole || "Independent",
        bio: cleanBio,
        theme: state.theme || "light"
      }
    });
    return true;
  } catch {
    // Non-fatal if profiles table policy/row isn't ready yet; user_metadata is still saved.
    return false;
  }
}

/** Hydrate local state.profile from Supabase user_metadata and profiles row. */
export async function hydrateProfileFromCloud(user = null) {
  const activeUser = user || currentAuthUser();
  const meta = activeUser?.user_metadata || {};
  const metaName = String(meta.name || meta.display_name || "").trim();
  const metaRole = String(meta.role || meta.role_title || "").trim();
  const metaBio = String(meta.bio || "").trim();

  const isDefaultName = (v) => !v || v === "Owner" || v === "Your profile";
  const isDefaultRole = (v) => !v || v === "Independent" || v === "Personal account";

  if (!isDefaultName(metaName)) state.profile.name = metaName;
  if (!isDefaultRole(metaRole)) state.profile.role = metaRole;
  if (metaBio) state.profile.bio = metaBio;

  let shouldPushMeta = false;
  if (activeUser && isSupabaseConfigured() && navigator.onLine) {
    try {
      const rows = await restRequest("profiles", { query: `?id=eq.${activeUser.id}&select=display_name,role_title,bio` });
      const prof = rows?.[0];
      const dbName = String(prof?.display_name || "").trim();
      const dbRole = String(prof?.role_title || "").trim();
      const dbBio = String(prof?.bio || "").trim();

      // Only let DB values replace metadata if DB has a real (non-default) value
      if (!isDefaultName(dbName)) state.profile.name = dbName;
      else if (!isDefaultName(metaName)) shouldPushMeta = true;

      if (!isDefaultRole(dbRole)) state.profile.role = dbRole;
      else if (!isDefaultRole(metaRole)) shouldPushMeta = true;

      if (dbBio) state.profile.bio = dbBio;
      else if (metaBio) shouldPushMeta = true;

      if (shouldPushMeta || !prof) {
        await syncProfileToCloud(state.profile);
      }
    } catch {
      // Keep metadata values if profile table query fails offline or before first sync.
    }
  }
  saveState({ silentSync: true });
}

export async function signUpWithEmail(email, password, nameOrProfile = "") {
  const profile = typeof nameOrProfile === "object" && nameOrProfile !== null
    ? nameOrProfile
    : { name: String(nameOrProfile || "") };
  const cleanName = String(profile.name || "").trim().slice(0, 120);
  const cleanRole = String(profile.role || "").trim().slice(0, 160);
  const cleanBio = String(profile.bio || "").trim().slice(0, 2000);

  const redirect = typeof location !== "undefined" ? location.origin + location.pathname : "";
  const data = await authRequest("signup?redirect_to=" + encodeURIComponent(redirect), {
    email,
    password,
    data: {
      name: cleanName,
      display_name: cleanName,
      role: cleanRole,
      role_title: cleanRole,
      bio: cleanBio
    }
  });

  // Immediately update local app profile so user doesn't need to visit Settings
  state.profile = {
    name: cleanName || state.profile.name || "",
    role: cleanRole || state.profile.role || "",
    bio: cleanBio || state.profile.bio || ""
  };
  saveState();

  if (data?.access_token) {
    await syncProfileToCloud(state.profile);
  }

  toast("Account created. Check email if confirmation is enabled.");
  return data;
}

export async function signInWithEmail(email, password) {
  const data = await authRequest("token?grant_type=password", { email, password });
  await hydrateProfileFromCloud(data?.user);
  // If signing into a fresh/empty local workspace, automatically pull saved cloud plans & streak
  if (!state.tracks?.length && navigator.onLine && isSupabaseConfigured()) {
    try {
      await pullStateFromCloud({ silent: true });
    } catch {
      // Non-fatal: new accounts may have zero cloud tracks yet.
    }
  }
  toast("Signed in to Cadence Cloud.");
  return data;
}



/**
 * Triggers a Supabase password-recovery email.
 * Does not disclose whether the address is registered.
 */
export async function resetPasswordForEmail(email) {
  if (!isSupabaseConfigured()) {
    throw new Error("Cloud accounts are not configured yet.");
  }
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(redirectTo ? { email, redirect_to: redirectTo } : { email })
  });
  if (!res.ok) {
    const data = await readResponse(res);
    // Avoid exposing account existence; only surface network/rate/config issues.
    if (res.status === 429) {
      throw new Error("Too many reset requests. Please wait a minute and try again.");
    }
    if (res.status >= 500) {
      throw new Error(data.msg || data.message || "Password recovery is temporarily unavailable.");
    }
  }
  return { sent: true };
}

export async function signOutCloud() {
  const session = getSession();
  setSession(null); // Log out locally even when the device is offline.
  if (session?.access_token && isSupabaseConfigured() && navigator.onLine) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.access_token}`
        }
      });
    } catch {}
  }
  toast("Signed out of cloud sync.");
}

async function restRequest(table, { method = "GET", query = "", body = null, prefer = "", retry = true } = {}) {
  let session = getSession();
  if (!session?.access_token) throw new Error("Sign in first to use cloud sync.");
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${session.access_token}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    method,
    headers,
    body: body === null ? null : JSON.stringify(body),
  });
  if (res.status === 401 && retry) {
    session = await refreshSession();
    return restRequest(table, { method, query, body, prefer, retry: false });
  }
  if (!res.ok) {
    const data = await readResponse(res);
    const error = new Error(data.message || data.msg || data.error || data.details || `Supabase request failed (${res.status})`);
    error.status = res.status; throw error;
  }
  if (res.status === 204) return null;
  return readResponse(res);
}

function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v || ""));
}

function ensureCloudUuid(value) {
  if (isUuid(value)) return value;
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  throw new Error("This browser cannot create secure cloud IDs. Open Cadence over HTTPS or localhost.");
}

let autoSyncTimer = null;
let syncInFlight = false;
let saveRevision = 0;
let cloudSyncStatus = { state: "idle", at: null, message: "" };

export function getCloudSyncStatus() {
  return { ...cloudSyncStatus };
}

function emitSyncStatus(nextState, message = "") {
  cloudSyncStatus = {
    state: nextState,
    at: nextState === "synced" ? Date.now() : cloudSyncStatus.at,
    message: String(message || "")
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("cadence:sync-status", { detail: { ...cloudSyncStatus } }));
  }
}

export function scheduleCloudAutoSync(delayMs = 2500) {
  if (typeof window === "undefined") return;
  if (!navigator.onLine) {
    emitSyncStatus("offline", "You're offline. Changes are saved locally.");
    return;
  }
  if (!isSupabaseConfigured() || !currentAuthUser()) {
    emitSyncStatus("local", "Local-only workspace.");
    return;
  }
  if (!state.tracks?.length) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    if (syncInFlight || !navigator.onLine || !currentAuthUser() || !state.tracks?.length) return;
    pushStateToCloud({ silent: true }).catch(() => {});
  }, delayMs);
}

if (typeof window !== "undefined") {
  window.addEventListener("cadence:state-saved", () => { saveRevision++; scheduleCloudAutoSync(2500); });
  window.addEventListener("online", () => {
    if (!isSupabaseConfigured() || !currentAuthUser()) {
      emitSyncStatus("local", "Local-only workspace.");
      return;
    }
    scheduleCloudAutoSync(1000);
  });
  window.addEventListener("offline", () => {
    emitSyncStatus("offline", "You're offline. Changes are saved locally.");
  });
}

const sessionRevisions = new Map();
function revisionKey(userId) { return `cadence_cloud_revision_v1_${userId}`; }
function readRevision(userId) {
  if (sessionRevisions.has(userId)) return sessionRevisions.get(userId);
  let revision = 0;
  try { revision = Number(localStorage.getItem(revisionKey(userId))) || 0; } catch {}
  sessionRevisions.set(userId, revision);
  return revision;
}
function writeRevision(userId, revision) {
  sessionRevisions.set(userId, revision);
  try { localStorage.setItem(revisionKey(userId), String(revision)); } catch {}
}

export async function pushStateToCloud({ silent = false, force = false } = {}) {
  if (!isSupabaseConfigured()) {
    if (!silent) toast("Add your Supabase URL and publishable key in js/supabase-config.js first.");
    return false;
  }
  const user = currentAuthUser();
  if (!user) {
    if (!silent) toast("Sign in first to push data to Supabase.");
    return false;
  }
  if (!navigator.onLine) {
    emitSyncStatus("offline", "You're offline. Changes are saved locally.");
    if (!silent) toast("You're offline. Changes stay saved on this device.");
    return false;
  }
  if (syncInFlight) return false;
  syncInFlight = true;
  emitSyncStatus("syncing", "Syncing to Cadence Cloud…");
  try {

  // Assign stable cloud IDs before taking the upload snapshot.
  for (const track of state.tracks) {
    const oldId = track.id;
    track.id = ensureCloudUuid(track.id);
    if (state.activeTrackId === oldId) state.activeTrackId = track.id;
    for (const task of track.tasks || []) task.id = ensureCloudUuid(task.id);
  }
  saveState({ silentSync: true });
  const revision = saveRevision;
  const idMap = new Map();
  const cloudTracks = state.tracks.map((track) => {
    const cloudTrackId = ensureCloudUuid(track.id);
    idMap.set(track.id, cloudTrackId);
    return {
      ...track,
      id: cloudTrackId,
      tasks: (track.tasks || []).map((task) => ({ ...task, id: ensureCloudUuid(task.id) }))
    };
  });
  const cloudActiveTrackId = idMap.get(state.activeTrackId) || state.activeTrackId;
  const payload = {
    activeTrackId: cloudActiveTrackId,
    theme: state.theme || "light",
    profile: {
      name: state.profile.name || "Owner",
      role: state.profile.role || "Independent",
      bio: state.profile.bio || ""
    },
    tracks: cloudTracks,
    streak: state.streak || {}
  };

  payload.focusHistory = structuredClone(state.focusHistory || []);
  payload.habits = structuredClone(state.habits || []);
  payload.expectedRevision = readRevision(user.id);
  payload.forceSync = force;
  try {
    const result = await restRequest("rpc/sync_cadence_workspace_v2", { method: "POST", body: { p_payload: payload } });
    if (Number.isFinite(Number(result?.revision))) writeRevision(user.id, result.revision);
  } catch (error) {
    if (error.status === 404) throw new Error("Apply Supabase migration 004 before syncing this version.");
    throw error;
  }

  const collapsed = { ...(state.collapsedSegments || {}) };
  for (const [oldId, newId] of idMap) {
    if (oldId === newId) continue;
    for (const [key, value] of Object.entries(collapsed)) {
      if (key.startsWith(`${oldId}_`)) {
        collapsed[`${newId}${key.slice(oldId.length)}`] = value;
        delete collapsed[key];
      }
    }
  }
  // Never replace edits made while the request was in flight.
  if (saveRevision !== revision) {
    emitSyncStatus("pending", "New changes are waiting to sync.");
    return true;
  }
  state.tracks = cloudTracks;
  state.activeTrackId = cloudActiveTrackId;
  state.collapsedSegments = collapsed;
    saveState({ silentSync: true });
    emitSyncStatus("synced", "All changes synced to Cadence Cloud.");
    if (!silent) toast("Workspace safely synced to Supabase.");
    return true;
  } catch (err) {
    emitSyncStatus(
      navigator.onLine ? "error" : "offline",
      err?.message || "Cloud sync failed."
    );
    throw err;
  } finally {
    syncInFlight = false;
    if (saveRevision !== revision) scheduleCloudAutoSync(1000);
  }
}

export async function pullStateFromCloud({ silent = false } = {}) {
  if (!isSupabaseConfigured()) {
    if (!silent) toast("Add your Supabase URL & anon key in js/supabase-config.js first.");
    return false;
  }
  const user = currentAuthUser();
  if (!user) {
    if (!silent) toast("Sign in first to pull data from Supabase.");
    return false;
  }

  const [profiles, tracks, tasks, rewards, streakDays] = await Promise.all([
    restRequest("profiles", { query: `?id=eq.${user.id}` }),
    restRequest("tracks", { query: `?user_id=eq.${user.id}&order=created_at.asc` }),
    restRequest("tasks", { query: `?user_id=eq.${user.id}&order=position.asc` }),
    restRequest("segment_rewards", { query: `?user_id=eq.${user.id}` }),
    restRequest("streak_days", { query: `?user_id=eq.${user.id}` }),
  ]);

  if (!tracks?.length) { if (!silent) toast("No cloud tracks found yet for this account."); return false; }

  const prof = profiles?.[0];
  const activity = {};
  const shields = {};
  for (const row of streakDays || []) {
    activity[row.day_key] = {
      tasks: row.tasks_done || 0,
      focusMin: row.focus_minutes || 0,
      note: row.note || "",
    };
    if (row.shielded) shields[row.day_key] = true;
  }

  const hydratedTracks = tracks.map((tr) => {
    const tTasks = (tasks || [])
      .filter((x) => x.track_id === tr.id)
      .map((x) => ({
        id: x.id || uid(),
        title: x.title,
        type: x.task_type || "core",
        segment: x.segment_num || 1,
        done: Boolean(x.done),
        details: x.cadence_details,
      }));

    const tRewards = {};
    const tClaimed = {};
    for (const r of (rewards || []).filter((x) => x.track_id === tr.id)) {
      tRewards[r.segment_num] = r.reward_text || "";
      if (r.claimed) tClaimed[r.segment_num] = true;
    }

    return {
      id: tr.id,
      focusId: tr.focus_id || "custom",
      title: tr.title,
      startDate: tr.start_date,
      durationWeeks: tr.duration_weeks || 8,
      segmentWeeks: tr.segment_weeks || 2,
      hoursPerWeek: tr.hours_per_week || 6,
      rewardEvery: tr.reward_every ?? 1,
      tasks: tTasks,
      rewards: tRewards,
      claimed: tClaimed,
    };
  });

  const nextState = {
    ...state,
    theme: prof?.theme || state.theme,
    profile: {
      name: prof?.display_name || state.profile.name,
      role: prof?.role_title || state.profile.role,
      bio: prof?.bio || state.profile.bio,
    },
    habits: Array.isArray(prof?.cadence_preferences?.habits) ? prof.cadence_preferences.habits : [],
    focusHistory: Array.isArray(prof?.cadence_preferences?.focusHistory) ? prof.cadence_preferences.focusHistory : [],
    tracks: hydratedTracks,
    activeTrackId: hydratedTracks.some((track) => track.id === prof?.active_track_id) ? prof.active_track_id : hydratedTracks[0].id,
    streak: {
      activity,
      shields,
      shieldsLeft: prof?.shields_left ?? 2,
      bestStreak: prof?.best_streak ?? 0,
      selectedDate: localDateKey(),
    },
  };

  if (replaceState(nextState)) {
    writeRevision(user.id, prof?.cadence_revision || 0);
    saveState({ silentSync: true });
    emitSyncStatus("synced", "Pulled latest changes from Cadence Cloud.");
    if (!silent) toast("Pulled latest data from Supabase.");
    return true;
  }
  return false;
}

export function saveOAuthSession(data) {
  setSession({access_token:data.access_token,refresh_token:data.refresh_token,
    expires_at:data.expires_at || Math.floor(Date.now()/1000)+(data.expires_in || 3600),user:data.user});
}

export function clearOAuthSession() { setSession(null); }
