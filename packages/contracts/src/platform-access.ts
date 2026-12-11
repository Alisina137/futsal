import type { UserRole } from "./index.js";

/**
 * Group I Phase 73: pure policy only. Inputs must come from validated,
 * authoritative effective roles and a verified session platform.
 * This is not a token verifier or a tenant/assignment authorization check.
 * Never infer a trusted platform from a user-agent or client header.
 */
export type ClientPlatform = "MOBILE" | "WEB";
export type PlatformAccountRole = UserRole | "NORMAL_USER";
export type PlatformWorkspace = "community" | "player" | "team-manager" | "referee" |
  "venue-staff" | "competition-admin" | "venue-owner" | "platform-admin";

export const PLATFORM_ROLE_ACCESS = Object.freeze({
  NORMAL_USER: Object.freeze(["MOBILE"] as const),
  PLAYER: Object.freeze(["MOBILE"] as const),
  TEAM_MANAGER: Object.freeze(["MOBILE"] as const),
  REFEREE: Object.freeze(["MOBILE"] as const),
  VENUE_STAFF: Object.freeze(["MOBILE"] as const),
  COMPETITION_ADMIN: Object.freeze(["MOBILE", "WEB"] as const),
  VENUE_OWNER: Object.freeze(["MOBILE", "WEB"] as const),
  PLATFORM_ADMIN: Object.freeze(["WEB"] as const),
} satisfies Record<PlatformAccountRole, readonly ClientPlatform[]>);

const workspaceFor = {
  NORMAL_USER: "community", PLAYER: "player", TEAM_MANAGER: "team-manager",
  REFEREE: "referee", VENUE_STAFF: "venue-staff",
  COMPETITION_ADMIN: "competition-admin", VENUE_OWNER: "venue-owner",
  PLATFORM_ADMIN: "platform-admin",
} as const satisfies Record<PlatformAccountRole, PlatformWorkspace>;

// Deterministic entry preference, not permission elevation. Explicit allowed
// workspace selections take precedence except for referee-only sessions.
const priority: readonly PlatformAccountRole[] = [
  "PLATFORM_ADMIN", "REFEREE", "VENUE_OWNER", "COMPETITION_ADMIN",
  "VENUE_STAFF", "TEAM_MANAGER", "PLAYER", "NORMAL_USER",
];

export type PlatformAccessDecision =
  | { allowed: false; reason: "PLATFORM_ROLE_DENIED" | "INVALID_PLATFORM_CONTEXT"; roles: readonly []; workspaces: readonly []; defaultWorkspace: null }
  | { allowed: true; reason: null; roles: readonly UserRole[]; workspaces: readonly PlatformWorkspace[]; defaultWorkspace: PlatformWorkspace };

function denied(reason: "PLATFORM_ROLE_DENIED" | "INVALID_PLATFORM_CONTEXT"): PlatformAccessDecision {
  return { allowed: false, reason, roles: [], workspaces: [], defaultWorkspace: null };
}

export function roleAllowsPlatform(role: PlatformAccountRole, platform: ClientPlatform): boolean {
  if (!Object.prototype.hasOwnProperty.call(PLATFORM_ROLE_ACCESS, role)) return false;
  return (PLATFORM_ROLE_ACCESS[role] as readonly ClientPlatform[]).includes(platform);
}

/** Only a genuinely role-less account receives normal-user fallback.
 * Referee exclusivity is preserved even for inconsistent legacy grants;
 * fail closed on web instead of activating other conflicting workspaces.
 */
export function resolvePlatformAccess(platform: ClientPlatform, effectiveRoles: readonly UserRole[]): PlatformAccessDecision {
  if (platform !== "MOBILE" && platform !== "WEB") return denied("INVALID_PLATFORM_CONTEXT");
  if (!Array.isArray(effectiveRoles) || effectiveRoles.some(role =>
    role === ("NORMAL_USER" as UserRole) || !Object.prototype.hasOwnProperty.call(PLATFORM_ROLE_ACCESS, role)
  )) return denied("INVALID_PLATFORM_CONTEXT");

  const exclusive = effectiveRoles.includes("REFEREE");
  const eligible: readonly PlatformAccountRole[] = exclusive ? ["REFEREE"] :
    effectiveRoles.length === 0 ? ["NORMAL_USER"] : effectiveRoles;
  const allowed = priority.filter(role => eligible.includes(role) && roleAllowsPlatform(role, platform));
  const first = allowed[0];
  if (!first) return denied("PLATFORM_ROLE_DENIED");

  const roles = allowed.filter((role): role is UserRole => role !== "NORMAL_USER");
  const workspaces: PlatformWorkspace[] = allowed.map(role => workspaceFor[role]);
  // Preserve the existing baseline community journeys on mobile for allowed
  // non-referee accounts, without inventing a NORMAL_USER database grant.
  if (platform === "MOBILE" && !exclusive && !workspaces.includes("community")) workspaces.push("community");
  return { allowed: true, reason: null, roles, workspaces, defaultWorkspace: workspaceFor[first] };
}

/** Validate an abstract workspace request against the same decision.
 * Actual routes will map to these workspaces in Phases 75–76.
 */
export function selectPlatformWorkspace(decision: PlatformAccessDecision, preferred?: unknown): PlatformWorkspace | null {
  if (!decision.allowed) return null;
  return decision.workspaces.find(workspace => workspace === preferred) ?? decision.defaultWorkspace;
}

export function canAccessPlatformWorkspace(decision: PlatformAccessDecision, workspace: unknown): boolean {
  return decision.allowed && decision.workspaces.some(allowed => allowed === workspace);
}
