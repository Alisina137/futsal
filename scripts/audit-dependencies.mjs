// Read-only registry advisory scan. Do not install fixes or modify the lockfile.
import {spawnSync} from "node:child_process";
import {mkdirSync,writeFileSync} from "node:fs";
const dir="dependency-audit";mkdirSync(dir,{recursive:true});
for(const [name,flags] of [["production",["--prod"]],["all",[]]]){
 const result=spawnSync("pnpm",["audit",...flags,"--json"],{encoding:"utf8",maxBuffer:16*1024*1024,shell:process.platform==="win32"});
 let report;try{report=JSON.parse(result.stdout);}catch{report={error:"Registry audit did not return parseable JSON"};}
 writeFileSync(dir+"/"+name+".json",JSON.stringify(report,null,2));
 const severity=report.metadata?.vulnerabilities??null;
 console.log("Phase 68 dependency audit "+name+": "+JSON.stringify({exitCode:result.status,severity,available:!!severity}));
 if(!severity)console.warn("Advisory review incomplete: check the registry response.");
}
