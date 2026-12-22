import { getSupabaseAccessToken, currentAuthUser } from "./supabase-sync.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

let lastAttempt = 0;
async function recordVisit() {
  if (!currentAuthUser() || !navigator.onLine || Date.now() - lastAttempt < 60000) return;
  lastAttempt = Date.now();
  try {
    const token = await getSupabaseAccessToken();
    if (!token) return;
    await fetch(SUPABASE_URL + "/rest/v1/rpc/cadence_record_visit", {
      method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}", signal: AbortSignal.timeout(12000)
    });
  } catch {}
}
export function startVisitPresence() {
  recordVisit();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) recordVisit(); });
  window.addEventListener("online", recordVisit);
  setInterval(() => { if (!document.hidden) recordVisit(); }, 5 * 60 * 1000);
}
