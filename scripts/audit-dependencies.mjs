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
 if(name==="production"&&report.advisories){
   const findings=Object.values(report.advisories).filter(a=>a.severity==="critical"||a.severity==="high");
   for(const a of findings)console.log("Phase 68 advisory "+JSON.stringify({id:a.github_advisory_id??a.id,package:a.module_name,severity:a.severity,title:a.title,vulnerable:a.vulnerable_versions,patched:a.patched_versions,url:a.url,paths:(a.findings??[]).flatMap(f=>f.paths??[]).slice(0,4)}));
 }
}
