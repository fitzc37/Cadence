import { startGoogleSignIn, hasGoogleStaffSession } from "./google-auth.js";
import { getSupabaseAccessToken, currentAuthUser, clearOAuthSession } from "./supabase-sync.js";
import { initDashboard } from "./staff-dashboard.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

const el = id => document.getElementById(id);
let session = null, factorId = null, role = null;
const status = message => { el("status").textContent = message; };
function screen(name) {
  for (const id of ["login","console"]) el(id).hidden = id !== name;
  el("signout").hidden = !session;
}
async function request(path, body, method = "POST", token = session?.access_token) {
  const res = await fetch(SUPABASE_URL + path, {
    method, headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json",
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
async function loadConsole() {
  const stats = await rpc("cadence_staff_overview");
  el("role-label").textContent = role + " workspace";
  el("identity").textContent = session.user?.email || "Signed in";
  await renderDashboard(role, stats);
  const staff = await rpc("cadence_staff_list");
  el("directory").replaceChildren();
  staff.forEach(s => row(el("directory"), s.email + " · " + s.role));
  el("manage").hidden = el("audit-section").hidden = role !== "developer";
  if (role === "developer") {
    const audit = await rpc("cadence_staff_audit");
    el("audit").replaceChildren();
    audit.forEach(a => row(el("audit"), a.created_at + " · " + a.action + " · " + a.target_id));
  }
  screen("console");
}
el("google-staff-login").addEventListener("click", run(async () => startGoogleSignIn()));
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
