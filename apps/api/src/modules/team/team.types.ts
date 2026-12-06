import type {
  OwnPlayerProfileDto,
  PublicPlayerProfileDto,
  TeamDirectoryItemDto,
  TeamDiscoveryQuery,
  TeamDiscoveryResponse,
  TeamDto,
  TeamInvitationDto,
  TeamJoinRequestDto,
  TeamListItemDto,
  TeamMemberRole,
  UserRole,
} from "@leaguekick/contracts";

export type TeamIdentityUser = {
  id: string;
  displayName: string;
  username: string | null;
  emailVerified: boolean;
  roles: UserRole[];
};

export type TeamRecord = {
  id: string;
  name: string;
  logoUrl: string | null;
  city: string;
  managerUserId: string;
  offlineVenueId: string | null;
  claimedAt: Date | null;
  captainUserId: string | null;
  status: "ACTIVE" | "ARCHIVED";
  privacy: "PUBLIC" | "PRIVATE";
  createdAt: Date;
};

export type TeamMembershipRecord = {
  teamId: string;
  userId: string;
  role: TeamMemberRole;
  shirtNumber: number | null;
  status: "ACTIVE" | "REMOVED";
  joinedAt: Date;
  leftAt: Date | null;
};

export interface TeamRepository {
  getUserIdentity(userId: string): Promise<TeamIdentityUser | null>;
  assertManagerSubscription(userId:string,teamId:string,now:Date):Promise<void>;
  getUserByNormalizedIdentifier(input: { usernameNormalized?: string; phoneE164?: string; emailNormalized?: string }): Promise<TeamIdentityUser | null>;

  ensurePlayerProfile(userId: string, fallbackDisplayName: string, now: Date): Promise<OwnPlayerProfileDto>;
  updatePlayerProfile(userId: string, input: {
    publicDisplayName?: string;
    imageUrl?: string | null;
    position?: OwnPlayerProfileDto["position"];
    visibility?: OwnPlayerProfileDto["visibility"];
    updatedAt: Date;
  }): Promise<OwnPlayerProfileDto>;
  getOwnPlayerProfile(userId: string): Promise<OwnPlayerProfileDto | null>;
  getPublicPlayerProfile(userId: string): Promise<PublicPlayerProfileDto | null>;

  createTeam(input: {
    name: string;
    logoUrl: string | null;
    city: string;
    managerUserId: string;
    privacy: "PUBLIC" | "PRIVATE";
    now: Date;
  }): Promise<TeamDto>;
  getTeamRecord(teamId: string): Promise<TeamRecord | null>;
  getTeam(teamId: string, includeRoster: boolean, publicRoster?: boolean,viewerUserId?:string): Promise<TeamDto | null>;
  listDirectoryTeams(userId: string): Promise<TeamDirectoryItemDto[]>;
  discoverTeams(userId:string,filters:TeamDiscoveryQuery):Promise<TeamDiscoveryResponse>;
  listUserTeams(userId: string): Promise<TeamListItemDto[]>;
  allowsJoinRequests(teamId:string):Promise<boolean>;
  getJoinRequest(teamId: string, requesterUserId: string): Promise<TeamJoinRequestDto | null>;
  createJoinRequest(teamId: string, requesterUserId: string, now: Date): Promise<TeamJoinRequestDto>;
  cancelJoinRequest(teamId: string, requesterUserId: string, now: Date, requestId?: string): Promise<TeamJoinRequestDto | null>;
  listJoinRequestsForTeam(teamId: string,managerUserId?:string,now?:Date): Promise<TeamJoinRequestDto[]>;
  respondJoinRequest(teamId: string, requestId: string, managerUserId: string, accept: boolean, now: Date): Promise<TeamJoinRequestDto | null>;
  getMembership(teamId: string, userId: string): Promise<TeamMembershipRecord | null>;
  updateTeam(teamId: string, input: {
    name?: string;
    logoUrl?: string | null;
    city?: string;
    privacy?: "PUBLIC" | "PRIVATE";
    updatedAt: Date;
  },managerUserId?:string): Promise<TeamDto | null>;
  updateMember(teamId: string, userId: string, input: {
    role?: TeamMemberRole;
    shirtNumber?: number | null;
    status?: "ACTIVE" | "REMOVED";
    leftAt?: Date | null;
    updatedAt: Date;
  },managerUserId?:string): Promise<void>;
  transferManager(teamId: string, currentManagerUserId: string, nextManagerUserId: string, now: Date): Promise<TeamDto | null>;
  setCaptain(teamId: string, managerUserId: string, captainUserId: string | null, now: Date): Promise<TeamDto | null>;
  removeMember(teamId: string, managerUserId: string, memberUserId: string, now: Date): Promise<TeamDto | null>;

  createInvitation(input: {
    teamId: string;
    invitedUserId: string;
    invitedByUserId: string;
    role: "CAPTAIN" | "PLAYER";
    shirtNumber: number | null;
    expiresAt: Date;
    now: Date;
  }): Promise<TeamInvitationDto>;
  listInvitationsForUser(userId: string, now: Date): Promise<TeamInvitationDto[]>;
  listInvitationsForTeam(teamId: string, now: Date,managerUserId?:string): Promise<TeamInvitationDto[]>;
  acceptInvitation(invitationId: string, invitedUserId: string, now: Date): Promise<TeamInvitationDto | null>;
  declineInvitation(invitationId: string, invitedUserId: string, now: Date): Promise<TeamInvitationDto | null>;
  revokeInvitation(teamId: string, managerUserId: string, invitationId: string, now: Date): Promise<TeamInvitationDto | null>;
}
