import test from "node:test";
import assert from "node:assert/strict";
import {
  getCurrentSegmentIndex,
  getFirstRewardCheckpoint,
  getSegmentCount,
  getSegmentDates,
  isRewardCheckpoint,
  isSegmentComplete,
  localDateKey,
  shiftLocalDateKey,
  trackStats
} from "../js/utils.js";
import { validateAndNormalize } from "../js/state.js";

const sampleTrack = (overrides = {}) => ({
  id: "track_1",
  title: "Learning plan",
  startDate: "2026-01-05",
  durationWeeks: 10,
  segmentWeeks: 2,
  rewardEvery: 1,
  tasks: [
    { id: "task_1", title: "Read", type: "core", segment: 1, done: true },
    { id: "task_2", title: "Practice", type: "practice", segment: 1, done: true },
    { id: "task_3", title: "Build", type: "milestone", segment: 2, done: false }
  ],
  rewards: {},
  claimed: {},
  ...overrides
});

test("local date keys are formatted from local calendar fields", () => {
  const date = new Date(2026, 11, 19, 23, 45, 0);
  assert.equal(localDateKey(date), "2026-12-19");
});

test("date shifting follows calendar days rather than fixed milliseconds", () => {
  const date = new Date(2026, 2, 8, 23, 30, 0);
  assert.equal(shiftLocalDateKey(1, date), "2026-03-09");
});

test("segment count rounds up partial final segments", () => {
  assert.equal(getSegmentCount(sampleTrack()), 5);
  assert.equal(getSegmentCount(sampleTrack({ durationWeeks: 9, segmentWeeks: 4 })), 3);
});

test("current segment uses local calendar days", () => {
  const startDate = shiftLocalDateKey(-30);
  assert.equal(getCurrentSegmentIndex(sampleTrack({ startDate, durationWeeks: 12, segmentWeeks: 2 })), 3);
});

test("segment dates use the configured calendar window", () => {
  assert.equal(getSegmentDates(sampleTrack(), 1), "Jan 5 – Jan 18");
  assert.equal(getSegmentDates(sampleTrack(), 2), "Jan 19 – Feb 1");
  assert.equal(getSegmentDates(sampleTrack({ durationWeeks: 9, segmentWeeks: 4 }), 3), "Mar 2 – Mar 8");
});

test("every-segment and every-second-segment reward schedules are enforced", () => {
  const track = sampleTrack({ rewardEvery: 2 });
  assert.equal(isRewardCheckpoint(track, 1), false);
  assert.equal(isRewardCheckpoint(track, 2), true);
  assert.equal(isRewardCheckpoint(track, 4), true);
  assert.equal(isRewardCheckpoint(track, 5), false);
});

test("midpoint and final reward schedule handles odd and even plans", () => {
  const odd = sampleTrack({ rewardEvery: 0, durationWeeks: 10, segmentWeeks: 2 });
  assert.deepEqual([1, 2, 3, 4, 5].filter((n) => isRewardCheckpoint(odd, n)), [3, 5]);
  const even = sampleTrack({ rewardEvery: 0, durationWeeks: 8, segmentWeeks: 2 });
  assert.deepEqual([1, 2, 3, 4].filter((n) => isRewardCheckpoint(even, n)), [2, 4]);
});


test("first reward is assigned to the first scheduled checkpoint", () => {
  assert.equal(getFirstRewardCheckpoint({ durationWeeks: 8, segmentWeeks: 2, rewardEvery: 1 }), 1);
  assert.equal(getFirstRewardCheckpoint({ durationWeeks: 8, segmentWeeks: 2, rewardEvery: 2 }), 2);
  assert.equal(getFirstRewardCheckpoint({ durationWeeks: 8, segmentWeeks: 2, rewardEvery: 0 }), 2);
  assert.equal(getFirstRewardCheckpoint({ durationWeeks: 2, segmentWeeks: 2, rewardEvery: 0 }), 1);
  assert.equal(getFirstRewardCheckpoint({ durationWeeks: 1, segmentWeeks: 2, rewardEvery: 2 }), 1);
  assert.equal(isRewardCheckpoint({ durationWeeks: 1, segmentWeeks: 2, rewardEvery: 2 }, 1), true);
});

test("segment completion requires at least one task and all tasks done", () => {
  const track = sampleTrack();
  assert.equal(isSegmentComplete(track, 1), true);
  assert.equal(isSegmentComplete(track, 2), false);
  assert.equal(isSegmentComplete(track, 3), false);
});

test("track statistics count completed work and earned points", () => {
  const stats = trackStats(sampleTrack());
  assert.deepEqual(
    { total: stats.total, done: stats.done, xp: stats.xp, pct: stats.pct, segCount: stats.segCount, completedSegs: stats.completedSegs },
    { total: 3, done: 2, xp: 30, pct: 67, segCount: 5, completedSegs: 1 }
  );
});

test("import validation normalizes IDs, bounds and invalid task types", () => {
  const normalized = validateAndNormalize({
    tracks: [{
      id: 'weird "id"',
      title: "  Imported track  ",
      durationWeeks: 999,
      segmentWeeks: 2,
      tasks: [{ id: "t_1", title: "  Task  ", type: "unknown", segment: 900, done: true }]
    }],
    activeView: "not-a-view",
    theme: "invalid"
  });
  assert.ok(normalized);
  assert.equal(normalized.tracks[0].id.includes('"'), false);
  assert.equal(normalized.tracks[0].title, "Imported track");
  assert.equal(normalized.tracks[0].durationWeeks, 520);
  assert.equal(normalized.tracks[0].tasks[0].type, "core");
  assert.equal(normalized.tracks[0].tasks[0].segment, 260);
  assert.equal(normalized.activeView, "roadmap");
  assert.equal(normalized.theme, "light");
});
