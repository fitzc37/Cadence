import { cp, mkdir, rm, readFile, writeFile, lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(root, "dist");
const marker = join(out, ".cadence-build");
try {
  const info = await lstat(out);
  if (!info.isDirectory() || info.isSymbolicLink() || (await readFile(marker, "utf8")).trim() !== "Cadence generated output")
    throw new Error("dist exists without a valid build marker. Move it before building.");
  await rm(out, { recursive: true });
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
await mkdir(out, { recursive: true });
await writeFile(marker, "Cadence generated output\n");
for (const file of ["index.html","staff.html","privacy.html","sw.js","manifest.webmanifest"])
  await cp(join(root,file),join(out,file));
for (const dir of ["js","css","icons"])
  await cp(join(root,dir),join(out,dir),{recursive:true, dereference:false, filter: async path => {
    const info=await lstat(path);
    return !info.isSymbolicLink() && !path.split(/[\\/]/).some(part=>part.startsWith("."));
  }});
await cp(join(root,"_headers"),join(out,"_headers"));
console.log("Static site built in dist/");

