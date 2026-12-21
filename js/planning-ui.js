import { state, saveState } from "./state.js";
import { taskDetails } from "./planning.js";

export function openTaskDetails(track, task, onChange) {
  const d = taskDetails(task.details);
  const dialog = document.createElement("dialog");
  dialog.className = "planning-dialog";
  dialog.innerHTML = `<form method="dialog" class="planning-form">
    <h2>Edit task details</h2>
    <label>Priority <select name="priority"><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label>
    <label>Repeat <select name="repeat"><option value="none">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
    <label>Due date <input name="due" type="date"></label>
    <label>Estimated minutes <input name="minutes" type="number" min="5" max="480" required></label>
    <fieldset><legend>Subtasks</legend><div class="subtask-list"></div>
    <button type="button" class="btn btn-secondary" data-add-subtask>Add subtask</button></fieldset>
    <div class="modal-actions"><button value="cancel" class="btn btn-secondary">Cancel</button><button type="submit" value="save" class="btn btn-primary">Save details</button></div>
  </form>`;
  const form = dialog.querySelector("form");
  form.elements.priority.value = d.priority;
  form.elements.due.value = d.due;
  form.elements.repeat.value = d.repeat;
  form.elements.minutes.value = d.minutes;
  const list = dialog.querySelector(".subtask-list");
  function addSubtask(item = {}) {
    if (list.children.length >= 50) return;
    const row = document.createElement("div");
    row.className = "subtask-row";
    const check = document.createElement("input"); check.type = "checkbox"; check.checked = Boolean(item.done); check.setAttribute("aria-label", "Subtask complete");
    const title = document.createElement("input"); title.value = item.title || ""; title.maxLength = 200; title.placeholder = "Subtask"; title.setAttribute("aria-label", "Subtask title");
    const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Remove"; remove.onclick = () => row.remove();
    row.append(check, title, remove); list.append(row);
  }
  d.subtasks.forEach(addSubtask);
  dialog.querySelector("[data-add-subtask]").onclick = () => addSubtask();
  form.addEventListener("submit", e => {
    if (e.submitter?.value !== "save") return;
    e.preventDefault();
    task.details = taskDetails({ nextId: d.nextId, repeat: form.elements.repeat.value, priority: form.elements.priority.value, due: form.elements.due.value,
      minutes: form.elements.minutes.value, subtasks: [...list.children].map(row => ({ done: row.children[0].checked, title: row.children[1].value })) });
    saveState(); dialog.close(); onChange();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog); dialog.showModal();
}
