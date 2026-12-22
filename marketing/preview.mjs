import {createRequire} from "node:module";
import {fileURLToPath,pathToFileURL} from "node:url";
import {join} from "node:path";
const require=createRequire(import.meta.url);
const {chromium}=require("./.tools/node_modules/playwright-core");
const base=fileURLToPath(new URL("./",import.meta.url));
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
  const page=await browser.newPage({viewport:{width:720,height:1280}});
  await page.goto(pathToFileURL(join(base,"studio.html")).href);
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  const frames=[];
  for(const t of [.9,4.8,7.9,10.8,13.7,16.5]){
    await page.evaluate(t=>window.renderFrame(t),t);
    frames.push((await page.screenshot({type:"jpeg",quality:85})).toString("base64"));
  }
  await page.setViewportSize({width:1080,height:1280});
  await page.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat(3,360px);background:#10152a">'+frames.map(f=>'<img style="width:360px;height:640px" src="data:image/jpeg;base64,'+f+'">').join("")+'</body>');
  await page.screenshot({path:join(base,"output/contact-sheet.png")});
} finally {await browser.close();}
