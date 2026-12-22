import { state } from "./state.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";
import { saveOAuthSession, getSupabaseAccessToken, hydrateProfileFromCloud, pullStateFromCloud } from "./supabase-sync.js";

const verifierKey = "cadence_google_pkce_v1";
const b64url = bytes => btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(""))
  .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
export async function startGoogleSignIn(email = "") {
  const settings = await fetch(SUPABASE_URL + "/auth/v1/settings", {headers:{apikey:SUPABASE_ANON_KEY}});
  if (!settings.ok || !(await settings.json()).external?.google) throw new Error("Google sign-in has not been enabled for this Supabase project yet.");
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
  sessionStorage.setItem(verifierKey,verifier);
  const callback = new URL("./index.html",location.href);
  const url = new URL(SUPABASE_URL + "/auth/v1/authorize");
  url.searchParams.set("provider","google");
  url.searchParams.set("redirect_to",callback.href);
  url.searchParams.set("code_challenge",challenge);
  url.searchParams.set("code_challenge_method","s256");
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) url.searchParams.set("login_hint",email.trim());
  location.assign(url.href);
}
export async function hasGoogleStaffSession() {
  const token = await getSupabaseAccessToken();
  if (!token) return false;
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/cadence_google_staff_session",{
    method:"POST",headers:{apikey:SUPABASE_ANON_KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}
export async function completeGoogleSignIn() {
  const url = new URL(location.href);
  const code = url.searchParams.get("code"), error = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (!code && !error) return;
  const verifier = sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  for (const key of ["code","error","error_code","error_description"]) url.searchParams.delete(key);
  history.replaceState(null,"",url.pathname+url.search+url.hash);
  if (error) throw new Error("Google sign-in was cancelled or failed. Please try again.");
  if (!verifier) throw new Error("Google sign-in expired. Please start again in this tab.");
  const res = await fetch(SUPABASE_URL+"/auth/v1/token?grant_type=pkce",{
    method:"POST",headers:{apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({auth_code:code,code_verifier:verifier})
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error("Could not complete Google sign-in. Please try again.");
  saveOAuthSession(data);
  localStorage.removeItem("cadence_guest_mode_v1");
  if (await hasGoogleStaffSession()) { location.replace(new URL("./staff.html",location.href).href); return; }
  await hydrateProfileFromCloud(data.user);
  if (!state.tracks?.length) { try { await pullStateFromCloud({silent:true}); } catch {} }
}


