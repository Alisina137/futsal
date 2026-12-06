import {createDatabase} from "@leaguekick/database";
import {DrizzlePushDeliveryStore,PushDispatcher} from "./modules/notifications/push-delivery.js";
const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error("DATABASE_URL is required for the push worker.");
const {db,pool}=createDatabase(databaseUrl);
const dispatcher=new PushDispatcher(new DrizzlePushDeliveryStore(db));
let stopping=false;
let timer:ReturnType<typeof setTimeout>|undefined;
let active:Promise<void>|undefined;
async function tick(){
  if(stopping)return;
  active=dispatcher.run().then(count=>{
    if(count>0)console.log(JSON.stringify({event:"push_batch_processed",count}));
  }).catch(()=>console.error(JSON.stringify({event:"push_dispatch_failed"})));
  await active;
  active=undefined;
  if(!stopping)timer=setTimeout(()=>void tick(),15_000);
}
async function stop(){
  if(stopping)return;
  stopping=true;
  if(timer)clearTimeout(timer);
  await active;
  await pool.end();
}
process.on("SIGTERM",()=>void stop());
process.on("SIGINT",()=>void stop());
console.log(JSON.stringify({event:"push_worker_started"}));
void tick();
