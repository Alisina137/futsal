/** Fixed bounded counters; no route parameters, identities or error messages. */
const latencyBounds=[100,300,1000,3000,10000] as const;
export function createHttpTelemetry(){
  let requests=0,serverErrors=0,aborted=0;
  const latencyBuckets=Array<number>(latencyBounds.length+1).fill(0);
  return {
    observe(status:number,durationMs:number){
      requests++;if(status>=500)serverErrors++;
      const index=latencyBounds.findIndex(bound=>durationMs<=bound);
      latencyBuckets[index<0?latencyBounds.length:index]!++;
    },
    abort(){aborted++;},
    snapshot(){return {requests,serverErrors,aborted,latencyBounds:[...latencyBounds],latencyBuckets:[...latencyBuckets]};},
  };
}
export function safeRequestPath(path:string,routePath:unknown,baseUrl:string){
  // Never log attacker-supplied unknown paths or values, including encoded secrets.
  if(path==="/health"||path==="/ready")return path;
  if(typeof routePath!=="string")return "/unmatched";
  const safeBase=["","/api/v1","/api/v1/admin","/api/v1/auth","/api/v1/owner","/api/v1/venues","/api/v1/bookings","/api/v1/notifications"].includes(baseUrl)?baseUrl:"";
  return /^[\/a-zA-Z0-9:_-]*$/.test(safeBase)&&/^[\/a-zA-Z0-9:_-]*$/.test(routePath)?safeBase+routePath:"/matched";
}
