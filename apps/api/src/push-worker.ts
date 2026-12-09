import {createDatabase} from "@leaguekick/database";
import {DrizzlePushDeliveryStore,PushDispatcher} from "./modules/notifications/push-delivery.js";
import {createWorkerLoop} from "./operations/worker-loop.js";
const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error("DATABASE_URL is required for the push worker.");
const {db,pool}=createDatabase(databaseUrl);
const dispatcher=new PushDispatcher(new DrizzlePushDeliveryStore(db));
let stopping=false;
let timer:ReturnType<typeof setTimeout>|undefined;
const loop=createWorkerLoop("push",async()=>{const count=await dispatcher.run();if(count>0)console.info(JSON.stringify({event:"push_batch_processed",count}));},15_000);
async function tick(){
  if(stopping)return;
  await loop.tick();
  if(!stopping)timer=setTimeout(()=>void tick(),15_000);
}
async function stop(){
  if(stopping)return;
  stopping=true;
  if(timer)clearTimeout(timer);
  const deadline=setTimeout(()=>process.exit(1),10_000);
  deadline.unref();
  await loop.stop();
  await pool.end();
  clearTimeout(deadline);
}
process.on("SIGTERM",()=>void stop());
process.on("SIGINT",()=>void stop());
console.log(JSON.stringify({event:"push_worker_started"}));
void tick();
