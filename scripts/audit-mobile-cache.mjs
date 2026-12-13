import {readdirSync,readFileSync} from "node:fs";
import {join,relative,sep} from "node:path";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../apps/mobile/",import.meta.url));
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?["node_modules","dist",".expo",".git","android","ios"].includes(e.name)?[]:walk(join(dir,e.name)):[join(dir,e.name)]);}
const files=walk(root).filter(p=>/\.(tsx?|jsx?)$/.test(p)&&!p.includes("/node_modules/")&&!p.includes("/dist/")&&!p.includes("/.expo/"));
const rows=files.map(p=>{const s=readFileSync(p,"utf8");return {path:relative(root,p).split(sep).join("/"),focus:(s.match(/useFocusEffect\s*\(/g)||[]).length,loading:(s.match(/set\w*Loading\(true\)/g)||[]).length,clears:(s.match(/set(?:Data|Team|Venue|LoadedActor|LoadedToken|ActivityActor|BookingActor)\(null\)/g)||[]).length,api:(s.match(/\b\w+Api\.\w+\(/g)||[]).length,cache:/cachedApiRead|getApiReadSnapshot|readAvailabilityCache|readNavigationView/.test(s),live:/no-store|requireAdminWebRuntime/.test(s)};});
const routes=rows.filter(x=>x.path.startsWith("app/")&&x.path.endsWith(".tsx"));
if(routes.length<90||!rows.some(x=>x.path.includes("PlayerDashboard")&&x.focus&&x.clears)||!rows.some(x=>x.path.includes("api-cache.ts")&&x.cache))throw Error("Incomplete mobile audit");
console.log(JSON.stringify({sourceFiles:rows.length,routeFiles:routes.length,focusFiles:rows.filter(x=>x.focus).length,loadingFiles:rows.filter(x=>x.loading).length,resetFiles:rows.filter(x=>x.clears).length,apiFiles:rows.filter(x=>x.api).length,cacheFiles:rows.filter(x=>x.cache).length,liveFiles:rows.filter(x=>x.live).length,inventory:rows.filter(x=>x.focus||x.loading||x.api||x.cache||x.live)},null,2));
