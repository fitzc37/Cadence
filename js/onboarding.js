import { FOCUS_PRESETS, STARTER_TASKS } from "./config.js";
import { state, saveState } from "./state.js";
import { esc, getFirstRewardCheckpoint, isValidDateKey, localDateKey, toast, uid } from "./utils.js";
import { trackEvent } from "./tracker.js";
import { playSound } from "./ui-sounds.js";
import { currentAuthUser, syncProfileToCloud } from "./supabase-sync.js";

let onbStep = 0;
let onbIsAddingTrack = false;
let onbDraft = {};
let onCompleteCallback = null;

export function initOnboarding(onComplete) {
  onCompleteCallback = onComplete;
  document.getElementById("onbBack").onclick = () => {
    if (onbStep > 0) {
      onbStep--;
      renderOnboarding();
    }
  };
  document.getElementById("onbCancel").onclick = () => {
    document.getElementById("onboarding").classList.add("hidden");
    document.getElementById("app").classList.remove("hidden");
  };
  document.getElementById("onbNext").onclick = () => {
    const totalSteps = onbIsAddingTrack ? 3 : 4;
    if (onbStep < totalSteps - 1) {
      onbStep++;
      renderOnboarding();
    } else {
      finalizeOnboarding();
    }
  };
}

export function startOnboarding(isAddingTrack = false) {
  onbIsAddingTrack = isAddingTrack;
  onbStep = 0;
  const today = localDateKey();
  onbDraft = {
    focusId: "blank",
    customFocus: "",
    title: "",
    startDate: today,
    durationWeeks: 8,
    segmentWeeks: 2,
    hoursPerWeek: 6,
    rewardEvery: 1,
    firstReward: "",
    seedTasks: false,
    name: state.profile.name || "",
    role: state.profile.role || "",
    bio: state.profile.bio || ""
  };
  document.getElementById("app").classList.add("hidden");
  document.getElementById("onboarding").classList.remove("hidden");
  renderOnboarding();
}

function renderOnboarding() {
  const totalSteps = onbIsAddingTrack ? 3 : 4;
  document.getElementById("stepDots").innerHTML = Array.from({ length: totalSteps }, (_, i) =>
    `<div class="step-dot ${i === onbStep ? "active" : i < onbStep ? "done" : ""}"></div>`
  ).join("");

  const backBtn = document.getElementById("onbBack");
  const nextBtn = document.getElementById("onbNext");
  const cancelBtn = document.getElementById("onbCancel");

  backBtn.style.visibility = onbStep === 0 ? "hidden" : "visible";
  cancelBtn.classList.toggle("hidden", !onbIsAddingTrack);
  nextBtn.textContent = onbStep === totalSteps - 1 ? (onbIsAddingTrack ? "Create Track" : "Launch Workspace") : "Continue";

  const box = document.getElementById("onbContent");

  if (onbStep === 0) {
    box.innerHTML = `
      <div class="onb-eyebrow">Step 1 of ${totalSteps} — Focus</div>
      <h1 class="onb-title">What are you working toward?</h1>
      <p class="onb-sub">Start with a clean blank canvas or pick a starter template you can fully customize.</p>
      <div class="track-grid">
        ${FOCUS_PRESETS.map((p) => `
          <button class="track-choice ${onbDraft.focusId === p.id ? "selected" : ""}" data-focus="${p.id}">
            <strong>${esc(p.title)}</strong>
            <span>${esc(p.desc)}</span>
          </button>
        `).join("")}
      </div>
      ${(onbDraft.focusId === "custom" || onbDraft.focusId === "blank") ? `
        <div class="field">
          <label for="onbCustom">Name your objective</label>
          <input id="onbCustom" placeholder="e.g. Semester 2.1 Finals, Portfolio Rebuild, 10K Run" value="${esc(onbDraft.customFocus)}" />
        </div>
      ` : ""}
    `;
    box.querySelectorAll("[data-focus]").forEach((btn) => {
      btn.onclick = () => {
        onbDraft.focusId = btn.dataset.focus;
        const preset = FOCUS_PRESETS.find((x) => x.id === onbDraft.focusId);
        if (preset && preset.id !== "custom" && preset.id !== "blank") {
          onbDraft.title = preset.title;
          onbDraft.seedTasks = true;
        } else {
          onbDraft.title = onbDraft.customFocus;
          onbDraft.seedTasks = false;
        }
        renderOnboarding();
      };
    });
    const customInput = document.getElementById("onbCustom");
    if (customInput) {
      customInput.oninput = (e) => {
        onbDraft.customFocus = e.target.value;
        onbDraft.title = e.target.value;
      };
    }
  } else if (onbStep === 1) {
    const segCount = Math.max(1, Math.ceil(onbDraft.durationWeeks / onbDraft.segmentWeeks));
    box.innerHTML = `
      <div class="onb-eyebrow">Step 2 of ${totalSteps} — Timeline</div>
      <h1 class="onb-title">Set your timeframe & cadence.</h1>
      <p class="onb-sub">Your objective will be broken into <strong>${segCount} segments</strong> so you always know what matters right now.</p>
      <div class="form-grid">
        <div class="field form-full">
          <label for="onbTitle">Objective title</label>
          <input id="onbTitle" value="${esc(onbDraft.title)}" placeholder="e.g. Complete Full-Stack Capstone" />
        </div>
        <div class="field">
          <label for="onbStart">Start date</label>
          <input type="date" id="onbStart" value="${esc(onbDraft.startDate)}" />
        </div>
        <div class="field">
          <label for="onbDur">Total duration (weeks)</label>
          <input type="number" id="onbDur" min="1" max="52" value="${onbDraft.durationWeeks}" />
        </div>
        <div class="field">
          <label for="onbSeg">Segment length</label>
          <select id="onbSeg">
            <option value="1" ${onbDraft.segmentWeeks == 1 ? "selected" : ""}>Every 1 week (Sprint)</option>
            <option value="2" ${onbDraft.segmentWeeks == 2 ? "selected" : ""}>Every 2 weeks (Bi-weekly)</option>
            <option value="4" ${onbDraft.segmentWeeks == 4 ? "selected" : ""}>Every 4 weeks (Monthly)</option>
          </select>
        </div>
        <div class="field">
          <label for="onbHrs">Target hours / week</label>
          <input type="number" id="onbHrs" min="1" max="60" value="${onbDraft.hoursPerWeek}" />
        </div>
      </div>
    `;
    document.getElementById("onbTitle").oninput = (e) => (onbDraft.title = e.target.value);
    document.getElementById("onbStart").onchange = (e) => (onbDraft.startDate = e.target.value);
    document.getElementById("onbDur").oninput = (e) => {
      onbDraft.durationWeeks = Math.floor(Math.min(52, Math.max(1, Number(e.target.value) || 4)));
    };
    document.getElementById("onbSeg").onchange = (e) => {
      onbDraft.segmentWeeks = Number(e.target.value);
      renderOnboarding();
    };
    document.getElementById("onbHrs").oninput = (e) => {
      onbDraft.hoursPerWeek = Math.floor(Math.min(60, Math.max(1, Number(e.target.value) || 5)));
    };
  } else if (onbStep === 2) {
    const firstCheckpoint = getFirstRewardCheckpoint({
      durationWeeks: onbDraft.durationWeeks,
      segmentWeeks: onbDraft.segmentWeeks,
      rewardEvery: onbDraft.rewardEvery
    });
    box.innerHTML = `
      <div class="onb-eyebrow">Step 3 of ${totalSteps} — Rewards & Structure</div>
      <h1 class="onb-title">Make progress tangible.</h1>
      <p class="onb-sub">Set an optional checkpoint reward and decide whether to start completely blank or load starter tasks.</p>
      <div class="form-grid">
        <div class="field form-full">
          <label for="onbRewardEvery">Unlock a reward checkpoint after</label>
          <select id="onbRewardEvery">
            <option value="1" ${onbDraft.rewardEvery == 1 ? "selected" : ""}>Every completed segment</option>
            <option value="2" ${onbDraft.rewardEvery == 2 ? "selected" : ""}>Every 2 completed segments</option>
            <option value="0" ${onbDraft.rewardEvery == 0 ? "selected" : ""}>Mid-point and final completion</option>
          </select>
        </div>
        <div class="field form-full">
          <label for="onbFirstReward">First checkpoint reward — Segment ${firstCheckpoint} (optional)</label>
          <input id="onbFirstReward" value="${esc(onbDraft.firstReward)}" placeholder="e.g. Movie night, coffee treat, afternoon off" />
        </div>
        ${onbDraft.focusId !== "blank" ? `
          <div class="field form-full">
            <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-weight:500;">
              <input type="checkbox" id="onbSeed" style="width:16px;height:16px;" ${onbDraft.seedTasks ? "checked" : ""} />
              Pre-populate starter tasks for ${esc(onbDraft.title || "this focus")}
            </label>
          </div>
        ` : ""}
      </div>
    `;
    document.getElementById("onbRewardEvery").onchange = (e) => (onbDraft.rewardEvery = Number(e.target.value));
    document.getElementById("onbFirstReward").oninput = (e) => (onbDraft.firstReward = e.target.value);
    const seedEl = document.getElementById("onbSeed");
    if (seedEl) seedEl.onchange = (e) => (onbDraft.seedTasks = e.target.checked);
  } else if (onbStep === 3) {
    box.innerHTML = `
      <div class="onb-eyebrow">Step 4 of 4 — Your Profile</div>
      <h1 class="onb-title">Personalize your workspace.</h1>
      <p class="onb-sub">Used on your dashboard and Portfolio Profile view.</p>
      <div class="form-grid">
        <div class="field">
          <label for="onbName">Your name</label>
          <input id="onbName" value="${esc(onbDraft.name)}" placeholder="e.g. Fitz Charles" />
        </div>
        <div class="field">
          <label for="onbRole">Current role or focus title</label>
          <input id="onbRole" value="${esc(onbDraft.role)}" placeholder="e.g. Software Engineering Student" />
        </div>
        <div class="field form-full">
          <label for="onbBio">Personal commitment / "Why"</label>
          <textarea id="onbBio" placeholder="What does finishing this plan unlock for you?">${esc(onbDraft.bio)}</textarea>
        </div>
      </div>
    `;
    document.getElementById("onbName").oninput = (e) => (onbDraft.name = e.target.value);
    document.getElementById("onbRole").oninput = (e) => (onbDraft.role = e.target.value);
    document.getElementById("onbBio").oninput = (e) => (onbDraft.bio = e.target.value);
  }
}

function finalizeOnboarding() {
  const title = (onbDraft.title || onbDraft.customFocus || "My Plan").trim();
  const durationWeeks = Math.floor(Math.min(52, Math.max(1, Number(onbDraft.durationWeeks) || 8)));
  const segmentWeeks = [1, 2, 4].includes(Number(onbDraft.segmentWeeks)) ? Number(onbDraft.segmentWeeks) : 2;
  const segCount = Math.max(1, Math.ceil(durationWeeks / segmentWeeks));
  const rewardEvery = [0, 1, 2].includes(Number(onbDraft.rewardEvery)) ? Number(onbDraft.rewardEvery) : 1;
  const tasks = [];

  if (onbDraft.seedTasks && onbDraft.focusId !== "blank") {
    const list = STARTER_TASKS[onbDraft.focusId] || [
      { title: "Define scope, resources, and baseline", type: "core" },
      { title: "Complete first focused practice block", type: "practice" },
      { title: "Review notes and identify gaps", type: "core" },
      { title: "Finish phase deliverable / assessment", type: "milestone" }
    ];
    list.forEach((item, idx) => {
      tasks.push({
        id: uid(),
        title: item.title,
        type: item.type,
        segment: (idx % segCount) + 1,
        done: false
      });
    });
  }

  const rewards = {};
  for (let i = 1; i <= segCount; i++) rewards[i] = "";
  const firstCheckpoint = getFirstRewardCheckpoint({ durationWeeks, segmentWeeks, rewardEvery });
  rewards[firstCheckpoint] = String(onbDraft.firstReward || "").trim().slice(0, 300);

  const newTrack = {
    id: uid(),
    focusId: onbDraft.focusId,
    title,
    startDate: isValidDateKey(onbDraft.startDate) ? onbDraft.startDate : localDateKey(),
    durationWeeks,
    segmentWeeks,
    hoursPerWeek: Math.floor(Math.min(60, Math.max(1, Number(onbDraft.hoursPerWeek) || 6))),
    rewardEvery,
    tasks,
    rewards,
    claimed: {}
  };

  if (!onbIsAddingTrack) {
    state.profile = {
      name: (onbDraft.name || state.profile.name || "Owner").trim(),
      role: (onbDraft.role || state.profile.role || "Independent").trim(),
      bio: (onbDraft.bio || state.profile.bio || "Focused on deliberate, consistent progress.").trim()
    };
    if (currentAuthUser()) {
      syncProfileToCloud(state.profile).catch(() => {});
    }
  }

  state.tracks.push(newTrack);
  state.activeTrackId = newTrack.id;
  state.activeView = "today";
  saveState();
  trackEvent("track_created", { title, segCount, seeded: onbDraft.seedTasks });

  document.getElementById("onboarding").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  onCompleteCallback?.();
  playSound("objective");
  toast(`Created "${title}" with ${segCount} segments.`);
}
