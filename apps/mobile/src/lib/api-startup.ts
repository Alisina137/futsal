export const STARTUP_BUDGET_MS = 65_000;
export const STARTUP_IDLE_MS = 14 * 60_000;
export function isRenderApi(url: string) {
  try { return new URL(url).hostname.endsWith(".onrender.com"); }
  catch { return false; }
}

export function createStartupGate(
  probe: (timeoutMs: number) => Promise<boolean>,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
) {
  let readyAt: number | null = null;
  let pending: Promise<boolean> | null = null;
  function noteReady() { readyAt = now(); }
  function wait(): Promise<boolean> {
    if (readyAt !== null && now() - readyAt < STARTUP_IDLE_MS) return Promise.resolve(true);
    if (pending) return pending;
    const deadline = now() + STARTUP_BUDGET_MS;
    pending = (async () => {
      let failures=0;
      while (now() < deadline) {
        const remaining = deadline - now();
        if (await probe(Math.min(remaining, 20_000)).catch(() => false)) {
          noteReady();
          return true;
        }
        const left = deadline - now();
        if (left > 0) await sleep(Math.min(1_000*2**Math.min(failures++,3), left));
      }
      return false;
    })().finally(() => { pending = null; });
    return pending;
  }
  return { wait, noteReady };
}

// Each caller may cancel its own wait without aborting the shared readiness
// check needed by other screens. No mutation is dispatched for cancelled callers.
export function waitForGate(pending: Promise<boolean>, signal?: AbortSignal | null): Promise<boolean> {
  if (!signal) return pending;
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve, reject) => {
    const abort = () => { cleanup(); resolve(false); };
    const cleanup = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}
