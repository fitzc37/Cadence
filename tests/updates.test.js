import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("updates wait for user activation and report their version", async () => {
  const handlers = {};
  let activated = 0, cached = false, install;
  const self = {
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: () => { activated++; }
  };
  const caches = { open: async () => ({ addAll: async () => { cached = true; } }) };
  vm.runInNewContext(await readFile(new URL("../sw.js", import.meta.url), "utf8"), { self, caches });
  handlers.install({ waitUntil: promise => { install = promise; } });
  await install;
  assert.equal(cached, true);
  assert.equal(activated, 0);
  let version;
  handlers.message({ data: { type: "CADENCE_VERSION" }, ports: [{ postMessage: data => { version = data.version; } }] });
  assert.match(version, /^cadence-shell-v/);
  handlers.message({ data: { type: "CADENCE_ACTIVATE" } });
  assert.equal(activated, 1);
});
