import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("./.tools/node_modules/playwright-core");
const root = fileURLToPath(new URL("../", import.meta.url));
const assets = fileURLToPath(new URL("./assets/", import.meta.url));
await mkdir(assets, { recursive: true });
const types = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".png":"image/png", ".webmanifest":"application/manifest+json" };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(resolve(root) + sep)) throw Error("Invalid path");
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--no-first-run"] });
const dateKey = offset => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
};
const tasks = [
  ["Map the project milestones", 1, true], ["Review research notes", 1, true],
  ["Draft the project outline", 1, false], ["Practice presentation", 1, false],
  ["Build the first prototype", 2, false], ["Review feedback", 2, false],
  ["Prepare final presentation", 3, false], ["Publish the portfolio", 4, false]
].map(([title, segment, done], i) => ({ id:"demo-task-"+i, title, segment, done, type:i===6?"milestone":"core", details:{} }));
const activity = Object.fromEntries(Array.from({length: 12}, (_, i) => [dateKey(-i), {tasks: i % 3 + 1, focusMin: 25 + (i % 4)*15, note:""}]));
const demo = {
  theme:"light", userId:"demo-local", profile:{name:"Alex", role:"Student & creator", bio:""},
  activeView:"today", activeTrackId:"demo-track", filter:"all",
  tracks:[{id:"demo-track",focusId:"design",title:"Portfolio Launch",startDate:dateKey(-5),durationWeeks:8,segmentWeeks:2,hoursPerWeek:6,rewardEvery:1,tasks,rewards:{1:"Coffee break"},claimed:{}}],
  streak:{activity,shields:{},shieldsLeft:2,bestStreak:12,selectedDate:dateKey(0)},
  analytics:{enabled:false,shareEnabled:false,sessions:0,focusMinutes:420,events:[]},
  notifications:[], habits:[], focusHistory:[], reminderPrefs:{browserEnabled:false}
};
async function context(seed) {
  const ctx = await browser.newContext({viewport:{width:480,height:850},deviceScaleFactor:2,serviceWorkers:"block"});
  await ctx.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  if (seed) await ctx.addInitScript(data => {
    localStorage.setItem("cadence_planner_v2", JSON.stringify(data));
    localStorage.setItem("cadence_guest_mode_v1","true");
    localStorage.setItem("cadence_local_guest_v1","true");
    localStorage.setItem("cadence_permissions_seen_v1","true");
  }, demo);
  return ctx;
}
try {
  const ctx = await context(true), page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector("#app:not(.hidden)", {timeout:20000});
  await page.waitForTimeout(500);
  await page.screenshot({path:assets+"/today.png"});
  for (const view of ["roadmap","progress","calendar"]) {
    await page.locator('#sidebar [data-view="'+view+'"]').evaluate(el => el.click());
    await page.waitForTimeout(400);
    await page.screenshot({path:assets+"/"+view+".png"});
    if (view === "roadmap") {
      await page.locator(".segment-card").first().evaluate(el => el.scrollIntoView({block:"start"}));
      await page.waitForTimeout(400);
      await page.screenshot({path:assets+"/tasks.png"});
    }
    if (view === "progress") {
      await page.getByText("Productivity progress", {exact:false}).first().evaluate(el => el.scrollIntoView({block:"start"}));
      await page.waitForTimeout(400);
      await page.screenshot({path:assets+"/progress-detail.png"});
    }
    await page.evaluate(() => { document.querySelectorAll("*").forEach(el => { if (el.scrollTop) el.scrollTop = 0; }); window.scrollTo(0,0); });
  }
  await ctx.close();
  const entry = await context(false), login = await entry.newPage();
  await login.goto(base);
  await login.waitForSelector("#email-entry-form", {timeout:20000});
  await login.waitForTimeout(700);
  await login.screenshot({path:assets+"/entry.png"});
  await entry.close();
  console.log("Captured real Cadence screens with fictional data.");
} finally { await browser.close(); server.close(); }
