import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {resolve,sep,extname} from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url)).replace(/[\\/]$/,"");
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json"};
createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,"http://localhost");
  const name=decodeURIComponent(url.pathname)==="/"?"index.html":decodeURIComponent(url.pathname).slice(1);
  if(!["GET","HEAD"].includes(req.method)|| !/^(index\.html|staff\.html|sw\.js|manifest\.webmanifest|(?:js|css|icons)\/[a-zA-Z0-9_./-]+)$/.test(name)) throw Error();
  const path=resolve(root,name);
  if(!path.startsWith(root+sep)||!types[extname(path)]) throw Error();
  const data=await readFile(path);
  res.writeHead(200,{"Content-Type":types[extname(path)],"Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"});
  res.end(req.method==="HEAD"?undefined:data);
 }catch{res.writeHead(404);res.end();}
}).listen(8080,"127.0.0.1",()=>console.log("Cadence ready at http://localhost:8080"));

