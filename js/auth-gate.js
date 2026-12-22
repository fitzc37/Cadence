import { startGoogleSignIn } from "./google-auth.js";
import {
  currentAuthUser,
  isSupabaseConfigured,
  resetPasswordForEmail,
  signInAnonymously,
  signInWithEmail,
  signUpWithEmail,
  validateStoredSession,
  updateGuestAccount
} from "./supabase-sync.js";
import { loadState, saveState, state } from "./state.js";

export const GUEST_KEY = "cadence_guest_mode_v1";
export const PERMISSIONS_KEY = "cadence_permissions_seen_v1";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function gateRoot() {
  let root = document.getElementById("entryGate");
  if (!root) {
    root = document.createElement("div");
    root.id = "entryGate";
    root.className = "entry-gate";
    root.setAttribute("aria-live", "polite");
    document.body.prepend(root);
  }
  return root;
}

async function dismissGate(root) {
  const duration = prefersReducedMotion() ? 40 : 280;
  root.style.pointerEvents = "none";
  root.classList.add("is-leaving");
  await wait(duration);
  root.classList.add("hidden");
  root.classList.remove("is-leaving");
  root.style.pointerEvents = "";
  root.innerHTML = "";
}

function setSplashProgress(root, fraction, label) {
  const bar = root.querySelector("#splashProgressBar");
  const status = root.querySelector("#splashStatusLabel");
  if (bar) bar.style.transform = `scaleX(${Math.max(0.08, Math.min(1, fraction))})`;
  if (status && label) status.textContent = label;
}

function renderSplash(root) {
  root.innerHTML = `
    <section class="cadence-splash" aria-label="Loading Cadence">
      <div class="splash-backdrop" aria-hidden="true"></div>
      <div class="splash-orbit orbit-one" aria-hidden="true"></div>
      <div class="splash-orbit orbit-two" aria-hidden="true"></div>
      <div class="splash-particles" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
      </div>
      <div class="splash-content">
        <div class="splash-mark" aria-hidden="true">
          <svg class="splash-mark-svg" viewBox="0 0 88 88" fill="none">
            <defs>
              <linearGradient id="cadenceLogoBg" x1="0" y1="0" x2="88" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#495fe0" />
                <stop offset="100%" stop-color="#3042c0" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="84" height="84" rx="22" fill="url(#cadenceLogoBg)" />
            <rect x="2" y="2" width="84" height="84" rx="22" stroke="rgba(255,255,255,0.22)" stroke-width="1.5" class="splash-rect-draw" />
            <g transform="translate(17 17) scale(2.25)">
              <polyline class="splash-pulse-draw" points="22 12 18 12 15 21 9 3 6 12 2 12" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
            </g>
          </svg>
          <span class="splash-mark-sheen"></span>
        </div>
        <p class="splash-kicker">CADENCE PLANNER</p>
        <h1 class="splash-title">Make every moment <em>count.</em></h1>
        <p class="splash-caption">Your goals. Your rhythm. Your progress.</p>
        <div class="splash-loader" role="progressbar" aria-label="Initializing Cadence" aria-valuemin="0" aria-valuemax="100">
          <span id="splashProgressBar"></span>
        </div>
        <small id="splashStatusLabel">Checking local workspace</small>
      </div>
      <div class="splash-bottom" aria-hidden="true">PLAN WITH PURPOSE <b>·</b> MOVE WITH MOMENTUM</div>
    </section>
  `;
}

function eyeIcon(visible) {
  if (visible) {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
}

function passwordField({ id, name, label, autocomplete, placeholder, minLength = 8 }) {
  return `
    <label for="${id}">${safeText(label)}
      <div class="auth-pw-wrap">
        <input id="${id}" name="${name}" type="password" autocomplete="${autocomplete}" placeholder="${safeText(placeholder)}" ${minLength ? `minlength="${minLength}"` : ""} required />
        <button type="button" class="auth-pw-toggle" data-toggle-pw="${id}" aria-label="Show password" aria-pressed="false">
          ${eyeIcon(false)}
        </button>
      </div>
    </label>
  `;
}

function bindPasswordToggles(root) {
  root.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = root.querySelector(`#${btn.dataset.togglePw}`);
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
      btn.innerHTML = eyeIcon(show);
      input.focus();
    });
  });
}

function setAuthMessage(el, text, kind = "error") {
  if (!el) return;
  el.textContent = text;
  el.classList.remove("visible", "is-error", "is-success", "is-info");
  if (text) {
    el.classList.add("visible", `is-${kind}`);
  }
}

function renderAuth(root, { mode = "signin", message = "", onDone = null } = {}) {
  let signup = mode === "signup";
  function draw() {
    root.innerHTML = `
      <section class="entry-screen auth-screen" aria-label="Cadence account access">
        <div class="entry-glow entry-glow-a" aria-hidden="true"></div>
        <div class="entry-glow entry-glow-b" aria-hidden="true"></div>
        <div class="auth-layout">
          <div class="auth-story">
            <div class="entry-brand"><span class="entry-brand-mark" aria-hidden="true">∿</span><span>CADENCE</span></div>
            <div class="auth-story-copy"><span class="entry-eyebrow">STRUCTURED PROGRESS</span><h1>Make every<br>moment <em>count.</em></h1><p>Build your goals, track your progress, and access your workspace.</p></div>
            <div class="auth-orbit-art" aria-hidden="true"><span class="art-ring ring-a"></span><span class="art-ring ring-b"></span></div>
          </div>
          <div class="auth-panel-wrap"><div class="auth-panel">
            <span class="entry-eyebrow">WELCOME TO CADENCE</span>
            <h2>${signup ? "Create an account" : "Sign in"}</h2>
            <div class="auth-mode-switch" aria-label="Account options">
              <button type="button" data-auth-mode="signin" aria-pressed="${!signup}">Sign in</button>
              <button type="button" data-auth-mode="signup" aria-pressed="${signup}">Create account</button>
            </div>
            <form id="email-entry-form" class="auth-form">
              ${signup ? `<label for="entry-name">Name<input id="entry-name" name="name" autocomplete="name" maxlength="120" required></label>
              <label for="entry-role">Role or title<input id="entry-role" name="role" maxlength="160"></label>
              <label for="entry-bio">Why this matters to you<textarea id="entry-bio" name="bio" maxlength="2000" rows="2"></textarea></label>` : ""}
              <label for="entry-email">Email address<input id="entry-email" name="email" type="email" autocomplete="email" required></label>
              ${passwordField({id:"entry-password", name:"password", label:"Password", autocomplete:signup ? "new-password" : "current-password", placeholder:"Enter password", minLength:signup ? 8 : 0})}
              ${signup ? "" : '<button type="button" class="auth-reset" id="entry-reset">Forgot password?</button>'}
              <p class="auth-message" id="entry-message" role="status"></p>
              <button type="submit" class="entry-primary">${signup ? "Create account" : "Sign in"} <span aria-hidden="true">→</span></button>
            </form>
            <div class="auth-divider"><span>OR</span></div>
            <button type="button" class="entry-guest" id="google-entry">Continue with Google</button>
            <button type="button" class="entry-guest" id="guest-entry">Continue as Guest</button>
            <button type="button" class="entry-guest" id="local-entry" hidden>Continue on this device only</button>
            <p class="auth-footnote">Guests can enter without an email. Keep this browser to retain guest access. <a href="./privacy.html" target="_blank" rel="noopener">Privacy &amp; support</a> · <a href="./staff.html">Cadence Studio</a></p>
          </div></div>
        </div>
      </section>`;
    const status = root.querySelector("#entry-message");
    if (localStorage.getItem(GUEST_KEY) === "true") root.querySelector("#local-entry").hidden = false;
    const finish = async () => {
      state.activeView = "today";
      saveState();
      if (localStorage.getItem(PERMISSIONS_KEY) === "true") {
        await dismissGate(root);
        onDone?.();
      } else showPermissions(root, onDone);
    };
    root.querySelectorAll("[data-auth-mode]").forEach(button => button.addEventListener("click", () => {
      signup = button.dataset.authMode === "signup";
      draw();
    }));
    bindPasswordToggles(root);
    root.querySelector("#email-entry-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const button = event.currentTarget.querySelector("[type=submit]");
      button.disabled = true;
      try {
        const result = signup
          ? await signUpWithEmail(String(form.get("email")).trim(), String(form.get("password")), {
            name: form.get("name"), role: form.get("role"), bio: form.get("bio")
          })
          : await signInWithEmail(String(form.get("email")).trim(), String(form.get("password")));
        if (!result.access_token) {
          setAuthMessage(status, "Check your email to confirm your account, then sign in.", "info");
          return;
        }
        localStorage.removeItem(GUEST_KEY);
        await finish();
      } catch (error) { setAuthMessage(status, error.message || "Account access failed."); }
      finally { button.disabled = false; }
    });
    root.querySelector("#entry-reset")?.addEventListener("click", async event => {
      const email = root.querySelector("#entry-email");
      if (!email.reportValidity()) return;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await resetPasswordForEmail(email.value.trim());
        setAuthMessage(status, "If the address is registered, a recovery email will arrive shortly.", "info");
      } catch (error) { setAuthMessage(status, error.message); }
      finally { button.disabled = false; }
    });
    root.querySelector("#google-entry").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try { await startGoogleSignIn(root.querySelector("#entry-email").value); }
      catch (error) { setAuthMessage(status, error.message); button.disabled = false; }
    });
    root.querySelector("#guest-entry").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await signInAnonymously();
        localStorage.setItem(GUEST_KEY, "true");
        localStorage.removeItem("cadence_local_guest_v1");
        await finish();
      } catch (error) {
        setAuthMessage(status, "Cloud guest access is unavailable. You can continue on this device only.");
        root.querySelector("#local-entry").hidden = false;
        button.disabled = false;
      }
    });
    root.querySelector("#local-entry").addEventListener("click", async () => {
      localStorage.setItem(GUEST_KEY, "true");
      localStorage.setItem("cadence_local_guest_v1", "true");
      await finish();
    });
    if (message) setAuthMessage(status, message, "info");
  }
  draw();
}

export function showPasswordRecovery() {
  const root = gateRoot();
  root.classList.remove("hidden", "is-leaving");
  root.innerHTML = `
    <section class="entry-screen auth-screen"><div class="auth-panel">
      <span class="entry-eyebrow">ACCOUNT RECOVERY</span><h2>Set a new password</h2>
      <form id="recovery-form" class="auth-form">
        ${passwordField({id:"recovery-password", name:"password", label:"New password", autocomplete:"new-password", placeholder:"At least 8 characters"})}
        <p id="recovery-status" class="auth-message" role="status"></p>
        <button class="entry-primary" type="submit">Save password</button>
      </form>
    </div></section>`;
  bindPasswordToggles(root);
  return new Promise(resolve => {
    root.querySelector("#recovery-form").addEventListener("submit", async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("[type=submit]");
      button.disabled = true;
      try {
        await updateGuestAccount({ password: root.querySelector("#recovery-password").value });
        await dismissGate(root);
        resolve();
      } catch (error) {
        setAuthMessage(root.querySelector("#recovery-status"), error.message);
        button.disabled = false;
      }
    });
  });
}

async function showPermissions(root, onDone = null) {
  const supported = "Notification" in window && window.isSecureContext;
  const permission = supported ? Notification.permission : "unsupported";
  const labels = { granted:"On", denied:"Blocked", default:"Off", unsupported:"Unavailable" };
  let localSaving = true;
  try { localStorage.setItem("cadence_storage_check","1"); localStorage.removeItem("cadence_storage_check"); }
  catch { localSaving = false; }
  root.innerHTML = `
    <section class="entry-screen permission-screen" aria-label="Set up your planner">
      <div class="entry-glow entry-glow-a" aria-hidden="true"></div>
      <div class="entry-glow entry-glow-b" aria-hidden="true"></div>
      <div class="permission-card">
        <div class="entry-brand permission-brand"><span class="entry-brand-mark" aria-hidden="true">∿</span><span>CADENCE</span></div>
        <span class="entry-eyebrow">YOUR PREFERENCES</span>
        <h1>Make Cadence yours.</h1>
        <p class="permission-intro">Choose how you’d like to use your planner. You can continue without turning on notifications.</p>
        <div class="permission-list">
          <div class="permission-option">
            <div class="permission-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4"/></svg></div>
            <div class="permission-copy">
              <div class="permission-copy-head"><strong>Device notifications</strong><span class="permission-status-pill ${permission === "granted" ? "is-granted" : permission === "denied" ? "is-denied" : "is-optional"}" id="notifStatusPill">${labels[permission]}</span></div>
              <span>See reminders and timer alerts from Cadence when it’s running. Optional.</span>
              <small id="notificationState">${permission === "denied" ? "Change this in your browser’s site settings." : permission === "unsupported" ? "This browser or connection doesn’t support notifications." : "You can change this later in Notifications."}</small>
            </div>
            <button type="button" class="permission-action" id="enableNotifications" ${permission !== "default" ? "disabled" : ""}>${permission === "granted" ? "Enabled" : "Turn on"}</button>
          </div>
          <div class="permission-option permission-muted">
            <div class="permission-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 14h18M7 16.5h2"/></svg></div>
            <div class="permission-copy">
              <div class="permission-copy-head"><strong>Saving your plans</strong><span class="permission-status-pill is-muted">Device storage</span></div>
              <span>${localSaving ? "Cadence saves a copy in this browser. Sign in to sync your plans across devices." : "Browser storage is unavailable. Allow site storage in your browser to save plans on this device."}</span>
              <small>No file or folder access is requested.</small>
            </div>
          </div>
        </div>
        <p class="permission-note" id="permissionNote" role="status" aria-live="polite">Cadence doesn’t need your location or maps access.</p>
        <button type="button" class="entry-primary permission-continue" id="continueToCadence">Continue to planner <span aria-hidden="true">→</span></button>
      </div>
    </section>`;
  const enable = root.querySelector("#enableNotifications");
  const pill = root.querySelector("#notifStatusPill");
  const note = root.querySelector("#permissionNote");
  enable.addEventListener("click", async () => {
    enable.disabled = true;
    try {
      const result = await Notification.requestPermission();
      pill.textContent = labels[result] || "Off";
      pill.className = "permission-status-pill " + (result === "granted" ? "is-granted" : result === "denied" ? "is-denied" : "is-optional");
      state.reminderPrefs.browserEnabled = result === "granted";
      saveState();
      note.textContent = result === "granted" ? "Device notifications are on." : result === "denied" ? "Notifications are blocked. You can change this in your browser’s site settings." : "Notifications are off. You can turn them on later.";
      enable.textContent = result === "granted" ? "Enabled" : "Turn on";
      enable.disabled = result !== "default";
    } catch {
      note.textContent = "Your browser couldn’t open the notification prompt. You can continue without it.";
      enable.disabled = false;
    }
  });
  root.querySelector("#continueToCadence").addEventListener("click", async () => {
    try { localStorage.setItem(PERMISSIONS_KEY, "true"); } catch {}
    await dismissGate(root);
    if (typeof onDone === "function") onDone();
    window.dispatchEvent(new CustomEvent("cadence:entry-complete"));
  });
}

/**
 * To Allow opening the Sign-in / Create-account screen from Settings
 * without discarding local workspace data.
 */
export function openAuthGate({ mode = "signin", message = "", messageKind = "info" } = {}) {
  const root = gateRoot();
  root.classList.remove("hidden", "is-leaving");
  return new Promise((resolve) => {
    renderAuth(root, {
      mode,
      message,
      messageKind,
      onDone: () => resolve()
    });
  });
}



/**
 * Runs the Cadence entry sequence:
 * Welcome / Loader -> (Auth if needed) -> (Permissions if first run) -> App.
 * Returning authenticated users and returning guests go straight into the workspace.
 */
export async function runEntryFlow() {
  const root = gateRoot();
  root.classList.remove("hidden", "is-leaving");
  renderSplash(root);

  const startedAt = Date.now();
  const minSplashMs = prefersReducedMotion() ? 150 : 700;

  // Step 1: Load local workspace metadata immediately without blocking UI
  setSplashProgress(root, 0.25, "Checking local workspace");
  const hasWorkspace = loadState();

  // Smoothly advance loader progress bar across the 3-second window
  let progressTimer = null;
  const barUpdate = () => {
    const frac = Math.min(0.92, (Date.now() - startedAt) / minSplashMs);
    if (frac >= 0.72) {
      setSplashProgress(root, frac, "Preparing your dashboard");
    } else if (frac >= 0.38) {
      setSplashProgress(root, frac, "Checking session");
    } else {
      setSplashProgress(root, Math.max(0.25, frac), "Checking local workspace");
    }
  };
  progressTimer = setInterval(barUpdate, 80);

  // Step 2: Validate stored Supabase session in parallel with a tight cap so it never stalls entry
  let sessionResult = { status: currentAuthUser() ? "offline" : "none", user: currentAuthUser() };
  try {
    sessionResult = await Promise.race([
      validateStoredSession(),
      wait(Math.max(1200, minSplashMs)).then(() => ({
        status: currentAuthUser() ? "offline" : "none",
        user: currentAuthUser()
      }))
    ]);
  } catch {
    sessionResult = { status: "none", user: null };
  }

  // Keep Notification preference aligned with browser reality
  if (hasWorkspace && "Notification" in window) {
    if (Notification.permission === "denied" && state.reminderPrefs?.browserEnabled) {
      state.reminderPrefs.browserEnabled = false;
      saveState();
    }
  }

  // Step 3: Wait out remaining splash duration cleanly for exact 3s experience
  const elapsed = Date.now() - startedAt;
  if (elapsed < minSplashMs) {
    await wait(minSplashMs - elapsed);
  }
  clearInterval(progressTimer);

  const hasAccount = sessionResult.status === "valid" || sessionResult.status === "offline";
  const isGuest = localStorage.getItem(GUEST_KEY) === "true" &&
    (Boolean(currentAuthUser()) || localStorage.getItem("cadence_local_guest_v1") === "true");
  const seenPermissions = localStorage.getItem(PERMISSIONS_KEY) === "true";
  setSplashProgress(root, 1, hasAccount || isGuest ? "Welcome back!" : "Ready");

  // Returning authenticated user or guest who already completed permissions onboarding
  if ((hasAccount || isGuest) && seenPermissions) {
    // Pre-reveal app shell underneath so fade-out never shows a blank flash or requires refresh
    if (hasWorkspace) {
      document.getElementById("app")?.classList.remove("hidden");
    }
    await dismissGate(root);
    return;
  }

  return new Promise((resolve) => {
    const finish = () => resolve();
    if (hasAccount || isGuest) {
      showPermissions(root, finish);
    } else if (sessionResult.status === "expired") {
      renderAuth(root, {
        mode: "signin",
        message: "Your previous cloud session expired. Please sign in again, or continue as Guest.",
        messageKind: "info",
        onDone: finish
      });
    } else {
      renderAuth(root, { mode: "signin", onDone: finish });
    }
  });
}
