/** Fixed bounded counters; no route parameters, identities or error messages. */
const latencyBounds=[100,300,1000,3000,10000] as const;
export function createHttpTelemetry(clock=Date.now,emit:(record:object)=>void=record=>console.warn(JSON.stringify(record))){
  let requests=0,serverErrors=0,aborted=0;
  let windowStart=clock(),windowRequests=0,windowErrors=0,windowSlow=0,errorAlert=false,slowAlert=false;
  function rotate(){
    if(clock()-windowStart>=300_000){windowStart=clock();windowRequests=0;windowErrors=0;windowSlow=0;errorAlert=false;slowAlert=false;}
  }
  const latencyBuckets=Array<number>(latencyBounds.length+1).fill(0);
  return {
    observe(status:number,durationMs:number){
      rotate();requests++;windowRequests++;if(status>=500){serverErrors++;windowErrors++;}
      if(durationMs>=3000)windowSlow++;
      if(windowRequests>=10&&windowErrors>=3&&windowErrors/windowRequests>=0.05&&!errorAlert){errorAlert=true;emit({event:"operations_alert",code:"HTTP_5XX_RATE",requests:windowRequests,errors:windowErrors});}
      if(windowRequests>=10&&windowSlow>=3&&windowSlow/windowRequests>=0.2&&!slowAlert){slowAlert=true;emit({event:"operations_alert",code:"HTTP_SLOW_RATE",requests:windowRequests,slow:windowSlow});}
      const index=latencyBounds.findIndex(bound=>durationMs<=bound);
      latencyBuckets[index<0?latencyBounds.length:index]!++;
    },
    abort(){aborted++;},
    snapshot(){rotate();return {requests,serverErrors,aborted,latencyBounds:[...latencyBounds],latencyBuckets:[...latencyBuckets],window:{startedAt:windowStart,requests:windowRequests,serverErrors:windowErrors,slowRequests:windowSlow,errorAlert,slowAlert}};},
  };
}
export function safeRequestPath(path:string,routePath:unknown,baseUrl:string){
  // Never log attacker-supplied unknown paths or values, including encoded secrets.
  if(path==="/health"||path==="/ready")return path;
  if(typeof routePath!=="string")return "/unmatched";
  const safeBase=["","/api/v1","/api/v1/admin","/api/v1/auth","/api/v1/owner","/api/v1/venues","/api/v1/bookings","/api/v1/notifications"].includes(baseUrl)?baseUrl:"";
  return /^[\/a-zA-Z0-9:_-]*$/.test(safeBase)&&/^[\/a-zA-Z0-9:_-]*$/.test(routePath)?safeBase+routePath:"/matched";
}
