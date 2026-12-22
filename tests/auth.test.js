import test from "node:test";
import assert from "node:assert/strict";
import { signInAnonymously, currentAuthUser, updateGuestAccount, clearOAuthSession } from "../js/supabase-sync.js";

const values = new Map();
globalThis.localStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key)
};

test("guest sessions are created once and reused", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.match(url, /\/auth\/v1\/signup$/);
    assert.deepEqual(JSON.parse(options.body), { data: {} });
    return Response.json({ access_token: "guest-token", refresh_token: "refresh", user: { id: "guest-id", is_anonymous: true } });
  };
  try {
    assert.equal((await signInAnonymously()).id, "guest-id");
    assert.equal(currentAuthUser().is_anonymous, true);
    assert.equal((await signInAnonymously()).id, "guest-id");
    assert.equal(calls, 1);
  } finally { clearOAuthSession(); globalThis.fetch = originalFetch; }
});

test("failed guest creation does not create a local session", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ message: "Anonymous sign-ins disabled" }, { status: 400 });
  try {
    await assert.rejects(signInAnonymously(), /disabled/);
    assert.equal(currentAuthUser(), null);
  } finally { globalThis.fetch = originalFetch; }
});

test("linking a guest uses its existing authenticated identity", async () => {
  const originalFetch = globalThis.fetch;
  localStorage.setItem("cadence_supabase_session_v1", JSON.stringify({
    access_token: "guest-token", user: { id: "guest-id", is_anonymous: true }
  }));
  globalThis.fetch = async (url, options) => {
    assert.match(url, /\/auth\/v1\/user/);
    assert.equal(options.method, "PUT");
    assert.equal(options.headers.Authorization, "Bearer guest-token");
    assert.deepEqual(JSON.parse(options.body), { email: "person@example.com" });
    return Response.json({ id: "guest-id", email: "person@example.com", is_anonymous: true });
  };
  try {
    await updateGuestAccount({ email: "person@example.com" });
    assert.equal(currentAuthUser().id, "guest-id");
    assert.equal(currentAuthUser().email, "person@example.com");
  } finally { clearOAuthSession(); globalThis.fetch = originalFetch; }
});
