import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
const root=fileURLToPath(new URL("../",import.meta.url));
const pkg=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"));
const gates=JSON.parse(readFileSync(new URL("./verification-gates.json",import.meta.url),"utf8"));
if(!Array.isArray(gates)||gates.length!==new Set(gates).size||gates.some(k=>typeof k!=="string"||!/^[\w:-]+$/.test(k)||k==="verify"||typeof pkg.scripts[k]!=="string"))throw Error("Invalid verification manifest");
const legacy=pkg.scripts.verify.split(' && ').map(command=>command.startsWith('pnpm ')?command.slice(5):null);
if(JSON.stringify(legacy)!==JSON.stringify(gates))throw Error('Verification manifest differs from canonical pnpm verify chain');
const started=performance.now();
const pnpm=process.env.npm_execpath;
for(const name of gates){
 const command=pkg.scripts[name];
 const direct=/^node [\w./ -]+$/.test(command);
 const time=performance.now();
 console.log("\n[verify] "+name);
 const result=direct?spawnSync(process.execPath,command.slice(5).split(/ +/),{cwd:root,stdio:"inherit"}):pnpm&&/\.(?:c?js|mjs)$/.test(pnpm)?spawnSync(process.execPath,[pnpm,"run",name],{cwd:root,stdio:"inherit"}):spawnSync("pnpm",["run",name],{cwd:root,stdio:"inherit",shell:process.platform==="win32"});
 console.log("[verify] "+name+" "+Math.round(performance.now()-time)+"ms");
 if(result.error)console.error(result.error.message);
 if(result.status!==0)process.exit(result.status||1);
}
console.log("[verify] "+gates.length+" gates passed in "+Math.round((performance.now()-started)/1000)+"s");
