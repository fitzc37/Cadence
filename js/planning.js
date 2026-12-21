import { isValidDateKey, localDateKey, shiftLocalDateKey, uid } from "./utils.js";

export function taskDetails(raw = {}) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    repeat: ["daily", "weekly"].includes(d.repeat) ? d.repeat : "none",
    nextId: String(d.nextId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0,80),
    priority: ["high", "normal", "low"].includes(d.priority) ? d.priority : "normal",
    due: isValidDateKey(d.due) ? d.due : "",
    minutes: Math.min(480, Math.max(5, Math.round(Number(d.minutes) || 25))),
    subtasks: Array.isArray(d.subtasks) ? d.subtasks.slice(0, 50).filter(x => x && typeof x.title === "string" && x.title.trim()).map(x => ({ title: x.title.trim().slice(0, 200), done: Boolean(x.done) })) : []
  };
}

export function rankTasks(tasks, today = localDateKey()) {
  const weight = { high: 0, normal: 1, low: 2 };
  return tasks.filter(t => !t.done).map((task, index) => ({ task, index, d: taskDetails(task.details) }))
    .sort((a,b) => {
      const aDue = a.d.due || "9999-12-31", bDue = b.d.due || "9999-12-31";
      const aUrgent = aDue <= today ? 0 : 1, bUrgent = bDue <= today ? 0 : 1;
      return aUrgent - bUrgent || (aUrgent === 0 ? aDue.localeCompare(bDue) : 0)
        || weight[a.d.priority] - weight[b.d.priority] || aDue.localeCompare(bDue) || a.index - b.index;
    }).map(x => x.task);
}

export function weeklyReview(activity = {}, today = new Date()) {
  const days = Array.from({length: 7}, (_, i) => {
    const key = shiftLocalDateKey(i - 6, today);
    const row = activity[key] || {};
    return { key, tasks: Math.max(0, Number(row.tasks) || 0), focusMin: Math.max(0, Number(row.focusMin) || 0) };
  });
  return { days, tasks: days.reduce((s,d) => s+d.tasks, 0), focusMin: days.reduce((s,d) => s+d.focusMin, 0), activeDays: days.filter(d => d.tasks || d.focusMin).length };
}

export function setTaskCompletion(track, task, done, today = localDateKey()) {
  if (Boolean(task.done) === Boolean(done)) return false;
  task.done = Boolean(done);
  const d = taskDetails(task.details);
  if (task.done && d.repeat !== "none" && !track.tasks.some(t => t.id === d.nextId)) {
    const baseKey = d.due || today;
    const [y,m,day] = baseKey.split("-").map(Number);
    const due = shiftLocalDateKey(d.repeat === "daily" ? 1 : 7, new Date(y,m-1,day));
    const next = { id: uid(), title: task.title, type: task.type, segment: task.segment, done: false,
      details: { ...d, due, nextId: "", subtasks: d.subtasks.map(s => ({ ...s, done: false })) } };
    track.tasks.push(next);
    task.details = { ...d, nextId: next.id };
  }
  return true;
}

export function dueTasks(tracks, date) {
  return tracks.flatMap(track => (track.tasks || []).filter(task => taskDetails(task.details).due === date)
    .map(task => ({ track, task, minutes: taskDetails(task.details).minutes })));
}
