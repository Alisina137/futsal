export type SessionFailure = "offline" | "suspended" | "signed_out" | "unchanged";

// Only an authoritative identity rejection clears credentials. Gateway errors,
// rate limits, transport failures and unknown failures must not destroy a session.
export function classifySessionFailure(error: unknown): SessionFailure {
  if (typeof error !== "object" || error === null) return "unchanged";
  const value = error as { code?: string; status?: number | null; isTransient?: boolean };
  if (value.isTransient || value.status === 429 || (typeof value.status === "number" && value.status >= 500)) return "offline";
  if(value.code==="ADMIN_ACCESS_REVOKED"||value.code==="SESSION_PLATFORM_MISMATCH"||value.code==="PLATFORM_ROLE_DENIED")return "signed_out";
  if (value.code === "ACCOUNT_SUSPENDED") return "suspended";
  if (value.status === 401 && ["INVALID_REFRESH_TOKEN","ACCOUNT_UNAVAILABLE","SESSION_REVOKED"].includes(value.code ?? "")) return "signed_out";
  return "unchanged";
}

export function createSingleFlight<T>() {
  const flights = new Map<string, Promise<T>>();
  return {
    has: (key: string) => flights.has(key),
    run(key: string, action: () => Promise<T>): Promise<T> {
      const existing = flights.get(key);
      if (existing) return existing;
      const pending = Promise.resolve().then(action).finally(() => {
        if (flights.get(key) === pending) flights.delete(key);
      });
      flights.set(key, pending);
      return pending;
    },
  };
}
