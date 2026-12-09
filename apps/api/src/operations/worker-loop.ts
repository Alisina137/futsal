/** Process-local scheduler health; no personal or payload data is recorded. */
export type WorkerName="push"|"media"|"campaigns";
export type WorkerSnapshot={state:"STARTING"|"HEALTHY"|"DEGRADED"|"STALE"|"STOPPED";runs:number;failures:number;skipped:number;lastSuccessAt:number|null;lastDurationMs:number|null};
export function createWorkerLoop(name:WorkerName,task:()=>Promise<unknown>,intervalMs:number,clock=Date.now,emit:(record:object)=>void=record=>console.info(JSON.stringify(record))){
  let active:Promise<void>|null=null,stopped=false,runs=0,failures=0,skipped=0,consecutiveFailures=0;
  let lastSuccessAt:number|null=null,lastDurationMs:number|null=null;
  const createdAt=clock();
  function tick():Promise<void>{
    if(stopped)return Promise.resolve();
    if(active){skipped++;return active;}
    const start=clock();
    runs++;
    active=Promise.resolve().then(task).then(()=>{
      lastSuccessAt=clock();consecutiveFailures=0;
    },()=>{
      failures++;consecutiveFailures++;
      emit({event:"worker_failure",worker:name,consecutiveFailures});
    }).finally(()=>{
      lastDurationMs=Math.max(0,clock()-start);
      emit({event:"worker_tick",worker:name,durationMs:lastDurationMs,success:consecutiveFailures===0});
      active=null;
    });
    return active;
  }
  function snapshot():WorkerSnapshot{
    const stale=clock()-(lastSuccessAt??createdAt)>Math.max(120000,intervalMs*3);
    return {state:stopped?"STOPPED":stale?"STALE":consecutiveFailures?"DEGRADED":lastSuccessAt===null?"STARTING":"HEALTHY",runs,failures,skipped,lastSuccessAt,lastDurationMs};
  }
  return {tick,snapshot,stop(){stopped=true;return active??Promise.resolve();}};
}
