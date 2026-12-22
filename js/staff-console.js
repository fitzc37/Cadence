import { startGoogleSignIn, hasGoogleStaffSession } from "./google-auth.js";
import { getSupabaseAccessToken, currentAuthUser, clearOAuthSession } from "./supabase-sync.js";
import { initDashboard } from "./staff-dashboard.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

const el = id => document.getElementById(id);
let session = null, role = null, refreshing = false;
const status = message => { el("status").textContent = message; };
function screen(name) {
  for (const id of ["login","console"]) el(id).hidden = id !== name;
  el("signout").hidden = !session;
}
async function request(path, body, method = "POST", token = session?.access_token) {
  if (token) token = await getSupabaseAccessToken();
  const res = await fetch(SUPABASE_URL + path, {
    signal: AbortSignal.timeout(15000), method, headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || data?.msg || data?.error_description || "Request failed");
  return data;
}
const rpc = (name, args = {}) => request("/rest/v1/rpc/" + name, args);
const renderDashboard = initDashboard(rpc);
function run(fn) {
  return async event => {
    event?.preventDefault();
    status("");
    try { await fn(event); } catch (error) { status(error.message || "Connection failed"); }
  };
}
function row(container, text) {
  const item = document.createElement("div");
  item.className = "row"; item.textContent = text; container.append(item);
}
async function loadPresence() {
  const data = await rpc("cadence_staff_presence");
  el("presence-guests").textContent = new Intl.NumberFormat().format(data.guests);
  el("presence-active").textContent = new Intl.NumberFormat().format(data.active_15m);
  el("presence-visitors").textContent = new Intl.NumberFormat().format(data.visitors_30d);
  el("live-status").textContent = "Updated " + new Date().toLocaleTimeString();
}
async function loadConsole() {
  const [stats, staff, audit] = await Promise.all([
    rpc("cadence_staff_overview"),
    rpc("cadence_staff_list"),
    role === "developer" ? rpc("cadence_staff_audit") : Promise.resolve([])
  ]);
  el("role-label").textContent = role + " workspace";
  el("identity").textContent = session.user?.email || "Signed in";
  el("directory").replaceChildren();
  staff.forEach(s => row(el("directory"), s.email + " · " + s.role));
  el("manage").hidden = el("audit-section").hidden = role !== "developer";
  el("audit").replaceChildren();
  audit.forEach(a => row(el("audit"), a.created_at + " · " + a.action + " · " + a.target_id));
  screen("console");
  await Promise.all([
    renderDashboard(role, stats),
    loadPresence().catch(() => { el("live-status").textContent = "Presence unavailable. Apply migration 010."; })
  ]);
}
async function refreshLive() {
  if (!session || document.hidden || refreshing) return;
  refreshing = true;
  try { await loadPresence(); }
  catch { el("live-status").textContent = "Live updates unavailable. Retrying automatically."; }
  finally { refreshing = false; }
}
setInterval(refreshLive, 30000);
async function refreshSummary() {
  if (!session || document.hidden || refreshing) return;
  refreshing = true;
  try {
    const stats = await rpc("cadence_staff_overview");
    await renderDashboard(role, stats, { refresh: true });
  } catch { el("live-status").textContent = "Summary update unavailable. Retrying automatically."; }
  finally { refreshing = false; }
}
setInterval(refreshSummary, 120000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshLive(); });
el("refresh-studio").addEventListener("click", run(async () => {
  if (!session || refreshing) return;
  refreshing = true;
  el("refresh-studio").disabled = true;
  try { await loadConsole(); }
  finally { refreshing = false; el("refresh-studio").disabled = false; }
}));
el("google-staff-login").addEventListener("click", run(async () => {
  el("google-staff-login").disabled = true;
  try { await startGoogleSignIn(); }
  finally { el("google-staff-login").disabled = false; }
}));
async function restoreStaff() {
  try {
    const token = await getSupabaseAccessToken();
    if (!token || !(await hasGoogleStaffSession())) { screen("login"); return; }
    session = {access_token:token,user:currentAuthUser()};
    role = await rpc("cadence_staff_role");
    await loadConsole();
  } catch (error) { screen("login"); status(error.message || "Unable to load Studio."); }
}
restoreStaff();
el("manage-form").addEventListener("submit", run(async e => {
  const data = new FormData(e.target);
  const email = String(data.get("email")).trim();
  const grant = data.get("action") === "grant";
  if (!window.confirm((grant ? "Grant admin access to " : "Revoke admin access from ") + email + "?")) return;
  await rpc("cadence_manage_admin", { p_email: email, p_grant: grant });
  e.target.reset(); await loadConsole(); status("Role change saved.");
}));
el("signout").addEventListener("click", run(async () => {
  try { await request("/auth/v1/logout?scope=local", undefined, "POST"); }
  finally { clearOAuthSession(); location.replace(new URL("./index.html",location.href).href); }
}));
