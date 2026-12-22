import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import vm from "node:vm";
import { esc } from "../js/utils.js";

test("the cached shell references existing files", async () => {
  const source = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const context = { self: { addEventListener() {} } };
  vm.runInNewContext(`${source}\nglobalThis.assets = ASSETS;`, context);
  assert.ok(context.assets.includes("./index.html"));
  await Promise.all(context.assets.map(asset => access(new URL(asset, new URL("../", import.meta.url)))));
});

test("HTML escaping handles markup and attribute delimiters", () => {
  assert.equal(esc(`<img src="x" onerror='alert(1)'> &`),
    "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp;");
  assert.equal(esc(null), "");
});
