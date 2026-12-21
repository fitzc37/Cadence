import {
  currentAuthUser,
  isSupabaseConfigured,
  resetPasswordForEmail,
  signInWithEmail,
  signUpWithEmail,
  validateStoredSession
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

function renderAuth(root, { message = "", messageKind = "error", mode = "signin", onDone = null } = {}) {
  const isSignup = mode === "signup";
  const isReset = mode === "reset";
  const configured = isSupabaseConfigured();

  const heading = isReset
    ? "Reset your password"
    : isSignup
    ? "Create your account"
    : "Sign in to Cadence";
  const subtitle = isReset
    ? "Enter your email address and we'll send a password recovery link if an account exists."
    : isSignup
    ? "Start building a calm, structured rhythm for your goals."
    : "Pick up right where you left off across devices.";

  root.innerHTML = `
    <section class="entry-screen auth-screen" aria-label="Cadence account access">
      <div class="entry-glow entry-glow-a" aria-hidden="true"></div>
      <div class="entry-glow entry-glow-b" aria-hidden="true"></div>
      <div class="auth-layout">
        <div class="auth-story">
          <div class="entry-brand">
            <span class="entry-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span>
            <span>CADENCE</span>
          </div>
          <div class="auth-story-copy">
            <span class="entry-eyebrow">STRUCTURED PROGRESS</span>
            <h1>Make every<br>moment <em>count.</em></h1>
            <p>Break ambitious goals into calm, focused segments, build daily streaks, and celebrate meaningful checkpoints.</p>
            <div class="auth-proof"><span class="proof-dot" aria-hidden="true"></span><span>Your goals. Your rhythm. Your progress.</span></div>
          </div>
          <div class="auth-orbit-art" aria-hidden="true">
            <span class="art-ring ring-a"></span>
            <span class="art-ring ring-b"></span>
            <span class="art-core"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span>
          </div>
        </div>

        <div class="auth-panel-wrap">
          <div class="auth-panel">
            <div class="auth-mobile-brand">
              <span class="entry-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span>
              <span>CADENCE</span>
            </div>
            <span class="entry-eyebrow">${isReset ? "ACCOUNT RECOVERY" : isSignup ? "WELCOME ABOARD" : "WELCOME BACK"}</span>
            <h2 id="authHeading">${heading}</h2>
            <p class="auth-panel-sub">${subtitle}</p>

            ${isReset ? "" : `
              <div class="auth-tabs" role="tablist" aria-label="Authentication mode">
                <button type="button" role="tab" aria-selected="${!isSignup}" class="${!isSignup ? "active" : ""}" data-auth-mode="signin">Sign in</button>
                <button type="button" role="tab" aria-selected="${isSignup}" class="${isSignup ? "active" : ""}" data-auth-mode="signup">Create account</button>
              </div>
            `}

            <form id="authForm" class="auth-form" novalidate>
              ${isSignup ? `
                <label for="authName">Full name
                  <input id="authName" name="name" type="text" autocomplete="name" placeholder="Your name" maxlength="80" required />
                </label>
                <label for="authRole">Role or main focus
                  <input id="authRole" name="role" type="text" placeholder="e.g. Product Designer, Student, Founder" maxlength="100" />
                </label>
                <label for="authBio">Personal goal / commitment (optional)
                  <input id="authBio" name="bio" type="text" placeholder="e.g. Stay consistent with deep work and daily goals" maxlength="200" />
                </label>
              ` : ""}

              <label for="authEmail">Email address
                <input id="authEmail" name="email" type="email" autocomplete="email" placeholder="you@example.com" required />
              </label>

              ${isReset ? "" : passwordField({
                id: "authPassword",
                name: "password",
                label: "Password",
                autocomplete: isSignup ? "new-password" : "current-password",
                placeholder: isSignup ? "At least 8 characters" : "Enter your password",
                minLength: isSignup ? 8 : 1
              })}

              ${isSignup ? passwordField({
                id: "authPasswordConfirm",
                name: "passwordConfirm",
                label: "Confirm password",
                autocomplete: "new-password",
                placeholder: "Re-enter your password",
                minLength: 8
              }) : ""}

              ${!isSignup && !isReset ? `
                <div class="auth-meta-row">
                  <button type="button" class="auth-text-link" id="forgotPwBtn">Forgot password?</button>
                </div>
              ` : ""}

              <p class="auth-message ${message ? `visible is-${messageKind}` : ""}" id="authMessage" role="status" aria-live="polite">${safeText(message)}</p>

              <button class="entry-primary" type="submit" id="authSubmit">
                <span>${isReset ? "Send recovery link" : isSignup ? "Create account" : "Sign in"}</span>
                <span aria-hidden="true">↗</span>
              </button>

              ${isReset ? `
                <button type="button" class="auth-text-link auth-back-link" id="backToSignInBtn">← Back to sign in</button>
              ` : ""}
            </form>

            ${isReset ? "" : `
              <div class="auth-divider"><span>OR</span></div>
              <button class="entry-guest" type="button" id="guestEnter">
                <span>Continue as Guest</span>
                <span aria-hidden="true">→</span>
              </button>
              <p class="auth-guest-note">Guest workspaces are saved locally on this device only. You can create a cloud account anytime in Settings.</p>
            `}

            <p class="auth-footnote">${configured
              ? "Secured by Supabase Auth. Cadence never stores plaintext passwords."
              : "Cloud accounts require Supabase configuration in js/supabase-config.js. Guest mode works immediately offline."}</p>
          </div>
        </div>
      </div>
    </section>
  `;

  bindPasswordToggles(root);



  // Move focus cleanly to the first meaningful input when switching modes
  requestAnimationFrame(() => {
    const firstInput = root.querySelector("#authForm input");
    firstInput?.focus({ preventScroll: true });
  });

  root.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      renderAuth(root, { mode: button.dataset.authMode, onDone });
    });
  });

  root.querySelector("#forgotPwBtn")?.addEventListener("click", () => {
    renderAuth(root, { mode: "reset", onDone });
  });

  root.querySelector("#backToSignInBtn")?.addEventListener("click", () => {
    renderAuth(root, { mode: "signin", onDone });
  });

  root.querySelector("#guestEnter")?.addEventListener("click", () => {
    localStorage.setItem(GUEST_KEY, "true");
    state.activeView = "today";
    saveState();
    if (localStorage.getItem(PERMISSIONS_KEY) === "true" && onDone) {
      dismissGate(root).then(onDone);
    } else {
      showPermissions(root, onDone);
    }
  });

  const form = root.querySelector("#authForm");
  const submit = root.querySelector("#authSubmit");
  const statusEl = root.querySelector("#authMessage");

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;

    const fd = new FormData(form);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    const passwordConfirm = String(fd.get("passwordConfirm") || "");
    const name = String(fd.get("name") || "").trim();
    const role = String(fd.get("role") || "").trim();
    const bio = String(fd.get("bio") || "").trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthMessage(statusEl, "Please enter a valid email address.", "error");
      root.querySelector("#authEmail")?.focus();
      return;
    }

    if (isReset) {
      if (!configured) {
        setAuthMessage(statusEl, "Cloud password recovery is unavailable because Supabase is not configured.", "error");
        return;
      }
      submit.disabled = true;
      submit.innerHTML = `<span>Sending link…</span><span class="auth-spinner" aria-hidden="true"></span>`;
      setAuthMessage(statusEl, "");
      try {
        await resetPasswordForEmail(email);
        setAuthMessage(
          statusEl,
          "If an account is associated with that email, a password reset link is on its way. Check your inbox and spam folder.",
          "success"
        );
      } catch (err) {
        setAuthMessage(statusEl, err?.message || "Could not request a password reset. Please try again.", "error");
      } finally {
        submit.disabled = false;
        submit.innerHTML = `<span>Send recovery link</span><span aria-hidden="true">↗</span>`;
      }
      return;
    }

    if (isSignup) {
      if (!name) {
        setAuthMessage(statusEl, "Please enter your name.", "error");
        root.querySelector("#authName")?.focus();
        return;
      }
      if (password.length < 8) {
        setAuthMessage(statusEl, "Password must be at least 8 characters long.", "error");
        root.querySelector("#authPassword")?.focus();
        return;
      }
      if (password !== passwordConfirm) {
        setAuthMessage(statusEl, "Passwords do not match. Please re-enter them.", "error");
        root.querySelector("#authPasswordConfirm")?.focus();
        return;
      }
    } else if (!password) {
      setAuthMessage(statusEl, "Please enter your password.", "error");
      root.querySelector("#authPassword")?.focus();
      return;
    }

    if (!configured) {
      setAuthMessage(
        statusEl,
        "Cloud accounts are not configured yet. Choose Continue as Guest or configure Supabase in js/supabase-config.js.",
        "error"
      );
      return;
    }

    submit.disabled = true;
    submit.innerHTML = `<span>${isSignup ? "Creating account…" : "Signing in…"}</span><span class="auth-spinner" aria-hidden="true"></span>`;
    setAuthMessage(statusEl, "");

    try {
      if (isSignup) {
        const result = await signUpWithEmail(email, password, { name, role, bio });
        state.activeView = "today";
        saveState();
        if (result?.access_token || currentAuthUser()) {
          localStorage.removeItem(GUEST_KEY);
          if (localStorage.getItem(PERMISSIONS_KEY) === "true" && onDone) {
            await dismissGate(root);
            onDone();
          } else {
            showPermissions(root, onDone);
          }
        } else {
          renderAuth(root, {
            mode: "signin",
            message: "Account created! Email confirmation is currently required by your Supabase project settings — check your inbox to verify, or disable 'Confirm email' in Supabase Auth to enter instantly.",
            messageKind: "info",
            onDone
          });
        }
      } else {
        await signInWithEmail(email, password);
        state.activeView = "today";
        saveState();
        localStorage.removeItem(GUEST_KEY);
        if (localStorage.getItem(PERMISSIONS_KEY) === "true" && onDone) {
          await dismissGate(root);
          onDone();
        } else {
          showPermissions(root, onDone);
        }
      }
    } catch (error) {
      const rawMsg = String(error?.message || "");
      const friendly = /invalid login credentials/i.test(rawMsg)
        ? "Incorrect email or password. Please check your details and try again."
        : /failed to fetch|networkerror/i.test(rawMsg)
        ? "Unable to reach Cadence Cloud. Check your internet connection or continue as Guest."
        : rawMsg || "We couldn't complete that request. Please try again.";
      setAuthMessage(statusEl, friendly, "error");
      submit.disabled = false;
      submit.innerHTML = `<span>${isSignup ? "Create account" : "Sign in"}</span><span aria-hidden="true">↗</span>`;
    }
  });
}

function showPermissions(root, onDone = null) {
  const supported = "Notification" in window;
  const currentPerm = supported ? Notification.permission : "unsupported";

  const statusMeta = (perm) => {
    if (perm === "granted") return { pill: "Enabled", cls: "is-granted", label: "Enabled on this device", btn: "Enabled", disabled: true };
    if (perm === "denied") return { pill: "Blocked", cls: "is-denied", label: "Blocked in browser settings", btn: "Blocked", disabled: true };
    if (perm === "unsupported") return { pill: "Unavailable", cls: "is-muted", label: "Not supported in this browser", btn: "Unavailable", disabled: true };
    return { pill: "Optional", cls: "is-optional", label: "Optional · Not requested yet", btn: "Enable Notifications", disabled: false };
  };

  const initial = statusMeta(currentPerm);

  root.innerHTML = `
    <section class="entry-screen permission-screen" aria-label="Permissions onboarding">
      <div class="entry-glow entry-glow-a" aria-hidden="true"></div>
      <div class="entry-glow entry-glow-b" aria-hidden="true"></div>
      <div class="permission-card">
        <div class="entry-brand permission-brand">
          <span class="entry-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span>
          <span>CADENCE</span>
        </div>
        <span class="entry-eyebrow">SETUP</span>
        <h1>Let's get Cadence <em>ready.</em></h1>
        <p class="permission-intro">Choose the features you'd like Cadence to use to make your planning experience better. Every permission here is optional.</p>

        <div class="permission-list">
          <div class="permission-option">
            <div class="permission-symbol" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            </div>
            <div class="permission-copy">
              <div class="permission-copy-head">
                <strong>Notifications</strong>
                <span class="permission-status-pill ${initial.cls}" id="notifStatusPill">${initial.pill}</span>
              </div>
              <span>Receive daily focus reminders, segment completions, and focus-timer alerts while Cadence is active or installed as a PWA.</span>
              <small id="notificationState">${initial.label}</small>
            </div>
            <button type="button" class="permission-action" id="enableNotifications" ${initial.disabled ? "disabled" : ""}>${initial.btn}</button>
          </div>

          <div class="permission-option permission-muted">
            <div class="permission-symbol" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            </div>
            <div class="permission-copy">
              <div class="permission-copy-head">
                <strong>Location</strong>
                <span class="permission-status-pill is-muted">Not needed</span>
              </div>
              <span>Cadence does not currently use geolocation, so it will not request or collect your location.</span>
              <small>No location data requested or stored</small>
            </div>
          </div>
        </div>

        <p class="permission-note" id="permissionNote" role="status" aria-live="polite">
          You can adjust notification preferences anytime inside Cadence Settings or your browser settings.
        </p>
        <button type="button" class="entry-primary permission-continue" id="continueToCadence">
          <span>Continue to Cadence</span>
          <span aria-hidden="true">↗</span>
        </button>
        <button type="button" class="permission-skip" id="skipPermissions">Skip for now</button>
      </div>
    </section>
  `;

  const enableBtn = root.querySelector("#enableNotifications");
  const stateLabel = root.querySelector("#notificationState");
  const statusPill = root.querySelector("#notifStatusPill");
  const note = root.querySelector("#permissionNote");

  enableBtn?.addEventListener("click", async () => {
    if (!supported) return;
    enableBtn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      const meta = statusMeta(perm);
      statusPill.textContent = meta.pill;
      statusPill.className = `permission-status-pill ${meta.cls}`;
      stateLabel.textContent = meta.label;
      enableBtn.textContent = meta.btn;
      enableBtn.disabled = meta.disabled;

      state.reminderPrefs = state.reminderPrefs || { browserEnabled: false, dailyHour: "09:00", lastDailyDate: "" };
      state.reminderPrefs.browserEnabled = perm === "granted";
      saveState();

      if (perm === "granted") {
        note.textContent = "Notifications enabled. Cadence will alert you for reminders and completed focus blocks.";
      } else if (perm === "denied") {
        note.textContent = "Notifications were blocked. You can still use every Cadence feature and enable them later in browser settings.";
      } else {
        note.textContent = "Prompt dismissed. You can enable notifications anytime in Settings.";
      }
    } catch {
      enableBtn.disabled = false;
      note.textContent = "Your browser couldn't display the permission prompt. You can continue without notifications.";
    }
  });

  const finish = async () => {
    localStorage.setItem(PERMISSIONS_KEY, "true");
    await dismissGate(root);
    if (typeof onDone === "function") onDone();
    window.dispatchEvent(new CustomEvent("cadence:entry-complete"));
  };

  root.querySelector("#continueToCadence")?.addEventListener("click", finish);
  root.querySelector("#skipPermissions")?.addEventListener("click", finish);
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
  const minSplashMs = prefersReducedMotion() ? 300 : 3000;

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
      wait(Math.max(400, minSplashMs - 400)).then(() => ({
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
  const isGuest = localStorage.getItem(GUEST_KEY) === "true";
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
