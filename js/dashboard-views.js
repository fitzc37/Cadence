import { uid } from "./utils.js";
import { rankTasks, taskDetails, weeklyReview, setTaskCompletion } from "./planning.js";
import { activeTrack, saveState, state } from "./state.js";
import { esc, getCurrentSegmentIndex, localDateKey, toast, trackStats } from "./utils.js";
import { computeStreakStats, ensureStreakState, isDayActive, logDailyActivity, todayKey } from "./streak.js";
import { trackEvent } from "./tracker.js";
import { playSound } from "./ui-sounds.js";

const ICON = {
  checkSquare: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
  target: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>`,
  trendUp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  play: `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  arrowRight: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  flag: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>`,
  more: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`
};

function computeDashboardMetrics() {
  ensureStreakState();
  const track = activeTrack();
  const tStats = trackStats(track);
  const streakStats = computeStreakStats();
  const currentSeg = getCurrentSegmentIndex(track);

  const allTasks = state.tracks.flatMap((t) => t.tasks);
  const totalTasks = allTasks.length;
  const completedTasks = allTasks.filter((t) => t.done).length;
  const milestonesDone = allTasks.filter((t) => t.type === "milestone" && t.done).length;
  const totalMilestones = allTasks.filter((t) => t.type === "milestone").length;
  const totalPoints = state.tracks.reduce((sum, t) => sum + trackStats(t).xp, 0);
  const focusMinutes = state.analytics.focusMinutes || 0;
  const focusHours = (focusMinutes / 60).toFixed(1);

  const segTasks = track.tasks.filter((t) => t.segment === currentSeg);
  const segPending = segTasks.filter((t) => !t.done);
  const segDone = segTasks.filter((t) => t.done).length;
  const estMinutes = Math.max(25, (segPending.length || segTasks.length || 3) * 25);

  // Last 30 days pill matrix data
  const last30 = [];
  let activeLast30 = 0;
  for (let offset = 29; offset >= 0; offset--) {
    const key = todayKey(-offset);
    const info = isDayActive(key);
    if (info.active) activeLast30++;
    last30.push({ key, isToday: offset === 0, ...info });
  }

  // Last 7 days daily completed actions (S M T W T F S aligned to current week Sun-Sat)
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 = Sun
  const dayLabels = ["S", "M", "T", "W", "T", "F", "S"];
  const weekData = dayLabels.map((label, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek + idx);
    const key = localDateKey(d);
    const info = isDayActive(key);
    const value = (info.act.tasks || 0) * 20 + Math.round((info.act.focusMin || 0) / 5) * 5;
    return { label, key, tasks: info.act.tasks || 0, focusMin: info.act.focusMin || 0, value };
  });
  const weekTotal = weekData.reduce((s, d) => s + d.tasks, 0);
  const weekScoreTotal = weekData.reduce((s, d) => s + d.value, 0);
  const weekMax = Math.max(...weekData.map((d) => d.value), 1);

  // Previous week comparison
  let prevWeekTasks = 0;
  for (let idx = 0; idx < 7; idx++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek - 7 + idx);
    const info = isDayActive(localDateKey(d));
    prevWeekTasks += info.act.tasks || 0;
  }
  const weekDeltaPct = prevWeekTasks > 0
    ? Math.round(((weekTotal - prevWeekTasks) / prevWeekTasks) * 100)
    : weekTotal > 0 ? 100 : 0;

  // 8-week trend series for smooth SVG line chart
  const trendPoints = [];
  for (let w = 7; w >= 0; w--) {
    let wScore = 0;
    for (let dOffset = 0; dOffset < 7; dOffset++) {
      const k = todayKey(-(w * 7 + dOffset));
      const info = isDayActive(k);
      wScore += (info.act.tasks || 0) * 15 + (info.act.focusMin || 0);
    }
    trendPoints.push(wScore);
  }
  // If brand-new user with flat zeros, render gentle rising baseline representing completed tasks
  const hasRealTrend = trendPoints.some((v) => v > 0);
  const chartSeries = trendPoints;

  const startTrendDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 49)
    .toLocaleDateString(undefined, { month: "short", day: "2-digit" });
  const endTrendDate = now.toLocaleDateString(undefined, { month: "short", day: "2-digit" });

  // Last 7 days routine check count
  let routineDays = 0;
  for (let i = 0; i < 7; i++) {
    if (isDayActive(todayKey(-i)).counts) routineDays++;
  }

  return {
    track,
    tStats,
    streakStats,
    currentSeg,
    segTasks,
    segPending,
    segDone,
    totalTasks,
    completedTasks,
    milestonesDone,
    totalMilestones,
    totalPoints,
    focusMinutes,
    focusHours,
    estMinutes,
    last30,
    activeLast30,
    weekData,
    weekTotal,
    weekScoreTotal,
    weekMax,
    weekDeltaPct,
    chartSeries,
    startTrendDate,
    endTrendDate,
    routineDays,
    overallPct: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
    remainingTasks: Math.max(0, totalTasks - completedTasks)
  };
}

function buildTrendSvg(series) {
  const w = 320;
  const h = 64;
  const padX = 6;
  const padY = 10;
  const max = Math.max(...series, 1);
  const min = Math.min(...series, 0);
  const span = Math.max(max - min, 1);

  const pts = series.map((val, i) => {
    const x = padX + (i / (series.length - 1)) * (w - padX * 2);
    const y = h - padY - ((val - min) / span) * (h - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  // Smooth cubic bezier path
  let line = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  const last = pts[pts.length - 1];
  const area = `${line} L ${last.x} ${h} L ${pts[0].x} ${h} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="cadenceTrendGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      <line x1="0" y1="${pts[0].y}" x2="${w}" y2="${pts[0].y}" stroke="var(--line)" stroke-dasharray="4 4" stroke-width="1"/>
      <path d="${area}" fill="url(#cadenceTrendGrad)"/>
      <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="${last.x}" cy="${last.y}" r="4.2" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>
    </svg>
  `;
}

export function buildMiniPlannerCard(monthOffset) {
  const baseDate = new Date();
  baseDate.setDate(1);
  baseDate.setMonth(baseDate.getMonth() + monthOffset);
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const monthLabel = baseDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  // Monday-first grid matching Figma reference
  const firstJsDay = baseDate.getDay(); // 0=Sun..6=Sat
  const offsetDays = (firstJsDay + 6) % 7; // 0=Mon..6=Sun
  const startGrid = new Date(year, month, 1 - offsetDays);
  const todayStr = todayKey(0);
  const selectedKey = state.streak.selectedDate || todayStr;

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startGrid.getFullYear(), startGrid.getMonth(), startGrid.getDate() + i);
    const key = localDateKey(d);
    const isOther = d.getMonth() !== month;
    const isToday = key === todayStr;
    const isSelected = key === selectedKey;
    const info = isDayActive(key);
    cells.push(`
      <button type="button" class="mini-cal-day ${isOther ? "other-month" : ""} ${isToday ? "is-today" : ""} ${isSelected ? "selected" : ""}" data-mini-day="${key}" ${isOther ? 'aria-disabled="true"' : ""}>
        <span>${d.getDate()}</span>
        ${!isOther && info.counts ? `<span class="mini-cal-dot"></span>` : ""}
      </button>
    `);
  }

  return `
    <div class="dash-card">
      <div class="page-eyebrow" style="margin-bottom:2px;">Planner</div>
      <div class="planner-card-head">
        <h2 class="planner-month">${esc(monthLabel)}</h2>
        <div class="planner-nav-btns">
          <button type="button" class="planner-arrow" id="miniCalPrev" aria-label="Previous month">&lsaquo;</button>
          <button type="button" class="planner-arrow" id="miniCalNext" aria-label="Next month">&rsaquo;</button>
        </div>
      </div>
      <div class="mini-cal-weekdays">
        <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
      </div>
      <div class="mini-cal-grid">${cells.join("")}</div>
      <div class="mini-cal-legend">
        <span class="mini-cal-legend-dot"></span>
        <span>Scheduled activity</span>
      </div>
    </div>
  `;
}

export function buildAgendaCard(m) {
  const selKey = state.streak.selectedDate || todayKey(0);
  const [sy, sm, sd] = selKey.split("-").map(Number);
  const selDate = new Date(sy, (sm || 1) - 1, sd || 1);
  const eyebrow = selDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
  const isToday = selKey === todayKey(0);

  const items = rankTasks(m.track.tasks.filter(t => {
    const due = taskDetails(t.details).due;
    return due ? due === selKey : isToday && t.segment === m.currentSeg;
  })).slice(0, 4);
  const iconColors = ["blue", "blue", "green", "amber"];

  const rowsHtml = items.length
    ? items.map((t, idx) => `
        <div class="agenda-item"><button type="button" class="agenda-toggle" data-toggle-agenda="${t.id}" aria-pressed="${t.done}">
          <span class="agenda-item-icon ${iconColors[idx % iconColors.length]}">
            ${t.type === "milestone" ? ICON.flag : t.type === "practice" ? ICON.clock : ICON.checkSquare}
          </span>
          <span class="agenda-item-body">
            <span class="agenda-item-title ${t.done ? "done" : ""}">${esc(t.title)}</span>
            <span class="agenda-item-meta">${esc(taskDetails(t.details).due || "No due date")} &middot; ${t.type === "milestone" ? "Milestone" : t.type === "practice" ? "Focus block" : "Task"}</span>
          </span>
          </button><button type="button" class="agenda-more-btn" data-open-tasks="1" aria-label="View in tasks">${ICON.more}</button>
        </div>
      `).join("")
    : `<div class="agenda-item">
        <div class="agenda-item-icon blue">${ICON.calendar}</div>
        <div class="agenda-item-body">
          <div class="agenda-item-title">Plan tomorrow's priorities</div>
          <div class="agenda-item-meta">Add your first task with +</div>
        </div>
      </div>`;

  return `
    <div class="dash-card">
      <div class="page-eyebrow" style="margin-bottom:2px;">${esc(eyebrow)}</div>
      <div class="agenda-head">
        <h2 class="agenda-title">${isToday ? "Today's agenda" : "Selected agenda"}</h2>
        <button type="button" class="agenda-add-btn" data-quick-add="1" aria-label="Add new task">+</button>
      </div>
      <div class="agenda-count">${items.length} task${items.length === 1 ? "" : "s"} scheduled</div>
      <div class="agenda-list">${rowsHtml}</div>
    </div>
  `;
}

export function renderToday(container, miniCalOffset, setMiniCalOffset, onRerender) {
  const m = computeDashboardMetrics();
  const now = new Date();
  const datePillText = now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const mobileEyebrow = now.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }).toUpperCase().replace(",", " ·");

  const nextTask = rankTasks(m.segTasks)[0] || null;
  const heroStatus = m.segTasks.length > 0 && m.segPending.length === 0
    ? "Complete"
    : m.segDone > 0 ? "In progress" : "Planned";

  const todayInfo = isDayActive(todayKey(0));
  const review = weeklyReview(state.streak.activity);

  const streakPillsHtml = m.last30.map((d) => {
    let cls = "streak-pill";
    if (d.active) cls += " active";
    else if (d.shielded) cls += " shielded";
    else if (d.isToday) cls += " today-pending";
    return `<span class="${cls}" title="${d.key}: ${d.act.tasks || 0} tasks, ${d.act.focusMin || 0}m focus"></span>`;
  }).join("");

  const weekBarsHtml = m.weekData.map((d) => {
    const heightPct = d.value > 0 ? Math.max(20, Math.round((d.value / m.weekMax) * 100)) : 6;
    const isPeak = d.value > 0 && d.value === m.weekMax;
    return `
      <div class="week-bar-col">
        <span class="week-bar-num">${d.value > 0 ? d.value : "–"}</span>
        <div class="week-bar-fill ${d.value === 0 ? "zero" : isPeak ? "peak" : ""}" style="height:${heightPct}%;"></div>
        <span class="week-bar-day">${d.label}</span>
      </div>
    `;
  }).join("");

  const priorityItems = rankTasks(m.segTasks).slice(0, 3);

  container.innerHTML = `
    <div class="today-header">
      <div>
        <div class="page-eyebrow desktop-only">Your daily overview</div>
        <div class="page-eyebrow mobile-only">${esc(mobileEyebrow)}</div>
        <h1 class="page-title">Your daily rhythm</h1>
        <p class="page-sub desktop-only">Plan your day, complete your priorities, and see your progress.</p>
      </div>
      <div class="today-header-actions">
        <button type="button" class="date-pill-btn" data-go-view="calendar">
          ${ICON.calendar}
          <span>${esc(datePillText)}</span>
        </button>
        <button type="button" class="btn-new-task" data-quick-add="1">
          <span>+ New task</span>
        </button>
      </div>
    </div>

    <div class="today-grid">
      <!-- LEFT COLUMN -->
      <div class="today-left">
        <!-- Dark Hero Card -->
        <section class="hero-plan-card" aria-label="Today's Plan">
          <div class="hero-plan-content">
            <div class="hero-top-row">
              <span class="hero-eyebrow">
                ${ICON.checkSquare}
                <span>Today's Tasks</span>
              </span>
              <span class="hero-status-pill">${heroStatus}</span>
            </div>
            <h2 class="hero-title">${esc(m.track.title)}</h2>
            <p class="hero-subtitle">Phase ${m.currentSeg} of ${m.tStats.segCount} &middot; ${m.track.hoursPerWeek} hrs/week focus cadence</p>
            <div class="hero-meta-row">
              <span class="hero-meta-chip">${ICON.clock} ~${m.estMinutes} min</span>
              <span class="hero-meta-chip">${ICON.layers} ${m.segTasks.length} task${m.segTasks.length === 1 ? "" : "s"}</span>
            </div>
            <button type="button" class="hero-cta-btn" data-go-view="roadmap">
              <span class="hero-cta-left">${ICON.play} <span>Start planning</span></span>
              ${ICON.arrowRight}
            </button>
          </div>
          <div class="hero-graphic" aria-hidden="true">
            <svg viewBox="0 0 220 220" fill="none">
              <circle cx="110" cy="110" r="98" stroke="rgba(255,255,255,0.12)" stroke-width="1" stroke-dasharray="3 5"/>
              <circle cx="110" cy="110" r="76" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
              <circle cx="110" cy="110" r="54" fill="rgba(198,206,255,0.08)" stroke="rgba(198,206,255,0.28)" stroke-width="1.2"/>
              <circle cx="48" cy="60" r="3.5" fill="#c6ceff"/>
              <circle cx="164" cy="166" r="2.5" fill="#c6ceff" opacity="0.7"/>
              <g transform="translate(86,86)" stroke="#c6ceff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <rect x="4" y="4" width="40" height="40" rx="10" fill="none" stroke-opacity="0.9"/>
                <polyline points="14 24 21 31 35 17"/>
              </g>
            </svg>
          </div>
        </section>

        <section class="dash-card planning-next">
          <div class="dash-card-head"><h2 class="dash-card-title">Next best task</h2></div>
          ${nextTask ? `<p><strong>${esc(nextTask.title)}</strong> · ${taskDetails(nextTask.details).minutes} min · ${esc(taskDetails(nextTask.details).priority)} priority</p>
          <button type="button" class="btn btn-primary" data-focus-task="${nextTask.id}">Focus on this task</button>` : `<p class="subtle">No remaining tasks in this segment.</p><button type="button" class="btn btn-secondary" data-quick-add="1">Add a task</button>`}
        </section>
        <section class="dash-card planning-next">
          <h2 class="dash-card-title">Last 7 days</h2>
          <p>${review.tasks} tasks · ${review.focusMin} focus minutes · ${review.activeDays}/7 active days</p>
          <p>${(state.habits || []).reduce((n,h) => n + review.days.filter(d => h.days.includes(d.key)).length, 0)} habit check-ins</p>
          <button type="button" class="btn btn-secondary" data-go-view="progress">Review progress</button>
        </section>
        <section class="dash-card planning-next">
          <h2 class="dash-card-title">Habits today</h2>
          ${(state.habits || []).map(h => `<label class="habit-check"><input type="checkbox" data-habit="${esc(h.id)}" ${h.days.includes(todayKey()) ? "checked" : ""}> ${esc(h.title)}</label>`).join("") || '<p class="subtle">Add a habit to build a daily routine.</p>'}
          <button type="button" class="btn btn-secondary" data-add-habit>Add habit</button>
          <button type="button" class="btn btn-ghost" data-manage-habits>Manage habits</button>
        </section>
        <!-- 3-Column KPI Row -->
        <div class="dash-kpi-row">
          <div class="dash-kpi-card">
            <div class="dash-kpi-icon">${ICON.checkSquare}</div>
            <div class="dash-kpi-value">${m.completedTasks}</div>
            <div class="dash-kpi-label">Tasks completed</div>
          </div>
          <div class="dash-kpi-card">
            <div class="dash-kpi-icon">${ICON.layers}</div>
            <div class="dash-kpi-value">${m.totalPoints}</div>
            <div class="dash-kpi-label">Completed points</div>
          </div>
          <div class="dash-kpi-card">
            <div class="dash-kpi-icon">${ICON.target}</div>
            <div class="dash-kpi-value">${m.milestonesDone}/${Math.max(m.totalMilestones, 1)}</div>
            <div class="dash-kpi-label">Milestones</div>
          </div>
        </div>

        <!-- Subtle meta strip (desktop) -->
        <div class="dash-meta-strip">
          <span class="dash-meta-item">${ICON.clock} ${m.focusHours} focus hrs</span>
          <span class="dash-meta-item">${ICON.checkSquare} ${m.totalTasks} total tasks</span>
          <span class="dash-meta-item">${ICON.flag} ${m.streakStats.best}d best streak</span>
        </div>

        <!-- Last 30 days pill matrix -->
        <section class="dash-card">
          <div class="dash-card-head">
            <h2 class="dash-card-title">Last 30 days</h2>
            <span class="dash-card-meta">${m.activeLast30} active days &middot; goal 6/wk</span>
          </div>
          <div class="streak-matrix">${streakPillsHtml}</div>
          <div class="streak-footer">
            <span class="streak-footer-ok">
              ${ICON.check}
              <span>${todayInfo.counts ? "Today's activity logged" : "Complete 1 task or focus block today"}</span>
            </span>
            <span class="dash-card-meta">${todayInfo.act.tasks || 0} tasks &middot; ${todayInfo.act.focusMin || 0}m focus</span>
          </div>
        </section>

        <!-- Desktop 2-Column Charts Row -->
        <div class="dash-charts-row desktop-only" style="display:grid;">
          <section class="dash-card">
            <div class="dash-card-head" style="margin-bottom:6px;">
              <span class="dash-card-meta" style="display:inline-flex;align-items:center;gap:6px;color:var(--ink-muted);font-weight:600;">
                <span style="color:var(--accent);width:14px;height:14px;display:inline-flex;">${ICON.trendUp}</span>
                Productivity progress
              </span>
            </div>
            <div class="chart-kpi-line">
              <span class="chart-big-num">${m.totalPoints}</span>
              <span class="chart-unit">pts</span>
            </div>
            <div class="chart-sub">8-week progress trend</div>
            <div class="chart-svg-wrap">${buildTrendSvg(m.chartSeries)}</div>
            <div class="chart-axis-labels">
              <span>${esc(m.startTrendDate)}</span>
              <span>${esc(m.endTrendDate)}</span>
            </div>
          </section>

          <section class="dash-card">
            <div class="dash-card-head" style="margin-bottom:6px;">
              <span class="dash-card-meta" style="display:inline-flex;align-items:center;gap:6px;color:var(--ink-muted);font-weight:600;">
                <span style="color:var(--accent);width:14px;height:14px;display:inline-flex;">${ICON.layers}</span>
                This week
              </span>
              <span class="badge badge-success">${m.weekDeltaPct >= 0 ? "+" : ""}${m.weekDeltaPct}%</span>
            </div>
            <div class="chart-kpi-line">
              <span class="chart-big-num">${m.weekTotal}</span>
              <span class="chart-unit">tasks</span>
            </div>
            <div class="chart-sub">Daily completed actions</div>
            <div class="week-bars">${weekBarsHtml}</div>
          </section>
        </div>

        <!-- Goal Progress Bar Card (desktop) -->
        <section class="dash-card desktop-only">
          <div class="goal-progress-head">
            <span class="goal-progress-title">${ICON.target} Goal progress</span>
            <button type="button" class="goal-arrow-btn" data-go-view="progress" aria-label="View progress">${ICON.arrowRight}</button>
          </div>
          <div class="goal-progress-val-row">
            <div class="chart-kpi-line">
              <span class="chart-big-num">${m.overallPct}%</span>
              <span class="chart-unit">complete</span>
            </div>
            <span class="dash-card-meta">${m.totalTasks} task goal &middot; ${m.remainingTasks} to go</span>
          </div>
          <div class="goal-bar-track"><div class="goal-bar-fill" style="width:${m.overallPct}%;"></div></div>
        </section>
      </div>

      <!-- RIGHT COLUMN -->
      <aside class="today-right">
        <div class="desktop-only">${buildMiniPlannerCard(miniCalOffset)}</div>
        <div class="desktop-only">${buildAgendaCard(m)}</div>

        <!-- Daily Routines Card (shown on both desktop & mobile) -->
        <section class="dash-card">
          <div class="dash-card-head">
            <h2 class="dash-card-title">Daily routines</h2>
            <span class="badge badge-success">${m.streakStats.current} day streak</span>
          </div>
          <div class="routine-row">
            <span class="routine-left">${ICON.clock} Focus session</span>
            <span class="routine-right">
              <span class="js-focus-live-clock">25:00</span>
              <button type="button" class="btn-ghost btn-sm" data-reset-focus>Reset</button>
              <button type="button" class="routine-play-btn js-focus-play-icon" data-toggle-focus="1" aria-label="Start focus session">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              </button>
            </span>
          </div>
          <div class="routine-row">
            <span class="routine-left">${ICON.book} Morning planning</span>
            <span class="routine-right">
              <span>${m.routineDays} of 7 days</span>
              <button type="button" class="routine-play-btn" data-go-view="rewards" aria-label="Open habit tracker">&rsaquo;</button>
            </span>
          </div>
        </section>

        <!-- Desktop Today's Priorities Card -->
        <section class="dash-card desktop-only">
          <div class="dash-card-head">
            <h2 class="dash-card-title">Today's priorities</h2>
            <span style="font-size:11.5px;font-weight:700;color:var(--success);">${m.segDone} of ${m.segTasks.length} complete</span>
          </div>
          <div class="priority-list">
            ${priorityItems.length
              ? priorityItems.map((t, idx) => `
                  <div class="priority-row" data-toggle-agenda="${t.id}" role="button" tabindex="0">
                    <span class="priority-title ${t.done ? "done" : ""}">${esc(t.title)}</span>
                    <span class="priority-time">${esc(taskDetails(t.details).priority)} priority</span>
                  </div>
                `).join("")
              : `<div class="priority-row"><span class="priority-title subtle">Add priorities to begin</span></div>`}
          </div>
        </section>

        <!-- Mobile Up Next Card (matches Figma Today Mobile.png) -->
        <section class="dash-card mobile-only">
          <div class="dash-card-head">
            <h2 class="dash-card-title">Up next</h2>
            <button type="button" style="font-size:12px;font-weight:700;color:var(--accent);" data-go-view="calendar">Today's agenda</button>
          </div>
          ${nextTask
            ? `<div class="agenda-item"><button type="button" class="agenda-toggle" data-toggle-agenda="${nextTask.id}" aria-pressed="${nextTask.done}">
                <span class="agenda-item-icon green">${ICON.calendar}</span>
                <span class="agenda-item-body">
                  <span class="agenda-item-title ${nextTask.done ? "done" : ""}">${esc(nextTask.title)}</span>
                  <span class="agenda-item-meta">${esc(taskDetails(nextTask.details).due || "No due date")} &middot; ${nextTask.type === "milestone" ? "Milestone" : "Priority task"}</span>
                </span>
                </button><button type="button" class="agenda-more-btn" data-go-view="roadmap" aria-label="Open tasks">${ICON.more}</button>
              </div>`
            : `<div class="agenda-item"><div class="agenda-item-icon green">${ICON.calendar}</div><div class="agenda-item-body"><div class="agenda-item-title">All caught up!</div><div class="agenda-item-meta">Tap + in Tasks to plan ahead</div></div></div>`}
        </section>
      </aside>
    </div>
  `;

  // Wire interactive events cleanly
  container.querySelectorAll("[data-go-view]").forEach((el) => {
    el.addEventListener("click", () => {
      state.activeView = el.dataset.goView;
      saveState();
      onRerender();
    });
  });

  container.querySelectorAll("[data-quick-add]").forEach((el) => {
    el.addEventListener("click", () => window.dispatchEvent(new CustomEvent("cadence:open-quick-task")));
  });

  container.querySelectorAll("[data-habit]").forEach(el => {
    el.onchange = () => {
      const habit = state.habits.find(h => h.id === el.dataset.habit);
      if (!habit) return;
      habit.days = habit.days.filter(d => d !== todayKey());
      if (el.checked) habit.days.push(todayKey());
      saveState(); onRerender();
    };
  });
  container.querySelector("[data-manage-habits]")?.addEventListener("click", () => {
    if (!state.habits.length) { toast("Add a habit first."); return; }
    const dialog = document.createElement("dialog");
    dialog.className = "planning-dialog";
    const heading = document.createElement("h2"); heading.textContent = "Manage habits"; dialog.append(heading);
    for (const habit of state.habits) {
      const row = document.createElement("div"); row.className = "subtask-row";
      const input = document.createElement("input"); input.value = habit.title; input.maxLength = 120; input.setAttribute("aria-label", "Habit name");
      const remove = document.createElement("button"); remove.textContent = "Remove"; remove.type = "button";
      remove.onclick = () => { if (confirm("Remove this habit and its check-in history?")) { state.habits = state.habits.filter(h => h.id !== habit.id); saveState(); row.remove(); } };
      input.onchange = () => { if (input.value.trim()) { habit.title = input.value.trim(); saveState(); } else input.value = habit.title; };
      row.append(input, remove); dialog.append(row);
    }
    const close = document.createElement("button"); close.textContent = "Done"; close.onclick = () => dialog.close(); dialog.append(close);
    dialog.onclose = () => { dialog.remove(); onRerender(); }; document.body.append(dialog); dialog.showModal();
  });
  container.querySelector("[data-add-habit]")?.addEventListener("click", () => {
    const title = window.prompt("Name your daily habit");
    if (!title?.trim() || state.habits.length >= 100) return;
    state.habits.push({ id: uid(), title: title.trim().slice(0,120), days: [] });
    saveState(); onRerender();
  });
  container.querySelectorAll("[data-focus-task]").forEach(el => {
    el.onclick = () => window.dispatchEvent(new CustomEvent("cadence:focus-task", { detail: { id: el.dataset.focusTask } }));
  });
  container.querySelector("[data-reset-focus]")?.addEventListener("click", () => window.dispatchEvent(new CustomEvent("cadence:reset-focus")));
  container.querySelectorAll("[data-toggle-focus]").forEach((el) => {
    el.addEventListener("click", () => window.dispatchEvent(new CustomEvent("cadence:toggle-focus")));
  });

  container.querySelectorAll("[data-open-tasks]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      state.activeView = "roadmap";
      saveState();
      onRerender();
    });
  });

  container.querySelectorAll("[data-toggle-agenda]").forEach((row) => {
    const toggle = () => {
      const task = m.track.tasks.find((t) => t.id === row.dataset.toggleAgenda);
      if (!task) return;
      setTaskCompletion(m.track, task, !task.done);
      logDailyActivity({ tasksDelta: task.done ? 1 : -1 });
      trackEvent("task_toggled", { done: task.done, type: task.type });
      playSound(task.done ? "complete" : "uncomplete");
      saveState();
      onRerender();
      toast(task.done ? "Task completed!" : "Task moved back to active.");
    };
    if (row instanceof HTMLButtonElement) {
      row.addEventListener("click", toggle);
      return;
    }
    row.addEventListener("click", e => { if (!e.target.closest("button")) toggle(); });
    row.addEventListener("keydown", (e) => {
      if (e.target === row && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        toggle();
      }
    });
  });

  document.getElementById("miniCalPrev")?.addEventListener("click", () => {
    setMiniCalOffset(miniCalOffset - 1);
    onRerender();
  });
  document.getElementById("miniCalNext")?.addEventListener("click", () => {
    setMiniCalOffset(miniCalOffset + 1);
    onRerender();
  });
  container.querySelectorAll("[data-mini-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("other-month")) return;
      state.streak.selectedDate = btn.dataset.miniDay;
      saveState();
      onRerender();
    });
  });
}

export function renderProgress(container, onRerender) {
  const m = computeDashboardMetrics();

  const weekBarsHtml = m.weekData.map((d) => {
    const heightPct = d.value > 0 ? Math.max(20, Math.round((d.value / m.weekMax) * 100)) : 6;
    const isPeak = d.value > 0 && d.value === m.weekMax;
    return `
      <div class="week-bar-col">
        <span class="week-bar-num">${d.value > 0 ? d.value : "–"}</span>
        <div class="week-bar-fill ${d.value === 0 ? "zero" : isPeak ? "peak" : ""}" style="height:${heightPct}%;"></div>
        <span class="week-bar-day">${d.label}</span>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Productivity insights</div>
        <h1 class="page-title">Your progress</h1>
      </div>
      <div class="today-header-actions desktop-only">
        <button type="button" class="btn btn-secondary btn-sm" data-go-view="analytics">Activity log</button>
      </div>
    </div>

    <section class="dash-card planning-next">
      <h2 class="dash-card-title">Weekly review</h2>
      <p>${weeklyReview(state.streak.activity).tasks} tasks completed in the last 7 days.</p>
      <p class="subtle">Review unfinished tasks and adjust priorities for the coming week.</p>
      <button type="button" class="btn btn-secondary" data-go-view="roadmap">Review tasks</button>
      <h3>Recent focus sessions</h3>
      ${(state.focusHistory || []).slice(0, 5).map(f => `<p>${esc(f.date)} · ${f.minutes} min · ${esc(f.title || "General focus")}</p>`).join("") || '<p class="subtle">No completed sessions yet.</p>'}
    </section>
    <div class="progress-kpi-grid">
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.checkSquare}</div>
        <div class="dash-kpi-value">${m.completedTasks}</div>
        <div class="dash-kpi-label">Tasks</div>
      </div>
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.layers}</div>
        <div class="dash-kpi-value">${m.totalPoints}</div>
        <div class="dash-kpi-label">Points</div>
      </div>
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.target}</div>
        <div class="dash-kpi-value">${m.milestonesDone}</div>
        <div class="dash-kpi-label">Milestones</div>
      </div>
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.clock}</div>
        <div class="dash-kpi-value">${m.focusHours}</div>
        <div class="dash-kpi-label">Hours</div>
      </div>
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.flag}</div>
        <div class="dash-kpi-value">${m.streakStats.current}d</div>
        <div class="dash-kpi-label">Streak</div>
      </div>
      <div class="dash-kpi-card">
        <div class="dash-kpi-icon">${ICON.trendUp}</div>
        <div class="dash-kpi-value">${m.streakStats.best}d</div>
        <div class="dash-kpi-label">Best</div>
      </div>
    </div>

    <section class="dash-card" style="margin-bottom:14px;">
      <div class="dash-card-head" style="margin-bottom:6px;">
        <span class="dash-card-meta" style="display:inline-flex;align-items:center;gap:6px;color:var(--ink-muted);font-weight:600;">
          <span style="color:var(--accent);width:14px;height:14px;display:inline-flex;">${ICON.trendUp}</span>
          Productivity progress
        </span>
      </div>
      <div class="chart-kpi-line">
        <span class="chart-big-num">${m.totalPoints}</span>
        <span class="chart-unit">pts</span>
      </div>
      <div class="chart-sub">8-week progress trend</div>
      <div class="chart-svg-wrap" style="height:82px;">${buildTrendSvg(m.chartSeries)}</div>
      <div class="chart-axis-labels">
        <span>${esc(m.startTrendDate)}</span>
        <span>${esc(m.endTrendDate)}</span>
      </div>
    </section>

    <section class="dash-card" style="margin-bottom:14px;">
      <div class="dash-card-head" style="margin-bottom:6px;">
        <span class="dash-card-meta" style="display:inline-flex;align-items:center;gap:6px;color:var(--ink-muted);font-weight:600;">
          <span style="color:var(--accent);width:14px;height:14px;display:inline-flex;">${ICON.layers}</span>
          This week
        </span>
        <span class="badge badge-success">${m.weekDeltaPct >= 0 ? "+" : ""}${m.weekDeltaPct}%</span>
      </div>
      <div class="chart-kpi-line">
        <span class="chart-big-num">${m.weekTotal}</span>
        <span class="chart-unit">tasks</span>
      </div>
      <div class="chart-sub">Daily completed actions</div>
      <div class="week-bars" style="height:108px;">${weekBarsHtml}</div>
    </section>

    <section class="dash-card">
      <div class="goal-progress-head">
        <span class="goal-progress-title">${ICON.target} Goal progress</span>
        <button type="button" class="goal-arrow-btn" data-go-view="roadmap" aria-label="Open tasks">${ICON.arrowRight}</button>
      </div>
      <div class="goal-progress-val-row">
        <div class="chart-kpi-line">
          <span class="chart-big-num">${m.overallPct}%</span>
          <span class="chart-unit">complete</span>
        </div>
        <span class="dash-card-meta">${m.totalTasks} task goal &middot; ${m.remainingTasks} to go</span>
      </div>
      <div class="goal-bar-track"><div class="goal-bar-fill" style="width:${m.overallPct}%;"></div></div>
    </section>
  `;

  container.querySelectorAll("[data-go-view]").forEach((el) => {
    el.addEventListener("click", () => {
      state.activeView = el.dataset.goView;
      saveState();
      onRerender();
    });
  });
}

export function getDashboardMetrics() {
  return computeDashboardMetrics();
}
