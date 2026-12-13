import {Router,type Request,type Response,type NextFunction} from "express";
import {rateLimit} from "express-rate-limit";
import {z} from "zod";
import {and,asc,desc,eq,inArray,isNotNull,isNull,or,sql,gte,exists} from "drizzle-orm";
import type {Database} from "@leaguekick/database";
import {competitions,competitionTeams,competitionMatches,playerMatchStats,teamActivities,teamActivityResponses,
  playerDashboardPreferences,teamJoinRequests,teamManagerProfiles,teamMemberships,teams,venues,teamCompetitionRoster,teamMatchLineups} from "@leaguekick/database";
import {errors} from "../../lib/errors.js";
import {requireAuth} from "../../middleware/auth.js";
import type {TokenService} from "../auth/token.service.js";
import type {TeamService} from "./team.service.js";
import {playerMatchSelection} from "./player-dashboard-phase2.routes.js";

const uuid=z.string().uuid();
export const preferencesSchema=z.object({
  defaultTeamId:uuid.nullable().optional(),
  biography:z.string().trim().max(500).nullable().optional(),
  province:z.string().trim().max(80).nullable().optional(),
  district:z.string().trim().max(80).nullable().optional(),
  secondaryPosition:z.enum(["UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"]).nullable().optional(),
  preferredFoot:z.enum(["LEFT","RIGHT","BOTH"]).nullable().optional(),
  publicCareerDetails:z.boolean().optional(),
}).strict();
function date(value:Date|null){return value?.toISOString()??null;}
export function selectedTeamId(ownedIds:string[],preferred:string|null){
  return preferred&&ownedIds.includes(preferred)?preferred:ownedIds[0]??null;
}
export function assertCanLeaveTeam(isManager:boolean,isActive:boolean){
  if(isManager)throw errors.conflict("TEAM_MANAGER_TRANSFER_REQUIRED","Transfer team management before leaving.");
  if(!isActive)throw errors.conflict("TEAM_MEMBERSHIP_UNAVAILABLE","You are not an active member of this team.");
}
export class PlayerDashboardPhase1Service{
  constructor(private readonly db:Database,private readonly teamsService:TeamService,
    private readonly now:()=>Date=()=>new Date()){}
  private async ensureIdentity(userId:string){return this.teamsService.getOwnProfile(userId);}
  private async activeTeams(userId:string){
    const list=(await this.teamsService.listMyTeams(userId)).teams;
    return list;
  }
  async preferences(userId:string){
    await this.ensureIdentity(userId);
    const [row]=await this.db.select().from(playerDashboardPreferences)
      .where(eq(playerDashboardPreferences.userId,userId)).limit(1);
    const [activeDefault]=row?.defaultTeamId?await this.db.select({id:teams.id}).from(teamMemberships)
      .innerJoin(teams,eq(teams.id,teamMemberships.teamId)).where(and(eq(teamMemberships.userId,userId),eq(teamMemberships.teamId,row.defaultTeamId),
        eq(teamMemberships.status,"ACTIVE"),eq(teams.status,"ACTIVE"),or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)))).limit(1):[];
    return {defaultTeamId:activeDefault?.id??null,biography:row?.biography??null,
      province:row?.province??null,district:row?.district??null,
      secondaryPosition:row?.secondaryPosition??null,preferredFoot:row?.preferredFoot??null,publicCareerDetails:row?.publicCareerDetails??false};
  }
  async savePreferences(userId:string,input:z.infer<typeof preferencesSchema>){
    input=preferencesSchema.parse(input);
    await this.ensureIdentity(userId);
    await this.db.transaction(async tx=>{
    if(input.defaultTeamId){
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.defaultTeamId}))`);
      const [membership]=await tx.select({teamId:teamMemberships.teamId}).from(teamMemberships)
        .innerJoin(teams,eq(teamMemberships.teamId,teams.id))
        .where(and(eq(teamMemberships.teamId,input.defaultTeamId),eq(teamMemberships.userId,userId),
          eq(teamMemberships.status,"ACTIVE"),eq(teams.status,"ACTIVE"),
          or(sql`${teams.offlineVenueId} IS NULL`,sql`${teams.claimedAt} IS NOT NULL`))).limit(1);
      if(!membership)throw errors.forbidden("DEFAULT_TEAM_NOT_MEMBER","Choose a team you currently belong to.");
    }
    if(input.secondaryPosition===undefined&&input.preferredFoot===undefined&&input.province===undefined&&
      input.district===undefined&&input.biography===undefined&&input.defaultTeamId===undefined&&input.publicCareerDetails===undefined)
      throw errors.badRequest("PREFERENCES_EMPTY","Select an option to update.");
    const patch={...input,updatedAt:this.now()};
    await tx.insert(playerDashboardPreferences).values({userId,...patch})
      .onConflictDoUpdate({target:playerDashboardPreferences.userId,set:patch});
    });
    return {preferences:await this.preferences(userId)};
  }
  async outgoingRequests(userId:string){
    await this.ensureIdentity(userId);
    const rows=await this.db.select({id:teamJoinRequests.id,teamId:teamJoinRequests.teamId,
      teamName:teams.name,status:teamJoinRequests.status,
      createdAt:teamJoinRequests.createdAt,respondedAt:teamJoinRequests.respondedAt})
      .from(teamJoinRequests).innerJoin(teams,eq(teams.id,teamJoinRequests.teamId))
      .where(eq(teamJoinRequests.requesterUserId,userId))
      .orderBy(desc(teamJoinRequests.createdAt)).limit(80);
    return {requests:rows.map(r=>({...r,createdAt:r.createdAt.toISOString(),respondedAt:date(r.respondedAt)}))};
  }
  async cancelJoinRequest(userId:string,id:string){
    await this.ensureIdentity(userId);
    const [current]=await this.db.select({teamId:teamJoinRequests.teamId})
      .from(teamJoinRequests).where(and(eq(teamJoinRequests.id,id),
        eq(teamJoinRequests.requesterUserId,userId))).limit(1);
    if(!current)throw errors.conflict("JOIN_REQUEST_UNAVAILABLE","This request is unavailable.");
    await this.teamsService.cancelMyJoinRequest(userId,current.teamId,id);
    return {cancelled:true};
  }
  async leaveTeam(userId:string,teamId:string){
    await this.ensureIdentity(userId);
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [team]=await tx.select({managerUserId:teams.managerUserId,status:teams.status})
        .from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!team||team.status!=="ACTIVE")throw errors.badRequest("TEAM_NOT_FOUND","Team unavailable.");
      const [membership]=await tx.select({status:teamMemberships.status})
        .from(teamMemberships).where(and(eq(teamMemberships.teamId,teamId),
          eq(teamMemberships.userId,userId))).limit(1);
      assertCanLeaveTeam(team.managerUserId===userId,membership?.status==="ACTIVE");
      await tx.update(teamMemberships).set({status:"REMOVED",leftAt:this.now(),updatedAt:this.now()})
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,userId)));
      await tx.update(teams).set({captainUserId:null,updatedAt:this.now()})
        .where(and(eq(teams.id,teamId),eq(teams.captainUserId,userId)));
      await tx.update(playerDashboardPreferences).set({defaultTeamId:null,updatedAt:this.now()})
        .where(and(eq(playerDashboardPreferences.userId,userId),
          eq(playerDashboardPreferences.defaultTeamId,teamId)));
    });
    return {left:true};
  }
  async overview(userId:string){
    const [profile,initialTeams,initialPrefs,requests,invites]=await Promise.all([
      this.ensureIdentity(userId),this.activeTeams(userId),this.preferences(userId),
      this.outgoingRequests(userId),this.teamsService.listMyInvitations(userId)]);
    return this.db.transaction(async tx=>{
    const membership=await tx.select({id:teamMemberships.teamId,shirtNumber:teamMemberships.shirtNumber}).from(teamMemberships)
      .innerJoin(teams,eq(teams.id,teamMemberships.teamId))
      .where(and(eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"),eq(teams.status,"ACTIVE"),
        or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt))));
    const allowed=new Set(membership.map(m=>m.id));
    const myTeams=initialTeams.filter(t=>allowed.has(t.id)).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
    const prefs={...initialPrefs,defaultTeamId:initialPrefs.defaultTeamId&&allowed.has(initialPrefs.defaultTeamId)?initialPrefs.defaultTeamId:null};
    const ids=myTeams.map(x=>x.id);
    const chosen=selectedTeamId(ids,prefs.defaultTeamId);
    // Recheck active membership at read time. A pending invitation, former
    // membership or public profile must never grant access to group links.
    const groupRows=ids.length?await tx.select({
      teamId:teamMemberships.teamId,whatsappGroupUrl:teamManagerProfiles.whatsappGroupUrl,
    }).from(teamMemberships)
      .innerJoin(teams,eq(teams.id,teamMemberships.teamId))
      .innerJoin(teamManagerProfiles,eq(teamManagerProfiles.teamId,teamMemberships.teamId))
      .where(and(eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"),
        eq(teams.status,"ACTIVE"),inArray(teamMemberships.teamId,ids),
        or(isNull(teams.offlineVenueId),isNotNull(teams.claimedAt)))):[];
    const whatsappGroups:Record<string,string>=Object.fromEntries(groupRows
      .filter(row=>!!row.whatsappGroupUrl).map(row=>[row.teamId,row.whatsappGroupUrl!]));
    const [fixtures,performances,activities,totals]=await Promise.all([
      ids.length?tx.select({id:competitionMatches.id,competitionId:competitionMatches.competitionId,
        homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        status:competitionMatches.status,startsAt:competitionMatches.startsAt,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore,competitionName:competitions.name,roundNumber:competitionMatches.roundNumber,stage:competitionMatches.stage,venueId:competitionMatches.venueId})
        .from(competitionMatches).innerJoin(competitions,eq(competitions.id,competitionMatches.competitionId))
        .where(and(eq(competitionMatches.status,"SCHEDULED"),gte(competitionMatches.startsAt,this.now()),
          eq(competitions.published,true),inArray(competitions.status,["REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED","IN_PROGRESS"]),
          exists(tx.select({id:competitionTeams.teamId}).from(competitionTeams).where(and(
            eq(competitionTeams.competitionId,competitionMatches.competitionId),eq(competitionTeams.status,"ACCEPTED"),
            inArray(competitionTeams.teamId,ids),or(eq(competitionTeams.teamId,competitionMatches.homeTeamId),eq(competitionTeams.teamId,competitionMatches.awayTeamId)))))))
        .orderBy(asc(competitionMatches.startsAt),asc(competitionMatches.id)).limit(1):[],
      tx.select({matchId:playerMatchStats.matchId,competitionId:competitionMatches.competitionId,goals:playerMatchStats.goals,
        assists:playerMatchStats.assists,appeared:playerMatchStats.appeared,
        best:playerMatchStats.playerOfMatch,matchStatus:competitionMatches.status,
        startsAt:competitionMatches.startsAt,homeScore:competitionMatches.homeScore,
        awayScore:competitionMatches.awayScore,homeTeamId:competitionMatches.homeTeamId,
        awayTeamId:competitionMatches.awayTeamId,teamId:playerMatchStats.teamId})
        .from(playerMatchStats).innerJoin(competitionMatches,eq(competitionMatches.id,playerMatchStats.matchId))
        .where(and(eq(playerMatchStats.playerUserId,userId),eq(playerMatchStats.appeared,true),
          inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
          or(eq(playerMatchStats.teamId,competitionMatches.homeTeamId),eq(playerMatchStats.teamId,competitionMatches.awayTeamId))))
        .orderBy(sql`coalesce(${competitionMatches.startsAt},${playerMatchStats.updatedAt}) desc`,desc(competitionMatches.id)).limit(5),
      ids.length?tx.select({id:teamActivities.id,teamId:teamActivities.teamId,kind:teamActivities.kind,
        title:teamActivities.title,location:teamActivities.location,startsAt:teamActivities.startsAt,
        endsAt:teamActivities.endsAt,updatedAt:teamActivities.updatedAt,availability:teamActivityResponses.availability})
        .from(teamActivities).leftJoin(teamActivityResponses,and(
          eq(teamActivityResponses.activityId,teamActivities.id),eq(teamActivityResponses.userId,userId)))
        .where(and(inArray(teamActivities.teamId,ids),sql`${teamActivities.endsAt} >= ${this.now()}`))
        .orderBy(asc(teamActivities.startsAt)).limit(20):[],
      tx.select({matches:sql<number>`count(*)::int`,goals:sql<number>`coalesce(sum(${playerMatchStats.goals}),0)::int`,
        assists:sql<number>`coalesce(sum(${playerMatchStats.assists}),0)::int`,awards:sql<number>`count(*) filter(where ${playerMatchStats.playerOfMatch})::int`})
        .from(playerMatchStats).innerJoin(competitionMatches,eq(competitionMatches.id,playerMatchStats.matchId))
        .where(and(eq(playerMatchStats.playerUserId,userId),eq(playerMatchStats.appeared,true),
          inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
          or(eq(playerMatchStats.teamId,competitionMatches.homeTeamId),eq(playerMatchStats.teamId,competitionMatches.awayTeamId)))),
    ]);
    const official=performances.filter(x=>["COMPLETED","CORRECTED"].includes(x.matchStatus));
    const aggregates=totals[0]??{matches:0,goals:0,assists:0,awards:0};
    const now=this.now();
    const next=fixtures.filter(x=>x.startsAt&&x.startsAt>=now&&
      x.status==="SCHEDULED")
      .sort((a,b)=>a.startsAt!.getTime()-b.startsAt!.getTime())[0]??null;
    const matchTeams=[...new Set([...(next?[next.homeTeamId,next.awayTeamId]:[]),...official.flatMap(m=>[m.homeTeamId,m.awayTeamId])].filter((id):id is string=>Boolean(id)))];
    const opponents=matchTeams.length?await tx.select({id:teams.id,name:teams.name,logoUrl:teams.logoUrl}).from(teams)
      .where(inArray(teams.id,matchTeams)):[];
    const names=new Map(opponents.map(x=>[x.id,x.name]));
    const logos=new Map(opponents.map(x=>[x.id,x.logoUrl]));
    const nextRegistrations=next?await tx.select({teamId:competitionTeams.teamId}).from(competitionTeams).where(and(eq(competitionTeams.competitionId,next.competitionId),eq(competitionTeams.status,"ACCEPTED"),inArray(competitionTeams.teamId,ids),or(eq(competitionTeams.teamId,next.homeTeamId!),eq(competitionTeams.teamId,next.awayTeamId!)))):[];
    const nextTeamIds=new Set(nextRegistrations.map(r=>r.teamId));
    const nextTeamId=chosen&&nextTeamIds.has(chosen)?chosen:ids.find(id=>nextTeamIds.has(id))??null;
    const [venue,roster,lineup]=next&&nextTeamId?await Promise.all([
      next.venueId?tx.select({name:venues.name}).from(venues).where(eq(venues.id,next.venueId)).limit(1):[],
      tx.select({userId:teamCompetitionRoster.userId}).from(teamCompetitionRoster).where(and(eq(teamCompetitionRoster.competitionId,next.competitionId),eq(teamCompetitionRoster.teamId,nextTeamId),eq(teamCompetitionRoster.userId,userId))).limit(1),
      tx.select({starters:teamMatchLineups.starters,substitutes:teamMatchLineups.substitutes}).from(teamMatchLineups).where(and(eq(teamMatchLineups.matchId,next.id),eq(teamMatchLineups.teamId,nextTeamId))).limit(1),
    ]):[[],[],[]];
    const lineupStatus=roster.length?playerMatchSelection(lineup[0],userId):"NOT_SELECTED" as const;
    const nextMatch=next?{id:next.id,competitionId:next.competitionId,startsAt:date(next.startsAt),
      homeTeamName:names.get(next.homeTeamId??"")??"",awayTeamName:names.get(next.awayTeamId??"")??"",
      teamId:nextTeamId,competitionName:next.competitionName,roundNumber:next.roundNumber,stage:next.stage,venueName:venue[0]?.name??null,homeLogoUrl:logos.get(next.homeTeamId??"")??null,awayLogoUrl:logos.get(next.awayTeamId??"")??null,lineupStatus}:null;
    return {profile:{...profile,teams:profile.teams.filter(t=>allowed.has(t.id))},teams:myTeams,selectedTeamId:chosen,whatsappGroups,preferences:prefs,
      requests:requests.requests,invitations:invites.invitations,
      stats:aggregates,nextMatch,selectedShirtNumber:membership.find(m=>m.id===chosen)?.shirtNumber??null,
      activities:activities.map(x=>({...x,startsAt:x.startsAt.toISOString(),endsAt:x.endsAt.toISOString(),updatedAt:x.updatedAt.toISOString()})),
      recentMatches:official.slice(0,5).map(x=>({...x,startsAt:date(x.startsAt),opponentName:names.get((x.teamId===x.homeTeamId?x.awayTeamId:x.homeTeamId)??"")??null}))};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

}
export function createPlayerDashboardPhase1Router(service:PlayerDashboardPhase1Service,tokens:TokenService){
  const router=Router(),auth=requireAuth(tokens);
  const limit=rateLimit({windowMs:60_000,limit:30,standardHeaders:"draft-8",legacyHeaders:false});
  const handle=(fn:(userId:string,req:Request)=>Promise<unknown>,status=200)=>
    async(req:Request,res:Response,next:NextFunction)=>{
      try{res.set("Cache-Control","no-store");res.status(status).json(await fn(req.auth!.userId,req));}catch(e){next(e);}
    };
  router.get("/player-dashboard",auth,handle((user)=>service.overview(user)));
  router.get("/player-dashboard/preferences",auth,handle(async user=>({preferences:await service.preferences(user)})));
  router.patch("/player-dashboard/preferences",auth,limit,
    handle((user,req)=>service.savePreferences(user,preferencesSchema.parse(req.body))));
  router.get("/player-dashboard/join-requests",auth,handle(user=>service.outgoingRequests(user)));
  router.post("/player-dashboard/join-requests/:requestId/cancel",auth,limit,
    handle((user,req)=>service.cancelJoinRequest(user,uuid.parse(req.params.requestId))));
  router.post("/player-dashboard/teams/:teamId/leave",auth,limit,
    handle((user,req)=>service.leaveTeam(user,uuid.parse(req.params.teamId))));
  return router;
}
