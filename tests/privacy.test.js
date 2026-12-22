import test from "node:test";
import assert from "node:assert/strict";
import { state, validateAndNormalize } from "../js/state.js";

test("activity collection and sharing default to off", () => {
  assert.equal(state.analytics.enabled, false);
  assert.equal(state.analytics.shareEnabled, false);
});

test("legacy imports do not silently enable activity sharing", () => {
  const normalized = validateAndNormalize({
    tracks: [{ id: "plan", title: "Plan", tasks: [] }],
    analytics: { enabled: true, webhookUrl: "https://example.com/events" }
  });
  assert.equal(normalized.analytics.enabled, true);
  assert.equal(normalized.analytics.shareEnabled, false);
});

test("explicit sharing preference survives normalization", () => {
  const normalized = validateAndNormalize({
    tracks: [{ id: "plan", title: "Plan", tasks: [] }],
    analytics: { enabled: true, shareEnabled: true }
  });
  assert.equal(normalized.analytics.shareEnabled, true);
});
