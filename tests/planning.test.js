import test from "node:test";
import assert from "node:assert/strict";
import { rankTasks, taskDetails, weeklyReview, setTaskCompletion } from "../js/planning.js";

test("prioritizes overdue, then priority and due date; excludes completed", () => {
  const tasks = [
    {id:"a", details:{priority:"high"}},
    {id:"b", details:{due:"2026-12-20", priority:"low"}},
    {id:"c", done:true},
    {id:"d", details:{priority:"normal",due:"2026-12-23"}}
  ];
  assert.deepEqual(rankTasks(tasks,"2026-12-21").map(t=>t.id),["b","a","d"]);
});
test("normalizes invalid task details", () => {
  const d=taskDetails({due:"2026-02-30",minutes:999,priority:"bad",subtasks:[{title:"  Read  ",done:1}]});
  assert.equal(d.due,""); assert.equal(d.minutes,480); assert.equal(d.priority,"normal");
  assert.deepEqual(d.subtasks,[{title:"Read",done:true}]);
});
test("weekly review uses seven local calendar days", () => {
  const r=weeklyReview({"2026-12-20":{tasks:2,focusMin:25},"2026-12-01":{tasks:9}},new Date(2026,11,21));
  assert.equal(r.days.length,7); assert.equal(r.tasks,2); assert.equal(r.focusMin,25); assert.equal(r.activeDays,1);
});
test("recurring tasks create one next occurrence across undo and redo", () => {
  const t={id:"one",title:"Read",segment:1,type:"core",done:false,details:{repeat:"weekly",due:"2026-12-21",subtasks:[{title:"Page",done:true}]}};
  const track={tasks:[t]};
  setTaskCompletion(track,t,true,"2026-12-21");
  assert.equal(track.tasks.length,2); assert.equal(track.tasks[1].details.due,"2026-12-28");
  assert.equal(track.tasks[1].details.subtasks[0].done,false);
  setTaskCompletion(track,t,false); setTaskCompletion(track,t,true);
  assert.equal(track.tasks.length,2);
});
