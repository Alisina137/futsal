type OperationalEvent="ui_crash"|"ui_recovery_requested";
const counters:Record<OperationalEvent,number>={ui_crash:0,ui_recovery_requested:0};
/** Local bounded diagnostic only; no stack, message, account, or remote transmission. */
export function recordOperationalEvent(event:OperationalEvent){
  counters[event]=Math.min(Number.MAX_SAFE_INTEGER,counters[event]+1);
  console.info(JSON.stringify({event,source:"mobile_ui",count:counters[event]}));
}
export function operationalSnapshot(){return {...counters};}
