import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("./.tools/node_modules/playwright-core");
const base = fileURLToPath(new URL("./", import.meta.url));
const ffmpeg = join(base, ".tools/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe");
const out = join(base, "output");
await mkdir(out, { recursive:true });
const short = process.argv.includes("--short");
const duration = short ? 9 : 18;
const fps = 24;
const name = short ? "cadence-quick-cut" : "cadence-launch";

// An original, synthesized electronic soundtrack. No third-party samples.
function soundtrack(seconds) {
  const rate=48000, frames=rate*seconds, wav=Buffer.alloc(44+frames*4);
  wav.write("RIFF",0);wav.writeUInt32LE(36+frames*4,4);wav.write("WAVEfmt ",8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*4,28);wav.writeUInt16LE(4,32);
  wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(frames*4,40);
  const chords=[[48,55,59,64],[45,52,55,60],[41,48,57,60],[43,50,55,59]];
  const hz=n=>440*Math.pow(2,(n-69)/12);
  const tau=2*Math.PI;
  let rng=123456789;
  for(let i=0;i<frames;i++){
    const t=i/rate, beat=t*2, half=beat*2;
    const b=Math.floor(beat), h=Math.floor(half);
    const bt=(beat-b)*.5, ht=(half-h)*.25;
    const chord=chords[Math.floor(t/2)%4];
    rng=(1664525*rng+1013904223)>>>0;
    const noise=(rng/4294967296)*2-1;
    const kick=b%4===0||b%4===2 ? Math.sin(tau*(48*bt+42*(1-Math.exp(-bt*24))/24))*Math.exp(-bt*13)*.52 : 0;
    const snare=b%4===1||b%4===3 ? noise*Math.exp(-bt*24)*.19 + Math.sin(tau*170*bt)*Math.exp(-bt*29)*.08 : 0;
    const hat=noise*Math.exp(-ht*(h%2?70:48))*.07;
    const bass=Math.sin(tau*hz(chord[0]-12)*bt)*Math.exp(-bt*5)*.22;
    const arpNote=chord[[1,2,3,2,1,3,2,3][h%8]]+12;
    const env=(1-Math.exp(-ht*100))*Math.exp(-ht*11);
    const arp=(Math.sin(tau*hz(arpNote)*ht)+.22*Math.sin(tau*hz(arpNote)*2*ht))*env*.13;
    const ct=t%2, padEnv=Math.min(1,ct*5,(2-ct)*5);
    let pad=0;
    for(const n of chord.slice(1)) pad+=Math.sin(tau*hz(n)*ct)*.018*padEnv;
    const fade=Math.min(1,t*12,(seconds-t)*2.5);
    const center=kick+snare+hat+bass+pad;
    const pan=(h%2 ? .25 : -.25);
    const limit=x=>Math.tanh(x*1.15)*.8;
    wav.writeInt16LE(Math.round(limit((center+arp*(1-pan))*fade)*32767),44+i*4);
    wav.writeInt16LE(Math.round(limit((center+arp*(1+pan))*fade)*32767),46+i*4);
  }
  return wav;
}
const audio = join(out,name+".wav");
await writeFile(audio,soundtrack(duration));
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--no-first-run"]});
let encoder;
try {
  const page=await browser.newPage({viewport:{width:720,height:1280},deviceScaleFactor:1});
  await page.goto(pathToFileURL(join(base,"studio.html")).href);
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  await page.evaluate(s=>window.renderFrame(.9,s),short);
  await page.screenshot({path:join(out,name+"-cover.png")});
  encoder=spawn(ffmpeg,["-y","-hide_banner","-loglevel","error","-f","image2pipe","-vcodec","mjpeg","-framerate",String(fps),"-i","pipe:0","-i",audio,"-vf","scale=1080:1920:flags=lanczos","-c:v","libx264","-preset","fast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart","-shortest",join(out,name+".mp4")],{windowsHide:true});
  let errors="";
  encoder.stderr.on("data",chunk=>{errors+=chunk.toString()});
  const finished=once(encoder,"exit");
  for(let frame=0;frame<duration*fps;frame++){
    await page.evaluate(({t,short})=>window.renderFrame(t,short),{t:frame/fps,short});
    const jpeg=await page.screenshot({type:"jpeg",quality:90});
    if(!encoder.stdin.write(jpeg)) await once(encoder.stdin,"drain");
    if(frame%96===0) console.log(name,frame+"/"+duration*fps);
  }
  encoder.stdin.end();
  const [code]=await finished;
  if(code!==0) throw Error("ffmpeg: "+errors);
  console.log("Exported "+join(out,name+".mp4"));
} finally {
  encoder?.kill();
  await browser.close();
}
