/**
 * Confirmation policy for the global API health banner.
 *
 * A route change can briefly congest the Expo development tunnel while several
 * data reads run. A timed-out health probe alone does not establish an outage.
 * This pure state machine requires repeated failures spanning a real grace
 * period; successes reset the failure history. Initial connection gets extra
 * grace because free hosted servers can wake slowly after inactivity. A
 * healthy previously connected server still uses the short outage threshold.
 * It never treats an HTTP error from another endpoint as an API health failure.
 */
export const API_PROBE_INTERVAL_MS = 6_000;
export const API_PROBE_TIMEOUT_MS = 5_000;
export const API_FAILURE_THRESHOLD = 3;
export const API_FAILURE_GRACE_MS = 12_000;
// Do not report a cold-starting server as down while Render's free instance wakes.
export const API_INITIAL_CONNECTION_GRACE_MS = 75_000;
// An informational notice is more accurate than a premature offline warning.
export const API_CONNECTING_NOTICE_DELAY_MS = 8_000;
export const API_RECOVERY_THRESHOLD = 2;

export type ApiProbeState = {
  reachable: boolean | null;
  failures: number;
  firstFailureAt: number | null;
  recoveries: number;
};

export function initialApiProbeState(): ApiProbeState {
  return {reachable:null,failures:0,firstFailureAt:null,recoveries:0};
}

export function advanceApiProbe(
  previous: ApiProbeState,
  succeeded: boolean,
  now: number,
): {state: ApiProbeState; recovered: boolean} {
  if (succeeded) {
    if (previous.reachable === false) {
      const successes=previous.recoveries+1;
      if (successes < API_RECOVERY_THRESHOLD) {
        return {state:{reachable:false,failures:0,firstFailureAt:null,
          recoveries:successes},recovered:false};
      }
      return {state:{reachable:true,failures:0,firstFailureAt:null,recoveries:0},
        recovered:true};
    }
    return {state:{reachable:true,failures:0,firstFailureAt:null,recoveries:0},
      recovered:false};
  }

  const failures=Math.min(API_FAILURE_THRESHOLD,previous.failures+1);
  const firstFailureAt=previous.firstFailureAt??now;
  // A not-yet-confirmed first connection is not an outage. Render Free may need
  // about a minute to wake; ongoing outages after a successful connection
  // retain the existing much shorter grace period.
  const graceMs=previous.reachable===null
    ?API_INITIAL_CONNECTION_GRACE_MS
    :API_FAILURE_GRACE_MS;
  const isConfirmed=failures>=API_FAILURE_THRESHOLD &&
    now-firstFailureAt>=graceMs;

  // Remain on the last confirmed status until enough evidence of an outage:
  // false is a *confirmed* outage, null is unresolved, true is healthy.
  return {state:{reachable:isConfirmed?false:previous.reachable,
    failures,firstFailureAt,recoveries:0},recovered:false};
}

// Healthy idle monitoring is slower; failures and recovery retain the short cadence.
export const API_HEALTHY_INTERVAL_MS=30_000;
export const ACCOUNT_HEALTHY_INTERVAL_MS=30_000;
export function apiProbeDelay(state:ApiProbeState){
 return state.reachable===true&&state.failures===0?API_HEALTHY_INTERVAL_MS:API_PROBE_INTERVAL_MS;
}
export function accountCheckDelay(result:string,failures:number,expiresInMs:number){
 if(result==="suspended")return 10_000;
 if(result==="offline")return Math.min(60_000,10_000*2**Math.min(3,Math.max(0,failures-1)));
 return Math.max(5_000,Math.min(ACCOUNT_HEALTHY_INTERVAL_MS,Number.isFinite(expiresInMs)?expiresInMs:ACCOUNT_HEALTHY_INTERVAL_MS));
}
