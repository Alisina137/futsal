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
  TeamMemberDto,
  TeamMemberRole,
} from "@leaguekick/contracts";
import type { Database } from "@leaguekick/database";
import {
  playerProfiles,
  teamInvitations,
  teamManagerProfiles,
  socialFollows,
  teamJoinRequests,
  teamMemberships,
  teamGuestPlayers,
  roleSubscriptions,
  teamExtraSubscriptions,
  teams,
  venueReferees,
  userRoles,
  users,
} from "@leaguekick/database";
import { and, asc, count, desc, eq, ilike, isNull, isNotNull, lte, or, sql } from "drizzle-orm";
import { errors } from "../../lib/errors.js";
import {requireTeamLicense} from "./team-slots.js";
import type {
  TeamIdentityUser,
  TeamMembershipRecord,
  TeamRecord,
  TeamRepository,
} from "./team.types.js";

function teamRecord(row: typeof teams.$inferSelect): TeamRecord {
  return {
    id: row.id,
    name: row.name,
    logoUrl: row.logoUrl,
    city: row.city,
    managerUserId: row.managerUserId,
    offlineVenueId: row.offlineVenueId,
    claimedAt: row.claimedAt,
    captainUserId: row.captainUserId,
    status: row.status,
    privacy: row.privacy,
    createdAt: row.createdAt,
  };
}

export class DrizzleTeamRepository implements TeamRepository {
  constructor(private readonly db: Database) {}

  async getUserIdentity(userId: string,db:Pick<Database,"select">=this.db,now:Date=new Date()): Promise<TeamIdentityUser | null> {
    const [row] = await db.select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      emailVerifiedAt: users.emailVerifiedAt,
    }).from(users).where(and(eq(users.id, userId), eq(users.status, "ACTIVE"))).limit(1);
    if (!row) return null;
    const [roles, subscriptions] = await Promise.all([
      db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, userId)),
      db.select({ role: roleSubscriptions.role, status: roleSubscriptions.status, activeUntil: roleSubscriptions.activeUntil })
        .from(roleSubscriptions)
        .where(eq(roleSubscriptions.userId, userId)),
    ]);
    const activePaid = new Set(subscriptions
      .filter((item) => item.status === "ACTIVE" && item.activeUntil && item.activeUntil.getTime() > now.getTime())
      .map((item) => item.role));
    return {
      id:row.id,displayName:row.displayName,username:row.username,
      emailVerified:Boolean(row.emailVerifiedAt),
      roles: roles.map((item) => item.role).filter((role) =>
        role !== "VENUE_OWNER" && role !== "TEAM_MANAGER" || activePaid.has(role),
      ),
    };
  }

  async getUserByNormalizedIdentifier(input: { usernameNormalized?: string; phoneE164?: string; emailNormalized?: string }) {
    if (!input.usernameNormalized && !input.phoneE164 && !input.emailNormalized) return null;

    const identifiers=[
      input.usernameNormalized?eq(users.usernameNormalized,input.usernameNormalized):undefined,
      input.phoneE164?eq(users.phoneE164,input.phoneE164):undefined,
      input.emailNormalized?eq(users.emailNormalized,input.emailNormalized):undefined,
    ].filter((condition):condition is NonNullable<typeof condition>=>!!condition);
    const identifierCondition=identifiers.length===1?identifiers[0]!:or(...identifiers)!;

    const [row] = await this.db.select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      emailVerifiedAt: users.emailVerifiedAt,
    }).from(users).where(and(
      eq(users.status, "ACTIVE"),
      identifierCondition,
    )).limit(1);
    if (!row) return null;
    const [roles, subscriptions] = await Promise.all([
      this.db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, row.id)),
      this.db.select({ role: roleSubscriptions.role, status: roleSubscriptions.status, activeUntil: roleSubscriptions.activeUntil })
        .from(roleSubscriptions)
        .where(eq(roleSubscriptions.userId, row.id)),
    ]);
    const activePaid = new Set(subscriptions
      .filter((item) => item.status === "ACTIVE" && item.activeUntil && item.activeUntil.getTime() > Date.now())
      .map((item) => item.role));
    return {
      id:row.id,displayName:row.displayName,username:row.username,
      emailVerified:Boolean(row.emailVerifiedAt),
      roles: roles.map((item) => item.role).filter((role) =>
        role !== "VENUE_OWNER" && role !== "TEAM_MANAGER" || activePaid.has(role),
      ),
    };
  }

  private async listPlayerTeams(userId: string, publicOnly: boolean, db:Pick<Database,"select">=this.db): Promise<OwnPlayerProfileDto["teams"]> {
    const condition = and(
      eq(teamMemberships.userId, userId),
      eq(teamMemberships.status, "ACTIVE"),
      eq(teams.status, "ACTIVE"),
      ...(publicOnly ? [eq(teams.privacy, "PUBLIC"), or(isNull(teams.offlineVenueId), isNotNull(teams.claimedAt))] : []),
    );
    const rows = await db.select({
      id: teams.id,
      name: teams.name,
      logoUrl: teams.logoUrl,
      city: teams.city,
      role: teamMemberships.role,
    }).from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .where(condition).orderBy(asc(teams.name),asc(teams.id));

    return rows;
  }

  async ensurePlayerProfile(userId: string, fallbackDisplayName: string, now: Date): Promise<OwnPlayerProfileDto> {
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      const [[referee],[role]]=await Promise.all([
        tx.select({id:venueReferees.venueId}).from(venueReferees).where(eq(venueReferees.userId,userId)).limit(1),
        tx.select({role:userRoles.role}).from(userRoles).where(and(eq(userRoles.userId,userId),eq(userRoles.role,"REFEREE"))).limit(1),
      ]);
      if(referee||role)throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
        "Referees cannot activate a player profile. Remove their referee assignment first.");
      const [identity]=await tx.select({emailVerifiedAt:users.emailVerifiedAt,status:users.status}).from(users)
        .where(eq(users.id,userId)).limit(1);
      const [legacy]=await tx.select({id:playerProfiles.userId}).from(playerProfiles)
        .where(eq(playerProfiles.userId,userId)).limit(1);
      if(identity?.status!=="ACTIVE")throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
      if(!identity.emailVerifiedAt && !legacy)
        throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify your email before becoming a player.");
      await tx.insert(playerProfiles).values({
        userId,
        publicDisplayName: fallbackDisplayName,
        position: "UNSPECIFIED",
        visibility: "PUBLIC",
        createdAt: now,
        updatedAt: now,
      }).onConflictDoNothing();
    });

    const profile = await this.getOwnPlayerProfile(userId);
    if (!profile) throw new Error("Player profile could not be loaded.");
    return profile;
  }

  async updatePlayerProfile(userId: string, input: {
    publicDisplayName?: string;
    imageUrl?: string | null;
    position?: OwnPlayerProfileDto["position"];
    visibility?: OwnPlayerProfileDto["visibility"];
    updatedAt: Date;
  }): Promise<OwnPlayerProfileDto> {
    const patch: Partial<typeof playerProfiles.$inferInsert> = { updatedAt: input.updatedAt };
    if (input.publicDisplayName !== undefined) patch.publicDisplayName = input.publicDisplayName;
    if (input.imageUrl !== undefined) patch.imageUrl = input.imageUrl;
    if (input.position !== undefined) patch.position = input.position;
    if (input.visibility !== undefined) patch.visibility = input.visibility;

    await this.db.update(playerProfiles).set(patch).where(eq(playerProfiles.userId, userId));
    const profile = await this.getOwnPlayerProfile(userId);
    if (!profile) throw new Error("Player profile could not be loaded.");
    return profile;
  }

  async getOwnPlayerProfile(userId: string): Promise<OwnPlayerProfileDto | null> {
    const [row] = await this.db.select({
      userId: users.id,
      fallbackDisplayName: users.displayName,
      publicDisplayName: playerProfiles.publicDisplayName,
      imageUrl: playerProfiles.imageUrl,
      position: playerProfiles.position,
      visibility: playerProfiles.visibility,
    }).from(users)
      .leftJoin(playerProfiles, eq(playerProfiles.userId, users.id))
      .where(and(eq(users.id, userId), eq(users.status, "ACTIVE")))
      .limit(1);

    if (!row) return null;

    return {
      userId: row.userId,
      publicDisplayName: row.publicDisplayName ?? row.fallbackDisplayName,
      imageUrl: row.imageUrl ?? null,
      position: row.position ?? "UNSPECIFIED",
      visibility: row.visibility ?? "PUBLIC",
      teams: await this.listPlayerTeams(userId, false),
    };
  }

  async getPublicPlayerProfile(userId: string): Promise<PublicPlayerProfileDto | null> {
    return this.db.transaction(async tx=>{
    const [row] = await tx.select({
      userId: playerProfiles.userId,
      publicDisplayName: playerProfiles.publicDisplayName,
      imageUrl: playerProfiles.imageUrl,
      position: playerProfiles.position,
      visibility: playerProfiles.visibility,
    }).from(playerProfiles)
      .innerJoin(users, eq(playerProfiles.userId, users.id))
      .where(and(
        eq(playerProfiles.userId, userId),
        eq(playerProfiles.visibility, "PUBLIC"),
        eq(users.status, "ACTIVE"),
      ))
      .limit(1);

    if (!row) return null;
    return {
      userId: row.userId,
      publicDisplayName: row.publicDisplayName,
      imageUrl: row.imageUrl,
      position: row.position,
      teams: await this.listPlayerTeams(userId, true, tx),
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  private async listMembers(teamId: string, publicOnly=false,db:Pick<Database,"select">=this.db): Promise<TeamMemberDto[]> {
    const rows = await db.select({
      userId: users.id,
      fallbackDisplayName: users.displayName,
      publicDisplayName: playerProfiles.publicDisplayName,
      imageUrl: playerProfiles.imageUrl,
      position: playerProfiles.position,
      role: teamMemberships.role,
      shirtNumber: teamMemberships.shirtNumber,
      joinedAt: teamMemberships.joinedAt,
    }).from(teamMemberships)
      .innerJoin(users, eq(teamMemberships.userId, users.id))
      .leftJoin(playerProfiles, eq(playerProfiles.userId, users.id))
      .where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teamMemberships.status, "ACTIVE"),
        eq(users.status, "ACTIVE"),
        publicOnly ? eq(playerProfiles.visibility, "PUBLIC") : undefined,
      ));

    return rows.map((row) => ({
      userId: row.userId,
      publicDisplayName: row.publicDisplayName ?? row.fallbackDisplayName,
      imageUrl: row.imageUrl ?? null,
      position: row.position ?? "UNSPECIFIED",
      role: row.role,
      shirtNumber: row.shirtNumber,
      joinedAt: row.joinedAt.toISOString(),
    }));
  }

  private async rosterCount(teamId: string,db:Pick<Database,"select">=this.db) {
    const [row] = await db.select({ value: count() }).from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId))
      .where(and(eq(teamMemberships.teamId, teamId), eq(teamMemberships.status, "ACTIVE"),eq(users.status,"ACTIVE")));
    return Number(row?.value ?? 0);
  }

  async createTeam(input: {
    name: string;
    logoUrl: string | null;
    city: string;
    managerUserId: string;
    privacy: "PUBLIC" | "PRIVATE";
    now: Date;
  }): Promise<TeamDto> {
    const teamId = await this.db.transaction(async (tx) => {
      // Lock by actor so concurrent requests cannot claim the same base subscription or paid slot.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.managerUserId}))`);
      const [role]=await tx.select({status:roleSubscriptions.status,activeUntil:roleSubscriptions.activeUntil})
        .from(roleSubscriptions).where(and(eq(roleSubscriptions.userId,input.managerUserId),
          eq(roleSubscriptions.role,"TEAM_MANAGER"))).limit(1);
      if(role?.status!=="ACTIVE"||!role.activeUntil||role.activeUntil<=input.now)
        throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","An active Team Manager subscription is required.");
      const existing=await tx.select({id:teams.id}).from(teams)
        .leftJoin(teamExtraSubscriptions,eq(teamExtraSubscriptions.teamId,teams.id))
        .where(and(eq(teams.managerUserId,input.managerUserId),eq(teams.status,"ACTIVE"),
          or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)),isNull(teamExtraSubscriptions.id)));
      const needsExtra=existing.length>0;
      const [available]=needsExtra?await tx.select({id:teamExtraSubscriptions.id})
        .from(teamExtraSubscriptions).where(and(eq(teamExtraSubscriptions.userId,input.managerUserId),
          isNull(teamExtraSubscriptions.teamId),eq(teamExtraSubscriptions.status,"ACTIVE"),
          sql`${teamExtraSubscriptions.activeUntil} > ${input.now}`))
        .orderBy(asc(teamExtraSubscriptions.requestedAt)).limit(1):[];
      if(needsExtra&&!available)
        throw errors.forbidden("TEAM_ADDITIONAL_SUBSCRIPTION_REQUIRED",
          "A separate paid and activated team subscription is required to create another team.");
      const [created] = await tx.insert(teams).values({
        name: input.name,
        logoUrl: input.logoUrl,
        city: input.city,
        managerUserId: input.managerUserId,
        privacy: input.privacy,
        status: "ACTIVE",
        createdAt: input.now,
        updatedAt: input.now,
      }).returning({ id: teams.id });
      if (!created) throw new Error("Team could not be created.");

      if(available){
        // Atomic one-time consumption: an extra subscription can license only one team.
        const [assigned]=await tx.update(teamExtraSubscriptions).set({teamId:created.id,updatedAt:input.now})
          .where(and(eq(teamExtraSubscriptions.id,available.id),isNull(teamExtraSubscriptions.teamId),
            eq(teamExtraSubscriptions.status,"ACTIVE"),
            sql`${teamExtraSubscriptions.activeUntil} > ${input.now}`))
          .returning({id:teamExtraSubscriptions.id});
        if(!assigned)throw errors.conflict("TEAM_SLOT_CONSUMED","This subscription was already used. Refresh.");
      }
      await tx.insert(teamMemberships).values({
        teamId: created.id,
        userId: input.managerUserId,
        role: "MANAGER",
        status: "ACTIVE",
        joinedAt: input.now,
        updatedAt: input.now,
      });
      return created.id;
    });

    const team = await this.getTeam(teamId, true);
    if (!team) throw new Error("Team could not be loaded.");
    return team;
  }

  async assertManagerSubscription(userId:string,teamId:string,now:Date){
    await requireTeamLicense(this.db,userId,teamId,now);
  }

  async getTeamRecord(teamId: string,db:Pick<Database,"select">=this.db): Promise<TeamRecord | null> {
    const [row] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    return row ? teamRecord(row) : null;
  }

  async getTeam(teamId: string, includeRoster: boolean, publicRoster=false,viewerUserId?:string): Promise<TeamDto | null> {
    const read=async(db:Pick<Database,"select">):Promise<TeamDto|null>=>{
    const record = await this.getTeamRecord(teamId,db);
    if (!record || ((publicRoster||viewerUserId)&&(record.status!=="ACTIVE"||(record.offlineVenueId&&!record.claimedAt)))) return null;
    if(viewerUserId){
      const [member]=await db.select({id:teamMemberships.userId}).from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId))
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,viewerUserId),eq(teamMemberships.status,"ACTIVE"),eq(users.status,"ACTIVE"))).limit(1);
      if(!member)throw errors.forbidden("TEAM_MEMBER_REQUIRED","Only active team members can view this roster.");
    }
    return {
      id: record.id,
      name: record.name,
      logoUrl: record.logoUrl,
      city: record.city,
      status: record.status,
      privacy: record.privacy,
      managerUserId: record.managerUserId,
      captainUserId: record.captainUserId,
      rosterCount: await this.rosterCount(record.id,db),
      members: includeRoster && (!publicRoster||record.privacy==="PUBLIC") ? await this.listMembers(record.id,publicRoster,db) : [],
      createdAt: record.createdAt.toISOString(),
    };
    };
    return publicRoster||viewerUserId?this.db.transaction(read,{isolationLevel:"repeatable read",accessMode:"read only"}):read(this.db);
  }

  private async joinRequestDto(requestId: string,db:Pick<Database,"select">=this.db): Promise<TeamJoinRequestDto | null> {
    const [row] = await db.select({
      id: teamJoinRequests.id,
      teamId: teamJoinRequests.teamId,
      teamName: teams.name,
      requesterUserId: teamJoinRequests.requesterUserId,
      requesterDisplayName: users.displayName,
      status: teamJoinRequests.status,
      createdAt: teamJoinRequests.createdAt,
      respondedAt: teamJoinRequests.respondedAt,
    }).from(teamJoinRequests)
      .innerJoin(teams, eq(teamJoinRequests.teamId, teams.id))
      .innerJoin(users, eq(teamJoinRequests.requesterUserId, users.id))
      .where(eq(teamJoinRequests.id, requestId))
      .limit(1);

    return row ? {
      ...row,
      createdAt: row.createdAt.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
    } : null;
  }

  async listDirectoryTeams(userId: string): Promise<TeamDirectoryItemDto[]> {
    const rows = await this.db.select({ id: teams.id }).from(teams)
      .where(and(eq(teams.status, "ACTIVE"), or(isNull(teams.offlineVenueId), isNotNull(teams.claimedAt))))
      .orderBy(asc(teams.name));

    const result: TeamDirectoryItemDto[] = [];
    for (const row of rows) {
      const team = await this.getTeam(row.id, false);
      if (!team) continue;
      const [membership, pendingRequest] = await Promise.all([
        this.getMembership(row.id, userId),
        this.db.select({ status: teamJoinRequests.status }).from(teamJoinRequests)
          .where(and(
            eq(teamJoinRequests.teamId, row.id),
            eq(teamJoinRequests.requesterUserId, userId),
            eq(teamJoinRequests.status, "PENDING"),
          ))
          .limit(1),
      ]);
      const { members: _members, ...summary } = team;
      result.push({
        ...summary,
        myMembershipRole: membership?.status === "ACTIVE" ? membership.role : null,
        joinRequestStatus: pendingRequest[0]?.status ?? null,
        allowJoinRequests:await this.allowsJoinRequests(row.id),
      });
    }
    return result;
  }

  /** One filtered SQL page with bounded metadata queries. No N+1 per-team
   * reads, no exposure of hidden roster identities or private join requests. */
  async discoverTeams(userId:string,filters:TeamDiscoveryQuery):Promise<TeamDiscoveryResponse>{
    return this.db.transaction(async tx=>{
    const active=and(eq(teams.status,"ACTIVE"),
      or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)));
    const memberCounts=tx.select({
      teamId:teamMemberships.teamId,
      count:sql<number>`count(*)::int`.as("member_count"),
    }).from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId)).where(and(eq(teamMemberships.status,"ACTIVE"),eq(users.status,"ACTIVE")))
      .groupBy(teamMemberships.teamId).as("discovery_member_count");
    const followCounts=tx.select({
      teamId:socialFollows.entityId,
      count:sql<number>`count(*)::int`.as("follow_count"),
    }).from(socialFollows).where(eq(socialFollows.entityType,"TEAM"))
      .groupBy(socialFollows.entityId).as("discovery_follow_count");
    const joined=and(eq(teamMemberships.teamId,teams.id),
      eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"));
    const requested=and(eq(teamJoinRequests.teamId,teams.id),
      eq(teamJoinRequests.requesterUserId,userId),eq(teamJoinRequests.status,"PENDING"));
    const followed=and(eq(socialFollows.entityId,teams.id),
      eq(socialFollows.entityType,"TEAM"),eq(socialFollows.userId,userId));
    const constraints=[active!];
    if(filters.province)constraints.push(eq(teamManagerProfiles.province,filters.province));
    if(filters.city)constraints.push(eq(teams.city,filters.city));
    if(filters.district)constraints.push(eq(teamManagerProfiles.district,filters.district));
    if(filters.q){
      // Literal substring matching: user wildcards must not broaden results.
      const pattern="%"+filters.q.replace(/[\\%_]/g,"\\$&")+"%";
      constraints.push(filters.searchBy==="name"?ilike(teams.name,pattern):
        or(ilike(teams.name,pattern),ilike(teams.city,pattern),
          ilike(teamManagerProfiles.province,pattern),
          ilike(teamManagerProfiles.district,pattern))!);
    }
    if(filters.scope==="following")constraints.push(isNotNull(socialFollows.userId));
    if(filters.scope==="mine")constraints.push(isNotNull(teamMemberships.userId));
    const condition=and(...constraints)!;
    const memberSort=sql<number>`coalesce(${memberCounts.count},0)`;
    const followSort=sql<number>`coalesce(${followCounts.count},0)`;
    const sort=filters.scope==="popular"?"mostFollowed":filters.sort;
    const order=sort==="mostFollowed"?
      [desc(followSort),desc(memberSort),asc(teams.name),asc(teams.id)]:
      sort==="mostMembers"?
      [desc(memberSort),desc(followSort),asc(teams.name),asc(teams.id)]:
      sort==="newest"?
      [desc(teams.createdAt),asc(teams.id)]:
      sort==="alphabetical"?
      [asc(teams.name),asc(teams.id)]:
      [desc(followSort),desc(memberSort),asc(teams.name),asc(teams.id)];
    // All joins are one-to-one or aggregated to one row per team.
    const base=()=>tx.select({
      id:teams.id,name:teams.name,logoUrl:teams.logoUrl,city:teams.city,
      status:teams.status,privacy:teams.privacy,managerUserId:teams.managerUserId,
      captainUserId:teams.captainUserId,createdAt:teams.createdAt,
      province:teamManagerProfiles.province,district:teamManagerProfiles.district,
      rosterCount:memberSort,followerCount:followSort,
      myMembershipRole:teamMemberships.role,
      joinRequestStatus:teamJoinRequests.status,
      allowJoinRequests:teamManagerProfiles.allowJoinRequests,
    }).from(teams)
      .leftJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teams.id))
      .leftJoin(memberCounts,eq(memberCounts.teamId,teams.id))
      .leftJoin(followCounts,eq(followCounts.teamId,teams.id))
      .leftJoin(teamMemberships,joined)
      .leftJoin(teamJoinRequests,requested)
      .leftJoin(socialFollows,followed);
    // Build the count with the same predicates; joins must not multiply teams.
    const filteredTotal=tx.select({total:sql<number>`count(*)::int`})
      .from(teams)
      .leftJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teams.id))
      .leftJoin(teamMemberships,joined)
      .leftJoin(socialFollows,followed)
      .where(condition);
    const facetBase=and(active,
      ...(filters.province?[eq(teamManagerProfiles.province,filters.province)]:[]),
      ...(filters.city?[eq(teams.city,filters.city)]:[]));
    const [rows,totalRows,provinces,cities,districts]=await Promise.all([
      base().where(condition).orderBy(...order)
        .limit(filters.limit).offset((filters.page-1)*filters.limit),
      filteredTotal,
      tx.selectDistinct({value:teamManagerProfiles.province}).from(teams)
        .innerJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teams.id))
        .where(and(active,isNotNull(teamManagerProfiles.province)))
        .orderBy(asc(teamManagerProfiles.province)).limit(200),
      tx.selectDistinct({value:teams.city}).from(teams)
        .leftJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teams.id))
        .where(and(active,...(filters.province?[eq(teamManagerProfiles.province,filters.province)]:[])))
        .orderBy(asc(teams.city)).limit(500),
      tx.selectDistinct({value:teamManagerProfiles.district}).from(teams)
        .innerJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teams.id))
        .where(and(facetBase,isNotNull(teamManagerProfiles.district)))
        .orderBy(asc(teamManagerProfiles.district)).limit(500),
    ]);
    const total=Number(totalRows[0]?.total??0);
    return {
      teams:rows.map(row=>({
        id:row.id,name:row.name,logoUrl:row.logoUrl,city:row.city,status:row.status,
        privacy:row.privacy,managerUserId:row.managerUserId,captainUserId:row.captainUserId,
        createdAt:row.createdAt.toISOString(),
        rosterCount:Number(row.rosterCount),followerCount:Number(row.followerCount),
        province:row.province,district:row.district,
        myMembershipRole:row.myMembershipRole,joinRequestStatus:row.joinRequestStatus,
        allowJoinRequests:row.allowJoinRequests??true,
      })),
      total,page:filters.page,limit:filters.limit,hasMore:filters.page<500&&filters.page*filters.limit<total,
      facets:{
        provinces:provinces.map(x=>x.value).filter((x):x is string=>Boolean(x)),
        cities:cities.map(x=>x.value).filter(Boolean),
        districts:districts.map(x=>x.value).filter((x):x is string=>Boolean(x)),
      },
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async allowsJoinRequests(teamId:string):Promise<boolean>{
    const [row]=await this.db.select({allow:teamManagerProfiles.allowJoinRequests}).from(teamManagerProfiles)
      .where(eq(teamManagerProfiles.teamId,teamId)).limit(1);
    return row?.allow??true;
  }

  async getJoinRequest(teamId: string, requesterUserId: string): Promise<TeamJoinRequestDto | null> {
    const [row] = await this.db.select({ id: teamJoinRequests.id }).from(teamJoinRequests)
      .where(and(
        eq(teamJoinRequests.teamId, teamId),
        eq(teamJoinRequests.requesterUserId, requesterUserId),
        eq(teamJoinRequests.status, "PENDING"),
      ))
      .orderBy(desc(teamJoinRequests.createdAt))
      .limit(1);
    return row ? this.joinRequestDto(row.id) : null;
  }

  async createJoinRequest(teamId: string, requesterUserId: string, now: Date): Promise<TeamJoinRequestDto> {
    const id=await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!team||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
        throw errors.badRequest("TEAM_NOT_FOUND","Team not found.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${requesterUserId}))`);
      const identity=await this.getUserIdentity(requesterUserId,tx,now);
      if(identity?.roles.length)throw errors.forbidden("TEAM_JOIN_BASIC_ACCOUNT_REQUIRED","Only verified basic accounts without an assigned role can request to join a team.");
      const [candidate]=await tx.select({status:users.status,verified:users.emailVerifiedAt}).from(users)
        .where(eq(users.id,requesterUserId)).limit(1);
      if(candidate?.status!=="ACTIVE"||!candidate.verified)
        throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","An active verified account is required.");
      const [member]=await tx.select({status:teamMemberships.status}).from(teamMemberships)
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,requesterUserId))).limit(1);
      if(team.managerUserId===requesterUserId||member?.status==="ACTIVE")
        throw errors.conflict("ALREADY_TEAM_MEMBER","You are already a member of this team.");
      const [pending]=await tx.select({id:teamJoinRequests.id}).from(teamJoinRequests)
        .where(and(eq(teamJoinRequests.teamId,teamId),eq(teamJoinRequests.requesterUserId,requesterUserId),eq(teamJoinRequests.status,"PENDING"))).limit(1);
      if(pending)return pending.id;
      const [policy]=await tx.select({allow:teamManagerProfiles.allowJoinRequests}).from(teamManagerProfiles)
        .where(eq(teamManagerProfiles.teamId,teamId)).limit(1);
      if(policy?.allow===false)throw errors.forbidden("TEAM_REQUESTS_DISABLED","This team is not accepting join requests.");
      const [created]=await tx.insert(teamJoinRequests).values({teamId,requesterUserId,status:"PENDING",createdAt:now,updatedAt:now}).returning({id:teamJoinRequests.id});
      if(!created)throw new Error("Join request could not be created.");
      return created.id;
    });
    const dto=await this.joinRequestDto(id);
    if(!dto)throw new Error("Join request could not be loaded.");
    return dto;
  }

  async cancelJoinRequest(teamId: string, requesterUserId: string, now: Date, requestId?: string): Promise<TeamJoinRequestDto | null> {
    const cancelledId = await this.db.transaction(async (tx) => {
      // Same advisory team lock as manager approval: cannot cancel an already-approved request.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [current] = await tx.select({ id: teamJoinRequests.id }).from(teamJoinRequests)
        .where(and(eq(teamJoinRequests.teamId, teamId),
          eq(teamJoinRequests.requesterUserId, requesterUserId),
          eq(teamJoinRequests.status, "PENDING"),
          requestId ? eq(teamJoinRequests.id, requestId) : undefined)).limit(1);
      if (!current) return null;
      const [updated] = await tx.update(teamJoinRequests).set({
        status: "CANCELLED", respondedAt: now, respondedByUserId: null, updatedAt: now,
      }).where(and(eq(teamJoinRequests.id, current.id), eq(teamJoinRequests.status, "PENDING")))
        .returning({ id: teamJoinRequests.id });
      return updated?.id ?? null;
    });
    return cancelledId ? this.joinRequestDto(cancelledId) : null;
  }

  async listJoinRequestsForTeam(teamId: string,managerUserId?:string,now:Date=new Date()): Promise<TeamJoinRequestDto[]> {
    return this.db.transaction(async tx=>{
    if(managerUserId)await this.assertManagerWrite(tx,teamId,managerUserId,now);
    const rows = await tx.select({ id: teamJoinRequests.id }).from(teamJoinRequests)
      .where(eq(teamJoinRequests.teamId, teamId))
      .orderBy(desc(teamJoinRequests.createdAt));
    const result: TeamJoinRequestDto[] = [];
    for (const row of rows) {
      const dto = await this.joinRequestDto(row.id,tx);
      if (dto) result.push(dto);
    }
    return result;
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async respondJoinRequest(
    teamId: string,
    requestId: string,
    managerUserId: string,
    accept: boolean,
    now: Date,
  ): Promise<TeamJoinRequestDto | null> {
    const changed = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team || team.status !== "ACTIVE" || team.managerUserId !== managerUserId || (team.offlineVenueId&&!team.claimedAt)) return false;
      await this.assertManagerWrite(tx,teamId,managerUserId,now);

      const [request] = await tx.select().from(teamJoinRequests).where(and(
        eq(teamJoinRequests.id, requestId),
        eq(teamJoinRequests.teamId, teamId),
      )).limit(1);
      if (!request || request.status !== "PENDING") return false;

      if (accept) {
        // Referees must stay separate from players even after their original
        // venue grant. The user lock matches referee appointment locking.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${request.requesterUserId}))`);
        const [referee,refereeRole]=await Promise.all([
          tx.select({id:venueReferees.venueId}).from(venueReferees)
            .where(eq(venueReferees.userId,request.requesterUserId)).limit(1),
          tx.select({role:userRoles.role}).from(userRoles).where(and(
            eq(userRoles.userId,request.requesterUserId),eq(userRoles.role,"REFEREE"))).limit(1),
        ]);
        if(referee.length||refereeRole.length)throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
          "Referees cannot join teams as players. Remove their referee assignment first.");
        const [candidate]=await tx.select({verified:users.emailVerifiedAt,status:users.status}).from(users)
          .where(eq(users.id,request.requesterUserId)).limit(1);
        if(candidate?.status!=="ACTIVE"||!candidate.verified)throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify email before joining a team.");
        const [existing]=await tx.select({status:teamMemberships.status}).from(teamMemberships)
          .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,request.requesterUserId))).limit(1);
        // Resolving an old request must not demote an already-active captain or manager.
        if(existing?.status!=="ACTIVE")await tx.insert(teamMemberships).values({
          teamId,
          userId: request.requesterUserId,
          role: "PLAYER",
          status: "ACTIVE",
          joinedAt: now,
          updatedAt: now,
        }).onConflictDoUpdate({
          target: [teamMemberships.teamId, teamMemberships.userId],
          set: {
            role: "PLAYER",
            status: "ACTIVE",
            shirtNumber:null,
            leftAt: null,
            joinedAt: now,
            updatedAt: now,
          },
        });
      }

      if (accept) {
        // A newly joined player must not have a stale actionable invitation.
        await tx.update(teamInvitations).set({
          status: "REVOKED", respondedAt: now, updatedAt: now,
        }).where(and(eq(teamInvitations.teamId, teamId),
          eq(teamInvitations.invitedUserId, request.requesterUserId),
          eq(teamInvitations.status, "PENDING")));
      }
      await tx.update(teamJoinRequests).set({
        status: accept ? "ACCEPTED" : "REJECTED",
        respondedByUserId: managerUserId,
        respondedAt: now,
        updatedAt: now,
      }).where(eq(teamJoinRequests.id, requestId));
      return true;
    });

    return changed ? this.joinRequestDto(requestId) : null;
  }

  async listUserTeams(userId: string): Promise<TeamListItemDto[]> {
    const rows = await this.db.select({ teamId: teams.id }).from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .where(and(
        eq(teamMemberships.userId, userId),
        eq(teamMemberships.status, "ACTIVE"),
        eq(teams.status, "ACTIVE"),
        or(isNull(teams.offlineVenueId), isNotNull(teams.claimedAt)),
      ));

    const result: TeamListItemDto[] = [];
    for (const row of rows) {
      const team = await this.getTeam(row.teamId, false);
      if (team) {
        const { members: _members, ...summary } = team;
        result.push(summary);
      }
    }
    return result;
  }

  async getMembership(teamId: string, userId: string): Promise<TeamMembershipRecord | null> {
    const [row] = await this.db.select().from(teamMemberships).where(and(
      eq(teamMemberships.teamId, teamId),
      eq(teamMemberships.userId, userId),
    )).limit(1);
    return row ?? null;
  }

  async updateTeam(teamId: string, input: {
    name?: string;
    logoUrl?: string | null;
    city?: string;
    privacy?: "PUBLIC" | "PRIVATE";
    updatedAt: Date;
  },managerUserId?:string): Promise<TeamDto | null> {
    const changed=await this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
    const [current]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!current||current.status!=="ACTIVE"||(current.offlineVenueId&&!current.claimedAt))return false;
    if(managerUserId){
      if(current.managerUserId!==managerUserId)throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
      await this.assertManagerWrite(tx,teamId,managerUserId,input.updatedAt);
    }
    const patch: Partial<typeof teams.$inferInsert> = { updatedAt: input.updatedAt };
    if (input.name !== undefined) patch.name = input.name;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl;
    if (input.city !== undefined) patch.city = input.city;
    if (input.privacy !== undefined) patch.privacy = input.privacy;
    await tx.update(teams).set(patch).where(eq(teams.id, teamId));
    return true;
    });
    return changed?this.getTeam(teamId,true):null;
  }

  private async assertManagerWrite(db:Pick<Database,"select">,teamId:string,userId:string,now:Date){
    const team=await this.getTeamRecord(teamId,db);
    const [account]=await db.select({status:users.status}).from(users).where(eq(users.id,userId)).limit(1);
    if(!team||team.managerUserId!==userId||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt)||account?.status!=="ACTIVE")
      throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
    await requireTeamLicense(db,userId,teamId,now);
  }

  private async assertShirtAvailable(db:Pick<Database,"select">,teamId:string,number:number,excludeUserId:string){
    const [members,guests]=await Promise.all([
      db.select({id:teamMemberships.userId}).from(teamMemberships)
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.status,"ACTIVE"),eq(teamMemberships.shirtNumber,number))),
      db.select({id:teamGuestPlayers.id}).from(teamGuestPlayers)
        .where(and(eq(teamGuestPlayers.teamId,teamId),eq(teamGuestPlayers.shirtNumber,number))).limit(1),
    ]);
    if(guests.length||members.some(member=>member.id!==excludeUserId))
      throw errors.conflict("TEAM_SHIRT_IN_USE","This jersey number is already in use.");
  }

  async updateMember(teamId: string, userId: string, input: {
    role?: TeamMemberRole;
    shirtNumber?: number | null;
    status?: "ACTIVE" | "REMOVED";
    leftAt?: Date | null;
    updatedAt: Date;
  },managerUserId?:string): Promise<void> {
    await this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
    if(managerUserId){
      const [team]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!team||team.managerUserId!==managerUserId||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
        throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
      await this.assertManagerWrite(tx,teamId,managerUserId,input.updatedAt);
      const [member]=await tx.select({status:teamMemberships.status}).from(teamMemberships).where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,userId))).limit(1);
      if(member?.status!=="ACTIVE")throw errors.badRequest("TEAM_MEMBER_NOT_FOUND","That user is not an active member of this team.");
    }
    if(input.shirtNumber!=null)await this.assertShirtAvailable(tx,teamId,input.shirtNumber,userId);
    const patch: Partial<typeof teamMemberships.$inferInsert> = { updatedAt: input.updatedAt };
    if (input.role !== undefined) patch.role = input.role;
    if (input.shirtNumber !== undefined) patch.shirtNumber = input.shirtNumber;
    if (input.status !== undefined) patch.status = input.status;
    if (input.leftAt !== undefined) patch.leftAt = input.leftAt;
    await tx.update(teamMemberships).set(patch).where(and(
      eq(teamMemberships.teamId, teamId),
      eq(teamMemberships.userId, userId),
    ));
    });
  }

  async transferManager(teamId: string, currentManagerUserId: string, nextManagerUserId: string, now: Date) {
    const changed = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team || team.managerUserId !== currentManagerUserId || team.status !== "ACTIVE") return false;
      await this.assertManagerWrite(tx,teamId,currentManagerUserId,now);

      const [nextMembership] = await tx.select().from(teamMemberships).where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teamMemberships.userId, nextManagerUserId),
        eq(teamMemberships.status, "ACTIVE"),
      )).limit(1);
      if (!nextMembership) return false;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${nextManagerUserId}))`);
      const [candidate] = await tx.select({emailVerifiedAt:users.emailVerifiedAt,status:users.status})
        .from(users).where(eq(users.id,nextManagerUserId)).limit(1);
      if(candidate?.status!=="ACTIVE"||!candidate.emailVerifiedAt)
        throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify an email before becoming a team manager.");
      // A transfer cannot turn an unpaid member into a manager of an extra team.
      // For now a target manager must have a paid role and no already-managed team.
      const [paid]=await tx.select({status:roleSubscriptions.status,activeUntil:roleSubscriptions.activeUntil})
        .from(roleSubscriptions).where(and(eq(roleSubscriptions.userId,nextManagerUserId),
          eq(roleSubscriptions.role,"TEAM_MANAGER"))).limit(1);
      if(paid?.status!=="ACTIVE"||!paid.activeUntil||paid.activeUntil<=now)
        throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","The new manager must have an active Team Manager subscription.");
      const [already]=await tx.select({id:teams.id}).from(teams)
        .where(and(eq(teams.managerUserId,nextManagerUserId),eq(teams.status,"ACTIVE"))).limit(1);
      if(already)throw errors.conflict("TEAM_TARGET_MANAGER_HAS_TEAM",
        "The new manager already has a team. Transfer requires a separate paid team slot.");
      await tx.update(teamExtraSubscriptions).set({teamId:null,updatedAt:now})
        .where(and(eq(teamExtraSubscriptions.userId,currentManagerUserId),
          eq(teamExtraSubscriptions.teamId,teamId)));
      await tx.update(teamInvitations).set({status:"REVOKED",respondedAt:now,updatedAt:now})
        .where(and(eq(teamInvitations.teamId,teamId),eq(teamInvitations.status,"PENDING")));
      await tx.update(teams).set({ managerUserId: nextManagerUserId, updatedAt: now }).where(eq(teams.id, teamId));
      await tx.update(teamMemberships).set({ role: "MANAGER", updatedAt: now }).where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teamMemberships.userId, nextManagerUserId),
      ));
      await tx.update(teamMemberships).set({
        role: team.captainUserId === currentManagerUserId ? "CAPTAIN" : "PLAYER",
        updatedAt: now,
      }).where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teamMemberships.userId, currentManagerUserId),
      ));
      return true;
    });

    return changed ? this.getTeam(teamId, true) : null;
  }

  async setCaptain(teamId: string, managerUserId: string, captainUserId: string | null, now: Date) {
    const changed = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team || team.managerUserId !== managerUserId || team.status !== "ACTIVE") return false;
      await this.assertManagerWrite(tx,teamId,managerUserId,now);

      if (captainUserId) {
        const [membership] = await tx.select().from(teamMemberships).where(and(
          eq(teamMemberships.teamId, teamId),
          eq(teamMemberships.userId, captainUserId),
          eq(teamMemberships.status, "ACTIVE"),
        )).limit(1);
        if (!membership) return false;
        const [candidate]=await tx.select({status:users.status}).from(users).where(eq(users.id,captainUserId)).limit(1);
        if(candidate?.status!=="ACTIVE")return false;
      }

      if (team.captainUserId && team.captainUserId !== team.managerUserId) {
        await tx.update(teamMemberships).set({ role: "PLAYER", updatedAt: now }).where(and(
          eq(teamMemberships.teamId, teamId),
          eq(teamMemberships.userId, team.captainUserId),
        ));
      }

      await tx.update(teams).set({ captainUserId, updatedAt: now }).where(eq(teams.id, teamId));

      if (captainUserId && captainUserId !== team.managerUserId) {
        await tx.update(teamMemberships).set({ role: "CAPTAIN", updatedAt: now }).where(and(
          eq(teamMemberships.teamId, teamId),
          eq(teamMemberships.userId, captainUserId),
        ));
      }
      return true;
    });

    return changed ? this.getTeam(teamId, true) : null;
  }

  async removeMember(teamId: string, managerUserId: string, memberUserId: string, now: Date) {
    const changed = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team || team.managerUserId !== managerUserId || team.status !== "ACTIVE") return false;
      await this.assertManagerWrite(tx,teamId,managerUserId,now);
      if (memberUserId === managerUserId) return false;

      const [membership] = await tx.select().from(teamMemberships).where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teamMemberships.userId, memberUserId),
        eq(teamMemberships.status, "ACTIVE"),
      )).limit(1);
      if (!membership) return false;

      if (team.captainUserId === memberUserId) {
        await tx.update(teams).set({ captainUserId: null, updatedAt: now }).where(eq(teams.id, teamId));
      }
      await tx.update(teamMemberships).set({
        status: "REMOVED",
        leftAt: now,
        updatedAt: now,
      }).where(and(eq(teamMemberships.teamId, teamId), eq(teamMemberships.userId, memberUserId)));
      return true;
    });

    return changed ? this.getTeam(teamId, true) : null;
  }

  private async invitationDto(invitationId: string,db:Pick<Database,"select">=this.db): Promise<TeamInvitationDto | null> {
    const [row] = await db.select({
      id: teamInvitations.id,
      teamId: teamInvitations.teamId,
      teamName: teams.name,
      invitedUserId: teamInvitations.invitedUserId,
      fallbackDisplayName: users.displayName,
      publicDisplayName: playerProfiles.publicDisplayName,
      role: teamInvitations.role,
      shirtNumber: teamInvitations.shirtNumber,
      status: teamInvitations.status,
      expiresAt: teamInvitations.expiresAt,
      createdAt: teamInvitations.createdAt,
    }).from(teamInvitations)
      .innerJoin(teams, eq(teamInvitations.teamId, teams.id))
      .innerJoin(users, eq(teamInvitations.invitedUserId, users.id))
      .leftJoin(playerProfiles, eq(playerProfiles.userId, users.id))
      .where(eq(teamInvitations.id, invitationId))
      .limit(1);

    if (!row) return null;
    return {
      id: row.id,
      teamId: row.teamId,
      teamName: row.teamName,
      invitedUserId: row.invitedUserId,
      invitedPublicDisplayName: row.publicDisplayName ?? row.fallbackDisplayName,
      role: row.role === "MANAGER" ? "PLAYER" : row.role,
      shirtNumber: row.shirtNumber,
      status: row.status,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async expireInvitations(now: Date, scope: { userId?: string; teamId?: string }) {
    const base = and(
      eq(teamInvitations.status, "PENDING"),
      lte(teamInvitations.expiresAt, now),
    );
    const where = scope.userId
      ? and(base, eq(teamInvitations.invitedUserId, scope.userId))
      : scope.teamId
        ? and(base, eq(teamInvitations.teamId, scope.teamId))
        : base;

    await this.db.update(teamInvitations).set({
      status: "EXPIRED",
      respondedAt: now,
      updatedAt: now,
    }).where(where);
  }

  async createInvitation(input: {
    teamId: string;
    invitedUserId: string;
    invitedByUserId: string;
    role: "CAPTAIN" | "PLAYER";
    shirtNumber: number | null;
    expiresAt: Date;
    now: Date;
  }) {
    await this.expireInvitations(input.now, { teamId: input.teamId });
    try {
      const id=await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const [team]=await tx.select().from(teams).where(eq(teams.id,input.teamId)).limit(1);
      if(!team||team.managerUserId!==input.invitedByUserId||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
        throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
      await this.assertManagerWrite(tx,input.teamId,input.invitedByUserId,input.now);
      const [candidate]=await tx.select({status:users.status}).from(users).where(eq(users.id,input.invitedUserId)).limit(1);
      if(candidate?.status!=="ACTIVE")throw errors.badRequest("INVITEE_NOT_FOUND","No active account matches.");
      const [member]=await tx.select({status:teamMemberships.status}).from(teamMemberships).where(and(eq(teamMemberships.teamId,input.teamId),eq(teamMemberships.userId,input.invitedUserId))).limit(1);
      if(member?.status==="ACTIVE"||team.managerUserId===input.invitedUserId)throw errors.conflict("ALREADY_TEAM_MEMBER","That player is already a member.");
      if(input.shirtNumber!==null)await this.assertShirtAvailable(tx,input.teamId,input.shirtNumber,input.invitedUserId);
      const [created] = await tx.insert(teamInvitations).values({
        teamId: input.teamId,
        invitedUserId: input.invitedUserId,
        invitedByUserId: input.invitedByUserId,
        role: input.role,
        shirtNumber: input.shirtNumber,
        status: "PENDING",
        expiresAt: input.expiresAt,
        createdAt: input.now,
        updatedAt: input.now,
      }).returning({ id: teamInvitations.id });
      if (!created) throw new Error("Team invitation could not be created.");
      return created.id;
      });
      const dto = await this.invitationDto(id);
      if (!dto) throw new Error("Team invitation could not be loaded.");
      return dto;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw errors.conflict("TEAM_INVITATION_PENDING", "A pending invitation already exists for this player.");
      }
      throw error;
    }
  }

  async listInvitationsForUser(userId: string, now: Date) {
    await this.expireInvitations(now, { userId });
    const rows = await this.db.select({ id: teamInvitations.id }).from(teamInvitations)
      .where(eq(teamInvitations.invitedUserId, userId))
      .orderBy(desc(teamInvitations.createdAt));
    const result: TeamInvitationDto[] = [];
    for (const row of rows) {
      const dto = await this.invitationDto(row.id);
      if (dto) result.push(dto);
    }
    return result;
  }

  async listInvitationsForTeam(teamId: string, now: Date,managerUserId?:string) {
    return this.db.transaction(async tx=>{
    if(managerUserId)await this.assertManagerWrite(tx,teamId,managerUserId,now);
    const rows = await tx.select({ id: teamInvitations.id }).from(teamInvitations)
      .where(eq(teamInvitations.teamId, teamId))
      .orderBy(desc(teamInvitations.createdAt));
    const result: TeamInvitationDto[] = [];
    for (const row of rows) {
      const dto = await this.invitationDto(row.id,tx);
      if(dto)result.push(dto.status==="PENDING"&&Date.parse(dto.expiresAt)<=now.getTime()?{...dto,status:"EXPIRED"}:dto);
    }
    return result;
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async acceptInvitation(invitationId: string, invitedUserId: string, now: Date) {
    const accepted = await this.db.transaction(async (tx) => {
      const [initial] = await tx.select().from(teamInvitations)
        .where(eq(teamInvitations.id, invitationId))
        .limit(1);
      if (!initial || initial.invitedUserId !== invitedUserId || initial.status !== "PENDING") return false;
      // Re-read after the team lock: manager approval may have revoked this invite.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${initial.teamId}))`);
      const [invite] = await tx.select().from(teamInvitations)
        .where(eq(teamInvitations.id, invitationId)).for("update").limit(1);
      if (!invite || invite.invitedUserId !== invitedUserId || invite.status !== "PENDING") return false;
      if (invite.expiresAt.getTime() <= now.getTime()) {
        await tx.update(teamInvitations).set({
          status: "EXPIRED",
          respondedAt: now,
          updatedAt: now,
        }).where(eq(teamInvitations.id, invitationId));
        return false;
      }

      const [team] = await tx.select().from(teams).where(eq(teams.id, invite.teamId)).limit(1);
      if (!team || team.status !== "ACTIVE" || (team.offlineVenueId&&!team.claimedAt)){
        // A dormant team must not keep an indefinitely actionable invitation.
        await tx.update(teamInvitations).set({status:"REVOKED",respondedAt:now,updatedAt:now})
          .where(eq(teamInvitations.id,invitationId));
        return false;
      }

      if(invite.invitedByUserId!==team.managerUserId){
        await tx.update(teamInvitations).set({status:"REVOKED",respondedAt:now,updatedAt:now}).where(eq(teamInvitations.id,invitationId));return false;
      }
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${invitedUserId}))`);
      const [referee,refereeRole]=await Promise.all([
        tx.select({id:venueReferees.venueId}).from(venueReferees)
          .where(eq(venueReferees.userId,invitedUserId)).limit(1),
        tx.select({role:userRoles.role}).from(userRoles).where(and(
          eq(userRoles.userId,invitedUserId),eq(userRoles.role,"REFEREE"))).limit(1),
      ]);
      if(referee.length||refereeRole.length)throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
        "Referees cannot join teams as players. Remove their referee assignment first.");

      const [candidate]=await tx.select({verified:users.emailVerifiedAt,status:users.status}).from(users)
        .where(eq(users.id,invitedUserId)).limit(1);
      if(candidate?.status!=="ACTIVE"||!candidate.verified)throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify email before joining a team.");
      const [existing] = await tx.select().from(teamMemberships).where(and(
        eq(teamMemberships.teamId, invite.teamId),
        eq(teamMemberships.userId, invitedUserId),
      )).limit(1);

      // Never demote an already-active player, captain or manager through an
      // invitation that became stale after a parallel approval/role change.
      if(existing?.status==="ACTIVE"){
        await tx.update(teamInvitations).set({status:"REVOKED",respondedAt:now,updatedAt:now})
          .where(eq(teamInvitations.id,invitationId));
        return false;
      }
      if(invite.shirtNumber!==null)await this.assertShirtAvailable(tx,invite.teamId,invite.shirtNumber,invitedUserId);
      if (existing) {
        await tx.update(teamMemberships).set({
          role: invite.role === "CAPTAIN" ? "CAPTAIN" : "PLAYER",
          shirtNumber: invite.shirtNumber,
          status: "ACTIVE",
          joinedAt:now,
          leftAt: null,
          updatedAt: now,
        }).where(and(
          eq(teamMemberships.teamId, invite.teamId),
          eq(teamMemberships.userId, invitedUserId),
        ));
      } else {
        await tx.insert(teamMemberships).values({
          teamId: invite.teamId,
          userId: invitedUserId,
          role: invite.role === "CAPTAIN" ? "CAPTAIN" : "PLAYER",
          shirtNumber: invite.shirtNumber,
          status: "ACTIVE",
          joinedAt: now,
          updatedAt: now,
        });
      }

      if (invite.role === "CAPTAIN") {
        if (team.captainUserId && team.captainUserId !== team.managerUserId && team.captainUserId !== invitedUserId) {
          await tx.update(teamMemberships).set({ role: "PLAYER", updatedAt: now }).where(and(
            eq(teamMemberships.teamId, invite.teamId),
            eq(teamMemberships.userId, team.captainUserId),
          ));
        }
        await tx.update(teams).set({ captainUserId: invitedUserId, updatedAt: now }).where(eq(teams.id, invite.teamId));
      }

      // Accepting an invitation resolves any parallel membership request too.
      await tx.update(teamJoinRequests).set({
        status: "ACCEPTED", respondedByUserId: team.managerUserId,
        respondedAt: now, updatedAt: now,
      }).where(and(eq(teamJoinRequests.teamId, invite.teamId),
        eq(teamJoinRequests.requesterUserId, invitedUserId),
        eq(teamJoinRequests.status, "PENDING")));
      await tx.update(teamInvitations).set({
        status: "ACCEPTED",
        respondedAt: now,
        updatedAt: now,
      }).where(eq(teamInvitations.id, invitationId));
      return true;
    });

    return accepted ? this.invitationDto(invitationId) : null;
  }

  async declineInvitation(invitationId: string, invitedUserId: string, now: Date) {
    await this.expireInvitations(now,{userId:invitedUserId});
    const [updated] = await this.db.update(teamInvitations).set({
      status: "DECLINED",
      respondedAt: now,
      updatedAt: now,
    }).where(and(
      eq(teamInvitations.id, invitationId),
      eq(teamInvitations.invitedUserId, invitedUserId),
      eq(teamInvitations.status, "PENDING"),
    )).returning({ id: teamInvitations.id });
    return updated ? this.invitationDto(updated.id) : null;
  }

  async revokeInvitation(teamId: string, managerUserId: string, invitationId: string, now: Date) {
    const id=await this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!team || team.managerUserId !== managerUserId||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt)) return null;
      await this.assertManagerWrite(tx,teamId,managerUserId,now);
    const [updated] = await tx.update(teamInvitations).set({
      status: "REVOKED",
      respondedAt: now,
      updatedAt: now,
    }).where(and(
      eq(teamInvitations.id, invitationId),
      eq(teamInvitations.teamId, teamId),
      eq(teamInvitations.status, "PENDING"),
    )).returning({ id: teamInvitations.id });
    return updated?.id??null;
    });
    return id?this.invitationDto(id):null;
  }

}
