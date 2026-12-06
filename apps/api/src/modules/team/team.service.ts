import type {
  OwnPlayerProfileDto,
  PlayerProfileUpdateRequest,
  PublicPlayerProfileDto,
  TeamCaptainRequest,
  TeamCreateRequest,
  TeamDto,
  TeamDiscoveryQuery,
  TeamInviteRequest,
  TeamManagerTransferRequest,
  TeamMemberUpdateRequest,
  TeamUpdateRequest,
} from "@leaguekick/contracts";
import { normalizeAfghanistanPhone, normalizeUsername } from "@leaguekick/contracts";
import { errors } from "../../lib/errors.js";
import type { NotificationPublisher } from "../notifications/notification.types.js";
import type { TeamRepository } from "./team.types.js";

export class TeamService {
  constructor(
    private readonly repository: TeamRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly notifications?: NotificationPublisher,
  ) {}

  private async identity(userId: string) {
    const user = await this.repository.getUserIdentity(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    return user;
  }

  private async playerIdentity(userId: string) {
    return this.identity(userId);
  }

  private async team(teamId: string) {
    const team = await this.repository.getTeamRecord(teamId);
    if (!team || team.status !== "ACTIVE" || (team.offlineVenueId && !team.claimedAt)) throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    return team;
  }

  private async manager(teamId: string, userId: string) {
    const user = await this.playerIdentity(userId);
    if (!user.roles.includes("TEAM_MANAGER")) {
      throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED", "An active Team Owner subscription is required to manage a team.");
    }
    const team = await this.team(teamId);
    if (team.managerUserId !== userId) {
      throw errors.forbidden("TEAM_MANAGER_REQUIRED", "Only this team's manager can perform that action.");
    }
    await this.repository.assertManagerSubscription(userId,teamId,this.now());
    return team;
  }

  async getOwnProfile(userId: string): Promise<OwnPlayerProfileDto> {
    const user = await this.playerIdentity(userId);
    return this.repository.ensurePlayerProfile(userId, user.displayName, this.now());
  }

  async updateOwnProfile(userId: string, input: PlayerProfileUpdateRequest): Promise<OwnPlayerProfileDto> {
    const user = await this.playerIdentity(userId);
    await this.repository.ensurePlayerProfile(userId, user.displayName, this.now());
    return this.repository.updatePlayerProfile(userId, {
      ...(input.publicDisplayName !== undefined ? { publicDisplayName: input.publicDisplayName.trim() } : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl.trim() || null } : {}),
      ...(input.position !== undefined ? { position: input.position } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      updatedAt: this.now(),
    });
  }

  async getPublicPlayer(playerId: string): Promise<PublicPlayerProfileDto> {
    const profile = await this.repository.getPublicPlayerProfile(playerId);
    if (!profile) throw errors.badRequest("PLAYER_PROFILE_NOT_PUBLIC", "This player profile is not public.");
    return profile;
  }

  async createTeam(userId: string, input: TeamCreateRequest): Promise<TeamDto> {
    const user = await this.playerIdentity(userId);
    if (!user.roles.includes("TEAM_MANAGER")) {
      throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED", "An active Team Owner subscription is required to create a team.");
    }
    await this.repository.ensurePlayerProfile(userId, user.displayName, this.now());
    return this.repository.createTeam({
      name: input.name.trim(),
      city: input.city.trim(),
      logoUrl: input.logoUrl?.trim() || null,
      privacy: input.privacy,
      managerUserId: userId,
      now: this.now(),
    });
  }

  async getPublicTeam(teamId: string): Promise<TeamDto> {
    const team = await this.team(teamId);
    const dto = await this.repository.getTeam(teamId, team.privacy === "PUBLIC", true);
    if (!dto) throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    return dto;
  }

  async listMyTeams(userId: string) {
    await this.playerIdentity(userId);
    return { teams: await this.repository.listUserTeams(userId) };
  }

  async listTeamsDirectory(userId: string) {
    await this.identity(userId);
    return { teams: await this.repository.listDirectoryTeams(userId) };
  }

  async discoverTeams(userId:string,filters:TeamDiscoveryQuery){
    await this.identity(userId);
    return this.repository.discoverTeams(userId,filters);
  }

  async getPublicJoinPolicy(teamId: string) {
    await this.team(teamId);
    return { allowJoinRequests: await this.repository.allowsJoinRequests(teamId) };
  }

  async cancelMyJoinRequest(userId: string, teamId: string, requestId?: string) {
    await this.identity(userId);
    await this.team(teamId);
    const request = await this.repository.cancelJoinRequest(teamId, userId, this.now(), requestId);
    if (!request) throw errors.conflict("TEAM_JOIN_REQUEST_UNAVAILABLE",
      "This join request is no longer pending.");
    return request;
  }

  async getMyJoinRequest(userId: string, teamId: string) {
    await this.identity(userId);
    const team = await this.team(teamId);
    if (team.status !== "ACTIVE") throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    return { request: await this.repository.getJoinRequest(teamId, userId) };
  }

  async requestToJoin(userId: string, teamId: string) {
    const user = await this.identity(userId);
    if(!user.emailVerified)
      throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED",
        "Verify your email in Profile before requesting to join a team.");
    if(user.roles.length>0)
      throw errors.forbidden("TEAM_JOIN_BASIC_ACCOUNT_REQUIRED",
        "Only verified basic accounts without an assigned role can request to join a team.");
    const team = await this.team(teamId);
    if (team.status !== "ACTIVE") throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    if (team.managerUserId === userId) {
      throw errors.conflict("ALREADY_TEAM_MEMBER", "You already manage this team.");
    }

    const membership = await this.repository.getMembership(teamId, userId);
    if (membership?.status === "ACTIVE") {
      throw errors.conflict("ALREADY_TEAM_MEMBER", "You are already a member of this team.");
    }

    const pending = await this.repository.getJoinRequest(teamId, userId);
    if (pending) return pending;

    if(!(await this.repository.allowsJoinRequests(teamId)))throw errors.forbidden("TEAM_REQUESTS_DISABLED","This team is not accepting join requests.");
    await this.repository.ensurePlayerProfile(userId, user.displayName, this.now());
    const request=await this.repository.createJoinRequest(teamId,userId,this.now());
    try{
      await this.notifications?.teamJoinRequest({
        managerUserId:team.managerUserId,teamId,teamName:team.name,
        requestId:request.id,requesterDisplayName:user.displayName,
      });
    }catch{
      // Join requests must be committed even when notification delivery fails.
    }
    return request;
  }

  async listTeamJoinRequests(userId: string, teamId: string) {
    await this.manager(teamId, userId);
    return { requests: await this.repository.listJoinRequestsForTeam(teamId,userId,this.now()) };
  }

  async respondToJoinRequest(userId: string, teamId: string, requestId: string, accept: boolean) {
    await this.manager(teamId, userId);
    const request = await this.repository.respondJoinRequest(teamId, requestId, userId, accept, this.now());
    if (!request) {
      throw errors.conflict("TEAM_JOIN_REQUEST_UNAVAILABLE", "This join request is no longer available.");
    }
    try{
      await this.notifications?.teamJoinDecision({
        requesterUserId:request.requesterUserId,teamId,teamName:request.teamName,
        requestId:request.id,accepted:accept,
      });
    }catch{
      // A notification failure must never roll back manager's approval or rejection.
    }
    return request;
  }

  async getRoster(userId: string, teamId: string): Promise<TeamDto> {
    await this.playerIdentity(userId);
    const membership = await this.repository.getMembership(teamId, userId);
    if (!membership || membership.status !== "ACTIVE") {
      throw errors.forbidden("TEAM_MEMBER_REQUIRED", "Only active team members can view this roster.");
    }
    const team = await this.repository.getTeam(teamId, true,false,userId);
    if (!team || team.status !== "ACTIVE") throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    return team;
  }

  async updateTeam(userId: string, teamId: string, input: TeamUpdateRequest) {
    await this.manager(teamId, userId);
    const updated = await this.repository.updateTeam(teamId, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.city !== undefined ? { city: input.city.trim() } : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl.trim() || null } : {}),
      ...(input.privacy !== undefined ? { privacy: input.privacy } : {}),
      updatedAt: this.now(),
    },userId);
    if (!updated) throw errors.badRequest("TEAM_NOT_FOUND", "Team not found.");
    return updated;
  }

  async updateMember(userId: string, teamId: string, memberUserId: string, input: TeamMemberUpdateRequest) {
    await this.manager(teamId, userId);
    const membership = await this.repository.getMembership(teamId, memberUserId);
    if (!membership || membership.status !== "ACTIVE") {
      throw errors.badRequest("TEAM_MEMBER_NOT_FOUND", "That user is not an active member of this team.");
    }
    await this.repository.updateMember(teamId, memberUserId, {
      ...(input.shirtNumber !== undefined ? { shirtNumber: input.shirtNumber } : {}),
      updatedAt: this.now(),
    },userId);
    return this.getRoster(userId, teamId);
  }

  async setCaptain(userId: string, teamId: string, input: TeamCaptainRequest) {
    await this.manager(teamId, userId);
    if (input.userId) {
      const membership = await this.repository.getMembership(teamId, input.userId);
      if (!membership || membership.status !== "ACTIVE") {
        throw errors.badRequest("CAPTAIN_MUST_BE_MEMBER", "The captain must be an active team member.");
      }
    }
    const team = await this.repository.setCaptain(teamId, userId, input.userId, this.now());
    if (!team) throw errors.conflict("TEAM_CHANGED", "The team changed. Refresh and try again.");
    return team;
  }

  async transferManager(userId: string, teamId: string, input: TeamManagerTransferRequest) {
    await this.manager(teamId, userId);
    if (input.userId === userId) return this.getRoster(userId, teamId);
    const membership = await this.repository.getMembership(teamId, input.userId);
    if (!membership || membership.status !== "ACTIVE") {
      throw errors.badRequest("MANAGER_MUST_BE_MEMBER", "The new manager must be an active team member.");
    }
    const team = await this.repository.transferManager(teamId, userId, input.userId, this.now());
    if (!team) throw errors.conflict("TEAM_CHANGED", "The team changed. Refresh and try again.");
    return team;
  }

  async removeMember(userId: string, teamId: string, memberUserId: string) {
    await this.manager(teamId, userId);
    if (memberUserId === userId) {
      throw errors.badRequest("MANAGER_CANNOT_REMOVE_SELF", "Transfer team management before leaving the team.");
    }
    const team = await this.repository.removeMember(teamId, userId, memberUserId, this.now());
    if (!team) throw errors.badRequest("TEAM_MEMBER_NOT_FOUND", "That active team member was not found.");
    return team;
  }

  async createInvitation(userId: string, teamId: string, input: TeamInviteRequest) {
    const team = await this.manager(teamId, userId);
    const target = await this.resolveInviteTarget(input.identifier);
    if (!target) {
      throw errors.badRequest("INVITEE_NOT_FOUND", "No active account matches that username, email or phone number.");
    }
    if (target.id === userId) {
      throw errors.badRequest("CANNOT_INVITE_SELF", "You are already the manager of this team.");
    }
    if(target.roles.includes("REFEREE")){
      throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
        "Referees cannot be invited as players. Remove their referee role first.");
    }

    const existingMembership = await this.repository.getMembership(teamId, target.id);
    if (existingMembership?.status === "ACTIVE") {
      throw errors.conflict("ALREADY_TEAM_MEMBER", "That player is already an active member of this team.");
    }

    const now = this.now();
    const invitation = await this.repository.createInvitation({
      teamId,
      invitedUserId: target.id,
      invitedByUserId: userId,
      role: input.role,
      shirtNumber: input.shirtNumber ?? null,
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      now,
    });

    try {
      await this.notifications?.teamInvitation({
        userId: target.id,
        invitationId: invitation.id,
        teamId,
        teamName: team.name,
      });
    } catch {
      // Invitation remains authoritative even if notification persistence/delivery fails.
    }

    return invitation;
  }

  async listMyInvitations(userId: string) {
    await this.playerIdentity(userId);
    return { invitations: await this.repository.listInvitationsForUser(userId, this.now()) };
  }

  async listTeamInvitations(userId: string, teamId: string) {
    await this.manager(teamId, userId);
    return { invitations: await this.repository.listInvitationsForTeam(teamId, this.now(),userId) };
  }

  async acceptInvitation(userId: string, invitationId: string) {
    const user = await this.playerIdentity(userId);
    await this.repository.ensurePlayerProfile(userId, user.displayName, this.now());
    const invitation = await this.repository.acceptInvitation(invitationId, userId, this.now());
    if (!invitation) {
      throw errors.conflict("INVITATION_UNAVAILABLE", "This invitation is no longer available.");
    }
    return invitation;
  }

  async declineInvitation(userId: string, invitationId: string) {
    await this.playerIdentity(userId);
    const invitation = await this.repository.declineInvitation(invitationId, userId, this.now());
    if (!invitation) {
      throw errors.conflict("INVITATION_UNAVAILABLE", "This invitation is no longer available.");
    }
    return invitation;
  }

  async revokeInvitation(userId: string, teamId: string, invitationId: string) {
    await this.manager(teamId, userId);
    const invitation = await this.repository.revokeInvitation(teamId, userId, invitationId, this.now());
    if (!invitation) {
      throw errors.badRequest("INVITATION_NOT_FOUND", "Pending invitation not found.");
    }
    return invitation;
  }

  async resolveInviteTarget(identifier: string) {
    const value=identifier.trim();
    // Email is now the primary account credential; retain username/legacy phone
    // lookup only as explicit fallback for older accounts.
    const emailNormalized=value.includes("@")?value.toLowerCase():undefined;
    if(emailNormalized&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized))
      return null;
    const usernameNormalized=emailNormalized?undefined:normalizeUsername(value);
    let phoneE164: string | undefined;
    try {
      if(!emailNormalized)phoneE164 = normalizeAfghanistanPhone(value);
    } catch {
      // Identifier can be a username.
    }
    return this.repository.getUserByNormalizedIdentifier({
      ...(usernameNormalized ? { usernameNormalized } : {}),
      ...(phoneE164 ? { phoneE164 } : {}),
      ...(emailNormalized ? { emailNormalized } : {}),
    });
  }
}
