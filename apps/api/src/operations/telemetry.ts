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
  const safeBase=baseUrl.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,":id");
  return /^[\/a-zA-Z0-9:_-]*$/.test(safeBase)&&/^[\/a-zA-Z0-9:_-]*$/.test(routePath)?safeBase+routePath:"/matched";
}
