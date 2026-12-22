import { updateGuestAccount } from "./supabase-sync.js";
import { openTaskDetails } from "./planning-ui.js";
import { dueTasks, setTaskCompletion } from "./planning.js";
import { buildAgendaCard, buildMiniPlannerCard, getDashboardMetrics, renderProgress, renderToday } from "./dashboard-views.js";
import { LEGACY_KEY, STORAGE_KEY, TYPE_LABEL } from "./config.js";
import { activeTrack, applyTheme, replaceState, saveState, state } from "./state.js";
import { esc, getCurrentSegmentIndex, getSegmentCount, getSegmentDates, isRewardCheckpoint, isSegmentComplete, toast, trackStats, uid } from "./utils.js";
import { startOnboarding } from "./onboarding.js";
import { pushNotification, requestBrowserNotifications, showSystemNotification, updateNotifBadges } from "./notifications.js";
import { flushAnalyticsQueue, trackEvent } from "./tracker.js";
import { computeStreakStats, ensureStreakState, isDayActive, logDailyActivity, setDayNote, todayKey, toggleStreakShield } from "./streak.js";
import { currentAuthUser, isSupabaseConfigured, pullStateFromCloud, pushStateToCloud, signInWithEmail, signOutCloud, signUpWithEmail } from "./supabase-sync.js";
import { CADENCE_TRACK_FUNCTION_URL } from "./supabase-config.js";
import { getSoundVolume, playSound, setSoundVolume, setSoundsEnabled, soundsEnabled } from "./ui-sounds.js";
import { GUEST_KEY, openAuthGate, PERMISSIONS_KEY } from "./auth-gate.js";

let editingTaskId = null;

export function renderSidebar() {
  const p = state.profile;
  document.getElementById("sideName").textContent = p.name || "Your profile";
  document.getElementById("sideRole").textContent = p.role || "Personal account";
  document.getElementById("sideAvatar").textContent = (p.name || "U").slice(0, 1).toUpperCase();
  const wsName = document.getElementById("workspaceName");
  if (wsName) wsName.textContent = p.name ? `${p.name.split(" ")[0]}'s workspace` : "My workspace";
  const viewNames = {
    today: "Today",
    calendar: "Calendar",
    progress: "Progress",
    roadmap: "Tasks",
    rewards: "Habit tracker",
    notifications: "Notifications",
    portfolio: "Profile",
    analytics: "Activity log",
    settings: "Settings"
  };
  const bc = document.getElementById("breadcrumbView");
  if (bc) bc.textContent = viewNames[state.activeView] || "Today";
  updateNotifBadges();

  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === state.activeView);
  });

  const list = document.getElementById("trackList");
  list.innerHTML = state.tracks
    .map((t) => {
      const stats = trackStats(t);
      const active = t.id === state.activeTrackId;
      return `
        <button class="nav-item ${active ? "active" : ""}" data-track="${t.id}">
          <span style="display:flex;align-items:center;gap:8px;overflow:hidden;">
            <span class="track-dot" style="opacity:${active ? 1 : 0.35}"></span>
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.title)}</span>
          </span>
          <span class="mono" style="font-size:11px;color:var(--ink-subtle);">${stats.pct}%</span>
        </button>
      `;
    })
    .join("");

  list.querySelectorAll("[data-track]").forEach((btn) => {
    btn.onclick = () => {
      state.activeTrackId = btn.dataset.track;
      saveState();
      renderApp();
      document.getElementById("sidebar").classList.remove("open");
    };
  });
}

function renderRoadmap(container) {
  const track = activeTrack();
  const stats = trackStats(track);
  const currentSeg = getCurrentSegmentIndex(track);
  const query = (state.searchQuery || "").toLowerCase().trim();

  let segmentsHtml = "";
  for (let i = 1; i <= stats.segCount; i++) {
    if (state.filter === "current" && i !== currentSeg) continue;

    const allSegTasks = track.tasks.filter((t) => t.segment === i);
    const segTasks = allSegTasks.filter((t) => {
      if (state.filter === "active" && t.done) return false;
      if (state.filter === "done" && !t.done) return false;
      if (query && !t.title.toLowerCase().includes(query)) return false;
      return true;
    });

    const segDone = allSegTasks.filter((t) => t.done).length;
    const segPct = allSegTasks.length ? Math.round((segDone / allSegTasks.length) * 100) : 0;
    const isComplete = allSegTasks.length > 0 && segDone === allSegTasks.length;
    const isCheckpoint = isRewardCheckpoint(track, i);
    const rewardText = track.rewards[i] || "";
    const collapseKey = `${track.id}_${i}`;
    const isCollapsed = Boolean(state.collapsedSegments[collapseKey]);

    segmentsHtml += `
      <div class="segment-card ${i === currentSeg ? "is-current" : ""} ${isCollapsed ? "collapsed" : ""}">
        <div class="segment-head" data-toggle-seg="${i}">
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:2px;">
              <strong>Phase ${i}</strong>
              ${i === currentSeg ? `<span class="badge badge-accent">Current</span>` : ""}
              ${isComplete ? `<span class="badge badge-amber">Complete</span>` : ""}
            </div>
            <div class="subtle" style="font-size:12px;">${getSegmentDates(track, i)} · ${segDone}/${allSegTasks.length} tasks</div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;">
            <div style="display:flex;align-items:center;gap:10px;width:120px;">
              <div class="progress-track"><div class="progress-fill" style="width:${segPct}%"></div></div>
              <span class="mono" style="font-size:11.5px;width:34px;text-align:right;">${segPct}%</span>
            </div>
            <span class="mono subtle" style="font-size:12px;">${isCollapsed ? "+" : "−"}</span>
          </div>
        </div>
        <div class="segment-body">
          ${
            segTasks.length === 0
              ? `<div class="subtle" style="padding:12px 4px;font-size:13px;">No matching tasks in this segment.</div>`
              : segTasks
                  .map((t) => {
                    const isEditing = editingTaskId === t.id;
                    return `
                      <div class="task-row ${t.done ? "done" : ""}">
                        <input type="checkbox" class="task-check" data-check="${t.id}" ${t.done ? "checked" : ""} />
                        ${
                          isEditing
                            ? `<input class="task-edit-input" data-edit-input="${t.id}" value="${esc(t.title)}" />`
                            : `<span class="task-text" data-edit-start="${t.id}" title="Click to rename">${esc(t.title)}</span>`
                        }
                        <select class="task-move" data-move-seg="${t.id}" title="Move to segment">
                          ${Array.from({ length: stats.segCount }, (_, idx) =>
                            `<option value="${idx + 1}" ${idx + 1 === t.segment ? "selected" : ""}>Seg ${idx + 1}</option>`
                          ).join("")}
                        </select>
                        <span class="badge">${TYPE_LABEL[t.type] || "Core"}</span>
                        <button type="button" class="btn-ghost btn-sm" data-details="${t.id}">Details${t.details?.due ? " · " + esc(t.details.due) : ""}</button>
                        <button class="btn-ghost btn-sm" data-del="${t.id}" title="Remove task">Remove</button>
                      </div>
                    `;
                  })
                  .join("")
          }
          ${
            rewardText
              ? `
            <div class="reward-strip ${isComplete && isCheckpoint ? "unlocked" : ""}">
              <span>Reward: ${esc(rewardText)}</span>
              <span class="mono" style="font-size:11px;">${!isCheckpoint ? "NOT SCHEDULED" : isComplete ? (track.claimed[i] ? "CLAIMED" : "UNLOCKED") : "LOCKED"}</span>
            </div>
          `
              : ""
          }
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">
          Active Plan · ${track.durationWeeks} weeks · ${track.hoursPerWeek} hrs/wk
        </div>
        <h1 class="page-title">${esc(track.title)}</h1>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${track.tasks.length > 0 ? `<button class="btn btn-ghost btn-sm" id="clearTasksBtn">Clear Tasks</button>` : ""}
        <button class="btn btn-accent btn-sm" id="focusCurrentSegBtn">Focus Current Seg</button>
        <button class="btn btn-secondary" id="quickNewTrack">+ New Plan</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Completion</div>
        <div class="kpi-val">${stats.pct}%</div>
        <div class="kpi-sub">${stats.done} of ${stats.total} tasks done</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Current Phase</div>
        <div class="kpi-val">${currentSeg} / ${stats.segCount}</div>
        <div class="kpi-sub">${track.segmentWeeks}-week cadence</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Points Earned</div>
        <div class="kpi-val">${stats.xp}</div>
        <div class="kpi-sub">Based on task depth</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Checkpoints Cleared</div>
        <div class="kpi-val">${stats.completedSegs}</div>
        <div class="kpi-sub">Phases at 100%</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">Add a task</div>
        <span class="subtle" style="font-size:12px;">Click any task title below to edit · Move between segments anytime</span>
      </div>
      <form class="adder-row" id="taskForm">
        <input id="taskTitle" placeholder="What needs to be completed?" required />
        <select id="taskType">
          <option value="core">Priority Task (10)</option>
          <option value="practice">Deep Work (20)</option>
          <option value="milestone">Milestone (40)</option>
        </select>
        <select id="taskSeg">
          ${Array.from({ length: stats.segCount }, (_, i) =>
            `<option value="${i + 1}" ${i + 1 === currentSeg ? "selected" : ""}>Phase ${i + 1}</option>`
          ).join("")}
        </select>
        <button type="submit" class="btn btn-accent">Add</button>
      </form>
    </div>

    <div class="cmd-bar">
      <div class="subtle" style="font-size:12px;">
        Shortcuts: <span class="kbd-hint">/</span> search · <span class="kbd-hint">c</span> calendar · <span class="kbd-hint">t</span> theme
      </div>
      <button class="btn btn-ghost btn-sm" id="openCalFromRoad">View Streak Calendar →</button>
    </div>
    <div class="filter-bar">
      <div class="chip-group">
        ${[
          ["all", "All Phases"],
          ["current", "Current Phase"],
          ["active", "Remaining"],
          ["done", "Completed"]
        ]
          .map(([id, label]) => `<button class="chip ${state.filter === id ? "active" : ""}" data-filter="${id}">${label}</button>`)
          .join("")}
      </div>
      <input id="taskSearch" style="max-width:250px;" placeholder="Filter tasks..." value="${esc(state.searchQuery)}" />
    </div>

    ${segmentsHtml}
  `;

  document.getElementById("openCalFromRoad")?.addEventListener("click", () => { state.activeView = "calendar"; saveState(); renderApp(); });
  document.getElementById("focusCurrentSegBtn").onclick = () => {
    state.filter = "current";
    saveState();
    renderApp();
    toast("Filtered to Current Phase.");
  };

  const clearBtn = document.getElementById("clearTasksBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      const backup = structuredClone(track.tasks);
      track.tasks = [];
      saveState();
      renderApp();
      toast("All tasks cleared.", {
        label: "Undo",
        onClick: () => {
          track.tasks = backup;
          saveState();
          renderApp();
        }
      });
    };
  }

  document.getElementById("taskForm").onsubmit = (e) => {
    e.preventDefault();
    const title = document.getElementById("taskTitle").value.trim();
    if (!title) return;
    const segment = Number(document.getElementById("taskSeg").value);
    const type = document.getElementById("taskType").value;
    track.tasks.push({ id: uid(), title, type, segment, done: false });
    saveState();
    trackEvent("task_added", { type, segment });
    renderApp();
    toast("Task added.");
  };

  container.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.onclick = () => {
      state.filter = btn.dataset.filter;
      saveState();
      renderApp();
    };
  });

  const searchInp = document.getElementById("taskSearch");
  searchInp.oninput = (e) => {
    state.searchQuery = e.target.value;
    renderRoadmap(container);
    const nextInp = document.getElementById("taskSearch");
    nextInp.focus();
    nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
  };

  container.querySelectorAll("[data-toggle-seg]").forEach((head) => {
    head.onclick = () => {
      const key = `${track.id}_${head.dataset.toggleSeg}`;
      state.collapsedSegments[key] = !state.collapsedSegments[key];
      saveState();
      renderApp();
    };
  });

  container.querySelectorAll("[data-details]").forEach(btn => {
    btn.onclick = () => {
      const task = track.tasks.find(t => t.id === btn.dataset.details);
      if (task) openTaskDetails(track, task, renderApp);
    };
  });

  container.querySelectorAll("[data-check]").forEach((cb) => {
    cb.onchange = () => {
      const task = track.tasks.find((t) => t.id === cb.dataset.check);
      if (!task) return;
      setTaskCompletion(track, task, cb.checked);
      logDailyActivity({ tasksDelta: task.done ? 1 : -1 });
      trackEvent("task_toggled", { done: task.done, type: task.type });
      const segTasks = track.tasks.filter((t) => t.segment === task.segment);
      if (task.done && segTasks.every((t) => t.done)) {
        playSound("segment");
        pushNotification({
          title: `Phase ${task.segment} Complete!`,
          body: `You completed every task in Phase ${task.segment} of "${track.title}".`,
          dedupeKey: `segment_complete_${track.id}_${task.segment}`,
          pushOs: true
        });
        toast(isRewardCheckpoint(track, task.segment)
          ? `Phase ${task.segment} complete! Checkpoint reward unlocked.`
          : `Phase ${task.segment} complete! Great progress.`);
      } else {
        playSound(task.done ? "complete" : "uncomplete");
      }
      saveState();
      renderApp();
    };
  });

  container.querySelectorAll("[data-edit-start]").forEach((span) => {
    span.onclick = () => {
      editingTaskId = span.dataset.editStart;
      renderRoadmap(container);
      const inp = container.querySelector(`[data-edit-input="${editingTaskId}"]`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    };
  });

  container.querySelectorAll("[data-edit-input]").forEach((inp) => {
    const commit = () => {
      const task = track.tasks.find((t) => t.id === inp.dataset.editInput);
      const next = inp.value.trim();
      if (task && next) task.title = next;
      editingTaskId = null;
      saveState();
      renderApp();
    };
    inp.onblur = commit;
    inp.onkeydown = (e) => {
      if (e.key === "Enter") commit();
      if (e.key === "Escape") {
        editingTaskId = null;
        renderApp();
      }
    };
  });

  container.querySelectorAll("[data-move-seg]").forEach((sel) => {
    sel.onchange = () => {
      const task = track.tasks.find((t) => t.id === sel.dataset.moveSeg);
      if (!task) return;
      task.segment = Number(sel.value);
      saveState();
      renderApp();
      toast(`Moved to Phase ${task.segment}.`);
    };
  });

  container.querySelectorAll("[data-del]").forEach((btn) => {
    btn.onclick = () => {
      const idx = track.tasks.findIndex((t) => t.id === btn.dataset.del);
      if (idx === -1) return;
      const [removed] = track.tasks.splice(idx, 1);
      saveState();
      renderApp();
      toast("Task removed.", {
        label: "Undo",
        onClick: () => {
          track.tasks.splice(idx, 0, removed);
          saveState();
          renderApp();
        }
      });
    };
  });
}

function renderRewards(container) {
  const track = activeTrack();
  const segCount = getSegmentCount(track);

  let rows = "";
  for (let i = 1; i <= segCount; i++) {
    const segTasks = track.tasks.filter((t) => t.segment === i);
    const isCheckpoint = isRewardCheckpoint(track, i);
    const isUnlocked = isCheckpoint && isSegmentComplete(track, i);
    const isClaimed = !!track.claimed[i];
    rows += `
      <div class="card" style="display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <strong>Phase ${i} Checkpoint</strong>
            <span class="subtle" style="font-size:12px;">${getSegmentDates(track, i)}</span>
            ${!isCheckpoint ? `<span class="badge">Not scheduled</span>` : isClaimed ? `<span class="badge badge-accent">Claimed</span>` : isUnlocked ? `<span class="badge badge-amber">Ready to claim</span>` : `<span class="badge">Locked</span>`}
          </div>
          <input data-reward-input="${i}" value="${esc(track.rewards[i] || "")}" placeholder="Set a reward for completing all tasks in Phase ${i}..." />
        </div>
        <div>
          <button class="btn ${isUnlocked && !isClaimed ? "btn-accent" : "btn-secondary"}" data-claim="${i}" ${!isUnlocked || isClaimed ? "disabled" : ""} style="opacity:${isUnlocked && !isClaimed ? 1 : 0.55}">
            ${!isCheckpoint ? "Not Scheduled" : isClaimed ? "Claimed" : "Claim Reward"}
          </button>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">Checkpoints & Rewards</div>
        <h1 class="page-title">${esc(track.title)}</h1>
      </div>
    </div>
    <p class="muted" style="margin-bottom:20px;">Define real-world rewards for your checkpoints. Your selected schedule is ${track.rewardEvery === 0 ? "midpoint and final completion" : `every ${track.rewardEvery === 1 ? "completed segment" : `${track.rewardEvery} completed segments`}`}.</p>
    ${rows}
  `;

  container.querySelectorAll("[data-reward-input]").forEach((inp) => {
    inp.onchange = () => {
      track.rewards[inp.dataset.rewardInput] = inp.value.trim();
      saveState();
      toast("Reward updated.");
    };
  });

  container.querySelectorAll("[data-claim]").forEach((btn) => {
    btn.onclick = () => {
      const seg = btn.dataset.claim;
      track.claimed[seg] = true;
      saveState();
      trackEvent("reward_claimed", { track: track.title, segment: seg });
      playSound("claim");
      renderApp();
      toast("Reward claimed. Well earned.");
    };
  });
}

function renderNotifications(container) {
  const perm = "Notification" in window ? Notification.permission : "unsupported";

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">Alerts & Reminders</div>
        <h1 class="page-title">Notifications</h1>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" id="testNotifBtn">Send test</button>
        <button class="btn btn-secondary btn-sm" id="markAllReadBtn">Mark all as read</button>
      </div>
    </div>

    <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
      <div>
        <div class="card-title">Device notifications</div>
        <p class="subtle" style="font-size:13px;">Device notifications are <strong>${perm === "granted" ? "on" : perm === "denied" ? "blocked" : perm === "unsupported" ? "unavailable" : "off"}</strong>. Your activity also appears below.</p>
      </div>
      <button class="btn btn-accent" id="enableNotifBtn">
        ${perm === "granted" && state.reminderPrefs.browserEnabled ? "Notifications on" : "Turn on notifications"}
      </button>
    </div>

    ${
      state.notifications.length === 0
        ? `<div class="card"><p class="subtle">No notifications yet. Completing segments or starting focus sessions will log alerts here.</p></div>`
        : state.notifications
            .map(
              (n) => `
              <div class="notif-item ${n.read ? "" : "unread"}">
                <div>
                  <strong>${esc(n.title)}</strong>
                  <p class="muted" style="font-size:13px;margin-top:3px;">${esc(n.body)}</p>
                  <span class="mono subtle" style="font-size:11px;">${new Date(n.createdAt).toLocaleString()}</span>
                </div>
                ${!n.read ? `<button class="btn btn-ghost btn-sm" data-read-notif="${n.id}">Dismiss</button>` : ""}
              </div>
            `
            )
            .join("")
    }
  `;

  document.getElementById("enableNotifBtn").onclick = async () => {
    await requestBrowserNotifications();
    renderApp();
  };

  document.getElementById("testNotifBtn").onclick = async () => {
    pushNotification({
      title: "Cadence Check-In",
      body: "Your reminder pipeline and offline alert center are working.",
      pushOs: true
    });
    if ("Notification" in window && Notification.permission === "granted") {
      await showSystemNotification("Cadence Check-In", "Your reminder pipeline and offline alert center are working.");
    }
    renderApp();
  };

  document.getElementById("markAllReadBtn").onclick = () => {
    state.notifications.forEach((n) => { n.read = true; });
    saveState();
    renderApp();
  };

  container.querySelectorAll("[data-read-notif]").forEach((btn) => {
    btn.onclick = () => {
      const item = state.notifications.find((n) => n.id === btn.dataset.readNotif);
      if (item) item.read = true;
      saveState();
      renderApp();
    };
  });
}

function renderPortfolio(container) {
  const p = state.profile;
  const totalTasksDone = state.tracks.reduce((sum, t) => sum + t.tasks.filter((x) => x.done).length, 0);
  const totalXp = state.tracks.reduce((sum, t) => sum + trackStats(t).xp, 0);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">Personal Portfolio</div>
        <h1 class="page-title">${esc(p.name || "Your Profile")}</h1>
      </div>
      <button class="btn btn-secondary btn-sm" id="exportMdBtn">Export Summary (.md)</button>
    </div>

    <div class="portfolio-banner">
      <div style="max-width:560px;">
        <div class="badge badge-accent" style="margin-bottom:10px;">${esc(p.role || "Independent")}</div>
        <p style="font-size:15px;line-height:1.6;">${esc(p.bio || "")}</p>
      </div>
      <div style="display:flex;gap:24px;align-items:center;">
        <div><div class="kpi-label">Plans</div><div class="kpi-val">${state.tracks.length}</div></div>
        <div><div class="kpi-label">Tasks Done</div><div class="kpi-val">${totalTasksDone}</div></div>
        <div><div class="kpi-label">Total Points</div><div class="kpi-val">${totalXp}</div></div>
      </div>
    </div>

    <h2 style="font-size:16px;margin-bottom:12px;">Active Objectives</h2>
    <div class="milestone-grid">
      ${state.tracks
        .map((t) => {
          const s = trackStats(t);
          return `
            <div class="card" style="margin:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong>${esc(t.title)}</strong>
                <span class="mono" style="font-size:12px;">${s.pct}%</span>
              </div>
              <div class="progress-track" style="margin-bottom:10px;"><div class="progress-fill" style="width:${s.pct}%"></div></div>
              <div class="subtle" style="font-size:12px;">${s.done}/${s.total} tasks · ${s.completedSegs}/${s.segCount} segments cleared</div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;

  document.getElementById("exportMdBtn").onclick = () => {
    const lines = [
      `# ${p.name || "Cadence Portfolio"} (${p.role || "Independent"})`,
      "",
      p.bio || "",
      "",
      "## Objectives",
      ...state.tracks.map((t) => {
        const s = trackStats(t);
        return `- **${t.title}**: ${s.pct}% (${s.done}/${s.total} tasks, ${s.xp} pts)`;
      })
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cadence-portfolio.md";
    a.click();
  };
}

function renderAnalytics(container) {
  const events = state.analytics.events || [];
  const pendingCount = events.filter((e) => !e.synced).length;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">User Telemetry & Activity</div>
        <h1 class="page-title">Usage & Activity</h1>
      </div>
      <button class="btn btn-secondary btn-sm" id="exportTelemetryBtn">Export Activity Log</button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Anonymous User ID</div>
        <div class="kpi-val mono" style="font-size:15px;word-break:break-all;">${esc(state.userId)}</div>
        <div class="kpi-sub">Persistent device profile</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Sessions</div>
        <div class="kpi-val">${state.analytics.sessions || 1}</div>
        <div class="kpi-sub">App launches tracked</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Focus Minutes</div>
        <div class="kpi-val">${state.analytics.focusMinutes || 0}</div>
        <div class="kpi-sub">Completed Pomodoro blocks</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Queued Sync Events</div>
        <div class="kpi-val">${pendingCount}</div>
        <div class="kpi-sub">${state.analytics.webhookUrl ? "Endpoint configured" : "Local log only"}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">Recent User Actions</div>
        <span class="subtle" style="font-size:12px;">Latest ${events.length} events</span>
      </div>
      ${
        events.length === 0
          ? `<p class="subtle">No events logged yet.</p>`
          : events
              .slice(0, 25)
              .map(
                (ev) => `
                <div class="task-row">
                  <span class="badge badge-accent mono">${esc(ev.name)}</span>
                  <span class="task-text subtle" style="font-size:12.5px;">${esc(JSON.stringify(ev.meta))}</span>
                  <span class="mono subtle" style="font-size:11px;">${new Date(ev.at).toLocaleTimeString()}</span>
                </div>
              `
              )
              .join("")
      }
    </div>
  `;

  document.getElementById("exportTelemetryBtn").onclick = () => {
    const blob = new Blob([JSON.stringify({ userId: state.userId, profile: state.profile, analytics: state.analytics }, null, 2)], {
      type: "application/json"
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cadence-user-activity.json";
    a.click();
  };
}

function renderSettings(container) {
  const track = activeTrack();
  const cloudUser = currentAuthUser();
  const cloudConfigured = isSupabaseConfigured();
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="mono subtle" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.06em;">Workspace</div>
        <h1 class="page-title">Settings</h1>
      </div>
    </div>

    <div class="card">
      <div class="card-title" style="margin-bottom:14px;">Your profile</div>
      <div class="form-grid">
        <div class="field">
          <label for="setName">Name</label>
          <input id="setName" value="${esc(state.profile.name)}" />
        </div>
        <div class="field">
          <label for="setRole">Role or title</label>
          <input id="setRole" value="${esc(state.profile.role)}" />
        </div>
        <div class="field form-full">
          <label for="setBio">Why this matters to you</label>
          <textarea id="setBio">${esc(state.profile.bio)}</textarea>
        </div>
      </div>
      <button class="btn btn-primary" id="saveProfile" style="margin-top:14px;">Save profile</button>
    </div>

        <div class="card" id="cloudSyncCard">
      <div class="card-header">
        <div><div class="card-title">Your account</div>
        <p class="subtle">Keep your plans available on your other devices.</p></div>
        <span class="badge ${cloudUser ? "badge-accent" : ""}">${cloudUser?.is_anonymous ? "Guest" : cloudUser ? "Signed in" : "This device only"}</span>
      </div>
      ${!cloudConfigured ? '<p class="subtle">Account sign-in is currently unavailable.</p>' : cloudUser?.is_anonymous || (cloudUser?.email && !cloudUser?.email_confirmed_at && cloudUser?.is_anonymous !== false) ? `
        <p>Your guest workspace is linked to this browser. Add an email to keep access on other devices.</p>
        <form id="guest-link-form" class="form-grid">
          <div class="field"><label for="guest-link-email">Email address</label><input id="guest-link-email" type="email" autocomplete="email" required></div>
          <button class="btn btn-primary">Link email</button>
        </form>
        <p id="guest-link-status" role="status"></p>
        <button class="btn btn-ghost" id="cloudSignOutBtn">Sign out</button>
      ` : cloudUser ? `
        <p>Signed in as <strong>${esc(cloudUser.email || "your account")}</strong></p>
        ${cloudUser.email && cloudUser.is_anonymous === false ? `<form id="account-password-form" class="form-grid"><div class="field"><label for="account-password">Set or change password</label><input id="account-password" type="password" minlength="8" autocomplete="new-password" required></div><button class="btn btn-secondary">Save password</button></form><p id="guest-link-status" role="status"></p>` : ""}
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-secondary" id="cloudPushBtn">Save this device’s copy</button>
          <button class="btn btn-secondary" id="cloudPullBtn">Load account copy</button>
          <button class="btn btn-ghost" id="cloudSignOutBtn">Sign out</button>
        </div>
        <p class="subtle">Saving or loading a copy can replace changes. Make a backup first.</p>
      ` : `
        <p class="subtle">You can keep using this device without an account.</p>
        <button class="btn btn-primary" id="openAuthScreenBtn">Sign in or create account</button>
      `}
    </div>
        <div class="card">
      <div class="card-title">Privacy &amp; activity</div>
        <p class="subtle"><a href="./privacy.html" target="_blank" rel="noopener">Privacy, support and account deletion</a></p>
      <p class="subtle">Choose whether Cadence keeps a record of your activity on this device.</p>
      <div class="field">
        <label style="display:flex;align-items:center;gap:10px;">
          <input type="checkbox" id="setTrackEnabled" style="width:16px;height:16px;" ${state.analytics.enabled ? "checked" : ""} />
          Keep an activity log
        </label>
      </div>
      ${state.analytics.webhookUrl ? `<div class="field" style="margin-top:12px;">
        <label style="display:flex;align-items:center;gap:10px;">
          <input type="checkbox" id="setShareActivity" style="width:16px;height:16px;" ${state.analytics.shareEnabled ? "checked" : ""} />
          Share activity with the configured service
        </label>
        <p class="subtle">Shared records can include your profile and task names.</p>
      </div>` : ""}
      <button class="btn btn-primary" id="saveTrackingBtn" style="margin-top:14px;">Save privacy choices</button>
    </div>

    <div class="card">
      <div class="card-title" style="margin-bottom:6px;">Current plan</div>
      <p class="subtle" style="font-size:13px;margin-bottom:14px;">Currently viewing <strong>${esc(track.title)}</strong>.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="addAnotherTrack">Create another plan</button>
        <button class="btn btn-danger" id="deleteTrack">Delete this plan</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Sounds</div>
          <p class="subtle" style="font-size:13px;margin-top:2px;">Play gentle sounds when you complete tasks, finish a phase, or end a focus session.</p>
        </div>
        <span class="badge ${soundsEnabled() ? "badge-accent" : ""}" id="settingsSoundBadge">${soundsEnabled() ? "On" : "Muted"}</span>
      </div>
      <div class="form-grid" style="align-items:center;">
        <div class="field form-full">
          <label style="display:flex;align-items:center;gap:10px;cursor:pointer;">
            <input type="checkbox" id="setSoundEnabled" style="width:16px;height:16px;" ${soundsEnabled() ? "checked" : ""} />
            Enable interface sound effects
          </label>
        </div>
        <div class="field form-full">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <label for="setSoundVolume" style="margin:0;">Volume</label>
            <span class="mono subtle" style="font-size:12px;" id="setSoundVolumeVal">${Math.round(getSoundVolume() * 100)}%</span>
          </div>
          <input type="range" class="sound-range" id="setSoundVolume" min="0" max="100" step="5" value="${Math.round(getSoundVolume() * 100)}" />
        </div>
      </div>
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="testSoundBtn">Preview Sound</button>
        <button type="button" class="btn btn-ghost btn-sm" id="manageNotifShortcutBtn">Notification Settings</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title" style="margin-bottom:6px;">Backup & Restore</div>
      <p class="subtle" style="font-size:13px;margin-bottom:14px;">Save a backup of your plans or restore one from a file. Browser data can be cleared, so keep a backup of important plans.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="exportJson">Download backup</button>
        <label class="btn btn-secondary" style="cursor:pointer;">
          Restore backup
          <input type="file" id="importJson" accept="application/json" hidden />
        </label>
        <button class="btn btn-danger" id="resetAll">Reset planner</button>
      </div>
    </div>
  `;


  document.getElementById("guest-link-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    const status = document.getElementById("guest-link-status");
    button.disabled = true;
    try {
      const user = await updateGuestAccount({ email: document.getElementById("guest-link-email").value.trim() });
      if (user.is_anonymous === false && user.email_confirmed_at) {
        renderApp();
        return;
      }
      status.textContent = "Check your email to confirm the link. Then return to Settings to set your password.";
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
  document.getElementById("account-password-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    const status = document.getElementById("guest-link-status");
    button.disabled = true;
    try {
      await updateGuestAccount({ password: document.getElementById("account-password").value });
      event.target.reset();
      status.textContent = "Password saved.";
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  document.getElementById("cloudSignInBtn")?.addEventListener("click", async () => {
    const email = document.getElementById("cloudEmail").value.trim();
    const password = document.getElementById("cloudPassword").value;
    if (!email || !password) return toast("Enter email and password.");
    try {
      await signInWithEmail(email, password);
      localStorage.removeItem(GUEST_KEY);
      renderApp();
    } catch (err) {
      toast(err.message || "Sign in failed.");
    }
  });

  document.getElementById("cloudSignUpBtn")?.addEventListener("click", async () => {
    const email = document.getElementById("cloudEmail").value.trim();
    const password = document.getElementById("cloudPassword").value;
    if (!email || password.length < 6) return toast("Enter an email and 6+ char password.");
    try {
      await signUpWithEmail(email, password, state.profile.name);
      renderApp();
    } catch (err) {
      toast(err.message || "Sign up failed.");
    }
  });

  document.getElementById("cloudPushBtn")?.addEventListener("click", async () => {
    try {
      if (!window.confirm("Replace the cloud workspace with this device's copy? Download a backup first if you need both versions.")) return;
      await pushStateToCloud({ force: true });
      renderApp();
    } catch (err) {
      toast(err.message || "Cloud push failed.");
    }
  });

  document.getElementById("cloudPullBtn")?.addEventListener("click", async () => {
    try {
      if (!window.confirm("Replace this device's workspace with the cloud copy? Download a backup first if you need both versions.")) return;
      const ok = await pullStateFromCloud();
      if (ok) {
        applyTheme();
        renderApp();
      }
    } catch (err) {
      toast(err.message || "Cloud pull failed.");
    }
  });

  document.getElementById("cloudSignOutBtn")?.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("cadence:open-signout"));
  });

  document.getElementById("saveProfile").onclick = () => {
    state.profile.name = document.getElementById("setName").value.trim();
    state.profile.role = document.getElementById("setRole").value.trim();
    state.profile.bio = document.getElementById("setBio").value.trim();
    saveState();
    renderSidebar();
    toast("Profile saved.");
  };

  document.getElementById("saveTrackingBtn").onclick = () => {
    state.analytics.enabled = document.getElementById("setTrackEnabled").checked;
    state.analytics.shareEnabled = state.analytics.enabled && Boolean(document.getElementById("setShareActivity")?.checked);
    saveState();
    toast("Tracking settings saved.");
  };

  document.getElementById("addAnotherTrack").onclick = () => startOnboarding(true);

  document.getElementById("deleteTrack").onclick = () => {
    if (state.tracks.length <= 1) return toast("You need at least one track. Create another first.");
    window.dispatchEvent(new CustomEvent("cadence:open-delete-track", { detail: { trackId: track.id } }));
  };

  document.getElementById("exportJson").onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cadence-backup.json";
    a.click();
  };

  document.getElementById("importJson").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (replaceState(parsed)) {
          saveState();
          applyTheme();
          renderApp();
          toast("Backup validated and restored.");
        } else {
          toast("Backup file is missing valid track data.");
        }
      } catch {
        toast("Invalid backup file.");
      }
    };
    reader.readAsText(file);
  };

  document.getElementById("openAuthScreenBtn")?.addEventListener("click", async () => {
    await openAuthGate({ mode: "signin" });
    renderApp();
  });

  const soundCheck = document.getElementById("setSoundEnabled");
  const soundBadge = document.getElementById("settingsSoundBadge");
  const volSlider = document.getElementById("setSoundVolume");
  const volVal = document.getElementById("setSoundVolumeVal");

  soundCheck?.addEventListener("change", () => {
    const enabled = setSoundsEnabled(soundCheck.checked);
    if (soundBadge) {
      soundBadge.textContent = enabled ? "On" : "Muted";
      soundBadge.classList.toggle("badge-accent", enabled);
    }
    window.dispatchEvent(new CustomEvent("cadence:sound-changed", { detail: { enabled } }));
    if (enabled) playSound("complete");
  });

  volSlider?.addEventListener("input", () => {
    const pct = Number(volSlider.value);
    if (volVal) volVal.textContent = `${pct}%`;
    setSoundVolume(pct / 100);
  });

  document.getElementById("testSoundBtn")?.addEventListener("click", () => {
    if (!soundsEnabled()) {
      toast("Enable interface sounds first to preview.");
      return;
    }
    playSound("claim");
  });

  document.getElementById("manageNotifShortcutBtn")?.addEventListener("click", () => {
    state.activeView = "notifications";
    saveState();
    renderApp();
  });

  document.getElementById("resetAll").onclick = () => {
    window.dispatchEvent(new CustomEvent("cadence:open-signout"));
  };
}


let calMonthOffset = 0;

function renderCalendar(container) {
  ensureStreakState();
  const stats = computeStreakStats();
  const baseDate = new Date();
  baseDate.setDate(1);
  baseDate.setMonth(baseDate.getMonth() + calMonthOffset);

  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const monthLabel = baseDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const firstWeekday = baseDate.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = todayKey(0);
  const selectedKey = state.streak.selectedDate || todayStr;

  let cellsHtml = "";
  for (let i = 0; i < firstWeekday; i++) {
    cellsHtml += `<div class="cal-day empty"></div>`;
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const mm = String(month + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    const key = `${year}-${mm}-${dd}`;
    const info = isDayActive(key);
    const score = (info.act.tasks || 0) * 2 + Math.floor((info.act.focusMin || 0) / 15);
    const lvl = score >= 6 ? "lvl-3" : score >= 3 ? "lvl-2" : score >= 1 ? "lvl-1" : "";

    cellsHtml += `
      <button class="cal-day ${lvl} ${key === todayStr ? "today" : ""} ${key === selectedKey ? "selected" : ""} ${info.shielded ? "shielded" : ""}" data-cal-day="${key}">
        <span class="cal-day-num">${day}</span>
        <div class="cal-dots">
          ${Array.from({ length: Math.min(3, info.act.tasks || 0) }, () => `<span class="cal-dot"></span>`).join("")}
          ${(info.act.focusMin || 0) >= 25 ? `<span class="cal-dot focus"></span>` : ""}
          ${info.shielded ? `<span class="badge badge-amber" style="padding:0 5px;font-size:10px;">Shield</span>` : ""}
        </div>
      </button>
    `;
  }

  // 12-week (84-day) GitHub-style heatmap
  let hmHtml = "";
  for (let offset = 83; offset >= 0; offset--) {
    const key = todayKey(-offset);
    const info = isDayActive(key);
    const score = (info.act.tasks || 0) * 2 + Math.floor((info.act.focusMin || 0) / 15);
    const lvl = score >= 6 ? "lvl-3" : score >= 3 ? "lvl-2" : score >= 1 ? "lvl-1" : "";
    hmHtml += `<div class="hm-cell ${lvl} ${info.shielded ? "shielded" : ""}" title="${key}: ${info.act.tasks || 0} tasks, ${info.act.focusMin || 0}m focus"></div>`;
  }

  const selInfo = isDayActive(selectedKey);
  const scheduled = dueTasks(state.tracks, selectedKey);
  const plannedMinutes = scheduled.filter(x => !x.task.done).reduce((sum,x) => sum + x.minutes, 0);
  const scheduleHtml = `<section class="card">
    <h2 class="card-title">Due on ${esc(selectedKey)}</h2>
    <p class="subtle">${plannedMinutes} minutes of unfinished work</p>
    ${scheduled.map(({track,task,minutes}) => `<div class="day-note-row"><span>${esc(task.title)} ${task.done ? "· Complete" : ""}</span>
      <button type="button" class="btn btn-secondary btn-sm" data-scheduled-track="${esc(track.id)}">${esc(track.title)} · ${minutes} min</button></div>`).join("") || '<p class="subtle">No tasks due on this date.</p>'}
  </section>`;

  const calMetrics = getDashboardMetrics();
  container.innerHTML = `
    <div class="mobile-only" style="margin-bottom:16px;">
      <div style="margin-bottom:14px;">
        <div class="page-eyebrow">Your schedule</div>
        <h1 class="page-title">Calendar</h1>
      </div>
      <div style="margin-bottom:14px;">${buildMiniPlannerCard(calMonthOffset)}</div>
      <div>${buildAgendaCard(calMetrics)}</div>
      ${scheduleHtml}
    </div>

    <div class="desktop-only">
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Consistency &amp; Schedule</div>
        <h1 class="page-title">Calendar</h1>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button class="btn btn-secondary btn-sm" id="calPrev">← Prev</button>
        <button class="btn btn-secondary btn-sm" id="calToday">Today</button>
        <button class="btn btn-secondary btn-sm" id="calNext">Next →</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Current Streak</div>
        <div class="kpi-val">${stats.current}d</div>
        <div class="kpi-sub">${stats.todayDone ? "Today locked in" : "Complete 1 task or timer today"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Best Streak</div>
        <div class="kpi-val">${stats.best}d</div>
        <div class="kpi-sub">Personal record</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Active Days</div>
        <div class="kpi-val">${stats.activeDaysTotal}</div>
        <div class="kpi-sub">Days with real output</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Streak Shields</div>
        <div class="kpi-val">${stats.shieldsLeft}</div>
        <div class="kpi-sub">Protect a missed day</div>
      </div>
    </div>

    <div class="card">
      <div class="cal-toolbar">
        <div class="cal-month-title">${esc(monthLabel)}</div>
        <div class="cal-legend">
          <span><i class="cal-dot"></i> Task done</span>
          <span><i class="cal-dot focus"></i> 25m focus</span>
          <span>Shielded day</span>
        </div>
      </div>
      <div class="cal-weekdays">
        <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
      </div>
      <div class="cal-grid">${cellsHtml}</div>
    </div>

    ${scheduleHtml}
    <div class="card">
      <div class="card-header">
        <div class="card-title">12-Week Momentum Heatmap</div>
        <span class="subtle" style="font-size:12px;">Hover any square for daily output</span>
      </div>
      <div class="heatmap-wrap">
        <div class="heatmap-grid">${hmHtml}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">Day Log · <span class="mono">${esc(selectedKey)}</span></div>
        <button class="btn btn-secondary btn-sm" id="toggleShieldBtn">
          ${selInfo.shielded ? "Remove Shield" : "Use Streak Shield"}
        </button>
      </div>
      <div class="day-note-list">
        <div class="day-note-row">
          <span>Tasks completed on this day</span>
          <strong class="mono">${selInfo.act.tasks || 0}</strong>
        </div>
        <div class="day-note-row">
          <span>Focus minutes logged</span>
          <strong class="mono">${selInfo.act.focusMin || 0}m</strong>
        </div>
      </div>
      <div class="field" style="margin-top:12px;">
        <label for="dayNoteInput">Daily reflection / check-in note</label>
        <input id="dayNoteInput" value="${esc(selInfo.act.note || "")}" placeholder="e.g. Finished networking lab, kept momentum..." />
      </div>
      <button class="btn btn-primary btn-sm" id="saveDayNoteBtn" style="margin-top:10px;">Save Note</button>
    </div>
    </div>
  `;

  container.querySelectorAll("[data-scheduled-track]").forEach(btn => {
    btn.onclick = () => {
      state.activeTrackId = btn.dataset.scheduledTrack;
      state.activeView = "roadmap";
      saveState(); renderApp();
    };
  });
  document.getElementById("miniCalPrev")?.addEventListener("click", () => { calMonthOffset--; renderApp(); });
  document.getElementById("miniCalNext")?.addEventListener("click", () => { calMonthOffset++; renderApp(); });
  container.querySelectorAll("[data-mini-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("other-month")) return;
      state.streak.selectedDate = btn.dataset.miniDay;
      saveState();
      renderApp();
    });
  });
  container.querySelectorAll("[data-quick-add]").forEach((btn) => {
    btn.addEventListener("click", () => window.dispatchEvent(new CustomEvent("cadence:open-quick-task")));
  });
  container.querySelectorAll("[data-toggle-agenda]").forEach((row) => {
    row.addEventListener("click", () => {
      const task = calMetrics.track.tasks.find((t) => t.id === row.dataset.toggleAgenda);
      if (!task) return;
      task.done = !task.done;
      logDailyActivity({ tasksDelta: task.done ? 1 : -1 });
      saveState();
      renderApp();
    });
  });

  document.getElementById("calPrev").onclick = () => { calMonthOffset--; renderApp(); };
  document.getElementById("calNext").onclick = () => { calMonthOffset++; renderApp(); };
  document.getElementById("calToday").onclick = () => {
    calMonthOffset = 0;
    state.streak.selectedDate = todayKey(0);
    saveState();
    renderApp();
  };

  container.querySelectorAll("[data-cal-day]").forEach((btn) => {
    btn.onclick = () => {
      state.streak.selectedDate = btn.dataset.calDay;
      saveState();
      renderApp();
    };
  });

  document.getElementById("toggleShieldBtn").onclick = () => {
    toggleStreakShield(selectedKey);
    renderApp();
  };

  document.getElementById("saveDayNoteBtn").onclick = () => {
    setDayNote(selectedKey, document.getElementById("dayNoteInput").value);
    toast("Daily note saved.");
  };
}

let lastRenderedView = null;

export function renderApp() {
  renderSidebar();
  const main = document.getElementById("mainView");
  if (main && lastRenderedView !== state.activeView) {
    main.classList.remove("view-fade-in");
    void main.offsetWidth;
    main.classList.add("view-fade-in");
    lastRenderedView = state.activeView;
  }
  if (state.activeView === "today") renderToday(main, calMonthOffset, (next) => { calMonthOffset = next; }, renderApp);
  else if (state.activeView === "progress") renderProgress(main, renderApp);
  else if (state.activeView === "roadmap") renderRoadmap(main);
  else if (state.activeView === "calendar") renderCalendar(main);
  else if (state.activeView === "rewards") renderRewards(main);
  else if (state.activeView === "notifications") renderNotifications(main);
  else if (state.activeView === "portfolio") renderPortfolio(main);
  else if (state.activeView === "analytics") renderAnalytics(main);
  else if (state.activeView === "settings") renderSettings(main);
}
