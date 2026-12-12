import type {
  CompetitionDto,
  CompetitionParticipationDto,
  CompetitionDiscoveryQuery,
  CompetitionDiscoveryResponse,
  CompetitionRewardDto,
  CompetitionListItemDto,
  CompetitionMatchDto,
  CompetitionPublicMatchPlayer,
  CompetitionMediaPostDto,
  CompetitionTeamDto,
} from "@leaguekick/contracts";
import type { Database } from "@leaguekick/database";
import {
  auditLogs,
  bookings,
  competitionGroups,
  competitionAdminAssignments,userRoles,roleSubscriptions,
  competitionMatches,
  competitions,
  competitionTeams,
  playerMatchStats,
  refereeMatchResponses,refereeMatchReports,refereeProfiles,
  teamActivities,teamFriendlyChallenges,
  playerProfiles,
  socialFollows,
  socialPosts,
  teamMemberships,
  teams,
  users,
  venueAreas,
  venueBlocks,
  venueReferees,
  venueSubscriptions,
  venues,
  venueMediaAssets,
} from "@leaguekick/database";
import { and, asc, count, desc, eq, exists, gt, gte, ilike, inArray, isNull, isNotNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { errors } from "../../lib/errors.js";
import {hasPremiumWriteAccess} from "../billing/entitlement.js";
import { recheckPublishedSchedule } from "../timetable/timetable.repository.js";
import {availabilityAllows} from "../referee/referee.routes.js";
import type {
  CompetitionRecord,
  CompetitionRepository,
  PublicCompetitionReader,
  CompetitionTeamRecord,
  CompetitionVenueRecord,
} from "./competition.types.js";

function toRecord(row: typeof competitions.$inferSelect): CompetitionRecord {
  return {
    id: row.id,
    venueId: row.venueId,
    createdByUserId: row.createdByUserId,
    name: row.name,
    description: row.description,
    logoUrl: row.logoUrl,
    coverImageUrl: row.coverImageUrl,
    format: row.format,
    status: row.status,
    published: row.published,
    publishedAt: row.publishedAt,
    maxTeams: row.maxTeams,
    registrationFeeAfn: row.registrationFeeAfn,
    winPoints: row.winPoints,
    drawPoints: row.drawPoints,
    lossPoints: row.lossPoints,
    tieBreakOrder: row.tieBreakOrder as CompetitionRecord["tieBreakOrder"],
    rewards:row.rewards as CompetitionRewardDto[],
    groupCount: row.groupCount,
    qualifiersPerGroup: row.qualifiersPerGroup,
    registrationClosesAt: row.registrationClosesAt,
    matchDurationMinutes: row.matchDurationMinutes,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    materialPlayStartedAt: row.materialPlayStartedAt,
  };
}

export class DrizzleCompetitionRepository implements CompetitionRepository {
  constructor(private readonly db: Database,private readonly assignment?:{actorId:string;competitionId:string;venueId:string}) {}

  refereeReviewConnection(){return this.db;}

  // The scoped repository uses this transaction's connection; its existing
  // nested transactions are PostgreSQL savepoints, not independent commits.
  withCompetitionWrite<T>(competitionId:string,ownerUserId:string,now:Date,matchId:string|undefined,write:(repository:CompetitionRepository)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${competitionId}))`);
      const row=await this.lockedCompetition(tx,competitionId);
      await this.assertOrganizer(tx,row.venueId,ownerUserId,now,row.id);
      if(matchId){
        const [source]=await tx.select({id:competitionMatches.id,stage:competitionMatches.stage,next:competitionMatches.nextMatchId})
          .from(competitionMatches).where(and(eq(competitionMatches.id,matchId),eq(competitionMatches.competitionId,competitionId))).limit(1);
        if(!source)throw errors.badRequest("MATCH_NOT_FOUND","Competition match not found.");
        const bracket=source.stage==="GROUP"?await tx.select({id:competitionMatches.id}).from(competitionMatches)
          .where(and(eq(competitionMatches.competitionId,competitionId),eq(competitionMatches.stage,"KNOCKOUT"))):[];
        const ids=[...new Set([source.id,...(source.next?[source.next]:[]),...bracket.map(m=>m.id)])].sort();
        for(const id of ids)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      }
      return write(new DrizzleCompetitionRepository(tx as unknown as Database,this.assignment));
    });
  }

  private async assertOrganizer(db:Pick<Database,"select">,venueId:string,userId:string,now:Date,competitionId?:string){
    if(this.assignment&&(this.assignment.actorId!==userId||this.assignment.venueId!==venueId||this.assignment.competitionId!==competitionId))throw errors.forbidden("COMPETITION_ACCESS_DENIED","You cannot manage this competition.");
    const [venue]=await db.select({owner:venues.ownerUserId,status:venues.status,account:users.status})
      .from(venues).innerJoin(users,eq(users.id,venues.ownerUserId)).where(eq(venues.id,venueId)).limit(1);
    if(!venue||(!this.assignment&&venue.owner!==userId)||venue.account!=="ACTIVE")
      throw errors.forbidden("VENUE_OWNER_REQUIRED","Only the active organizer may manage this competition.");
    if(venue.status==="SUSPENDED")throw errors.forbidden("VENUE_SUSPENDED","This venue is suspended.");
    const [subscription]=await db.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId,venueId)).limit(1);
    if(!hasPremiumWriteAccess(subscription,now))throw errors.forbidden("SUBSCRIPTION_REQUIRED","An active Premium trial or subscription is required.");
  }

  private async lockedCompetition(db:Pick<Database,"select">,id:string){
    const [row]=await db.select().from(competitions).where(eq(competitions.id,id)).for("update").limit(1);
    if(!row)throw errors.badRequest("COMPETITION_NOT_FOUND","Competition not found.");
    return row;
  }

  private async assertActiveTeam(db:Pick<Database,"select">,id:string,manager?:string){
    const [team]=await db.select({manager:teams.managerUserId,status:teams.status,offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt,account:users.status})
      .from(teams).innerJoin(users,eq(users.id,teams.managerUserId)).where(eq(teams.id,id)).limit(1);
    if(!team||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt)||team.account!=="ACTIVE")
      throw errors.badRequest("TEAM_NOT_FOUND","Choose an active registered team.");
    if(manager&&team.manager!==manager)throw errors.forbidden("TEAM_MANAGER_REQUIRED","Only the current team manager may perform this action.");
  }

  private assertRegistrationMutable(row:typeof competitions.$inferSelect){
    if(!["DRAFT","REGISTRATION_OPEN","REGISTRATION_CLOSED"].includes(row.status)||row.materialPlayStartedAt)
      throw errors.conflict("COMPETITION_ALREADY_SCHEDULED","Registration can no longer be changed.");
  }

  private async assertCapacity(db:Pick<Database,"select">,row:typeof competitions.$inferSelect){
    const [accepted]=await db.select({value:count()}).from(competitionTeams)
      .where(and(eq(competitionTeams.competitionId,row.id),eq(competitionTeams.status,"ACCEPTED")));
    if(Number(accepted?.value??0)>=row.maxTeams)
      throw errors.conflict("COMPETITION_FULL","This competition has reached its team capacity.");
  }

  private assertSetup(row:typeof competitions.$inferSelect,releaseAt?:Date){
    if(row.registrationClosesAt&&row.startsAt&&row.startsAt<=row.registrationClosesAt)
      throw errors.badRequest("COMPETITION_START_BEFORE_REGISTRATION_CLOSE","Competition start must be after the registration deadline.");
    if(row.startsAt&&row.endsAt&&row.endsAt<=row.startsAt)
      throw errors.badRequest("COMPETITION_END_BEFORE_START","Competition end must be after start.");
    if(row.format==="GROUP_KNOCKOUT"&&(!row.groupCount||!row.qualifiersPerGroup||row.groupCount*row.qualifiersPerGroup<2||row.groupCount*row.qualifiersPerGroup>row.maxTeams))
      throw errors.badRequest("INVALID_GROUP_CONFIGURATION","Group qualification must fit within the team limit.");
    if(releaseAt){
      if(!row.registrationClosesAt)throw errors.badRequest("REGISTRATION_DEADLINE_REQUIRED","Choose a registration deadline.");
      if(row.registrationClosesAt.getTime()<releaseAt.getTime()+72*60*60*1000)
        throw errors.badRequest("REGISTRATION_WINDOW_TOO_SHORT","Registration must remain open for at least 72 hours after release.");
    }
  }


  publicSnapshot<T>(read:(reader:PublicCompetitionReader)=>Promise<T>):Promise<T>{
    return this.db.transaction(tx=>read({
      getCompetitionRecord:id=>this.getCompetitionRecord(id,tx),
      getCompetitionDto:id=>this.getCompetitionDto(id,tx),
      listPublicMatchPlayerStats:id=>this.listPublicMatchPlayerStats(id,tx),
      listCompetitionMedia:(id,include)=>this.listCompetitionMedia(id,include,tx),
      listPublicCompetitionMediaPage:(id,options)=>this.listPublicCompetitionMediaPage(id,options,tx),
    }),{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async isOwnedBrandAsset(input:{venueId:string;ownerUserId:string;imageUrl:string;purpose:"PROFILE"|"COVER"}):Promise<boolean>{
    const match=/^\/api\/v1\/media-assets\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{32,64})$/.exec(input.imageUrl);
    if(!match)return false;
    const [asset]=await this.db.select({id:venueMediaAssets.id}).from(venueMediaAssets)
      .where(and(eq(venueMediaAssets.id,match[1]!),eq(venueMediaAssets.publicToken,match[2]!),
        eq(venueMediaAssets.venueId,input.venueId),eq(venueMediaAssets.ownerUserId,input.ownerUserId),
        eq(venueMediaAssets.purpose,input.purpose))).limit(1);
    return Boolean(asset);
  }

  async getOwnerVenue(ownerUserId: string): Promise<CompetitionVenueRecord | null> {
    const [venue] = await this.db.select().from(venues)
      .where(and(this.assignment&&this.assignment.actorId===ownerUserId?eq(venues.id,this.assignment.venueId):eq(venues.ownerUserId, ownerUserId),exists(this.db.select({id:users.id}).from(users).where(and(eq(users.id,venues.ownerUserId),eq(users.status,"ACTIVE"))))))
      .limit(1);
    if (!venue) return null;

    const [areas, subscriptionRows] = await Promise.all([
      this.db.select({
        id: venueAreas.id,
        name: venueAreas.name,
        active: venueAreas.active,
      }).from(venueAreas).where(eq(venueAreas.venueId, venue.id)),
      this.db.select().from(venueSubscriptions)
        .where(eq(venueSubscriptions.venueId, venue.id))
        .limit(1),
    ]);

    const subscription = subscriptionRows[0];
    return {
      id: venue.id,
      ownerUserId: venue.ownerUserId,
      name: venue.name,
      status: venue.status,
      areas,
      subscription: subscription ? {
        status: subscription.status,
        trialEndsAt: subscription.trialEndsAt,
        activeUntil: subscription.activeUntil,
      } : null,
    };
  }

  async isVenueReferee(venueId: string, userId: string) {
    const [row] = await this.db.select({ userId: venueReferees.userId })
      .from(venueReferees)
      .innerJoin(users, eq(venueReferees.userId, users.id))
      .where(and(
        eq(venueReferees.venueId, venueId),
        eq(venueReferees.userId, userId),
        eq(users.status, "ACTIVE"),
      ))
      .limit(1);
    return Boolean(row);
  }

  async getCompetitionRecord(competitionId: string,db:Pick<Database,"select">=this.db) {
    if(this.assignment&&this.assignment.competitionId!==competitionId)return null;
    const [row] = await db.select().from(competitions)
      .where(eq(competitions.id, competitionId))
      .limit(1);
    return row ? toRecord(row) : null;
  }

  async listCompetitionTeams(competitionId: string,db:Pick<Database,"select">=this.db): Promise<CompetitionTeamRecord[]> {
    const rows = await db.select({
      competitionId: competitionTeams.competitionId,
      teamId: competitionTeams.teamId,
      teamName: teams.name,
      logoUrl: teams.logoUrl,
      managerUserId: teams.managerUserId,
      teamPrivacy: teams.privacy,
      offlineVenueId: teams.offlineVenueId,
      claimedAt: teams.claimedAt,
      status: competitionTeams.status,
      seed: competitionTeams.seed,
      groupId: competitionTeams.groupId,
      groupName: competitionGroups.name,
      feeStatus: competitionTeams.feeStatus,
      feePaymentReference: competitionTeams.feePaymentReference,
      feeConfirmedAt: competitionTeams.feeConfirmedAt,
    }).from(competitionTeams)
      .innerJoin(teams, eq(competitionTeams.teamId, teams.id))
      .leftJoin(competitionGroups, eq(competitionTeams.groupId, competitionGroups.id))
      .where(eq(competitionTeams.competitionId, competitionId));

    return rows;
  }

  private async listMatchDtos(competitionId: string,db:Pick<Database,"select">=this.db,matchId?:string): Promise<CompetitionMatchDto[]> {
    const rows = await db.select({
      match: competitionMatches,
      groupName: competitionGroups.name,
      areaName: venueAreas.name,
    }).from(competitionMatches)
      .leftJoin(competitionGroups, eq(competitionMatches.groupId, competitionGroups.id))
      .leftJoin(venueAreas, eq(competitionMatches.areaId, venueAreas.id))
      .where(and(eq(competitionMatches.competitionId, competitionId),matchId?eq(competitionMatches.id,matchId):undefined))
      .orderBy(asc(competitionMatches.roundNumber),asc(competitionMatches.slotNumber),asc(competitionMatches.id));

    const teamRows = await db.select({
      id: teams.id,
      name: teams.name,
    }).from(competitionTeams)
      .innerJoin(teams, eq(competitionTeams.teamId, teams.id))
      .where(eq(competitionTeams.competitionId, competitionId));
    const teamNames = new Map(teamRows.map((row) => [row.id, row.name]));

    return rows.map(({ match, groupName, areaName }) => ({
      id: match.id,
      competitionId: match.competitionId,
      groupId: match.groupId,
      groupName: groupName ?? null,
      stage: match.stage,
      roundNumber: match.roundNumber,
      slotNumber: match.slotNumber,
      homeTeamId: match.homeTeamId,
      homeTeamName: match.homeTeamId ? teamNames.get(match.homeTeamId) ?? null : null,
      awayTeamId: match.awayTeamId,
      awayTeamName: match.awayTeamId ? teamNames.get(match.awayTeamId) ?? null : null,
      areaId: match.areaId,
      areaName: areaName ?? null,
      startsAt: match.startsAt?.toISOString() ?? null,
      endsAt: match.endsAt?.toISOString() ?? null,
      status: match.status,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      winnerTeamId: match.winnerTeamId,
      nextMatchId: match.nextMatchId,
      nextMatchSide: match.nextMatchSide === "HOME" || match.nextMatchSide === "AWAY" ? match.nextMatchSide : null,
      refereeUserId: match.refereeUserId,
    }));
  }

  private async listPlayerStats(competitionId: string,db:Pick<Database,"select">=this.db): Promise<CompetitionDto["playerStats"]> {
    const rows = await db.select({
      playerUserId: playerMatchStats.playerUserId,
      publicDisplayName: playerProfiles.publicDisplayName,
      fallbackName: users.displayName,
      teamId: playerMatchStats.teamId,
      teamName: teams.name,
      appearances: sql<number>`sum(case when ${playerMatchStats.appeared} then 1 else 0 end)`,
      goals: sql<number>`sum(${playerMatchStats.goals})`,
      assists: sql<number>`sum(${playerMatchStats.assists})`,
      yellowCards: sql<number>`sum(${playerMatchStats.yellowCards})`,
      redCards: sql<number>`sum(${playerMatchStats.redCards})`,
      cleanSheets: sql<number>`sum(case when ${playerMatchStats.cleanSheet} then 1 else 0 end)`,
      playerOfMatchAwards: sql<number>`sum(case when ${playerMatchStats.playerOfMatch} then 1 else 0 end)`,
    }).from(playerMatchStats)
      .innerJoin(competitionMatches, eq(playerMatchStats.matchId, competitionMatches.id))
      .innerJoin(users, eq(playerMatchStats.playerUserId, users.id))
      // Public leaderboards never fall back to the account name of a private
      // player. Active player profile + membership + account are required.
      .innerJoin(playerProfiles, eq(playerMatchStats.playerUserId, playerProfiles.userId))
      .innerJoin(teams, eq(playerMatchStats.teamId, teams.id))
      .innerJoin(teamMemberships,and(eq(teamMemberships.teamId,playerMatchStats.teamId),
        eq(teamMemberships.userId,playerMatchStats.playerUserId)))

      // Only finalized official results contribute to public leaderboards.
      // Draft/live/postponed fixtures cannot expose unverified player figures.
      .where(and(
        eq(competitionMatches.competitionId, competitionId),
        inArray(competitionMatches.status, ["COMPLETED", "CORRECTED"]),
        eq(playerProfiles.visibility,"PUBLIC"),eq(teamMemberships.status,"ACTIVE"),
        eq(users.status,"ACTIVE"),
        or(eq(playerMatchStats.teamId,competitionMatches.homeTeamId),eq(playerMatchStats.teamId,competitionMatches.awayTeamId)),
      ))
      .groupBy(
        playerMatchStats.playerUserId,
        playerProfiles.publicDisplayName,
        users.displayName,
        playerMatchStats.teamId,
        teams.name,
      );

    return rows.map((row) => ({
      playerUserId: row.playerUserId,
      publicDisplayName: row.publicDisplayName,
      teamId: row.teamId,
      teamName: row.teamName,
      appearances: Number(row.appearances ?? 0),
      goals: Number(row.goals ?? 0),
      assists: Number(row.assists ?? 0),
      yellowCards: Number(row.yellowCards ?? 0),
      redCards: Number(row.redCards ?? 0),
      cleanSheets: Number(row.cleanSheets ?? 0),
      playerOfMatchAwards: Number(row.playerOfMatchAwards ?? 0),
    }));
  }

  /** Team-only card totals are separate from privacy-gated player leaderboards.
   * A private profile still contributes recorded yellow/red cards to its team;
   * no player user ID, name, contact or profile visibility is returned. */
  private async listTeamDiscipline(competitionId:string,db:Pick<Database,"select">=this.db):
    Promise<NonNullable<CompetitionDto["teamDisciplineStats"]>>{
    const rows=await db.select({
      teamId:playerMatchStats.teamId,
      yellowCards:sql<number>`sum(${playerMatchStats.yellowCards})`,
      redCards:sql<number>`sum(${playerMatchStats.redCards})`,
    }).from(playerMatchStats)
      .innerJoin(competitionMatches,eq(playerMatchStats.matchId,competitionMatches.id))
      .innerJoin(competitionTeams,and(
        eq(competitionTeams.competitionId,competitionMatches.competitionId),
        eq(competitionTeams.teamId,playerMatchStats.teamId),
        eq(competitionTeams.status,"ACCEPTED"),
      ))
      .where(and(
        eq(competitionMatches.competitionId,competitionId),
        inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
        or(eq(playerMatchStats.teamId,competitionMatches.homeTeamId),
          eq(playerMatchStats.teamId,competitionMatches.awayTeamId)),
      ))
      .groupBy(playerMatchStats.teamId);
    return rows.map(row=>({
      teamId:row.teamId,
      yellowCards:Number(row.yellowCards??0),
      redCards:Number(row.redCards??0),
    }));
  }

  async getCompetitionDto(competitionId: string,db:Pick<Database,"select">=this.db): Promise<CompetitionDto | null> {
    if(this.assignment&&this.assignment.competitionId!==competitionId)return null;
    const [row] = await db.select({
      competition: competitions,
      venueName: venues.name,
    }).from(competitions)
      .innerJoin(venues, eq(competitions.venueId, venues.id))
      .where(eq(competitions.id, competitionId))
      .limit(1);
    if (!row) return null;

    const [teamRows, matches, playerStats, teamDisciplineStats] = await Promise.all([
      this.listCompetitionTeams(competitionId,db),
      this.listMatchDtos(competitionId,db),
      this.listPlayerStats(competitionId,db),
      this.listTeamDiscipline(competitionId,db),
    ]);

    const teamsDto: CompetitionTeamDto[] = teamRows.map((team) => ({
      teamId: team.teamId,
      offline: Boolean(team.offlineVenueId && !team.claimedAt),
      teamName: team.teamName,
      logoUrl: team.logoUrl,
      status: team.status,
      seed: team.seed,
      groupId: team.groupId,
      groupName: team.groupName,
      feeStatus: team.feeStatus,
      feePaymentReference: team.feePaymentReference,
      feeConfirmedAt: team.feeConfirmedAt?.toISOString() ?? null,
    }));

    const finalMatch = matches
      .filter((match) => match.stage === "KNOCKOUT" && match.roundNumber === 1)
      .sort((a, b) => a.slotNumber - b.slotNumber)[0];

    return {
      id: row.competition.id,
      venueId: row.competition.venueId,
      venueName: row.venueName,
      name: row.competition.name,
      description: row.competition.description,
      logoUrl:row.competition.logoUrl,
      coverImageUrl:row.competition.coverImageUrl,
      format: row.competition.format,
      status: row.competition.status,
      published: row.competition.published,
      maxTeams: row.competition.maxTeams,
      registrationFeeAfn: row.competition.registrationFeeAfn,
      winPoints: row.competition.winPoints,
      drawPoints: row.competition.drawPoints,
      lossPoints: row.competition.lossPoints,
      tieBreakOrder: row.competition.tieBreakOrder as CompetitionDto["tieBreakOrder"],
      rewards:row.competition.rewards,
      groupCount: row.competition.groupCount,
      qualifiersPerGroup: row.competition.qualifiersPerGroup,
      registrationClosesAt: row.competition.registrationClosesAt?.toISOString() ?? null,
      matchDurationMinutes: row.competition.matchDurationMinutes,
      startsAt: row.competition.startsAt?.toISOString() ?? null,
      endsAt: row.competition.endsAt?.toISOString() ?? null,
      teams: teamsDto,
      matches,
      standings: [],
      playerStats,
      teamDisciplineStats,
      championTeamId: finalMatch?.winnerTeamId ?? null,
    };
  }

  private async listItems(where: SQL,db:Pick<Database,"select"|"selectDistinctOn">=this.db): Promise<CompetitionListItemDto[]> {
    const rows = await db.select({
      competition: competitions,
      venueName: venues.name,
    }).from(competitions)
      .innerJoin(venues, eq(competitions.venueId, venues.id))
      .where(where);

    // Fetch one image per competition from genuine published photo posts.
    // A single bounded-by-competition-ID query avoids N+1 media requests.
    const images=new Map<string,string>();
    const acceptedCounts=new Map<string,number>();
    if(rows.length){
      const ids=rows.map(row=>row.competition.id);
      // One SQL query for all registration totals instead of one per competition.
      // Do not fetch entire media histories just to display each competition's latest photo.
      const [counts,media]=await Promise.all([
        db.select({id:competitionTeams.competitionId,total:sql<number>`count(*)::int`})
          .from(competitionTeams).where(and(eq(competitionTeams.status,"ACCEPTED"),
            inArray(competitionTeams.competitionId,ids))).groupBy(competitionTeams.competitionId),
        db.selectDistinctOn([socialPosts.entityId],
          {id:socialPosts.entityId,imageUrl:socialPosts.imageUrl}).from(socialPosts)
          .where(and(eq(socialPosts.entityType,"COMPETITION"),
            eq(socialPosts.status,"PUBLISHED"),eq(socialPosts.visibility,"PUBLIC"),
            isNotNull(socialPosts.imageUrl),inArray(socialPosts.entityId,ids)))
          .orderBy(socialPosts.entityId,desc(socialPosts.publishedAt),desc(socialPosts.id)),
      ]);
      for(const countRow of counts)acceptedCounts.set(countRow.id,Number(countRow.total));
      for(const post of media)if(post.imageUrl)images.set(post.id,post.imageUrl);
    }
    const items: CompetitionListItemDto[] = [];
    for (const row of rows) {
      items.push({
        id: row.competition.id,
        venueId: row.competition.venueId,
        venueName: row.venueName,
        name: row.competition.name,
        description: row.competition.description,
        logoUrl:row.competition.logoUrl,
        format: row.competition.format,
        status: row.competition.status,
        published: row.competition.published,
        maxTeams: row.competition.maxTeams,
        registrationFeeAfn: row.competition.registrationFeeAfn,
        winPoints: row.competition.winPoints,
        drawPoints: row.competition.drawPoints,
        lossPoints: row.competition.lossPoints,
        tieBreakOrder: row.competition.tieBreakOrder as CompetitionListItemDto["tieBreakOrder"],
        groupCount: row.competition.groupCount,
        qualifiersPerGroup: row.competition.qualifiersPerGroup,
        registrationClosesAt: row.competition.registrationClosesAt?.toISOString() ?? null,
        matchDurationMinutes: row.competition.matchDurationMinutes,
        startsAt: row.competition.startsAt?.toISOString() ?? null,
        endsAt: row.competition.endsAt?.toISOString() ?? null,
        acceptedTeams: acceptedCounts.get(row.competition.id)??0,
        coverImageUrl: row.competition.coverImageUrl??images.get(row.competition.id)??null,
      });
    }
    return items.sort((a, b) => (a.startsAt ?? a.name).localeCompare(b.startsAt ?? b.name));
  }

  private async requireCompetitionSubscription(db:Pick<Database,"select">,actorId:string,now:Date){
    const [paid]=await db.select({userId:roleSubscriptions.userId}).from(roleSubscriptions)
      .innerJoin(userRoles,and(eq(userRoles.userId,roleSubscriptions.userId),eq(userRoles.role,roleSubscriptions.role)))
      .where(and(eq(roleSubscriptions.userId,actorId),eq(roleSubscriptions.role,"COMPETITION_ADMIN"),eq(roleSubscriptions.status,"ACTIVE"),gt(roleSubscriptions.activeUntil,now))).for("share").limit(1);
    if(!paid)throw errors.forbidden("COMPETITION_SUBSCRIPTION_REQUIRED","An active Competition Admin subscription is required.");
  }

  async listAssignedCompetitions(actorId:string){
    const now=new Date();
    return this.listItems(and(
      exists(this.db.select({id:competitionAdminAssignments.competitionId}).from(competitionAdminAssignments).where(and(eq(competitionAdminAssignments.competitionId,competitions.id),eq(competitionAdminAssignments.userId,actorId)))),
      exists(this.db.select({id:roleSubscriptions.userId}).from(roleSubscriptions).innerJoin(userRoles,and(eq(userRoles.userId,roleSubscriptions.userId),eq(userRoles.role,roleSubscriptions.role))).where(and(eq(roleSubscriptions.userId,actorId),eq(roleSubscriptions.role,"COMPETITION_ADMIN"),eq(roleSubscriptions.status,"ACTIVE"),gt(roleSubscriptions.activeUntil,now))))
    )!);
  }

  async withAssignedCompetition<T>(actorId:string,competitionId:string,now:Date,work:(repository:CompetitionRepository,resources:import("./competition.types.js").AssignmentResources)=>Promise<T>):Promise<T>{
    if(this.assignment)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Nested delegation is not allowed.");
    return this.db.transaction(async tx=>{
      const [grant]=await tx.select().from(competitionAdminAssignments).where(and(eq(competitionAdminAssignments.competitionId,competitionId),eq(competitionAdminAssignments.userId,actorId))).for("share").limit(1);
      if(!grant)throw errors.forbidden("COMPETITION_ACCESS_DENIED","You are not assigned to this competition.");
      const [actor]=await tx.select({id:users.id}).from(users).where(and(eq(users.id,actorId),eq(users.status,"ACTIVE"),isNotNull(users.emailVerifiedAt))).for("share").limit(1);
      if(!actor)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Your account cannot administer this competition.");
      await this.requireCompetitionSubscription(tx,actorId,now);
      const [incompatible]=await tx.select({role:userRoles.role}).from(userRoles).where(and(eq(userRoles.userId,actorId),inArray(userRoles.role,["REFEREE","PLATFORM_ADMIN","VENUE_STAFF"]))).limit(1);
      const [referee]=await tx.select({id:venueReferees.userId}).from(venueReferees).where(eq(venueReferees.userId,actorId)).limit(1);
      if(incompatible||referee)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Your current role cannot administer this competition.");
      const [host]=await tx.select({venueId:competitions.venueId,ownerId:venues.ownerUserId}).from(competitions).innerJoin(venues,eq(venues.id,competitions.venueId)).where(eq(competitions.id,competitionId)).limit(1);
      if(!host)throw errors.forbidden("COMPETITION_ACCESS_DENIED","You are not assigned to this competition.");
      const bound=new DrizzleCompetitionRepository(tx as unknown as Database,{actorId,competitionId,venueId:host.venueId});
      await bound.assertOrganizer(tx,host.venueId,actorId,now,competitionId);
      const venue=await bound.getOwnerVenue(actorId);if(!venue)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Competition unavailable.");
      const refs=await tx.select({id:users.id,displayName:users.displayName,username:users.username}).from(venueReferees).innerJoin(users,eq(users.id,venueReferees.userId)).where(and(eq(venueReferees.venueId,host.venueId),eq(users.status,"ACTIVE")));
      return work(bound,{areas:venue.areas.filter(a=>a.active).map(({id,name})=>({id,name})),referees:refs});
    });
  }

  async listCompetitionAdmins(ownerId:string,competitionId:string,now:Date){
    const competition=await this.getCompetitionRecord(competitionId);
    if(!competition)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Competition unavailable.");
    await this.assertOrganizer(this.db,competition.venueId,ownerId,now,competitionId);
    return this.db.select({id:users.id,displayName:users.displayName,username:users.username,assignedAt:competitionAdminAssignments.assignedAt}).from(competitionAdminAssignments).innerJoin(users,eq(users.id,competitionAdminAssignments.userId)).where(eq(competitionAdminAssignments.competitionId,competitionId));
  }
  async assignCompetitionAdmin(ownerId:string,competitionId:string,username:string,now:Date){
    if(this.assignment)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Delegation is owner-only.");
    await this.db.transaction(async tx=>{
      const [competition]=await tx.select().from(competitions).where(eq(competitions.id,competitionId)).limit(1);
      if(!competition)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Competition unavailable.");
      await this.assertOrganizer(tx,competition.venueId,ownerId,now,competitionId);
      const [target]=await tx.select({id:users.id}).from(users).where(and(eq(users.usernameNormalized,username.trim().toLowerCase()),eq(users.status,"ACTIVE"),isNotNull(users.emailVerifiedAt))).limit(1);
      if(!target||target.id===ownerId)throw errors.badRequest("COMPETITION_ADMIN_INELIGIBLE","Choose another active verified account.");
      const [blocked]=await tx.select({role:userRoles.role}).from(userRoles).where(and(eq(userRoles.userId,target.id),inArray(userRoles.role,["REFEREE","PLATFORM_ADMIN","VENUE_STAFF"]))).limit(1);
      const [referee]=await tx.select({id:venueReferees.userId}).from(venueReferees).where(eq(venueReferees.userId,target.id)).limit(1);
      if(blocked||referee)throw errors.badRequest("COMPETITION_ADMIN_INELIGIBLE","Choose an eligible account.");
      await this.requireCompetitionSubscription(tx,target.id,now);
      const inserted=await tx.insert(competitionAdminAssignments).values({competitionId,userId:target.id,assignedByUserId:ownerId,assignedAt:now}).onConflictDoNothing().returning({id:competitionAdminAssignments.userId});
      if(inserted.length)await tx.insert(auditLogs).values({actorUserId:ownerId,action:"COMPETITION_ADMIN_ASSIGNED",targetType:"COMPETITION",targetId:competitionId,metadata:{userId:target.id}});
    });
    return this.listCompetitionAdmins(ownerId,competitionId,now);
  }
  async revokeCompetitionAdmin(ownerId:string,competitionId:string,targetId:string,now:Date){
    if(this.assignment)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Delegation is owner-only.");
    await this.db.transaction(async tx=>{
      const [competition]=await tx.select().from(competitions).where(eq(competitions.id,competitionId)).limit(1);
      if(!competition)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Competition unavailable.");
      // Revocation remains possible even when a venue subscription has expired.
      const [host]=await tx.select({id:venues.id}).from(venues).where(and(eq(venues.id,competition.venueId),eq(venues.ownerUserId,ownerId))).limit(1);
      if(!host)throw errors.forbidden("COMPETITION_ACCESS_DENIED","Competition unavailable.");
      const deleted=await tx.delete(competitionAdminAssignments).where(and(eq(competitionAdminAssignments.competitionId,competitionId),eq(competitionAdminAssignments.userId,targetId))).returning({id:competitionAdminAssignments.userId});
      if(deleted.length)await tx.insert(auditLogs).values({actorUserId:ownerId,action:"COMPETITION_ADMIN_REVOKED",targetType:"COMPETITION",targetId:competitionId,metadata:{userId:targetId}});
    });
  }

  async listOwnerCompetitions(ownerUserId: string) {
    return this.listItems(eq(venues.ownerUserId, ownerUserId));
  }

  async listPublicCompetitions() {
    return this.listItems(eq(competitions.published, true));
  }

  /** Server-side filtering before pagination. Facets describe all published,
   * physically hosted matches in the active scope, not only page 1. */
  async listPublicVenueMatches(venueId:string,query:import("@leaguekick/contracts").VenueMatchQuery,now:Date){
    return this.db.transaction(async tx=>{
    const statuses=query.scope==="results"
      ?inArray(competitionMatches.status,["COMPLETED","CORRECTED"])
      :or(eq(competitionMatches.status,"IN_PROGRESS"),
        and(eq(competitionMatches.status,"SCHEDULED"),gte(competitionMatches.startsAt,now)))!;
    const base=and(eq(competitionMatches.venueId,venueId),
      eq(competitions.published,true),ne(competitions.status,"DRAFT"),
      ne(competitions.status,"CANCELLED"),statuses)!;
    const local=sql`(${competitionMatches.startsAt} AT TIME ZONE ${venues.timezone})`;
    const extra:SQL[]=[];
    if(query.competitionId)extra.push(eq(competitionMatches.competitionId,query.competitionId));
    if(query.teamId)extra.push(or(eq(competitionMatches.homeTeamId,query.teamId),
      eq(competitionMatches.awayTeamId,query.teamId))!);
    if(query.year!==undefined)extra.push(sql`extract(year from ${local}) = ${query.year}`);
    if(query.month!==undefined)extra.push(sql`extract(month from ${local}) = ${query.month}`);
    if(query.week!==undefined)extra.push(sql`extract(week from ${local}) = ${query.week}`);
    const filtered=and(base,...extra)!;
    const source=()=>tx.select({match:competitionMatches,competitionName:competitions.name,
      homeName:sql<string|null>`(select name from teams where id=${competitionMatches.homeTeamId})`,
      awayName:sql<string|null>`(select name from teams where id=${competitionMatches.awayTeamId})`,
      homeLogo:sql<string|null>`(select logo_url from teams where id=${competitionMatches.homeTeamId})`,
      awayLogo:sql<string|null>`(select logo_url from teams where id=${competitionMatches.awayTeamId})`})
      .from(competitionMatches)
      .innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
      .innerJoin(venues,eq(competitionMatches.venueId,venues.id));
    const countSource=()=>tx.select({total:sql<number>`count(*)::int`})
      .from(competitionMatches)
      .innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
      .innerJoin(venues,eq(competitionMatches.venueId,venues.id));
    const [rows,counts,facetRows]=await Promise.all([
      source().where(filtered)
        .orderBy(query.scope==="upcoming"?asc(competitionMatches.startsAt):desc(competitionMatches.startsAt),
          asc(competitionMatches.id))
        .limit(query.limit).offset((query.page-1)*query.limit),
      countSource().where(filtered),
      tx.selectDistinct({
        competitionId:competitionMatches.competitionId,competitionName:competitions.name,
        homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        homeName:sql<string|null>`(select name from teams where id=${competitionMatches.homeTeamId})`,
        awayName:sql<string|null>`(select name from teams where id=${competitionMatches.awayTeamId})`,
        year:sql<number>`extract(year from ${local})::int`,
        month:sql<number>`extract(month from ${local})::int`,
        week:sql<number>`extract(week from ${local})::int`,
      }).from(competitionMatches)
        .innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
        .innerJoin(venues,eq(competitionMatches.venueId,venues.id))
        .where(base),
    ]);
    const competitionsMap=new Map<string,string>();
    const teamsMap=new Map<string,string>();
    const years=new Set<number>(),months=new Set<number>(),weeks=new Set<number>();
    for(const row of facetRows){
      competitionsMap.set(row.competitionId,row.competitionName);
      if(row.homeTeamId&&row.homeName)teamsMap.set(row.homeTeamId,row.homeName);
      if(row.awayTeamId&&row.awayName)teamsMap.set(row.awayTeamId,row.awayName);
      if(row.year!==null&&Number.isFinite(row.year))years.add(row.year);
      if(row.month!==null&&Number.isFinite(row.month))months.add(row.month);
      if(row.week!==null&&Number.isFinite(row.week))weeks.add(row.week);
    }
    const byName=(a:{id:string;name:string},b:{id:string;name:string})=>
      a.name.localeCompare(b.name)||a.id.localeCompare(b.id);
    const facets={
      competitions:[...competitionsMap].map(([id,name])=>({id,name})).sort(byName),
      teams:[...teamsMap].map(([id,name])=>({id,name})).sort(byName),
      years:[...years].sort((a,b)=>b-a),
      months:[...months].sort((a,b)=>a-b),
      weeks:[...weeks].sort((a,b)=>a-b),
    };
    const total=Number(counts[0]?.total??0);
    return {venueId,matches:rows.map(({match,competitionName,homeName,awayName,homeLogo,awayLogo})=>({
      id:match.id,competitionId:match.competitionId,competitionName,
      startsAt:match.startsAt?.toISOString()??null,endsAt:match.endsAt?.toISOString()??null,
      stage:match.stage,roundNumber:match.roundNumber,
      homeTeamId:match.homeTeamId,awayTeamId:match.awayTeamId,
      homeTeamName:homeName??null,awayTeamName:awayName??null,
      homeLogoUrl:homeLogo??null,awayLogoUrl:awayLogo??null,
      homeScore:["COMPLETED","CORRECTED","IN_PROGRESS"].includes(match.status)?match.homeScore:null,
      awayScore:["COMPLETED","CORRECTED","IN_PROGRESS"].includes(match.status)?match.awayScore:null,
      status:match.status,
    })),total,page:query.page,limit:query.limit,hasMore:query.page*query.limit<total,facets};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async listMyPublicCompetitions(userId:string):Promise<CompetitionListItemDto[]>{
    // Team managers are not required to hold a separate ACTIVE team_memberships
    // row. Include their teams, or active members, without duplicating competitions.
    return this.db.transaction(async tx=>{
    const links=await tx.selectDistinct({competitionId:competitionTeams.competitionId})
      .from(competitionTeams)
      .innerJoin(teams,eq(teams.id,competitionTeams.teamId))
      .leftJoin(teamMemberships,and(eq(teamMemberships.teamId,teams.id),
        eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE")))
      .innerJoin(competitions,eq(competitions.id,competitionTeams.competitionId))
      .where(and(eq(competitions.published,true),eq(teams.status,"ACTIVE"),
        or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)),
        exists(tx.select({id:users.id}).from(users).where(and(eq(users.id,userId),eq(users.status,"ACTIVE")))),
        or(eq(teams.managerUserId,userId),isNotNull(teamMemberships.userId))));
    if(!links.length)return [];
    return this.listItems(and(eq(competitions.published,true),
      inArray(competitions.id,links.map(link=>link.competitionId)))!,tx);
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }


  async discoverPublicCompetitions(filters:CompetitionDiscoveryQuery,userId?:string):Promise<CompetitionDiscoveryResponse>{
    return this.db.transaction(async tx=>{
    // Restrict every discovery query BEFORE pagination, including count and facets.
    const constraints:SQL[]=[
      eq(competitions.published,true),
      ne(competitions.status,"DRAFT"),
      ne(competitions.status,"CANCELLED"),
    ];
    if(filters.province)constraints.push(eq(venues.province,filters.province));
    if(filters.city)constraints.push(eq(venues.city,filters.city));
    if(filters.venueId)constraints.push(eq(competitions.venueId,filters.venueId));
    if(filters.status)constraints.push(eq(competitions.status,filters.status));
    if(filters.format)constraints.push(eq(competitions.format,filters.format));
    if(filters.fee==="free")constraints.push(eq(competitions.registrationFeeAfn,0));
    if(filters.fee==="paid")constraints.push(gt(competitions.registrationFeeAfn,0));
    if(filters.minFee!==undefined)constraints.push(gte(competitions.registrationFeeAfn,filters.minFee));
    if(filters.maxFee!==undefined)constraints.push(lte(competitions.registrationFeeAfn,filters.maxFee));
    if(filters.from)constraints.push(gte(competitions.startsAt,new Date(filters.from+"T00:00:00+04:30")));
    if(filters.to){
      const end=new Date(Date.parse(filters.to+"T00:00:00+04:30")+86_400_000);
      constraints.push(lt(competitions.startsAt,end));
    }
    if(filters.q){
      const literal="%"+filters.q.replace(/[\\%_]/g,"\\$&")+"%";
      constraints.push(or(ilike(competitions.name,literal),ilike(venues.name,literal),
        ilike(venues.province,literal),ilike(venues.city,literal))!);
    }
    if(filters.phase==="active")constraints.push(inArray(competitions.status,
      ["REGISTRATION_OPEN","IN_PROGRESS"]));
    if(filters.phase==="upcoming")constraints.push(inArray(competitions.status,
      ["REGISTRATION_CLOSED","SCHEDULED"]));
    if(filters.phase==="history")constraints.push(inArray(competitions.status,
      ["COMPLETED","ARCHIVED"]));
    if(filters.scope==="registration")constraints.push(eq(competitions.status,"REGISTRATION_OPEN"));
    if(filters.scope==="ongoing"||filters.scope==="ongoingFollowedVenues")
      constraints.push(eq(competitions.status,"IN_PROGRESS"));
    if(filters.scope==="following"&&userId)constraints.push(exists(tx
      .select({id:socialFollows.entityId}).from(socialFollows)
      .where(and(eq(socialFollows.userId,userId),eq(socialFollows.entityType,"COMPETITION"),
        eq(socialFollows.entityId,competitions.id)))));
    if(filters.scope==="mine"&&userId)constraints.push(exists(tx
      .select({id:competitionTeams.competitionId}).from(competitionTeams)
      .innerJoin(teams,eq(teams.id,competitionTeams.teamId))
      .leftJoin(teamMemberships,and(eq(teamMemberships.teamId,teams.id),
        eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE")))
      .where(and(eq(competitionTeams.competitionId,competitions.id),eq(teams.status,"ACTIVE"),
        or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)),
        or(eq(teams.managerUserId,userId),isNotNull(teamMemberships.userId))))));
    if(filters.scope==="ongoingFollowedVenues"&&userId)constraints.push(exists(tx
      .select({id:socialFollows.entityId}).from(socialFollows)
      .where(and(eq(socialFollows.userId,userId),eq(socialFollows.entityType,"VENUE"),
        eq(socialFollows.entityId,competitions.venueId)))));
    if(userId&&["mine","following","ongoingFollowedVenues"].includes(filters.scope))constraints.push(exists(tx.select({id:users.id}).from(users).where(and(eq(users.id,userId),eq(users.status,"ACTIVE")))));
    const where=and(...constraints)!;
    const acceptedCounts=tx.select({
      competitionId:competitionTeams.competitionId,
      total:sql<number>`count(*)::int`.as("accepted_total"),
    }).from(competitionTeams).where(eq(competitionTeams.status,"ACCEPTED"))
      .groupBy(competitionTeams.competitionId).as("competition_discovery_accepted");
    const followCounts=tx.select({
      competitionId:socialFollows.entityId,
      total:sql<number>`count(*)::int`.as("follower_total"),
    }).from(socialFollows).where(eq(socialFollows.entityType,"COMPETITION"))
      .groupBy(socialFollows.entityId).as("competition_discovery_follows");
    const follows=sql<number>`coalesce(${followCounts.total},0)`;
    const starts=sql`coalesce(${competitions.startsAt}, 'infinity'::timestamptz)`;
    const closing=sql`coalesce(${competitions.registrationClosesAt},'infinity'::timestamptz)`;
    const sort=filters.scope==="popular"?"popular":filters.sort;
    const order=sort==="popular"?[desc(follows),asc(competitions.name),asc(competitions.id)]:
      sort==="starting"?[asc(starts),asc(competitions.id)]:
      sort==="newest"?[desc(competitions.createdAt),asc(competitions.id)]:
      sort==="closing"?[asc(closing),asc(competitions.id)]:
      sort==="feeLow"?[asc(competitions.registrationFeeAfn),asc(starts),asc(competitions.id)]:
      [asc(sql`case when ${competitions.status}='IN_PROGRESS' then 0
        when ${competitions.status}='REGISTRATION_OPEN' then 1
        when ${competitions.status}='SCHEDULED' then 2 else 3 end`),
        asc(starts),desc(follows),asc(competitions.id)];
    const base=()=>tx.select({
      competition:competitions,venueName:venues.name,province:venues.province,city:venues.city,
      accepted:sql<number>`coalesce(${acceptedCounts.total},0)`,
      followerCount:follows,
    }).from(competitions).innerJoin(venues,eq(competitions.venueId,venues.id))
      .leftJoin(acceptedCounts,eq(acceptedCounts.competitionId,competitions.id))
      .leftJoin(followCounts,eq(followCounts.competitionId,competitions.id));
    const facetBase=and(eq(competitions.published,true),ne(competitions.status,"DRAFT"),
      ne(competitions.status,"CANCELLED"))!;
    const [rows,totalRows,provinces,cities]=await Promise.all([
      base().where(where).orderBy(...order)
        .limit(filters.limit).offset((filters.page-1)*filters.limit),
      tx.select({total:sql<number>`count(*)::int`}).from(competitions)
        .innerJoin(venues,eq(competitions.venueId,venues.id)).where(where),
      tx.selectDistinct({value:venues.province}).from(competitions)
        .innerJoin(venues,eq(competitions.venueId,venues.id))
        .where(facetBase).orderBy(asc(venues.province)).limit(200),
      tx.selectDistinct({value:venues.city}).from(competitions)
        .innerJoin(venues,eq(competitions.venueId,venues.id))
        .where(and(facetBase,filters.province?eq(venues.province,filters.province):undefined))
        .orderBy(asc(venues.city)).limit(500),
    ]);
    const images=new Map<string,string>();
    if(rows.length){
      const media=await tx.selectDistinctOn([socialPosts.entityId],
        {id:socialPosts.entityId,imageUrl:socialPosts.imageUrl}).from(socialPosts)
        .where(and(eq(socialPosts.entityType,"COMPETITION"),
          eq(socialPosts.status,"PUBLISHED"),eq(socialPosts.visibility,"PUBLIC"),
          isNotNull(socialPosts.imageUrl),
          inArray(socialPosts.entityId,rows.map(row=>row.competition.id))))
        .orderBy(socialPosts.entityId,desc(socialPosts.publishedAt),desc(socialPosts.id));
      for(const post of media)if(post.imageUrl)images.set(post.id,post.imageUrl);
    }
    const total=Number(totalRows[0]?.total??0);
    return {
      competitions:rows.map(row=>({
        id:row.competition.id,venueId:row.competition.venueId,venueName:row.venueName,
        name:row.competition.name,description:row.competition.description,
        logoUrl:row.competition.logoUrl,
        format:row.competition.format,status:row.competition.status,
        published:row.competition.published,maxTeams:row.competition.maxTeams,
        registrationFeeAfn:row.competition.registrationFeeAfn,
        winPoints:row.competition.winPoints,drawPoints:row.competition.drawPoints,
        lossPoints:row.competition.lossPoints,
        tieBreakOrder:row.competition.tieBreakOrder as CompetitionDiscoveryResponse["competitions"][number]["tieBreakOrder"],
        groupCount:row.competition.groupCount,qualifiersPerGroup:row.competition.qualifiersPerGroup,
        registrationClosesAt:row.competition.registrationClosesAt?.toISOString()??null,
        matchDurationMinutes:row.competition.matchDurationMinutes,
        startsAt:row.competition.startsAt?.toISOString()??null,
        endsAt:row.competition.endsAt?.toISOString()??null,
        acceptedTeams:Number(row.accepted),coverImageUrl:row.competition.coverImageUrl??images.get(row.competition.id)??null,
        province:row.province,city:row.city,followerCount:Number(row.followerCount),
      })),
      total,page:filters.page,limit:filters.limit,hasMore:filters.page*filters.limit<total,
      facets:{provinces:provinces.map(item=>item.value),cities:cities.map(item=>item.value)},
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async listMyCompetitionParticipations(userId:string,competitionId?:string):Promise<CompetitionParticipationDto[]>{
    // Query ONLY team memberships of the authenticated caller and teams they manage.
    // Joining the matching active membership rather than filtering in JS avoids data leaks.
    const rows=await this.db.select({
      competitionId:competitionTeams.competitionId,teamId:competitionTeams.teamId,
      teamName:teams.name,status:competitionTeams.status,feeStatus:competitionTeams.feeStatus,
      managerUserId:teams.managerUserId,memberId:teamMemberships.userId,
      competitionStatus:competitions.status,
    }).from(competitionTeams)
      .innerJoin(teams,eq(teams.id,competitionTeams.teamId))
      .innerJoin(competitions,eq(competitions.id,competitionTeams.competitionId))
      .leftJoin(teamMemberships,and(eq(teamMemberships.teamId,teams.id),
        eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE")))
      .where(and(eq(competitions.published,true),ne(competitions.status,"DRAFT"),eq(teams.status,"ACTIVE"),
        or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)),
        exists(this.db.select({id:users.id}).from(users).where(and(eq(users.id,userId),eq(users.status,"ACTIVE")))),
        or(eq(teams.managerUserId,userId),isNotNull(teamMemberships.userId)),
        competitionId?eq(competitions.id,competitionId):undefined))
      .orderBy(desc(competitionTeams.updatedAt));
    return rows.map(row=>{
      const isManager=row.managerUserId===userId;
      const mutable=["REGISTRATION_OPEN","REGISTRATION_CLOSED"].includes(row.competitionStatus);
      return {
        competitionId:row.competitionId,teamId:row.teamId,teamName:row.teamName,
        status:row.status,feeStatus:row.feeStatus,isManager,
        canRespond:isManager&&mutable&&row.status==="INVITED",
        canWithdraw:isManager&&mutable&&["INVITED","APPLIED","ACCEPTED"].includes(row.status),
      };
    });
  }

  async acceptRegistrationWithCapacity(input:Parameters<CompetitionRepository["acceptRegistrationWithCapacity"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const competition=await this.lockedCompetition(tx,input.competitionId);
      if(!competition.published||!["REGISTRATION_OPEN","REGISTRATION_CLOSED"].includes(competition.status)||competition.materialPlayStartedAt)
        throw errors.conflict("REGISTRATION_CLOSED","Registration can no longer be accepted.");
      if(input.kind==="APPROVAL")await this.assertOrganizer(tx,competition.venueId,input.actorUserId,input.now,competition.id);
      await this.assertActiveTeam(tx,input.teamId,input.kind==="INVITATION"?input.actorUserId:undefined);
      const [registration]=await tx.select({status:competitionTeams.status}).from(competitionTeams)
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId))).limit(1);
      if(!registration||(input.kind==="INVITATION"?registration.status!=="INVITED":!["APPLIED","PENDING"].includes(registration.status)))
        throw errors.conflict("REGISTRATION_NOT_PENDING","The registration is no longer awaiting this decision.");
      await this.assertCapacity(tx,competition);
      await tx.update(competitionTeams).set({
        status:"ACCEPTED",...(input.kind==="APPROVAL"?{seed:input.seed}:{}),
        respondedByUserId:input.actorUserId,respondedAt:input.now,updatedAt:input.now,
      }).where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId)));
    });
  }

  async createCompetition(input: Parameters<CompetitionRepository["createCompetition"]>[0]) {
    return this.db.transaction(async tx=>{
    await this.assertOrganizer(tx,input.venueId,input.createdByUserId,input.now);
    const [created] = await tx.insert(competitions).values({
      venueId: input.venueId,
      createdByUserId: input.createdByUserId,
      name: input.name,
      description: input.description,
      format: input.format,
      status: "DRAFT",
      published: false,
      maxTeams: input.maxTeams,
      registrationFeeAfn: input.registrationFeeAfn,
      winPoints: input.winPoints,
      drawPoints: input.drawPoints,
      lossPoints: input.lossPoints,
      tieBreakOrder: input.tieBreakOrder,
      groupCount: input.groupCount,
      qualifiersPerGroup: input.qualifiersPerGroup,
      registrationClosesAt: input.registrationClosesAt,
      matchDurationMinutes: input.matchDurationMinutes,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      createdAt: input.now,
      updatedAt: input.now,
    }).returning({ id: competitions.id });
    if (!created) throw new Error("Competition could not be created.");
    return (await this.getCompetitionDto(created.id,tx))!;
    });
  }

  async updateCompetition(competitionId: string, input: Parameters<CompetitionRepository["updateCompetition"]>[1]) {
    const patch: Partial<typeof competitions.$inferInsert> = { updatedAt: input.updatedAt };
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.format !== undefined) patch.format = input.format;
    if (input.maxTeams !== undefined) patch.maxTeams = input.maxTeams;
    if (input.registrationFeeAfn !== undefined) patch.registrationFeeAfn = input.registrationFeeAfn;
    if (input.winPoints !== undefined) patch.winPoints = input.winPoints;
    if (input.drawPoints !== undefined) patch.drawPoints = input.drawPoints;
    if (input.lossPoints !== undefined) patch.lossPoints = input.lossPoints;
    if (input.tieBreakOrder !== undefined) patch.tieBreakOrder = input.tieBreakOrder;
    if (input.rewards !== undefined) patch.rewards = input.rewards;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl;
    if (input.coverImageUrl !== undefined) patch.coverImageUrl = input.coverImageUrl;
    if (input.groupCount !== undefined) patch.groupCount = input.groupCount;
    if (input.qualifiersPerGroup !== undefined) patch.qualifiersPerGroup = input.qualifiersPerGroup;
    if (input.registrationClosesAt !== undefined) patch.registrationClosesAt = input.registrationClosesAt;
    if (input.matchDurationMinutes !== undefined) patch.matchDurationMinutes = input.matchDurationMinutes;
    if (input.startsAt !== undefined) patch.startsAt = input.startsAt;
    if (input.endsAt !== undefined) patch.endsAt = input.endsAt;
    await this.db.transaction(async tx=>{
      const row=await this.lockedCompetition(tx,competitionId);
      if(input.ownerUserId)await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.updatedAt,row.id);
      const merged={...row,format:input.format??row.format,maxTeams:input.maxTeams??row.maxTeams,
        groupCount:input.groupCount===undefined?row.groupCount:input.groupCount,
        qualifiersPerGroup:input.qualifiersPerGroup===undefined?row.qualifiersPerGroup:input.qualifiersPerGroup,
        registrationClosesAt:input.registrationClosesAt===undefined?row.registrationClosesAt:input.registrationClosesAt,
        startsAt:input.startsAt===undefined?row.startsAt:input.startsAt,
        endsAt:input.endsAt===undefined?row.endsAt:input.endsAt};
      if(merged.format!=="GROUP_KNOCKOUT"){patch.groupCount=null;patch.qualifiersPerGroup=null;}
      this.assertSetup(merged,row.status==="REGISTRATION_OPEN"?row.publishedAt??input.updatedAt:undefined);
      const [accepted]=await tx.select({value:count()}).from(competitionTeams)
        .where(and(eq(competitionTeams.competitionId,competitionId),eq(competitionTeams.status,"ACCEPTED")));
      if(Number(accepted?.value??0)>merged.maxTeams)
        throw errors.conflict("TEAM_LIMIT_BELOW_ACCEPTED","Team limit cannot be lower than accepted registrations.");
      const rulesChanged=(input.format!==undefined&&input.format!==row.format)||
        (input.groupCount!==undefined&&input.groupCount!==row.groupCount)||(input.qualifiersPerGroup!==undefined&&input.qualifiersPerGroup!==row.qualifiersPerGroup)||
        (input.winPoints!==undefined&&input.winPoints!==row.winPoints)||(input.drawPoints!==undefined&&input.drawPoints!==row.drawPoints)||
        (input.lossPoints!==undefined&&input.lossPoints!==row.lossPoints)||(input.tieBreakOrder!==undefined&&JSON.stringify(input.tieBreakOrder)!==JSON.stringify(row.tieBreakOrder));
      if(rulesChanged){
        const [existingFixture]=await tx.select({id:competitionMatches.id}).from(competitionMatches).where(eq(competitionMatches.competitionId,competitionId)).limit(1);
        if(existingFixture)throw errors.conflict("FORMAT_LOCKED","Competition format and scoring rules cannot change after fixtures are generated.");
        const [played]=await tx.select({id:competitionMatches.id}).from(competitionMatches)
          .where(and(eq(competitionMatches.competitionId,competitionId),inArray(competitionMatches.status,["COMPLETED","CORRECTED","IN_PROGRESS"]))).limit(1);
        if(row.materialPlayStartedAt||played)throw errors.conflict("FORMAT_LOCKED","Competition format cannot change after material play begins.");
      }
      if(input.registrationFeeAfn!==undefined&&input.registrationFeeAfn!==row.registrationFeeAfn){
        const [confirmed]=await tx.select({teamId:competitionTeams.teamId}).from(competitionTeams)
          .where(and(eq(competitionTeams.competitionId,competitionId),inArray(competitionTeams.feeStatus,["PAID","WAIVED"]))).limit(1);
        if(confirmed)throw errors.conflict("COMPETITION_FEE_LOCKED","The registration fee cannot change after a payment or waiver is confirmed.");
      }
      if(input.rewards!==undefined&&["ARCHIVED","CANCELLED"].includes(row.status))throw errors.conflict("COMPETITION_REWARDS_LOCKED","Archived or cancelled competition rewards cannot be edited.");
      await tx.update(competitions).set(patch).where(eq(competitions.id,competitionId));
    });
    return this.getCompetitionDto(competitionId);
  }

  async setCompetitionState(competitionId: string, input: Parameters<CompetitionRepository["setCompetitionState"]>[1]) {
    const patch: Partial<typeof competitions.$inferInsert> = { updatedAt: input.updatedAt };
    if (input.status !== undefined) patch.status = input.status;
    if (input.published !== undefined) patch.published = input.published;
    if (input.publishedAt !== undefined) patch.publishedAt = input.publishedAt;
    if (input.materialPlayStartedAt !== undefined) patch.materialPlayStartedAt = input.materialPlayStartedAt;
    if (input.completedAt !== undefined) patch.completedAt = input.completedAt;
    if (input.archivedAt !== undefined) patch.archivedAt = input.archivedAt;
    await this.db.transaction(async tx=>{
      const row=await this.lockedCompetition(tx,competitionId);
      if(input.ownerUserId)await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.updatedAt,row.id);
      if(input.expectedStatus!==undefined&&row.status!==input.expectedStatus)
        throw errors.conflict("INVALID_COMPETITION_STATE","Competition status changed. Refresh and try again.");
      if(input.published===true&&(input.status??row.status)==="REGISTRATION_OPEN")this.assertSetup(row,input.updatedAt);
      if(input.status==="CANCELLED"){
        await tx.update(competitionMatches).set({status:"CANCELLED",updatedAt:input.updatedAt})
          .where(and(eq(competitionMatches.competitionId,competitionId),inArray(competitionMatches.status,["UNSCHEDULED","SCHEDULED","POSTPONED","IN_PROGRESS"])));
      }
      await tx.update(competitions).set(patch).where(eq(competitions.id,competitionId));
    });
    return this.getCompetitionDto(competitionId);
  }

  async getTeam(teamId: string) {
    const [row] = await this.db.select({
      id: teams.id,
      name: teams.name,
      managerUserId: teams.managerUserId,
      offlineVenueId: teams.offlineVenueId,
      claimedAt: teams.claimedAt,
      status: teams.status,
    }).from(teams).where(eq(teams.id, teamId)).limit(1);
    return row ?? null;
  }

  async getRegistration(competitionId: string, teamId: string) {
    const rows = await this.listCompetitionTeams(competitionId);
    return rows.find((item) => item.teamId === teamId) ?? null;
  }

  async applyTeam(input:Parameters<CompetitionRepository["applyTeam"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);
      if(!row.published||row.status!=="REGISTRATION_OPEN"||row.materialPlayStartedAt)throw errors.conflict("REGISTRATION_CLOSED","Competition registration is not open.");
      if(row.registrationClosesAt&&row.registrationClosesAt<=input.now)throw errors.conflict("REGISTRATION_DEADLINE_PASSED","The registration deadline has passed.");
      await this.assertActiveTeam(tx,input.teamId,input.managerUserId);await this.assertCapacity(tx,row);
      const where=and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId));
      const [existing]=await tx.select({status:competitionTeams.status}).from(competitionTeams).where(where).limit(1);
      if(existing&&["APPLIED","PENDING","ACCEPTED","INVITED"].includes(existing.status))throw errors.conflict("REGISTRATION_EXISTS","An active registration already exists.");
      const patch={status:"APPLIED" as const,appliedByUserId:input.managerUserId,seed:null,groupId:null,qualifiedAt:null,respondedByUserId:null,respondedAt:null,updatedAt:input.now};
      if(existing)await tx.update(competitionTeams).set(patch).where(where);
      else await tx.insert(competitionTeams).values({...patch,competitionId:input.competitionId,teamId:input.teamId,createdAt:input.now});
    });
  }

  async inviteTeam(input:Parameters<CompetitionRepository["inviteTeam"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);this.assertRegistrationMutable(row);
      await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.now,row.id);await this.assertActiveTeam(tx,input.teamId);
      const where=and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId));
      const [existing]=await tx.select({status:competitionTeams.status}).from(competitionTeams).where(where).limit(1);
      if(existing&&["APPLIED","PENDING","ACCEPTED","INVITED"].includes(existing.status))throw errors.conflict("REGISTRATION_EXISTS","An active registration already exists.");
      const patch={status:"INVITED" as const,seed:input.seed,groupId:null,qualifiedAt:null,appliedByUserId:null,respondedByUserId:null,respondedAt:null,updatedAt:input.now};
      if(existing)await tx.update(competitionTeams).set(patch).where(where);
      else await tx.insert(competitionTeams).values({...patch,competitionId:input.competitionId,teamId:input.teamId,createdAt:input.now});
    });
  }

  async decideRegistration(input:Parameters<CompetitionRepository["decideRegistration"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);this.assertRegistrationMutable(row);
      await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.now,row.id);
      // Acceptance uses acceptRegistrationWithCapacity. Here ACCEPTED means seeding an existing accepted team.
      const [updated]=await tx.update(competitionTeams).set({status:input.status,seed:input.seed,respondedByUserId:input.ownerUserId,respondedAt:input.now,updatedAt:input.now})
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId),
          inArray(competitionTeams.status,input.status==="ACCEPTED"?["ACCEPTED"]:["APPLIED","PENDING"]))).returning({id:competitionTeams.teamId});
      if(!updated)throw errors.conflict("REGISTRATION_NOT_PENDING","The registration changed. Refresh and try again.");
    });
  }

  async respondToInvitation(input:Parameters<CompetitionRepository["respondToInvitation"]>[0]){
    if(input.status==="ACCEPTED")return this.acceptRegistrationWithCapacity({competitionId:input.competitionId,teamId:input.teamId,actorUserId:input.managerUserId,kind:"INVITATION",seed:null,now:input.now});
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);this.assertRegistrationMutable(row);
      await this.assertActiveTeam(tx,input.teamId,input.managerUserId);
      const [updated]=await tx.update(competitionTeams).set({status:input.status,respondedByUserId:input.managerUserId,respondedAt:input.now,updatedAt:input.now})
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId),eq(competitionTeams.status,"INVITED"))).returning({id:competitionTeams.teamId});
      if(!updated)throw errors.conflict("INVITATION_NOT_FOUND","Competition invitation is no longer pending.");
    });
  }

  async withdrawTeam(input:Parameters<CompetitionRepository["withdrawTeam"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);this.assertRegistrationMutable(row);
      await this.assertActiveTeam(tx,input.teamId,input.managerUserId);
      const [updated]=await tx.update(competitionTeams).set({status:"WITHDRAWN",groupId:null,respondedByUserId:input.managerUserId,respondedAt:input.now,updatedAt:input.now})
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId),inArray(competitionTeams.status,["APPLIED","PENDING","ACCEPTED","INVITED"]))).returning({id:competitionTeams.teamId});
      if(!updated)throw errors.conflict("REGISTRATION_NOT_FOUND","Active competition registration not found.");
    });
  }

  async removeTeamByOwner(input:Parameters<CompetitionRepository["removeTeamByOwner"]>[0]){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.teamId}))`);
      const row=await this.lockedCompetition(tx,input.competitionId);this.assertRegistrationMutable(row);
      await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.now,row.id);
      const [played]=await tx.select({id:competitionMatches.id}).from(competitionMatches).where(and(eq(competitionMatches.competitionId,input.competitionId),inArray(competitionMatches.status,["COMPLETED","CORRECTED","IN_PROGRESS"]))).limit(1);
      if(played)throw errors.conflict("COMPETITION_TEAM_HISTORY_REQUIRED","Teams cannot be removed after competition play begins.");
      const [updated]=await tx.update(competitionTeams).set({status:"WITHDRAWN",groupId:null,respondedByUserId:input.ownerUserId,respondedAt:input.now,updatedAt:input.now})
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.teamId,input.teamId),inArray(competitionTeams.status,["APPLIED","PENDING","ACCEPTED","INVITED"]))).returning({id:competitionTeams.teamId});
      if(!updated)throw errors.conflict("REGISTRATION_NOT_FOUND","Active competition registration not found.");
    });
  }

  async countAcceptedTeams(competitionId: string) {
    const [row] = await this.db.select({ value: count() }).from(competitionTeams).where(and(
      eq(competitionTeams.competitionId, competitionId),
      eq(competitionTeams.status, "ACCEPTED"),
    ));
    return Number(row?.value ?? 0);
  }

  async hasCompletedMatch(competitionId: string) {
    const [row] = await this.db.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
      eq(competitionMatches.competitionId, competitionId),
      inArray(competitionMatches.status, ["COMPLETED", "CORRECTED"]),
    )).limit(1);
    return Boolean(row);
  }

  async deleteCompetition(competitionId: string,ownerUserId?:string,now=new Date()) {
    const removed = await this.db.transaction(async (tx) => {
      const row=await this.lockedCompetition(tx,competitionId);
      if(ownerUserId)await this.assertOrganizer(tx,row.venueId,ownerUserId,now,row.id);
      if(!["DRAFT","CANCELLED"].includes(row.status))throw errors.conflict("COMPETITION_DELETE_BLOCKED","Only draft or cancelled competitions can be deleted.");
      const [played]=await tx.select({id:competitionMatches.id}).from(competitionMatches).where(and(eq(competitionMatches.competitionId,competitionId),inArray(competitionMatches.status,["COMPLETED","CORRECTED","IN_PROGRESS"]))).limit(1);
      const [officiated]=await tx.select({id:refereeMatchReports.matchId}).from(refereeMatchReports)
        .innerJoin(competitionMatches,eq(competitionMatches.id,refereeMatchReports.matchId))
        .where(and(eq(competitionMatches.competitionId,competitionId),or(isNotNull(refereeMatchReports.startedAt),ne(refereeMatchReports.status,"DRAFT")))).limit(1);
      if(row.materialPlayStartedAt||played||officiated)throw errors.conflict("COMPETITION_HISTORY_REQUIRED","Competition play history must be retained.");
      const [fee]=await tx.select({teamId:competitionTeams.teamId}).from(competitionTeams).where(and(eq(competitionTeams.competitionId,competitionId),inArray(competitionTeams.feeStatus,["PAID","WAIVED"]))).limit(1);
      if(fee)throw errors.conflict("COMPETITION_FEE_HISTORY_REQUIRED","Confirmed fee records must be retained.");
      await tx.delete(socialPosts).where(and(
        eq(socialPosts.entityType, "COMPETITION"),
        eq(socialPosts.entityId, competitionId),
      ));
      return tx.delete(competitions)
        .where(eq(competitions.id, competitionId))
        .returning({ id: competitions.id });
    });
    return removed.length > 0;
  }

  async updateTeamFee(input: Parameters<CompetitionRepository["updateTeamFee"]>[0]) {
    return this.db.transaction(async tx=>{
    const row=await this.lockedCompetition(tx,input.competitionId);
    await this.assertOrganizer(tx,row.venueId,input.ownerUserId,input.now,row.id);
    const confirmed = input.status === "PAID" || input.status === "WAIVED";
    const [updated]=await tx.update(competitionTeams).set({
      feeStatus: input.status,
      feePaymentReference: input.paymentReference,
      feeConfirmedAt: confirmed ? input.now : null,
      feeConfirmedByUserId: confirmed ? input.ownerUserId : null,
      updatedAt: input.now,
    }).where(and(
      eq(competitionTeams.competitionId, input.competitionId),
      eq(competitionTeams.teamId, input.teamId),
    )).returning({id:competitionTeams.teamId});
    if(!updated)return null;
    return (await this.listCompetitionTeams(input.competitionId,tx)).find(team=>team.teamId===input.teamId)??null;
    });
  }

  /** Filter audience and attachment presence BEFORE limit/offset to avoid leaking private rows. */
  async listPublicCompetitionMediaPage(competitionId:string,options:{
    page:number;limit:number;kind:"all"|"photos";sort:"newest"|"oldest";
  },db:Pick<Database,"select">=this.db):Promise<{posts:CompetitionMediaPostDto[];page:number;limit:number;hasMore:boolean}>{
    const {page,limit,kind,sort}=options;
    const rows=await db.select({
      id:socialPosts.id,body:socialPosts.body,imageUrl:socialPosts.imageUrl,
      status:socialPosts.status,publishedAt:socialPosts.publishedAt,
      unpublishedAt:socialPosts.unpublishedAt,
    }).from(socialPosts).where(and(
      eq(socialPosts.entityType,"COMPETITION"),
      eq(socialPosts.entityId,competitionId),
      eq(socialPosts.status,"PUBLISHED"),
      eq(socialPosts.visibility,"PUBLIC"),
      kind==="photos"?isNotNull(socialPosts.imageUrl):undefined,
      kind==="photos"?ne(socialPosts.imageUrl,""):undefined,
    )).orderBy(
      sort==="oldest"?asc(socialPosts.publishedAt):desc(socialPosts.publishedAt),
      sort==="oldest"?asc(socialPosts.id):desc(socialPosts.id),
    ).limit(limit+1).offset((page-1)*limit);
    return {posts:rows.slice(0,limit).map(row=>({
      id:row.id,competitionId,body:row.body,imageUrl:row.imageUrl,status:row.status,
      publishedAt:row.publishedAt.toISOString(),
      unpublishedAt:row.unpublishedAt?.toISOString()??null,
    })),page,limit,hasMore:rows.length>limit};
  }

  async listCompetitionMedia(competitionId: string, includeUnpublished: boolean,db:Pick<Database,"select">=this.db): Promise<CompetitionMediaPostDto[]> {
    const rows = await db.select().from(socialPosts)
      .where(and(
        eq(socialPosts.entityType, "COMPETITION"),
        eq(socialPosts.entityId, competitionId),
        // Public media must be public both in status and audience visibility.
        includeUnpublished?undefined:eq(socialPosts.status,"PUBLISHED"),
        includeUnpublished?undefined:eq(socialPosts.visibility,"PUBLIC"),
      ))
      .orderBy(desc(socialPosts.publishedAt),desc(socialPosts.id));
    return rows
      .map((row) => ({
        id: row.id,
        competitionId,
        body: row.body,
        imageUrl: row.imageUrl,
        status: row.status,
        publishedAt: row.publishedAt.toISOString(),
        unpublishedAt: row.unpublishedAt?.toISOString() ?? null,
      }));
  }

  async createCompetitionMediaPost(input: Parameters<CompetitionRepository["createCompetitionMediaPost"]>[0]) {
    const [created] = await this.db.insert(socialPosts).values({
      entityType: "COMPETITION",
      entityId: input.competitionId,
      createdByUserId: input.ownerUserId,
      body: input.body,
      imageUrl: input.imageUrl,
      status: "PUBLISHED",
      publishedAt: input.now,
      createdAt: input.now,
      updatedAt: input.now,
    }).returning();
    if (!created) throw new Error("Competition media post could not be created.");
    return {
      id: created.id,
      competitionId: input.competitionId,
      body: created.body,
      imageUrl: created.imageUrl,
      status: created.status,
      publishedAt: created.publishedAt.toISOString(),
      unpublishedAt: created.unpublishedAt?.toISOString() ?? null,
    };
  }

  async setCompetitionMediaStatus(input: Parameters<CompetitionRepository["setCompetitionMediaStatus"]>[0]) {
    const [updated] = await this.db.update(socialPosts).set({
      status: input.published ? "PUBLISHED" : "UNPUBLISHED",
      ...(input.published ? { publishedAt: input.now, unpublishedAt: null } : { unpublishedAt: input.now }),
      updatedAt: input.now,
    }).where(and(
      eq(socialPosts.id, input.postId),
      eq(socialPosts.entityType, "COMPETITION"),
      eq(socialPosts.entityId, input.competitionId),
    )).returning();
    if (!updated) return null;
    return {
      id: updated.id,
      competitionId: input.competitionId,
      body: updated.body,
      imageUrl: updated.imageUrl,
      status: updated.status,
      publishedAt: updated.publishedAt.toISOString(),
      unpublishedAt: updated.unpublishedAt?.toISOString() ?? null,
    };
  }

  async listCompetitionFollowerUserIds(competitionId: string) {
    const rows = await this.db.select({ userId: socialFollows.userId }).from(socialFollows)
      .where(and(
        eq(socialFollows.entityType, "COMPETITION"),
        eq(socialFollows.entityId, competitionId),
      ));
    return rows.map((row) => row.userId);
  }


  async replaceGroupStage(
    competitionId: string,
    groups: Array<{
      name: string;
      sortOrder: number;
      teamIds: string[];
      fixtures: Array<{ roundNumber: number; slotNumber: number; homeTeamId: string; awayTeamId: string }>;
    }>,
    now: Date,
  ) {
    await this.db.transaction(async (tx) => {
      const [played] = await tx.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
        eq(competitionMatches.competitionId, competitionId),
        inArray(competitionMatches.status, ["IN_PROGRESS", "COMPLETED", "CORRECTED"]),
      )).limit(1);
      if (played) throw errors.conflict("FIXTURES_LOCKED", "Group fixtures cannot be regenerated after play begins.");

      await tx.delete(competitionMatches).where(eq(competitionMatches.competitionId, competitionId));
      await tx.update(competitionTeams).set({ groupId: null, qualifiedAt: null, updatedAt: now })
        .where(eq(competitionTeams.competitionId, competitionId));
      await tx.delete(competitionGroups).where(eq(competitionGroups.competitionId, competitionId));

      for (const group of groups) {
        const [created] = await tx.insert(competitionGroups).values({
          competitionId,
          name: group.name,
          sortOrder: group.sortOrder,
          createdAt: now,
        }).returning({ id: competitionGroups.id });
        if (!created) throw new Error("Competition group could not be created.");

        for (const teamId of group.teamIds) {
          await tx.update(competitionTeams).set({ groupId: created.id, updatedAt: now }).where(and(
            eq(competitionTeams.competitionId, competitionId),
            eq(competitionTeams.teamId, teamId),
            eq(competitionTeams.status, "ACCEPTED"),
          ));
        }

        if (group.fixtures.length > 0) {
          await tx.insert(competitionMatches).values(group.fixtures.map((fixture) => ({
            competitionId,
            groupId: created.id,
            stage: "GROUP" as const,
            roundNumber: fixture.roundNumber,
            slotNumber: fixture.slotNumber,
            homeTeamId: fixture.homeTeamId,
            awayTeamId: fixture.awayTeamId,
            status: "UNSCHEDULED" as const,
            createdAt: now,
            updatedAt: now,
          })));
        }
      }
    });
  }

  async replaceKnockoutStage(
    competitionId: string,
    matches: Array<{
      key: string;
      roundNumber: number;
      slotNumber: number;
      homeTeamId: string | null;
      awayTeamId: string | null;
      nextKey: string | null;
      nextSide: "HOME" | "AWAY" | null;
    }>,
    qualifiedTeamIds: string[],
    now: Date,
  ) {
    await this.db.transaction(async (tx) => {
      const [started] = await tx.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
        eq(competitionMatches.competitionId, competitionId),
        eq(competitionMatches.stage, "KNOCKOUT"),
        inArray(competitionMatches.status, ["IN_PROGRESS", "COMPLETED", "CORRECTED"]),
      )).limit(1);
      const [report]=await tx.select({id:refereeMatchReports.matchId}).from(refereeMatchReports)
        .innerJoin(competitionMatches,eq(competitionMatches.id,refereeMatchReports.matchId))
        .where(and(eq(competitionMatches.competitionId,competitionId),eq(competitionMatches.stage,"KNOCKOUT"),or(isNotNull(refereeMatchReports.startedAt),ne(refereeMatchReports.status,"DRAFT")))).limit(1);
      if (started||report) throw errors.conflict("KNOCKOUT_LOCKED", "Knockout bracket cannot be rebuilt after knockout play begins.");

      await tx.delete(competitionMatches).where(and(
        eq(competitionMatches.competitionId, competitionId),
        eq(competitionMatches.stage, "KNOCKOUT"),
      ));
      await tx.update(competitionTeams).set({ qualifiedAt: null, updatedAt: now })
        .where(eq(competitionTeams.competitionId, competitionId));
      for (const teamId of qualifiedTeamIds) {
        await tx.update(competitionTeams).set({ qualifiedAt: now, updatedAt: now }).where(and(
          eq(competitionTeams.competitionId, competitionId),
          eq(competitionTeams.teamId, teamId),
        ));
      }

      const ids = new Map<string,string>();
      for (const match of matches) {
        const [created] = await tx.insert(competitionMatches).values({
          competitionId,
          stage: "KNOCKOUT",
          roundNumber: match.roundNumber,
          slotNumber: match.slotNumber,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
          status: "UNSCHEDULED",
          nextMatchSide: match.nextSide,
          createdAt: now,
          updatedAt: now,
        }).returning({ id: competitionMatches.id });
        if (!created) throw new Error("Knockout match could not be created.");
        ids.set(match.key, created.id);
      }

      for (const match of matches) {
        const id = ids.get(match.key)!;
        await tx.update(competitionMatches).set({
          nextMatchId: match.nextKey ? ids.get(match.nextKey) ?? null : null,
          updatedAt: now,
        }).where(eq(competitionMatches.id, id));
      }
    });
  }

  async groupStageCompleted(competitionId: string) {
    const rows = await this.db.select({ status: competitionMatches.status }).from(competitionMatches).where(and(
      eq(competitionMatches.competitionId, competitionId),
      eq(competitionMatches.stage, "GROUP"),
    ));
    return rows.length > 0 && rows.every((row) => row.status === "COMPLETED" || row.status === "CORRECTED");
  }

  async knockoutStarted(competitionId: string) {
    const [row] = await this.db.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
      eq(competitionMatches.competitionId, competitionId),
      eq(competitionMatches.stage, "KNOCKOUT"),
      inArray(competitionMatches.status, ["IN_PROGRESS", "COMPLETED", "CORRECTED"]),
    )).limit(1);
    if(row)return true;
    const [report]=await this.db.select({id:refereeMatchReports.matchId}).from(refereeMatchReports)
      .innerJoin(competitionMatches,eq(competitionMatches.id,refereeMatchReports.matchId))
      .where(and(eq(competitionMatches.competitionId,competitionId),eq(competitionMatches.stage,"KNOCKOUT"),
        or(isNotNull(refereeMatchReports.startedAt),ne(refereeMatchReports.status,"DRAFT")))).limit(1);
    return Boolean(report);
  }

  async knockoutCompleted(competitionId: string) {
    const rows = await this.db.select({ status: competitionMatches.status }).from(competitionMatches).where(and(
      eq(competitionMatches.competitionId, competitionId),
      eq(competitionMatches.stage, "KNOCKOUT"),
    ));
    return rows.length > 0 && rows.every((row) => row.status === "COMPLETED" || row.status === "CORRECTED");
  }

  async advanceKnockoutWinner(matchId: string, winnerTeamId: string, now: Date) {
    await this.db.transaction(async (tx) => {
      const [match] = await tx.select().from(competitionMatches).where(eq(competitionMatches.id, matchId)).limit(1);
      if (!match || !match.nextMatchId || !match.nextMatchSide) return;
      if(match.winnerTeamId!==winnerTeamId||!["COMPLETED","CORRECTED"].includes(match.status))throw errors.conflict("MATCH_NOT_READY","Only an official winner can advance.");
      const [next]=await tx.select().from(competitionMatches).where(and(eq(competitionMatches.id,match.nextMatchId),eq(competitionMatches.competitionId,match.competitionId))).limit(1);
      if(!next||next.stage!=="KNOCKOUT")throw errors.conflict("KNOCKOUT_LINK_INVALID","The knockout progression link is invalid.");
      const previous=match.nextMatchSide==="HOME"?next.homeTeamId:next.awayTeamId;
      if(previous===winnerTeamId)return;
      const other=match.nextMatchSide==="HOME"?next.awayTeamId:next.homeTeamId;
      if(other===winnerTeamId)throw errors.conflict("KNOCKOUT_LINK_INVALID","A team cannot occupy both sides of a fixture.");
      const [report]=await tx.select({status:refereeMatchReports.status,startedAt:refereeMatchReports.startedAt}).from(refereeMatchReports).where(eq(refereeMatchReports.matchId,next.id)).limit(1);
      if(["IN_PROGRESS","COMPLETED","CORRECTED","CANCELLED"].includes(next.status)||report&&(report.startedAt||report.status!=="DRAFT"))
        throw errors.conflict("DOWNSTREAM_RESULT_LOCKED","A later knockout match has already started or finished.");
      // Keep scheduled time and referee assignment, but clear a pre-kickoff
      // report which refers to the former participants.
      if(report)await tx.delete(refereeMatchReports).where(eq(refereeMatchReports.matchId,next.id));
      const patch = match.nextMatchSide === "HOME"
        ? { homeTeamId: winnerTeamId, updatedAt: now }
        : { awayTeamId: winnerTeamId, updatedAt: now };
      await tx.update(competitionMatches).set(patch).where(eq(competitionMatches.id, match.nextMatchId));
    });
  }

  async replaceKnockoutParticipant(matchId: string, winnerTeamId: string, now: Date) {
    return this.advanceKnockoutWinner(matchId, winnerTeamId, now);
  }

  async replaceLeagueFixtures(
    competitionId: string,
    fixtures: Array<{ roundNumber: number; slotNumber: number; homeTeamId: string; awayTeamId: string }>,
    now: Date,
  ) {
    await this.db.transaction(async (tx) => {
      const [played] = await tx.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
        eq(competitionMatches.competitionId, competitionId),
        inArray(competitionMatches.status, ["COMPLETED", "CORRECTED", "IN_PROGRESS"]),
      )).limit(1);
      if (played) throw errors.conflict("FIXTURES_LOCKED", "Fixtures cannot be regenerated after play begins.");

      await tx.delete(competitionMatches).where(eq(competitionMatches.competitionId, competitionId));
      if (fixtures.length > 0) {
        await tx.insert(competitionMatches).values(fixtures.map((fixture) => ({
          competitionId,
          stage: "LEAGUE" as const,
          roundNumber: fixture.roundNumber,
          slotNumber: fixture.slotNumber,
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
          status: "UNSCHEDULED" as const,
          createdAt: now,
          updatedAt: now,
        })));
      }
    });
  }

  async listPublicMatchPlayerStats(matchId:string,db:Pick<Database,"select">=this.db):Promise<CompetitionPublicMatchPlayer[]>{
    const rows=await db.select({
      playerUserId:playerMatchStats.playerUserId,
      teamId:playerMatchStats.teamId,teamName:teams.name,
      publicDisplayName:playerProfiles.publicDisplayName,
      fallbackName:users.displayName,appeared:playerMatchStats.appeared,
      goals:playerMatchStats.goals,assists:playerMatchStats.assists,
      yellowCards:playerMatchStats.yellowCards,redCards:playerMatchStats.redCards,
      cleanSheet:playerMatchStats.cleanSheet,playerOfMatch:playerMatchStats.playerOfMatch,
    }).from(playerMatchStats)
      .innerJoin(competitionMatches,eq(playerMatchStats.matchId,competitionMatches.id))
      .innerJoin(users,eq(playerMatchStats.playerUserId,users.id))
      .innerJoin(teams,eq(playerMatchStats.teamId,teams.id))
      .innerJoin(playerProfiles,eq(playerMatchStats.playerUserId,playerProfiles.userId))
      .innerJoin(teamMemberships,and(eq(teamMemberships.teamId,playerMatchStats.teamId),
        eq(teamMemberships.userId,playerMatchStats.playerUserId)))
      // A finalized score does not override a private or deactivated player.
      .where(and(eq(playerMatchStats.matchId,matchId),
        inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
        or(eq(playerMatchStats.teamId,competitionMatches.homeTeamId),eq(playerMatchStats.teamId,competitionMatches.awayTeamId)),
        eq(playerProfiles.visibility,"PUBLIC"),eq(teamMemberships.status,"ACTIVE"),
        eq(users.status,"ACTIVE")));
    return rows.map(row=>({
      playerUserId:row.playerUserId,teamId:row.teamId,teamName:row.teamName,
      publicDisplayName:row.publicDisplayName,
      appeared:row.appeared,goals:row.goals,assists:row.assists,
      yellowCards:row.yellowCards,redCards:row.redCards,
      cleanSheet:row.cleanSheet,playerOfMatch:row.playerOfMatch,
    }));
  }

  async getMatch(matchId: string) {
    const [row] = await this.db.select({ competitionId: competitionMatches.competitionId })
      .from(competitionMatches)
      .where(eq(competitionMatches.id, matchId))
      .limit(1);
    if (!row) return null;
    const matches = await this.listMatchDtos(row.competitionId,this.db,matchId);
    return matches[0] ?? null;
  }

  async saveMatchResult(input: Parameters<CompetitionRepository["saveMatchResult"]>[0]) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.competitionId}))`);

      const [match] = await tx.select().from(competitionMatches).where(and(
        eq(competitionMatches.id, input.matchId),
        eq(competitionMatches.competitionId, input.competitionId),
      )).limit(1);
      if (!match || !match.homeTeamId || !match.awayTeamId) {
        throw errors.badRequest("MATCH_NOT_READY", "This match does not have two teams.");
      }

      const [report]=await tx.select({status:refereeMatchReports.status,revision:refereeMatchReports.revision,
        startedAt:refereeMatchReports.startedAt}).from(refereeMatchReports).where(eq(refereeMatchReports.matchId,input.matchId)).limit(1);
      if(input.refereeReviewRevision!==undefined){
        if(!report||report.revision!==input.refereeReviewRevision||!["SUBMITTED","APPROVING"].includes(report.status))
          throw errors.conflict("REPORT_REVIEW_CONFLICT","Refresh the report before reviewing.");
      }else if(report&&report.status!=="APPROVED"&&(report.startedAt||report.status!=="DRAFT")){
        throw errors.conflict("REFEREE_REPORT_LOCKED","Review the referee report before entering an official result.");
      }
      const statIds=new Set<string>();
      for (const stat of input.playerStats) {
        if(statIds.has(stat.playerUserId))throw errors.badRequest("STAT_PLAYER_DUPLICATE","Each player may have only one statistic row.");
        statIds.add(stat.playerUserId);
        if (stat.teamId !== match.homeTeamId && stat.teamId !== match.awayTeamId) {
          throw errors.badRequest("STAT_TEAM_MISMATCH", "Player statistics must belong to a team in this match.");
        }
        const [membership] = await tx.select({ userId: teamMemberships.userId }).from(teamMemberships).where(and(
          eq(teamMemberships.teamId, stat.teamId),
          eq(teamMemberships.userId, stat.playerUserId),
          eq(teamMemberships.status, "ACTIVE"),
        )).limit(1);
        if (!membership) {
          throw errors.badRequest("STAT_PLAYER_NOT_ON_TEAM", "A player statistic references someone outside the active roster.");
        }
      }

      const before = {
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        winnerTeamId: match.winnerTeamId,
      };
      const correction = match.status === "COMPLETED" || match.status === "CORRECTED";

      await tx.delete(playerMatchStats).where(eq(playerMatchStats.matchId, input.matchId));
      if (input.playerStats.length > 0) {
        await tx.insert(playerMatchStats).values(input.playerStats.map((stat) => ({
          matchId: input.matchId,
          playerUserId: stat.playerUserId,
          teamId: stat.teamId,
          appeared: stat.appeared,
          goals: stat.goals,
          assists: stat.assists,
          yellowCards: stat.yellowCards,
          redCards: stat.redCards,
          cleanSheet: stat.cleanSheet,
          playerOfMatch: stat.playerOfMatch,
          updatedAt: input.now,
        })));
      }

      await tx.update(competitionMatches).set({
        status: correction ? "CORRECTED" : "COMPLETED",
        homeScore: input.homeScore,
        awayScore: input.awayScore,
        winnerTeamId: input.winnerTeamId,
        resultEnteredByUserId: input.actorUserId,
        resultEnteredAt: input.now,
        correctionReason: input.correctionReason,
        updatedAt: input.now,
      }).where(eq(competitionMatches.id, input.matchId));

      if (correction) {
        await tx.insert(auditLogs).values({
          actorUserId: input.actorUserId,
          action: "COMPETITION_RESULT_CORRECTED",
          targetType: "competition_match",
          targetId: input.matchId,
          metadata: {
            competitionId: input.competitionId,
            before,
            after: {
              homeScore: input.homeScore,
              awayScore: input.awayScore,
              winnerTeamId: input.winnerTeamId,
            },
            reason: input.correctionReason,
          },
          createdAt: input.now,
        });
      }
    });

    const match = await this.getMatch(input.matchId);
    if (!match) throw new Error("Match could not be loaded after result save.");
    return match;
  }

  async allRequiredMatchesCompleted(competitionId: string) {
    const rows = await this.db.select({ status: competitionMatches.status }).from(competitionMatches)
      .where(eq(competitionMatches.competitionId, competitionId));
    return rows.length > 0 && rows.every((row) => row.status === "COMPLETED" || row.status === "CORRECTED");
  }

  async scheduleMatchAtomic(input: Parameters<CompetitionRepository["scheduleMatchAtomic"]>[0]) {
    await this.db.transaction(async (tx) => {
      if(!Number.isFinite(input.startsAt.getTime())||!Number.isFinite(input.endsAt.getTime())||input.endsAt<=input.startsAt)
        throw errors.badRequest("INVALID_MATCH_INTERVAL","Match end must be after start.");
      if(input.startsAt<=input.updatedAt)throw errors.badRequest("MATCH_IN_PAST","Schedule the match in the future.");
      // Team operations acquire team locks before the competition row.
      // Read participants optimistically, then reject if progression changes them.
      const [initial]=await tx.select({home:competitionMatches.homeTeamId,away:competitionMatches.awayTeamId})
        .from(competitionMatches).where(and(eq(competitionMatches.id,input.matchId),eq(competitionMatches.competitionId,input.competitionId))).limit(1);
      if(!initial?.home||!initial.away)throw errors.conflict("MATCH_TEAMS_PENDING","This match is waiting for its teams.");
      const teamIds=[...new Set([initial.home,initial.away])].sort();
      if(teamIds.length!==2)throw errors.conflict("MATCH_TEAMS_PENDING","Two different teams are required.");
      for(const id of teamIds)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      // Use the same competition-row lock as state and result mutations.
      const competition=await this.lockedCompetition(tx,input.competitionId);
      if(input.ownerUserId)await this.assertOrganizer(tx,competition.venueId,input.ownerUserId,input.updatedAt,competition.id);
      if(!["SCHEDULED","IN_PROGRESS"].includes(competition.status)||competition.venueId!==input.venueId)
        throw errors.conflict("COMPETITION_NOT_SCHEDULED","Generate fixtures before scheduling matches.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.areaId}))`);
      // Serialize referee assignment and response across venues. Response writes
      // acquire the same referee lock before the match lock.
      if(input.refereeUserId)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.refereeUserId}))`);
      // Coordinate fixture reassignment with the referee's report mutations.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.matchId}))`);

      const [area] = await tx.select({ id: venueAreas.id }).from(venueAreas).where(and(
        eq(venueAreas.id, input.areaId),
        eq(venueAreas.venueId, input.venueId),
        eq(venueAreas.active, true),
      )).limit(1);
      if (!area) throw errors.badRequest("AREA_NOT_AVAILABLE", "This playing area is unavailable.");
      await recheckPublishedSchedule(tx as unknown as Database,input);

      const [booking] = await tx.select({ id: bookings.id }).from(bookings).where(and(
        eq(bookings.areaId, input.areaId),
        inArray(bookings.status, ["PENDING", "CONFIRMED"]),
        lt(bookings.startsAt, input.endsAt),
        gt(bookings.endsAt, input.startsAt),
      )).limit(1);
      if (booking) throw errors.conflict("SLOT_UNAVAILABLE", "That time is occupied by a booking.");

      const [block] = await tx.select({ id: venueBlocks.id }).from(venueBlocks).where(and(
        eq(venueBlocks.areaId, input.areaId),
        lt(venueBlocks.startsAt, input.endsAt),
        gt(venueBlocks.endsAt, input.startsAt),
      )).limit(1);
      if (block) throw errors.conflict("SLOT_UNAVAILABLE", "That time is blocked.");

      const [match] = await tx.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
        eq(competitionMatches.areaId, input.areaId),
        ne(competitionMatches.id, input.matchId),
        inArray(competitionMatches.status, ["SCHEDULED", "IN_PROGRESS"]),
        lt(competitionMatches.startsAt, input.endsAt),
        gt(competitionMatches.endsAt, input.startsAt),
      )).limit(1);
      if (match) throw errors.conflict("SLOT_UNAVAILABLE", "That time is occupied by another competition match.");

      const [ownedMatch] = await tx.select().from(competitionMatches).where(and(
        eq(competitionMatches.id, input.matchId),
        eq(competitionMatches.competitionId, input.competitionId),
      )).limit(1);
      if (!ownedMatch) throw errors.badRequest("MATCH_NOT_FOUND", "Competition match not found.");
      if(!["UNSCHEDULED","SCHEDULED"].includes(ownedMatch.status)||!ownedMatch.homeTeamId||!ownedMatch.awayTeamId)
        throw errors.conflict("MATCH_NOT_READY","A completed, started or unresolved fixture cannot be scheduled.");
      if(ownedMatch.homeTeamId!==initial.home||ownedMatch.awayTeamId!==initial.away)
        throw errors.conflict("MATCH_PARTICIPANTS_CHANGED","The match participants changed. Refresh and try again.");
      if(ownedMatch.status==="SCHEDULED"&&ownedMatch.startsAt&&ownedMatch.startsAt<=input.updatedAt)
        throw errors.conflict("MATCH_NOT_READY","A fixture whose scheduled start has passed cannot be rescheduled.");
      const registered=await tx.select({id:competitionTeams.teamId}).from(competitionTeams).innerJoin(teams,eq(teams.id,competitionTeams.teamId))
        .where(and(eq(competitionTeams.competitionId,input.competitionId),eq(competitionTeams.status,"ACCEPTED"),eq(teams.status,"ACTIVE"),inArray(competitionTeams.teamId,teamIds)));
      if(registered.length!==2)throw errors.conflict("MATCH_TEAMS_PENDING","Both teams must remain active accepted participants.");
      const [teamConflict]=await tx.select({id:competitionMatches.id}).from(competitionMatches)
        .where(and(ne(competitionMatches.id,input.matchId),inArray(competitionMatches.status,["SCHEDULED","IN_PROGRESS"]),
          or(inArray(competitionMatches.homeTeamId,teamIds),inArray(competitionMatches.awayTeamId,teamIds)),
          lt(competitionMatches.startsAt,input.endsAt),or(gt(competitionMatches.endsAt,input.startsAt),and(isNull(competitionMatches.endsAt),gte(competitionMatches.startsAt,input.startsAt))))).limit(1);
      if(teamConflict)throw errors.conflict("TEAM_MATCH_TIME_CONFLICT","A participating team has another match at this time.");
      const [activity]=await tx.select({id:teamActivities.id}).from(teamActivities)
        .where(and(inArray(teamActivities.teamId,teamIds),lt(teamActivities.startsAt,input.endsAt),gt(teamActivities.endsAt,input.startsAt))).limit(1);
      if(activity)throw errors.conflict("TEAM_ACTIVITY_TIME_CONFLICT","A participating team has an activity at this time.");
      const [friendly]=await tx.select({id:teamFriendlyChallenges.id}).from(teamFriendlyChallenges)
        .where(and(eq(teamFriendlyChallenges.status,"ACCEPTED"),gte(teamFriendlyChallenges.proposedAt,input.startsAt),lt(teamFriendlyChallenges.proposedAt,input.endsAt),
          or(inArray(teamFriendlyChallenges.fromTeamId,teamIds),inArray(teamFriendlyChallenges.toTeamId,teamIds)))).limit(1);
      if(friendly)throw errors.conflict("TEAM_FRIENDLY_TIME_CONFLICT","A participating team has an accepted friendly at this time.");
      if(input.refereeUserId){
        const referee=input.refereeUserId;
        const [grant]=await tx.select({id:venueReferees.userId}).from(venueReferees).innerJoin(users,eq(users.id,venueReferees.userId))
          .where(and(eq(venueReferees.venueId,input.venueId),eq(venueReferees.userId,referee),eq(users.status,"ACTIVE"))).limit(1);
        if(!grant)throw errors.forbidden("VENUE_REFEREE_REQUIRED","That user is not an active referee for this venue.");
        const [profile]=await tx.select().from(refereeProfiles).where(eq(refereeProfiles.userId,referee)).limit(1);
        // A referee without a profile may receive an invitation, but acceptance still requires availability.
        if(profile&&!availabilityAllows(input.startsAt,input.endsAt,profile.weeklyAvailability,profile.exceptions,profile.acceptingAssignments))
          throw errors.conflict("REFEREE_UNAVAILABLE_TIME","The referee is unavailable during this interval.");
        const [member]=await tx.select({id:teamMemberships.userId}).from(teamMemberships)
          .where(and(eq(teamMemberships.userId,referee),eq(teamMemberships.status,"ACTIVE"),inArray(teamMemberships.teamId,teamIds))).limit(1);
        const [manager]=await tx.select({id:teams.id}).from(teams).where(and(eq(teams.managerUserId,referee),inArray(teams.id,teamIds))).limit(1);
        if(member||manager)throw errors.conflict("REFEREE_CONFLICT_OF_INTEREST","A referee cannot officiate their own team.");
        const [busy]=await tx.select({id:competitionMatches.id}).from(competitionMatches)
          .leftJoin(refereeMatchResponses,and(eq(refereeMatchResponses.matchId,competitionMatches.id),eq(refereeMatchResponses.refereeUserId,referee)))
          .where(and(ne(competitionMatches.id,input.matchId),eq(competitionMatches.refereeUserId,referee),inArray(competitionMatches.status,["SCHEDULED","IN_PROGRESS"]),
            lt(competitionMatches.startsAt,input.endsAt),or(gt(competitionMatches.endsAt,input.startsAt),and(isNull(competitionMatches.endsAt),gte(competitionMatches.startsAt,input.startsAt))),
            or(isNull(refereeMatchResponses.status),ne(refereeMatchResponses.status,"DECLINED")))).limit(1);
        if(busy)throw errors.conflict("REFEREE_TIME_CONFLICT","The referee already has an assignment at this time.");
      }
      // An identical retry does not reset an accepted invitation or draft report.
      if(ownedMatch.status==="SCHEDULED"&&ownedMatch.areaId===input.areaId&&ownedMatch.startsAt?.getTime()===input.startsAt.getTime()&&ownedMatch.endsAt?.getTime()===input.endsAt.getTime()&&ownedMatch.refereeUserId===input.refereeUserId)return;

      const [inProgressReport]=await tx.select({status:refereeMatchReports.status,
        startedAt:refereeMatchReports.startedAt}).from(refereeMatchReports)
        .where(eq(refereeMatchReports.matchId,input.matchId)).limit(1);
      if(inProgressReport&&(inProgressReport.startedAt||inProgressReport.status!=="DRAFT"))
        throw errors.conflict("REFEREE_MATCH_LOCKED","A referee has started or submitted a match report. Scheduling is locked.");
      // A pre-kickoff draft belongs to its original assignment. Clear it during
      // an organizer's reschedule/reassignment, otherwise a new referee cannot
      // initialize their own report for this same fixture.
      if(inProgressReport)await tx.delete(refereeMatchReports)
        .where(eq(refereeMatchReports.matchId,input.matchId));

      await tx.update(competitionMatches).set({
        venueId: input.venueId,
        areaId: input.areaId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        refereeUserId: input.refereeUserId,
        status: "SCHEDULED",
        updatedAt: input.updatedAt,
      }).where(eq(competitionMatches.id, input.matchId));
      // Every scheduling/reassignment resets the invitation atomically, including
      // a referee's previously accepted/declined assignment to the same fixture.
      if(input.refereeUserId){
        await tx.insert(refereeMatchResponses).values({
          matchId:input.matchId,refereeUserId:input.refereeUserId,status:"PENDING",
          reason:null,respondedAt:null,updatedAt:input.updatedAt,
        }).onConflictDoUpdate({
          target:[refereeMatchResponses.matchId,refereeMatchResponses.refereeUserId],
          set:{status:"PENDING",reason:null,respondedAt:null,updatedAt:input.updatedAt},
        });
      }
    });
  }
}
